import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/stripe";
import { sanitizeObject } from "@/lib/sanitization";
import { claimWebhookEvent, completeWebhookEvent } from "@/lib/webhook-helpers";
import Stripe from "stripe";
import crypto from "crypto";

// Reuse the shared raspadinha logic (determines outcome + builds grid)
import {
  determineRaspadinhaOutcome,
  buildGridFromOutcome,
} from "@/app/api/participacoes/_lib/raspadinha";

// Minimal types needed for the shared functions
interface RaspadinhaConfig {
  premios: Array<{
    nome: string;
    percentagem?: number;
    valorDinheiroAlternative?: number;
  }>;
  maxGanhadores?: number;
  maxPremioTotal?: number;
  [key: string]: unknown;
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
    const isFirstTime = await claimWebhookEvent("stripe", event.id);
    if (!isFirstTime) {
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
          }
          break;
        }
        case "checkout.session.completed": {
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
            await processCarregamento(session, userId);
          }
          // Outras sessões (ex.: plano upgrade legado) mantêm o comportamento
          // anterior: não alteram carteira nem participações neste webhook.
          break;
        }
      }

      await completeWebhookEvent("stripe", event.id, "completed");
      return NextResponse.json({ received: true });
    } catch (error) {
      await completeWebhookEvent("stripe", event.id, "failed", {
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
  const valorTotal = (session.amount_total ?? 0) / 100;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const alreadyProcessed = await tx.participacao.findFirst({
      where: { referenciaPagamento: session.id, estadoPagamento: "concluido" },
      select: { id: true },
    });
    if (alreadyProcessed) return;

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

    const reservedCents = participacoes.reduce((sum, p) => sum + Math.round(p.valorPago * 100), 0);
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
            stripePaymentIntent: session.payment_intent,
            stripeEventId: event.id,
          })),
        },
      });
    }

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

    const config = typeof jogo.configuracao === "string"
      ? JSON.parse(jogo.configuracao || "{}")
      : jogo.configuracao;
    const cashbackPercent = typeof config?.cashbackPercent === "number"
      ? Math.min(Math.max(config.cashbackPercent / 100, 0), 0.5)
      : 0.05;
    const cashbackValor = Math.round(valorTotal * cashbackPercent * 100) / 100;

    if (cashbackValor > 0) {
      await tx.user.update({
        where: { id: userId },
        data: { saldo: { increment: cashbackValor } },
      });
      await tx.transacao.create({
        data: {
          userId,
          valor: cashbackValor,
          tipo: "cashback",
          descricao: `Cashback Stripe: ${jogo.nome}`,
          referencia: session.id,
        },
      });
    }
  });
}

async function cancelStripeReservation(
  paymentOperationId: string,
  userId: string,
  jogoId: string,
  reason: string
) {
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const pendentes = await tx.participacao.findMany({
      where: {
        referenciaPagamento: paymentOperationId,
        userId,
        jogoId,
        metodoPagamento: "stripe",
        estadoPagamento: "pendente",
      },
    });
    if (pendentes.length === 0) return;

    const ids = pendentes.map((p) => p.id);
    const cancelled = await tx.participacao.updateMany({
      where: {
        id: { in: ids },
        referenciaPagamento: paymentOperationId,
        estadoPagamento: "pendente",
      },
      data: { estadoPagamento: "falhou" },
    });
    if (cancelled.count !== pendentes.length) {
      throw new Error("RESERVA_STRIPE_ALTERADA_DURANTE_CANCELAMENTO");
    }

    const jogo = await tx.jogo.findUnique({ where: { id: jogoId } });
    if (!jogo) throw new Error("JOGO_STRIPE_NAO_ENCONTRADO");

    const jogoUpdated = await tx.jogo.updateMany({
      where: { id: jogoId, totalParticipacoes: { gte: pendentes.length } },
      data: {
        stockAtual: { increment: pendentes.length },
        totalParticipacoes: { decrement: pendentes.length },
      },
    });
    if (jogoUpdated.count !== 1) {
      throw new Error("TOTAIS_DO_JOGO_INVALIDOS_AO_LIBERTAR_RESERVA");
    }

    const eventoUpdated = await tx.evento.updateMany({
      where: { id: jogo.eventoId, totalParticipacoes: { gte: pendentes.length } },
      data: { totalParticipacoes: { decrement: pendentes.length } },
    });
    if (eventoUpdated.count !== 1) {
      throw new Error("TOTAIS_DO_EVENTO_INVALIDOS_AO_LIBERTAR_RESERVA");
    }

    await tx.numeroVendido.deleteMany({
      where: { participacaoId: { in: ids } },
    });

    // Repor a ocupação da grelha Euromilhões para que os números libertados
    // possam voltar a ser escolhidos. A alteração é feita na mesma transacção.
    const grelhaIds = [...new Set(pendentes.map((p) => p.grelhaId).filter(Boolean))] as string[];
    for (const grelhaId of grelhaIds) {
      const grelha = await tx.grelhaEuromilhoes.findUnique({ where: { id: grelhaId } });
      if (!grelha) continue;
      const libertados = new Set<number>();
      for (const p of pendentes.filter((item) => item.grelhaId === grelhaId)) {
        try {
          const selected = p.numerosSelecionados
            ? JSON.parse(p.numerosSelecionados)
            : [];
          for (const n of selected) if (Number.isInteger(n)) libertados.add(n);
        } catch {
          throw new Error("NUMEROS_DA_GRELHA_INVALIDOS_AO_CANCELAR");
        }
      }
      const occupied: number[] = JSON.parse(grelha.numerosOcupados || "[]");
      const remaining = occupied.filter((n) => !libertados.has(n));
      await tx.grelhaEuromilhoes.update({
        where: { id: grelhaId },
        data: {
          numerosOcupados: JSON.stringify(remaining),
          ...(grelha.estado === "preenchida" && remaining.length < 50
            ? { estado: "aberta", dataFecho: null }
            : {}),
        },
      });
    }

    // A raspadinha usa um pool sem reposição. Uma reserva expirada devolve
    // cada resultado ao pool, preservando a quantidade total de prémios.
    if (jogo.tipo === "raspadinha") {
      let config: Record<string, unknown>;
      try {
        config = typeof jogo.configuracao === "string"
          ? JSON.parse(jogo.configuracao)
          : (jogo.configuracao as Record<string, unknown>);
      } catch {
        throw new Error("CONFIGURACAO_RASPADINHA_INVALIDA_AO_CANCELAR");
      }
      if (Array.isArray(config.pool)) {
        const pool = [...config.pool] as string[];
        for (const p of pendentes) {
          let dados: Record<string, unknown>;
          try {
            dados = JSON.parse(p.dadosParticipacao);
          } catch {
            throw new Error("RESULTADO_RASPADINHA_INVALIDO_AO_CANCELAR");
          }
          const winningPrize = dados.winningPrize as { nome?: string } | null;
          pool.push(dados.hasWin === true && winningPrize?.nome ? winningPrize.nome : "Sem prémio");
        }
        await tx.jogo.update({
          where: { id: jogoId },
          data: { configuracao: JSON.stringify({ ...config, pool }) },
        });
      }
    }

    // Mantém a razão no registo interno para auditoria.
    for (const p of pendentes) {
      let dados: Record<string, unknown> = {};
      try {
        dados = JSON.parse(p.dadosParticipacao);
      } catch {
        throw new Error("DADOS_PARTICIPACAO_INVALIDOS_AO_CANCELAR");
      }
      await tx.participacao.update({
        where: { id: p.id },
        data: {
          dadosParticipacao: JSON.stringify(sanitizeObject({
            ...dados,
            stripeCheckoutCancelledAt: new Date().toISOString(),
            stripeCheckoutCancellationReason: reason,
          })),
        },
      });
    }
  });
}

async function processCarregamento(
  session: Stripe.Checkout.Session,
  userId: string
) {
  const valor = session.amount_total ? session.amount_total / 100 : 0;

  // Atomicidade: credita saldo + cria transação numa só operação
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.transacao.findFirst({
      where: { referencia: session.id, tipo: "carregamento_saldo" },
    });
    if (existing) return;

    await tx.user.update({
      where: { id: userId },
      data: { saldo: { increment: valor } },
    });
    await tx.transacao.create({
      data: {
        userId,
        valor,
        tipo: "carregamento_saldo",
        descricao: "Carregamento Stripe",
        referencia: session.id,
        dadosAdicionais: { stripeSessionId: session.id },
      },
    });
  });
}

function generateHash(
  seed: string,
  resultado: string,
  salt: string,
  timestamp?: string
): string {
  const data = `${seed}:${resultado}:${salt}${timestamp ? `:${timestamp}` : ""}`;
  return crypto.createHash("sha256").update(data).digest("hex");
}
