import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/stripe";
import { sanitizeObject } from "@/lib/sanitization";
import { claimWebhookEvent, completeWebhookEvent } from "@/lib/webhook-helpers";
import { cancelStripeReservation } from "@/lib/stripe-reservations";
import Stripe from "stripe";
import { fromCents, hasExactCents, mulCents, toCents } from '@/lib/money';
function toExactCentsOrThrow(value: number): number {
  if (!Number.isFinite(value) || !hasExactCents(value)) {
    throw new Error("VALOR_MONETARIO_COM_FRACCAO_DE_CENTIMO");
  }
  const cents = toCents(value);
  if (!Number.isSafeInteger(cents)) {
    throw new Error("VALOR_MONETARIO_FORA_DA_FAIXA_SEGURA");
  }
  return cents;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    const signature = request.headers.get("stripe-signature");
    if (!signature)
      return NextResponse.json(
        { error: "Signature em falta" },
        { status: 400 }
      );
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret)
      return NextResponse.json(
        { error: "Configuração em falta" },
        { status: 500 }
      );

    let event: Stripe.Event;
    try {
      event = verifyWebhookSignature(body, signature, webhookSecret);
    } catch {
      return NextResponse.json(
        { error: "Signature inválida" },
        { status: 400 }
      );
    }

    // IDEMPOTENCY: Atomic claim via WebhookEvent unique constraint
    const leaseToken = await claimWebhookEvent("stripe", event.id);
    if (!leaseToken) {
      return NextResponse.json({ received: true, status: "duplicate" });
    }

    try {
      switch (event.type) {
        case "checkout.session.expired":
        case "checkout.session.async_payment_failed": {
          const session = event.data.object as Stripe.Checkout.Session;
          const { userId, jogoId, tipo, paymentOperationId } = session.metadata || {};
          if (tipo === "participacao" && userId && jogoId && paymentOperationId) {
            await cancelStripeReservation(
              paymentOperationId,
              userId,
              jogoId,
              event.type
            );
          } else if (tipo === "carregamento_saldo" && userId && paymentOperationId) {
            await prisma.transacao.updateMany({
              where: {
                userId,
                tipo: "carregamento_saldo",
                metodoPagamento: "stripe",
                referencia: paymentOperationId,
                estado: "pendente",
              },
              data: {
                estado: "falhou",
                dadosAdicionais: {
                  paymentOperationId,
                  estado: "falhou",
                  failureReason: event.type,
                  failedAt: new Date().toISOString(),
                },
              },
            });
          }
          break;
        }
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object as Stripe.Checkout.Session;
          const { userId, jogoId, tipo, paymentOperationId, quantidade, expectedAmountCents } =
            session.metadata || {};

          if (tipo === "participacao" || tipo === "carregamento_saldo") {
            const expectedCents = Number(expectedAmountCents);
            if (
              session.payment_status !== "paid" ||
              session.currency !== "eur" ||
              !Number.isInteger(session.amount_total) ||
              (session.amount_total ?? 0) <= 0 ||
              !Number.isSafeInteger(expectedCents) ||
              expectedCents <= 0 ||
              session.amount_total !== expectedCents
            ) {
              throw new Error("SESSAO_STRIPE_NAO_PAGA_OU_MONTANTE_NAO_CORRESPONDE_AO_PEDIDO");
            }
          }

          if (tipo === "participacao" && jogoId && userId) {
            const qty = Number(quantidade);
            if (!Number.isSafeInteger(qty) || qty < 1 || qty > 20) {
              throw new Error("QUANTIDADE_STRIPE_INVALIDA");
            }
            if (!paymentOperationId) throw new Error("OPERACAO_INTERNA_STRIPE_EM_FALTA");
            await processParticipacao(session, event, userId, jogoId, paymentOperationId, qty);
          } else if (tipo === "carregamento_saldo" && userId) {
            if (!paymentOperationId) throw new Error("OPERACAO_INTERNA_CARREGAMENTO_STRIPE_EM_FALTA");
            await processCarregamento(session, userId, paymentOperationId);
          }
          // Outras sessões (ex.: plano upgrade legado) mantêm o comportamento
          // anterior: não alteram carteira nem participações neste webhook.
          break;
        }
      }

      const completed = await completeWebhookEvent("stripe", event.id, leaseToken, "completed");
      if (!completed) throw new Error("WEBHOOK_EVENT_LEASE_LOST");
      return NextResponse.json({ received: true });
    } catch (error) {
      await completeWebhookEvent("stripe", event.id, leaseToken, "failed", {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      throw error;
    }
  } catch (error) {
    console.error("Stripe webhook error:", error);
    if (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN) {
      try {
        const Sentry = await import("@sentry/nextjs");
        Sentry.captureException(error, { tags: { area: "stripe-webhook" } });
      } catch {}
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}
async function processParticipacao(
  session: Stripe.Checkout.Session,
  event: Stripe.Event,
  userId: string,
  jogoId: string,
  paymentOperationId: string,
  qty: number
) {
  const valorTotal = fromCents(session.amount_total ?? 0);
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent && "id" in session.payment_intent
        ? session.payment_intent.id
        : null;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const alreadyProcessed = await tx.participacao.findMany({
      where: {
        referenciaPagamento: session.id,
        metodoPagamento: "stripe",
        estadoPagamento: "concluido",
        jogoId,
        userId,
      },
      select: { id: true, valorPagoCents: true },
    });
    if (alreadyProcessed.length > 0) {
      // Idempotência só é válida se TODAS as participações da quantidade
      // esperada estiverem concluídas e o total coincidir com a sessão.
      if (alreadyProcessed.length !== qty) {
        throw new Error("PARTICIPACOES_STRIPE_CONCLUIDAS_EM_QUANTIDADE_DIVERGENTE");
      }
      const completedCents = alreadyProcessed.reduce(
        (sum, p) => sum + toExactCentsOrThrow(p.valorPagoCents),
        0,
      );
      if (!Number.isSafeInteger(completedCents) || completedCents !== session.amount_total) {
        throw new Error("PARTICIPACOES_STRIPE_CONCLUIDAS_COM_MONTANTE_DIVERGENTE");
      }
      // Estado concluído sem movimento contabilístico não é idempotência:
      // é uma inconsistência histórica que exige reconciliação explícita.
      const paymentLedger = await tx.transacao.findFirst({
        where: {
          userId,
          tipo: "pagamento_jogo",
          referencia: `STRIPE:${session.id}`,
          metodoPagamento: "stripe",
          estado: "concluido",
        },
        select: { id: true, valorCents: true },
      });
      if (
        !paymentLedger ||
        toExactCentsOrThrow(Math.abs(paymentLedger.valorCents)) !== completedCents
      ) {
        throw new Error("PARTICIPACAO_STRIPE_CONCLUIDA_SEM_LEDGER_VALIDO");
      }
      return;
    }

    const participacoes = await tx.participacao.findMany({
      where: {
        referenciaPagamento: paymentOperationId,
        jogoId,
        userId,
        metodoPagamento: "stripe",
        estadoPagamento: "pendente",
      },
      orderBy: { createdAt: "asc" },
    });
    if (participacoes.length !== qty || participacoes.length === 0) {
      throw new Error("RESERVA_STRIPE_NAO_CORRESPONDE_A_QUANTIDADE");
    }

    const reservedCents = participacoes.reduce((sum, p) => sum + toExactCentsOrThrow(p.valorPagoCents), 0);
    if (!Number.isSafeInteger(reservedCents) || reservedCents !== session.amount_total) {
      throw new Error("MONTANTE_STRIPE_DIVERGE_DA_RESERVA_INTERNA");
    }

    const jogo = await tx.jogo.findUnique({ where: { id: jogoId } });
    if (!jogo) throw new Error(`Jogo ${jogoId} not found`);

    const confirmed = await tx.participacao.updateMany({
      where: {
        id: { in: participacoes.map((p) => p.id) },
        referenciaPagamento: paymentOperationId,
        estadoPagamento: "pendente",
      },
      data: {
        estadoPagamento: "concluido",
        referenciaPagamento: session.id,
        dataPagamento: new Date(),
        dataPagamentoOrigem: 'stripe_webhook',
      },
    });
    if (confirmed.count !== participacoes.length) {
      throw new Error("RESERVA_STRIPE_JA_PROCESSADA_OU_ALTERADA");
    }

    for (const participacao of participacoes) {
      let dados: Record<string, unknown> = {};
      try {
        dados = typeof participacao.dadosParticipacao === "string"
          ? JSON.parse(participacao.dadosParticipacao)
          : {};
      } catch {
        throw new Error("DADOS_PARTICIPACAO_STRIPE_INVALIDOS");
      }
      await tx.participacao.update({
        where: { id: participacao.id },
        data: {
          dadosParticipacao: JSON.stringify(sanitizeObject({
            ...dados,
            stripeSessionId: session.id,
            stripePaymentIntent: paymentIntentId,
            stripeEventId: event.id,
          })),
        },
      });
    }

    // Criar o movimento financeiro da cobrança no mesmo commit da
    // confirmação das participações. A referência externa prefixada tem
    // índice único parcial para impedir movimentos duplicados em concorrência.
    const paymentReference = `STRIPE:${session.id}`;
    const existingPayment = await tx.transacao.findFirst({
      where: { tipo: "pagamento_jogo", referencia: paymentReference },
      select: { id: true },
    });
    if (existingPayment) {
      throw new Error("MOVIMENTO_PAGAMENTO_STRIPE_EXISTE_COM_RESERVA_PENDENTE");
    }
    await tx.transacao.create({
      data: {
        userId,
        valorCents: -toCents(valorTotal),
        tipo: "pagamento_jogo",
        descricao: `Pagamento Stripe: ${jogo.nome} (${qty} participações)`,
        referencia: paymentReference,
        metodoPagamento: "stripe",
        estado: "concluido",
        dadosAdicionais: {
          stripeSessionId: session.id,
          stripePaymentIntent: typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id ?? null,
          stripeEventId: event.id,
          paymentOperationId,
          quantidade: qty,
          jogoId,
        },
      },
    });

    // Stock, números e coordenadas foram reservados na operação interna.
    // O webhook apenas confirma o pagamento e reconhece a receita.
    await tx.jogo.update({
      where: { id: jogoId },
      data: { totalAngariado: { increment: valorTotal } },
    });
    if (jogo.eventoId) {
      await tx.evento.update({
        where: { id: jogo.eventoId },
        data: { totalAngariado: { increment: valorTotal } },
      });
    }

    let config: Record<string, unknown> = {};
    try {
      config = JSON.parse(jogo.configuracao || "{}") as Record<string, unknown>;
    } catch {
      // A configuração inválida não deve impedir a confirmação de uma
      // cobrança válida; aplica-se a taxa predefinida de 5%.
    }
    const cashbackPercent = typeof config?.cashbackPercent === "number"
      ? Math.min(Math.max(config.cashbackPercent / 100, 0), 0.5)
      : 0.05;
    const cashbackValor = fromCents(mulCents(toCents(valorTotal), cashbackPercent));
    const vendaAtribuidaAVendedor = participacoes.some((p) => Boolean(p.vendedorId));

    if (cashbackValor > 0 && !vendaAtribuidaAVendedor) {
      await tx.user.update({
        where: { id: userId },
        data: { saldoCents: { increment: toCents(cashbackValor) } },
      });
      await tx.transacao.create({
        data: {
          userId,
          valorCents: toCents(cashbackValor),
          tipo: "cashback",
          descricao: `Cashback Stripe: ${jogo.nome}`,
          referencia: session.id,
        },
      });
    }
  });
}

async function processCarregamento(
  session: Stripe.Checkout.Session,
  userId: string,
  paymentOperationId: string
) {
  const valorCents = session.amount_total;
  if (!Number.isSafeInteger(valorCents) || (valorCents ?? 0) <= 0) {
    throw new Error("VALOR_CARREGAMENTO_STRIPE_INVALIDO");
  }

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const alreadyProcessed = await tx.transacao.findFirst({
      where: {
        userId,
        referencia: session.id,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        estado: "concluido",
      },
      select: { id: true, valorCents: true },
    });
    if (alreadyProcessed) {
      if (toExactCentsOrThrow(alreadyProcessed.valorCents) !== valorCents) {
        throw new Error("CARREGAMENTO_STRIPE_REPLAY_COM_MONTANTE_DIVERGENTE");
      }
      return;
    }

    const reservation = await tx.transacao.findFirst({
      where: {
        userId,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        referencia: paymentOperationId,
        estado: "pendente",
      },
    });
    if (!reservation) {
      throw new Error("RESERVA_CARREGAMENTO_STRIPE_NAO_ENCONTRADA");
    }

    const reservedCents = toExactCentsOrThrow(reservation.valorCents);
    if (!Number.isSafeInteger(reservedCents) || reservedCents !== valorCents) {
      throw new Error("MONTANTE_CARREGAMENTO_STRIPE_DIVERGE_DA_RESERVA");
    }

    const claimed = await tx.transacao.updateMany({
      where: {
        id: reservation.id,
        userId,
        tipo: "carregamento_saldo",
        metodoPagamento: "stripe",
        referencia: paymentOperationId,
        estado: "pendente",
      },
      data: {
        referencia: session.id,
        estado: "concluido",
        dadosAdicionais: {
          paymentOperationId,
          stripeSessionId: session.id,
          stripePaymentIntent: typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id ?? null,
          estado: "concluido",
          confirmedAt: new Date().toISOString(),
        },
      },
    });
    if (claimed.count !== 1) {
      const current = await tx.transacao.findFirst({
        where: {
          userId,
          referencia: session.id,
          tipo: "carregamento_saldo",
          metodoPagamento: "stripe",
          estado: "concluido",
        },
        select: { id: true, valorCents: true },
      });
      if (current) {
        if (toExactCentsOrThrow(current.valorCents) !== valorCents) {
          throw new Error("CARREGAMENTO_STRIPE_REPLAY_COM_MONTANTE_DIVERGENTE");
        }
        return;
      }
      throw new Error("RESERVA_CARREGAMENTO_STRIPE_JA_PROCESSADA_OU_ALTERADA");
    }

    await tx.user.update({
      where: { id: userId },
      data: { saldoCents: { increment: valorCents ?? 0 } },
    });
  });
}
