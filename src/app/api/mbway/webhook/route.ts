import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  processWebhookCallback,
  validateWebhookSignature,
} from "@/lib/mbway";
import { claimWebhookEvent, completeWebhookEvent } from "@/lib/webhook-helpers";
import { amountMatches } from "@/lib/payment-amount";
import { cancelPaymentReservation } from "@/lib/stripe-reservations";
import { fromCents, hasExactCents, mulCents, toCents } from '@/lib/money';

/** Conversão tolerante para validação de ledger: valor ausente/inválido → NaN (inconsistência). */
function tryToCents(value: unknown): number {
  try {
    if (value === undefined || value === null || value === '') return Number.NaN;
    return toCents(value as number | string);
  } catch {
    return Number.NaN;
  }
}

export async function POST(request: NextRequest) {
  try {
    // A assinatura HMAC do fornecedor é calculada sobre os bytes exactos
    // recebidos. JSON.parse + JSON.stringify altera espaços/ordem e invalida
    // assinaturas legítimas (ou verifica uma representação diferente).
    const rawBody = await request.text();
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Payload JSON inválido" }, { status: 400 });
    }
    const signature = request.headers.get("x-mbway-signature");
    const webhookSecret = process.env.MBWAY_WEBHOOK_SECRET;

    // M1 (Sprint 2): FAIL-CLOSED ABSOLUTO — sem secret configurado o webhook
    // NÃO processa nada, em nenhum ambiente. Antes, fora de produção aceitava
    // payloads não assinados (porta a falsificação de status de pagamento).
    if (!webhookSecret) {
      console.error(
        "[MBWay webhook] MBWAY_WEBHOOK_SECRET não configurado — REJEITANDO (fail-closed)"
      );
      return NextResponse.json(
        { error: "Webhook não configurado" },
        { status: 500 }
      );
    }

    if (!signature) {
      return NextResponse.json(
        { error: "Signature MBWay obrigatória" },
        { status: 400 }
      );
    }
    const isValid = validateWebhookSignature(
      rawBody,
      signature,
      webhookSecret
    );
    if (!isValid) {
      return NextResponse.json(
        { error: "Signature MBWay inválida" },
        { status: 401 }
      );
    }

    const result = processWebhookCallback(body);

    if (!result.success) {
      return NextResponse.json(
        { error: "Invalid webhook payload" },
        { status: 400 }
      );
    }

    // Deduplicar cada callback, não apenas a transacção: um fornecedor
    // pode emitir primeiro "failed" e depois um estado final diferente.
    const webhookEventId = typeof body?.eventId === "string" && body.eventId.length > 0
      ? body.eventId
      : `${result.transactionId}:${result.status}`;

    const leaseToken = await claimWebhookEvent(
      "mbway",
      webhookEventId,
      body?.Entity_ClientPhone?.tipo || body?.dados?.tipo || body?.metadata?.tipo || undefined
    );
    if (!leaseToken) {
      return NextResponse.json({ received: true, status: "duplicate" });
    }

    try {
      // A classificação financeira vem dos registos internos, não de metadata
      // controlada pelo payload externo.
      // M1 (Sprint 2): VALIDAÇÃO DE AMOUNT — o webhook só pode creditar o
      // valor registado na Transação pendente. Sem isto, um payload assinado
      // com amount adulterado inflacionaria saldos.
      const providerReference = typeof result.reference === "string" ? result.reference : undefined;
      const participationReferenceWhere = [
        { referenciaPagamento: result.transactionId },
        ...(providerReference ? [{ referenciaPagamento: providerReference }] : []),
      ];
      const transactionReferenceWhere = [
        { referencia: result.transactionId },
        ...(providerReference ? [{ referencia: providerReference }] : []),
      ];

      // Falhar fechado se uma referência externa estiver associada a mais
      // do que um registo interno. findFirst() isolado escolhia um alvo
      // arbitrário e podia deixar outra cobrança com a mesma referência.
      const [matchingCarregamentos, matchingParticipacoes] = await Promise.all([
        prisma.transacao.findMany({
          where: {
            tipo: "carregamento_saldo",
            metodoPagamento: "mbway",
            OR: transactionReferenceWhere,
          },
          select: { id: true },
          take: 2,
        }),
        prisma.participacao.findMany({
          where: {
            OR: participationReferenceWhere,
            metodoPagamento: "mbway",
          },
          select: { id: true },
          take: 2,
        }),
      ]);
      if (matchingCarregamentos.length > 1 || matchingParticipacoes.length > 1) {
        throw new Error("REFERENCIA_MBWAY_COM_MULTIPLOS_REGISTOS_INTERNOS");
      }
      if (matchingCarregamentos.length > 0 && matchingParticipacoes.length > 0) {
        throw new Error("REFERENCIA_MBWAY_AMBIGUA");
      }

      if (result.status !== "completed") {
        let failureAlreadyCompleted = false;
        const [carregamento, participacao] = await Promise.all([
          prisma.transacao.findFirst({
            where: { tipo: "carregamento_saldo", metodoPagamento: "mbway", OR: transactionReferenceWhere },
          }),
          prisma.participacao.findFirst({
            where: { OR: participationReferenceWhere, metodoPagamento: "mbway" },
            select: { id: true, userId: true, jogoId: true, metodoPagamento: true, estadoPagamento: true, valorPagoCents: true },
          }),
        ]);

        if (carregamento && participacao) {
          throw new Error("REFERENCIA_MBWAY_AMBIGUA");
        }
        if (participacao) {
          if (!participacao.userId) {
            throw new Error("PARTICIPACAO_MBWAY_SEM_UTILIZADOR");
          }
          if (participacao.estadoPagamento === "concluido") {
            // Uma falha tardia só pode ser ignorada como pagamento concluído
            // se a confirmação anterior tiver criado o movimento contabilístico.
            // Caso contrário, devolver sucesso esconderia uma participação sem
            // cobrança registada no ledger.
            const paymentLedger = await prisma.transacao.findFirst({
              where: {
                userId: participacao.userId,
                tipo: "pagamento_jogo",
                referencia: `MBWAY:${result.transactionId}`,
                metodoPagamento: "mbway",
                estado: "concluido",
              },
              select: { id: true, valorCents: true },
            });
            const ledgerCents = paymentLedger ? Math.abs(paymentLedger.valorCents) : NaN;
            const participationCents = participacao.valorPagoCents;
            if (
              !paymentLedger ||
              !Number.isSafeInteger(ledgerCents) ||
              !Number.isSafeInteger(participationCents) ||
              ledgerCents !== participationCents
            ) {
              throw new Error("PARTICIPACAO_MBWAY_CONCLUIDA_SEM_MOVIMENTO_LEDGER_VALIDO");
            }
            failureAlreadyCompleted = true;
          } else if (!participacao.userId || participacao.metodoPagamento !== "mbway") {
            throw new Error("RESERVA_MBWAY_NAO_CORRESPONDE_AO_METODO");
          }
          if (!failureAlreadyCompleted) {
            // A reserva não pode ser cancelada sem um utilizador associado.
            // A verificação explícita também mantém o contrato non-null do
            // cancelPaymentReservation visível para o TypeScript.
            if (!participacao.userId) {
              throw new Error("PARTICIPACAO_MBWAY_SEM_UTILIZADOR");
            }
            await prisma.participacao.updateMany({
              where: {
                id: participacao.id,
                estadoPagamento: { in: ["pendente", "processando"] },
              },
              data: { referenciaPagamento: result.transactionId },
            });
            await cancelPaymentReservation({
              participationId: participacao.id,
              userId: participacao.userId,
              jogoId: participacao.jogoId,
              metodoPagamento: "mbway",
              reason: `mbway_${result.status}`,
            });
          }
        } else if (carregamento) {
          const dados = (carregamento.dadosAdicionais || {}) as Record<string, unknown>;
          const failed = await prisma.transacao.updateMany({
            where: {
              id: carregamento.id,
              estado: { in: ["pendente", "processando", "pendente_confirmacao"] },
            },
            data: {
              estado: "falhou",
              referencia: result.transactionId,
              dadosAdicionais: {
                ...dados,
                providerReference,
                estado: "falhou",
                failedAt: new Date().toISOString(),
                providerStatus: result.status,
              },
            },
          });
          if (failed.count === 0) {
            const current = await prisma.transacao.findUnique({
              where: { id: carregamento.id },
              select: { estado: true },
            });
            // Um callback de falha atrasado nunca pode reverter um crédito
            // confirmado nem rebaixar a chave idempotente para falhada.
            if (current?.estado === "concluido") {
              failureAlreadyCompleted = true;
            } else if (current?.estado !== "falhou") {
              throw new Error("ESTADO_CARREGAMENTO_MBWAY_ALTERADO_CONCORRENTEMENTE");
            }
          }
          if (!failureAlreadyCompleted && dados.idempotencyScope && dados.idempotencyKey) {
            await prisma.posOperation.updateMany({
              where: {
                scope: String(dados.idempotencyScope),
                key: String(dados.idempotencyKey),
              },
              data: {
                statusCode: 400,
                response: {
                  status: "failed",
                  error: "O fornecedor MB WAY rejeitou ou cancelou o carregamento.",
                  reference: result.transactionId,
                  providerStatus: result.status,
                },
              },
            });
          }
        } else {
          throw new Error("PAGAMENTO_MBWAY_SEM_REGISTO_INTERNO");
        }

        // O callback falhado foi processado correctamente; o estado do
        // pagamento fica falhado, mas o evento webhook fica concluído.
        const failureCallbackCompleted = await completeWebhookEvent(
          "mbway",
          webhookEventId,
          leaseToken,
          "completed",
          { paymentStatus: result.status },
        );
        if (!failureCallbackCompleted) {
          throw new Error("WEBHOOK_EVENT_LEASE_LOST");
        }
        return NextResponse.json({
          received: true,
          status: failureAlreadyCompleted ? "completed" : result.status,
          ...(failureAlreadyCompleted ? { ignoredLateFailure: true } : {}),
        });
      }

      const amountIsValid = await verifyWebhookAmount(
        result.transactionId,
        providerReference,
        typeof body?.amount === "number" ? body.amount : undefined
      );
      if (!amountIsValid) {
        await completeWebhookEvent("mbway", webhookEventId, leaseToken, "failed", {
          error: "amount_mismatch",
        });
        return NextResponse.json({ error: "Amount mismatch" }, { status: 400 });
      }

      const [carregamento, participacao] = await Promise.all([
        prisma.transacao.findFirst({
          where: { tipo: "carregamento_saldo", metodoPagamento: "mbway", OR: transactionReferenceWhere },
          select: { id: true },
        }),
        prisma.participacao.findFirst({
          where: { OR: participationReferenceWhere, metodoPagamento: "mbway" },
          select: { id: true },
        }),
      ]);

      if (carregamento && participacao) {
        throw new Error("REFERENCIA_MBWAY_AMBIGUA");
      }
      if (carregamento) {
        await processCarregamento(result.transactionId, providerReference);
      } else if (participacao) {
        await processParticipacao(result.transactionId, providerReference);
      } else {
        throw new Error("PAGAMENTO_MBWAY_SEM_REGISTO_INTERNO");
      }

      const completed = await completeWebhookEvent("mbway", webhookEventId, leaseToken, "completed");
        if (!completed) throw new Error("WEBHOOK_EVENT_LEASE_LOST");
      return NextResponse.json({ received: true });
    } catch (error) {
      await completeWebhookEvent("mbway", webhookEventId, leaseToken, "failed", {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      throw error;
    }
  } catch (error) {
    console.error("MBWay webhook error:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

async function processCarregamento(transactionId: string, providerReference?: string) {
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // A validação do montante também usa esta referência dedicada. Não
    // procurar transactionId em JSON livre: isso cria uma segunda via de
    // associação e pode ligar um callback a um carregamento não relacionado.
    const c = await tx.transacao.findFirst({
      where: {
        tipo: "carregamento_saldo",
        metodoPagamento: "mbway",
        OR: [
          { referencia: transactionId },
          ...(providerReference ? [{ referencia: providerReference }] : []),
        ],
      },
    });

    if (!c) throw new Error("CARREGAMENTO_MBWAY_NAO_ENCONTRADO");
    if (!c.userId) throw new Error("CARREGAMENTO_MBWAY_SEM_UTILIZADOR");
    const valorCarregamentoCents = c.valorCents;
    if (!Number.isSafeInteger(valorCarregamentoCents) || valorCarregamentoCents <= 0) {
      throw new Error("VALOR_CARREGAMENTO_MBWAY_INVALIDO");
    }
    const carregamentoUserId = c.userId as string;
    const dadosOld = c.dadosAdicionais as Record<string, unknown> | undefined;
    if (c.estado === "concluido" || dadosOld?.estado === "concluido") return;

    // Um callback de sucesso não pode ressuscitar uma cobrança já falhada
    // ou cancelada. Só estados ainda recuperáveis podem entrar no CAS.
    if (c.estado !== "pendente" && c.estado !== "pendente_confirmacao") {
      // "processando" não é reclamável: permitir que duas execuções façam
      // CAS sobre esse mesmo estado deixa ambas avançarem e creditar em dobro.
      // Operações interrompidas dentro desta transacção revertem o claim.
      throw new Error("CARREGAMENTO_MBWAY_EM_ESTADO_NAO_RECLAMAVEL");
    }

    // Claim condicional: apenas um callback pode transitar de um estado
    // pendente para processando. A segunda execução perde o CAS.
    const claimed = await tx.transacao.updateMany({
      where: { id: c.id, estado: { in: ["pendente", "pendente_confirmacao"] } },
      data: { estado: "processando" },
    });
    if (claimed.count !== 1) {
      const current = await tx.transacao.findUnique({ where: { id: c.id } });
      const currentData = (current?.dadosAdicionais || {}) as Record<string, unknown>;
      if (current?.estado === "concluido" || currentData.estado === "concluido") return;
      throw new Error("CARREGAMENTO_MBWAY_JA_RECLAMADO");
    }

    await tx.transacao.update({
      where: { id: c.id },
      data: {
        estado: "concluido",
        referencia: transactionId,
        dadosAdicionais: {
          ...dadosOld,
          providerReference,
          estado: "concluido",
          confirmedAt: new Date().toISOString(),
        },
      },
    });

    await tx.user.update({
      where: { id: carregamentoUserId },
      data: { saldoCents: { increment: valorCarregamentoCents } },
    });

    const idempotencyScope = typeof dadosOld?.idempotencyScope === "string" ? dadosOld.idempotencyScope : null;
    const idempotencyKey = typeof dadosOld?.idempotencyKey === "string" ? dadosOld.idempotencyKey : null;
    if (idempotencyScope && idempotencyKey) {
      await tx.posOperation.updateMany({
        where: { scope: idempotencyScope, key: idempotencyKey },
        data: {
          statusCode: 200,
          response: {
            status: "completed",
            transactionId,
            reference: transactionId,
            message: "Carregamento MB WAY confirmado.",
          },
        },
      });
    }
  });
}

async function processParticipacao(transactionId: string, providerReference?: string) {
  // A referência externa só pode identificar uma participação através do
  // campo dedicado. Procurar o transactionId em JSON livre permite colisões
  // e associações acidentais a dados controlados pelo cliente.
  const participacao = await prisma.participacao.findFirst({
    where: {
      metodoPagamento: "mbway",
      OR: [
        { referenciaPagamento: transactionId },
        ...(providerReference ? [{ referenciaPagamento: providerReference }] : []),
      ],
    },
  });

  if (!participacao) throw new Error("PARTICIPACAO_MBWAY_NAO_ENCONTRADA");
  if (!participacao.userId) throw new Error("PARTICIPACAO_MBWAY_SEM_UTILIZADOR");
  const participationUserId = participacao.userId;

  if (participacao.estadoPagamento === "concluido") {
    const paymentLedger = await prisma.transacao.findFirst({
      where: {
        userId: participationUserId,
        tipo: "pagamento_jogo",
        referencia: `MBWAY:${transactionId}`,
        metodoPagamento: "mbway",
        estado: "concluido",
      },
      select: { id: true, valorCents: true },
    });
    const ledgerCents = paymentLedger ? Math.abs(paymentLedger.valorCents) : NaN;
    const participationCents = participacao.valorPagoCents;
    if (
      !paymentLedger ||
      !Number.isSafeInteger(ledgerCents) ||
      !Number.isSafeInteger(participationCents) ||
      ledgerCents !== participationCents
    ) {
      throw new Error("PARTICIPACAO_MBWAY_CONCLUIDA_SEM_MOVIMENTO_LEDGER_VALIDO");
    }
    return; // repetição confirmada apenas se o ledger também existir
  }
  if (!["pendente", "processando"].includes(participacao.estadoPagamento)) {
    throw new Error("RESERVA_MBWAY_JA_LIBERTADA_OU_INVALIDA");
  }

  // Atomicidade: marca pagamento + credita cashback numa única transação
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const updated = await tx.participacao.updateMany({
      where: { id: participacao.id, estadoPagamento: { in: ["pendente", "processando"] } },
      data: {
        estadoPagamento: "concluido",
        dataPagamento: new Date(),
        dataPagamentoOrigem: 'mbway_webhook',
        referenciaPagamento: transactionId,
      },
    });

    if (updated.count === 0) {
      const current = await tx.participacao.findUnique({
        where: { id: participacao.id },
        select: { estadoPagamento: true },
      });
      if (current?.estadoPagamento === "concluido") {
        // Outra execução pode ter confirmado a participação entre a leitura
        // inicial e este CAS. Só aceitar a corrida se o ledger estiver
        // presente; caso contrário, não ocultar uma confirmação incompleta.
        const paymentLedger = await tx.transacao.findFirst({
          where: {
            userId: participationUserId,
            tipo: "pagamento_jogo",
            referencia: `MBWAY:${transactionId}`,
            metodoPagamento: "mbway",
            estado: "concluido",
          },
          select: { id: true, valorCents: true },
        });
        const ledgerCents = paymentLedger ? Math.abs(paymentLedger.valorCents) : NaN;
        const participationCents = participacao.valorPagoCents;
        if (
          !paymentLedger ||
          !Number.isSafeInteger(ledgerCents) ||
          !Number.isSafeInteger(participationCents) ||
          ledgerCents !== participationCents
        ) {
          throw new Error("PARTICIPACAO_MBWAY_CONCLUIDA_SEM_MOVIMENTO_LEDGER_VALIDO");
        }
        return;
      }
      throw new Error("RESERVA_MBWAY_JA_LIBERTADA_OU_INVALIDA");
    }

    // Criar movimento de pagamento no ledger
    const paymentReference = `MBWAY:${transactionId}`;
    const existingPayment = await tx.transacao.findFirst({
      where: { tipo: "pagamento_jogo", referencia: paymentReference },
      select: { id: true },
    });
    if (existingPayment) {
      throw new Error("MOVIMENTO_PAGAMENTO_MBWAY_EXISTE_COM_RESERVA_PENDENTE");
    }

    await tx.transacao.create({
      data: {
        userId: participationUserId,
        valorCents: -participacao.valorPagoCents,
        tipo: "pagamento_jogo",
        descricao: `Pagamento MB WAY: participação ${participacao.id}`,
        referencia: paymentReference,
        metodoPagamento: "mbway",
        estado: "concluido",
      },
    });

    const jogo = await tx.jogo.findUnique({ where: { id: participacao.jogoId } });
    if (jogo) {
      await tx.jogo.update({
        where: { id: jogo.id },
        data: { totalAngariado: { increment: fromCents(participacao.valorPagoCents) } },
      });
      if (jogo.eventoId) {
        await tx.evento.update({
          where: { id: jogo.eventoId },
          data: { totalAngariado: { increment: fromCents(participacao.valorPagoCents) } },
        });
      }
    }

    if (participacao.userId && !participacao.vendedorId) {
      const cashbackCents = mulCents(participacao.valorPagoCents, 0.05);
      if (cashbackCents > 0) {
        const existingCashback = await tx.transacao.findFirst({
          where: {
            userId: participationUserId,
            tipo: "cashback",
            referencia: transactionId,
          },
          select: { id: true },
        });
        if (!existingCashback) {
          await tx.user.update({
            where: { id: participacao.userId },
            data: { saldoCents: { increment: cashbackCents } },
          });

          await tx.transacao.create({
            data: {
              userId: participationUserId,
              valorCents: cashbackCents,
              tipo: "cashback",
              descricao: `Cashback de compra: ${participacao.id}`,
              referencia: transactionId,
            },
          });
        }
      }
    }
  });
}


/**
 * Confirma o montante comunicado pelo MBWay contra o valor originalmente
 * registado na participação ou no carregamento pendente. Sem correspondência
 * exacta ao cêntimo, o webhook não pode creditar saldo nem concluir compras.
 */
async function verifyWebhookAmount(
  transactionId: string,
  providerReference: string | undefined,
  receivedAmount: number | undefined
): Promise<boolean> {
  if (typeof receivedAmount !== "number" || !Number.isFinite(receivedAmount)) {
    return false;
  }

  const [participacao, carregamento] = await Promise.all([
    prisma.participacao.findFirst({
      where: {
        metodoPagamento: "mbway",
        OR: [
          { referenciaPagamento: transactionId },
          ...(providerReference ? [{ referenciaPagamento: providerReference }] : []),
        ],
      },
      select: { valorPagoCents: true },
    }),
    prisma.transacao.findFirst({
      where: {
        tipo: "carregamento_saldo",
        metodoPagamento: "mbway",
        OR: [
          { referencia: transactionId },
          ...(providerReference ? [{ referencia: providerReference }] : []),
        ],
      },
      select: { valorCents: true },
    }),
  ]);

  const expectedAmountCents = participacao?.valorPagoCents ?? carregamento?.valorCents;
  if (typeof expectedAmountCents !== 'number' || !Number.isSafeInteger(expectedAmountCents) || expectedAmountCents < 0) {
    return false;
  }
  const expectedAmount = fromCents(expectedAmountCents);
  return hasExactCents(expectedAmount) && amountMatches(expectedAmount, receivedAmount);
}
