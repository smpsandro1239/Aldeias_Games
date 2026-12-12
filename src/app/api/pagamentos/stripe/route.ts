import { NextRequest, NextResponse } from 'next/server';
import { createHash, randomUUID } from 'node:crypto';
import { getFullUserFromRequest } from '@/lib/auth';
import { stripePaymentSchema } from '@/lib/validations';
import { createCheckoutSession, getCheckoutSession } from '@/lib/stripe';
import { prisma } from '@/lib/db';
import { cancelStripeReservation } from '@/lib/stripe-reservations';
import { hasExactCents, toCents } from '@/lib/money';
import { resolveStripeAccountForAldeia } from '@/lib/hybrid-payment';

// POST - Criar checkout apenas a partir de uma operação interna já reservada.
export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const body = await request.json();
    const validation = stripePaymentSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.issues },
        { status: 400 }
      );
    }

    const { valor, descricao, metadata } = validation.data;
    if (!hasExactCents(valor)) {
      return NextResponse.json({ error: 'O valor deve ter no máximo duas casas decimais' }, { status: 400 });
    }
    const isParticipation = Boolean(metadata?.jogoId);
    const isWalletTopup = !isParticipation && metadata?.tipo === 'carregamento_saldo';
    if (!isParticipation && !isWalletTopup) {
      return NextResponse.json({ error: 'O tipo de pagamento não pôde ser determinado' }, { status: 400 });
    }

    let amount: number;
    let checkoutMetadata: Record<string, string>;
    let stripeAccount: string | undefined;
    let walletOperationIdentity: { scope: string; key: string } | null = null;

    if (isParticipation) {
      const operationId = metadata?.paymentOperationId;
      if (!operationId || !/^[0-9a-f-]{36}$/i.test(operationId)) {
        return NextResponse.json(
          { error: 'É necessária uma operação interna de participação antes de criar o checkout.' },
          { status: 400 }
        );
      }

      const participacoes = await prisma.participacao.findMany({
        where: {
          referenciaPagamento: operationId,
          userId: user.id,
          metodoPagamento: 'stripe',
          estadoPagamento: 'pendente',
          jogoId: metadata!.jogoId,
        },
        include: { jogo: { select: { id: true, nome: true, eventoId: true } } },
        orderBy: { createdAt: 'asc' },
      });

      if (participacoes.length === 0 || participacoes.length > 20) {
        return NextResponse.json(
          { error: 'Operação de pagamento não encontrada, expirada ou inválida.' },
          { status: 404 }
        );
      }

      const jogoId = participacoes[0].jogoId;
      if (participacoes.some((p) => p.jogoId !== jogoId || p.jogo.id !== jogoId)) {
        return NextResponse.json({ error: 'A operação contém participações de jogos diferentes.' }, { status: 409 });
      }

      const evento = await prisma.evento.findUnique({ where: { id: participacoes[0].jogo.eventoId }, select: { aldeiaId: true } });
      if (!evento?.aldeiaId) {
        return NextResponse.json({ error: 'A aldeia associada ao pagamento não foi encontrada.' }, { status: 400 });
      }
      const aldeiaPagamento = await prisma.aldeia.findUnique({ where: { id: evento.aldeiaId }, select: { tipoPagamento: true, stripeAccountId: true } });
      const accountResolution = resolveStripeAccountForAldeia(aldeiaPagamento);
      if (!accountResolution.ok) {
        return NextResponse.json({ error: accountResolution.error }, { status: accountResolution.status });
      }
      stripeAccount = accountResolution.stripeAccount;

      const expectedCents = participacoes.reduce((sum, p) => {
        const cents = p.valorPagoCents;
        if (!Number.isSafeInteger(cents) || cents <= 0) {
          throw new Error('VALOR_PARTICIPACAO_INTERNO_INVALIDO');
        }
        return sum + cents;
      }, 0);

      if (!Number.isSafeInteger(expectedCents) || expectedCents <= 0 ||
          toCents(valor) !== expectedCents) {
        return NextResponse.json(
          { error: 'O montante não corresponde às participações reservadas', expectedAmount: expectedCents / 100 },
          { status: 400 }
        );
      }

      amount = expectedCents / 100;
      checkoutMetadata = {
        userId: user.id,
        tipo: 'participacao',
        jogoId,
        paymentOperationId: operationId,
        quantidade: String(participacoes.length),
        expectedAmountCents: String(expectedCents),
      };
    } else {
      const topupCents = toCents(valor);
      if (!Number.isSafeInteger(topupCents) || topupCents < 50 || topupCents > 500000) {
        return NextResponse.json({ error: 'O carregamento deve estar entre 0,50 € e 5.000 €' }, { status: 400 });
      }
      const idempotencyKey = request.headers.get('idempotency-key')?.trim();
      if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        return NextResponse.json({ error: 'Cabeçalho Idempotency-Key obrigatório e válido para carregamentos Stripe' }, { status: 400 });
      }

      const scope = `wallet:${user.id}`;
      walletOperationIdentity = { scope, key: idempotencyKey };
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ userId: user.id, amountCents: topupCents, description: descricao || 'Carregamento de saldo' }))
        .digest('hex');
      let operation = await prisma.posOperation.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });

      if (operation && operation.requestHash !== requestHash) {
        return NextResponse.json({ error: 'A chave de idempotência já foi utilizada com dados diferentes.' }, { status: 409 });
      }

      let paymentOperationId: string;
      if (operation) {
        const stored = operation.response as { paymentOperationId?: unknown; sessionId?: unknown; url?: unknown } | null;
        if (typeof stored?.paymentOperationId !== 'string') {
          return NextResponse.json({ error: 'A operação de carregamento não tem referência interna válida.' }, { status: 409 });
        }
        paymentOperationId = stored.paymentOperationId;
        if (typeof stored.sessionId === 'string' && typeof stored.url === 'string') {
          const previousSession = await getCheckoutSession(stored.sessionId);
          if (previousSession.status !== 'expired') {
            return NextResponse.json({ success: true, data: { sessionId: stored.sessionId, url: stored.url } });
          }

          // Uma sessão expirada pode ser substituída sem reutilizar a chave
          // Stripe anterior. A reserva antiga fica fechada e a nova operação
          // recebe uma referência interna distinta, mantendo a mesma chave
          // lógica do cliente e impedindo cobranças duplicadas.
          const previousOperationId = paymentOperationId;
          const replacementOperationId = randomUUID();
          await prisma.$transaction(async (tx) => {
            const claimed = await tx.posOperation.updateMany({
              where: { scope, key: idempotencyKey, statusCode: 201 },
              data: {
                response: { paymentOperationId: replacementOperationId },
                statusCode: 202,
              },
            });

            if (claimed.count === 1) {
              await tx.transacao.updateMany({
                where: {
                  userId: user.id,
                  tipo: 'carregamento_saldo',
                  metodoPagamento: 'stripe',
                  referencia: previousOperationId,
                  estado: 'pendente',
                },
                data: {
                  estado: 'falhou',
                  dadosAdicionais: {
                    paymentOperationId: previousOperationId,
                    estado: 'falhou',
                    failureReason: 'stripe_checkout_expired',
                    failedAt: new Date().toISOString(),
                  },
                },
              });
              await tx.transacao.create({
                data: {
                  userId: user.id,
                  valorCents: topupCents,
                  tipo: 'carregamento_saldo',
                  descricao: descricao || 'Carregamento de saldo via Stripe',
                  referencia: replacementOperationId,
                  metodoPagamento: 'stripe',
                  estado: 'pendente',
                  dadosAdicionais: {
                    paymentOperationId: replacementOperationId,
                    expectedAmountCents: topupCents,
                    estado: 'pendente',
                    createdAt: new Date().toISOString(),
                  },
                },
              });
              paymentOperationId = replacementOperationId;
            } else {
              // Outra repetição já reclamou a substituição. Todas as chamadas
              // convergem para a mesma referência e a mesma chave Stripe.
              const latest = await tx.posOperation.findUnique({
                where: { scope_key: { scope, key: idempotencyKey } },
              });
              const latestResponse = latest?.response as { paymentOperationId?: unknown } | null;
              if (typeof latestResponse?.paymentOperationId !== 'string') {
                throw new Error('SUBSTITUICAO_CARREGAMENTO_STRIPE_EM_CONCORRENCIA');
              }
              paymentOperationId = latestResponse.paymentOperationId;
            }
          });
        }
      } else {
        paymentOperationId = randomUUID();
        try {
          await prisma.$transaction(async (tx) => {
            await tx.posOperation.create({
              data: {
                scope,
                key: idempotencyKey,
                requestHash,
                response: { paymentOperationId },
                statusCode: 202,
              },
            });
            await tx.transacao.create({
              data: {
                userId: user.id,
                valorCents: topupCents,
                tipo: 'carregamento_saldo',
                descricao: descricao || 'Carregamento de saldo via Stripe',
                referencia: paymentOperationId,
                metodoPagamento: 'stripe',
                estado: 'pendente',
                dadosAdicionais: {
                  paymentOperationId,
                  expectedAmountCents: topupCents,
                  estado: 'pendente',
                  createdAt: new Date().toISOString(),
                },
              },
            });
          });
        } catch (error) {
          if ((error as { code?: string })?.code !== 'P2002') throw error;
          operation = await prisma.posOperation.findUnique({
            where: { scope_key: { scope, key: idempotencyKey } },
          });
          const stored = operation?.response as { paymentOperationId?: unknown } | null;
          if (!operation || operation.requestHash !== requestHash || typeof stored?.paymentOperationId !== 'string') {
            return NextResponse.json({ error: 'Não foi possível reservar o carregamento com segurança.' }, { status: 409 });
          }
          paymentOperationId = stored.paymentOperationId;
        }
      }

      amount = topupCents / 100;
      checkoutMetadata = {
        userId: user.id,
        tipo: 'carregamento_saldo',
        paymentOperationId,
        expectedAmountCents: String(topupCents),
      };
    }

    let session;
    try {
      session = await createCheckoutSession({
        valorCents: toCents(amount),
        descricao: descricao || (isParticipation ? 'Participação Aldeias Games' : 'Carregamento de saldo'),
        metadata: checkoutMetadata,
        idempotencyKey: `aldeias-games-checkout-${checkoutMetadata.paymentOperationId}`,
        ...(stripeAccount ? { stripeAccount } : {}),
        successUrl: `${process.env.NEXT_PUBLIC_BASE_URL}/pagamento/sucesso?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${process.env.NEXT_PUBLIC_BASE_URL}/pagamento/cancelado`,
      });
    } catch (stripeError) {
      if (isParticipation && checkoutMetadata.paymentOperationId) {
        try {
          await cancelStripeReservation(
            checkoutMetadata.paymentOperationId,
            user.id,
            checkoutMetadata.jogoId,
            'stripe_checkout_creation_failed'
          );
        } catch (compensationError) {
          console.error('Falha ao libertar reserva após erro Stripe:', compensationError);
        }
      }
      throw stripeError;
    }

    if (isWalletTopup) {
      const paymentOperationId = checkoutMetadata.paymentOperationId;
      if (!walletOperationIdentity) throw new Error('OPERACAO_CARREGAMENTO_STRIPE_SEM_IDENTIDADE');
      await prisma.posOperation.update({
        where: { scope_key: walletOperationIdentity },
        data: {
          response: {
            paymentOperationId,
            sessionId: session.id,
            url: session.url,
          },
          statusCode: 201,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: { sessionId: session.id, url: session.url },
    });
  } catch (error) {
    console.error('Erro no pagamento Stripe:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

// GET - Consulta read-only; só o webhook assinado confirma operações.
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const url = new URL(request.url);
    const sessionId = url.searchParams.get('sessionId');
    if (!sessionId) return NextResponse.json({ error: 'Session ID é obrigatório' }, { status: 400 });

    const { getCheckoutSession } = await import('@/lib/stripe');
    const session = await getCheckoutSession(sessionId);
    if (session.metadata?.userId !== user.id) {
      return NextResponse.json({ error: 'Transação não encontrada' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        sessionId: session.id,
        status: session.payment_status,
        amount: session.amount_total ? session.amount_total / 100 : 0,
        currency: session.currency,
      },
    });
  } catch (error) {
    console.error('Erro ao verificar pagamento Stripe:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
