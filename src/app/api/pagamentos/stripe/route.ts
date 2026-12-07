import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { createCheckoutSession } from '@/lib/stripe';
import { hasExactCents, toCents } from '@/lib/money';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const body = await request.json();
    const { valor, tipo, metadata, operationId } = body as {
      valor?: number;
      tipo?: string;
      metadata?: { jogoId?: string };
      operationId?: string;
    };

    if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0 || !hasExactCents(valor)) {
      return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
    }

    let amount = valor;
    let checkoutMetadata: Record<string, string> = {
      userId: user.id,
      tipo: tipo || 'carregamento',
    };

    if (tipo === 'participacao' && operationId) {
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
      amount = fromCentsSafe(topupCents);
      checkoutMetadata = {
        userId: user.id,
        tipo: 'carregamento',
        expectedAmountCents: String(topupCents),
      };
    }

    const session = await createCheckoutSession({
      valor: amount,
      userId: user.id,
      metadata: checkoutMetadata,
      successUrl: process.env.STRIPE_SUCCESS_URL || `${process.env.NEXT_PUBLIC_APP_URL}/pagamento/sucesso`,
      cancelUrl: process.env.STRIPE_CANCEL_URL || `${process.env.NEXT_PUBLIC_APP_URL}/pagamento/cancelado`,
    });

    return NextResponse.json({ success: true, url: session.url, sessionId: session.id });
  } catch (error) {
    console.error('Erro Stripe checkout:', error);
    return NextResponse.json({ error: 'Erro ao criar sessão de pagamento' }, { status: 500 });
  }
}

function fromCentsSafe(cents: number): number {
  return cents / 100;
}
