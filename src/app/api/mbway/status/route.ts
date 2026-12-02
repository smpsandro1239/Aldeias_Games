import { NextRequest, NextResponse } from 'next/server';
import { checkPaymentStatus } from '@/lib/mbway';
import { getFullUserFromRequest } from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const url = new URL(request.url);
    const transactionId = url.searchParams.get('transactionId');

    if (!transactionId) {
      return NextResponse.json({ error: 'Transaction ID é obrigatório' }, { status: 400 });
    }

    // A referência do fornecedor não é uma credencial. Só o proprietário
    // de um registo interno pode consultar o estado junto do MB WAY.
    const [participacao, carregamento] = await Promise.all([
      prisma.participacao.findFirst({
        where: { referenciaPagamento: transactionId, metodoPagamento: 'mbway' },
        select: { userId: true },
      }),
      prisma.transacao.findFirst({
        where: { referencia: transactionId, tipo: 'carregamento_saldo', metodoPagamento: 'mbway' },
        select: { userId: true },
      }),
    ]);

    // Uma referência externa tem de identificar exactamente uma operação.
    if (participacao && carregamento) {
      return NextResponse.json({ error: 'Transação não encontrada' }, { status: 404 });
    }

    const ownerId = participacao?.userId ?? carregamento?.userId;
    if (!ownerId || ownerId !== user.id) {
      return NextResponse.json({ error: 'Transação não encontrada' }, { status: 404 });
    }

    const status = await checkPaymentStatus(transactionId);

    if (!status) {
      return NextResponse.json({ error: 'Transação não encontrada' }, { status: 404 });
    }

    // Consulta read-only: apenas o webhook assinado confirma a operação.
    return NextResponse.json({
      success: true,
      transactionId: status.transactionId,
      status: status.status,
      amount: status.amount,
    });
  } catch (error) {
    console.error('Erro ao verificar estado MBWay:', error);
    return NextResponse.json(
      { error: 'Erro interno do servidor' },
      { status: 500 }
    );
  }
}
