import { NextRequest, NextResponse } from 'next/server';
import { getFullUserFromRequest } from '@/lib/auth';
import { stripePaymentSchema } from '@/lib/validations';
import { createCheckoutSession } from '@/lib/stripe';
import { prisma } from '@/lib/db';

// POST - Criar sessão de checkout Stripe
export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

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
      return NextResponse.json(
        { error: 'O tipo de pagamento não pôde ser determinado' },
        { status: 400 }
      );
    }

    let amount = valor;
    const checkoutMetadata: Record<string, string> = {
      userId: user.id,
      tipo: isParticipation ? 'participacao' : 'carregamento_saldo',
    };

    if (isParticipation) {
      const jogo = await prisma.jogo.findUnique({
        where: { id: metadata!.jogoId },
        select: {
          id: true,
          nome: true,
          tipo: true,
          preco: true,
          custoQuadrado: true,
          estado: true,
          eventoId: true,
        },
      });

      if (!jogo || jogo.estado !== 'aberto') {
        return NextResponse.json({ error: 'Jogo indisponível para pagamento' }, { status: 404 });
      }
      if (jogo.tipo === 'poio_da_vaca') {
        return NextResponse.json(
          { error: 'O pagamento Stripe para Poio da Vaca está temporariamente indisponível até a reserva das coordenadas ficar integrada no webhook.' },
          { status: 409 }
        );
      }

      let quantidade = 1;
      let numeros: number[] = [];
      if (metadata?.numeros) {
        try {
          const parsed: unknown = JSON.parse(metadata.numeros);
          if (!Array.isArray(parsed) || parsed.length === 0 ||
              parsed.some((n) => !Number.isInteger(n) || n <= 0) ||
              new Set(parsed).size !== parsed.length) {
            throw new Error('Selecção inválida');
          }
          numeros = parsed as number[];
          quantidade = numeros.length;
        } catch {
          return NextResponse.json({ error: 'Selecção de números inválida' }, { status: 400 });
        }
      }

      const precoUnitario = jogo.tipo === 'poio_da_vaca'
        ? (jogo.custoQuadrado || jogo.preco)
        : jogo.preco;
      const expectedCents = Math.round(precoUnitario * quantidade * 100);
      if (!Number.isSafeInteger(expectedCents) || expectedCents <= 0 ||
          Math.round(valor * 100) !== expectedCents) {
        return NextResponse.json(
          { error: 'O montante não corresponde ao preço oficial e à quantidade seleccionada', expectedAmount: expectedCents / 100 },
          { status: 400 }
        );
      }

      amount = expectedCents / 100;
      checkoutMetadata.jogoId = jogo.id;
      checkoutMetadata.eventoId = jogo.eventoId;
      checkoutMetadata.quantidade = String(quantidade);
      checkoutMetadata.expectedAmountCents = String(expectedCents);
      if (numeros.length > 0) checkoutMetadata.numeros = JSON.stringify(numeros);
    } else {
      const topupCents = Math.round(valor * 100);
      if (!Number.isSafeInteger(topupCents) || topupCents < 50 || topupCents > 500000) {
        return NextResponse.json({ error: 'O carregamento deve estar entre 0,50 € e 5.000 €' }, { status: 400 });
      }
      amount = topupCents / 100;
      checkoutMetadata.expectedAmountCents = String(topupCents);
    }

    const session = await createCheckoutSession({
      valor: amount,
      descricao: isParticipation ? (descricao || 'Participação') : descricao,
      metadata: checkoutMetadata,
      successUrl: `${process.env.NEXT_PUBLIC_BASE_URL}/pagamento/sucesso?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${process.env.NEXT_PUBLIC_BASE_URL}/pagamento/cancelado`,
    });

    return NextResponse.json({
      success: true,
      data: { sessionId: session.id, url: session.url },
    });
  } catch (error) {
    console.error('Erro no pagamento Stripe:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

// GET - Verificar estado do pagamento (read-only; só o webhook confirma operações)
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
