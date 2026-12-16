import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { fromCents } from '@/lib/money';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request) as any;
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const userData = await prisma.user.findUnique({
      where: { id: user.id },
      select: {
        saldoCents: true,
        transacoes: {
          take: 20,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const premios = await prisma.participacao.findMany({
      where: {
        userId: user.id,
        ganhador: true,
        AND: [{
          OR: [
            { jogo: { isNot: { tipo: 'raspadinha' } } },
            { revelado: true },
          ],
        }],
      },
      select: {
        id: true,
        valorPagoCents: true,
        createdAt: true,
        jogo: {
          select: {
            nome: true,
            tipo: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const totalPremiosCents = premios.reduce(
      (total, premio) => total + premio.valorPagoCents,
      0,
    );

    return NextResponse.json({
      saldo: fromCents(userData?.saldoCents ?? 0),
      transacoes: (userData?.transacoes ?? []).map((transacao) => ({
        ...transacao,
        valor: fromCents(transacao.valorCents),
      })),
      historicoPremios: {
        total: fromCents(totalPremiosCents),
        quantidade: premios.length,
        premios: premios.map((premio) => ({
          ...premio,
          valorPago: fromCents(premio.valorPagoCents),
        })),
      },
    });
  } catch (error) {
    console.error('Erro na carteira:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
