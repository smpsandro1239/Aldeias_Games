import { NextRequest, NextResponse } from 'next/server';
import { getFullUserFromRequest } from '@/lib/auth';
import { stripePaymentSchema } from '@/lib/validations';
import { createCheckoutSession } from '@/lib/stripe';
import { prisma } from '@/lib/db';
import { cancelStripeReservation } from '@/lib/stripe-reservations';

// POST - Criar checkout apenas a partir de uma operação interna já reservada.
export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const body = await request.json();
    const validation = stripePaymentSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.errors },
        { status: 400 }
      );
    }

    const { valor, descricao, metadata } = validation.data;
    const isParticipation = Boolean(metadata?.jogoId);
    const isWalletTopup = !isParticipation && metadata?.tipo === 'carregamento_saldo';
    if (!isParticipation && !isWalletTopup) {
      return NextResponse.json({ error: 'O tipo de pagamento não pôde ser determinado' }, { status: 400 });
    }

    let amount: number;
    let checkoutMetadata: Record<string, string>;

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

      const expectedCents = participacoes.reduce((sum, p) => {
        const cents = Math.round(p.valorPago * 100);
        if (!Number.isSafeInteger(cents) || cents <= 0) {
          throw new Error('VALOR_PARTICIPACAO_INTERNO_INVALIDO');
        }
        return sum + cents;
      }, 0);

      if (!Number.isSafeInteger(expectedCents) || expectedCents <= 0 ||
          Math.round(valor * 100) !== expectedCents) {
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
      const topupCents = Math.round(valor * 100);
      if (!Number.isSafeInteger(topupCents) || topupCents < 50 || topupCents > 500000) {
        return NextResponse.json({ error: 'O carregamento deve estar entre 0,50 € e 5.000 €' }, { status: 400 });
      }
      amount = topupCents / 100;
      checkoutMetadata = {
        userId: user.id,
        tipo: 'carregamento_saldo',
        expectedAmountCents: String(topupCents),
      };
    }

    let session;
    try {
      session = await createCheckoutSession({
        valor: amount,
        descricao: descricao || (isParticipation ? 'Participação Aldeias Games' : 'Carregamento de saldo'),
        metadata: checkoutMetadata,
        idempotencyKey: isParticipation
          ? `aldeias-games-checkout-${checkoutMetadata.paymentOperationId}`
          : undefined,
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
