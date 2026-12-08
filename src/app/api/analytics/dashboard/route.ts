import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { fromCents, toCents } from '@/lib/money';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';

/**
 * GET /api/analytics/dashboard
 * Retorna métricas agregadas para o dashboard admin.
 * Params: ?periodo=7d|30d|90d&aldeiaId=xxx
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    if (user.role === 'aldeia_admin' && !user.aldeiaId) {
      return NextResponse.json({ error: 'Aldeia não associada à conta' }, { status: 403 });
    }

    const url = new URL(request.url);
    const periodo = url.searchParams.get('periodo') || '30d';
    const aldeiaId = url.searchParams.get('aldeiaId');

    const dias = periodo === '7d' ? 7 : periodo === '90d' ? 90 : 30;
    const desde = new Date();
    desde.setDate(desde.getDate() - dias);

    const aldeiaFilter =
      user.role === 'aldeia_admin' && user.aldeiaId
        ? { aldeiaId: user.aldeiaId }
        : aldeiaId
          ? { aldeiaId }
          : {};

    const [
      totalJogos,
      jogosAtivos,
      totalParticipacoes,
      receitaTotal,
      participacoesPorDia,
      jogosPorTipo,
      topJogos,
      estadoPagamentos,
    ] = await Promise.all([
      prisma.jogo.count({ where: { evento: aldeiaFilter } }),
      prisma.jogo.count({ where: { estado: 'aberto', evento: aldeiaFilter } }),
      prisma.participacao.count({
        where: {
          estadoPagamento: 'concluido',
          createdAt: { gte: desde },
          jogo: { evento: aldeiaFilter },
        },
      }),
      prisma.participacao.aggregate({
        where: {
          estadoPagamento: 'concluido',
          createdAt: { gte: desde },
          jogo: { evento: aldeiaFilter },
        },
        _sum: { valorPagoCents: true },
      }),
      prisma.participacao.findMany({
        where: {
          estadoPagamento: 'concluido',
          createdAt: { gte: desde },
          jogo: { evento: aldeiaFilter },
        },
        select: { createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.jogo.groupBy({
        by: ['tipo'],
        where: { evento: aldeiaFilter },
        _count: { id: true },
      }),
      prisma.jogo.findMany({
        where: { evento: aldeiaFilter },
        select: {
          id: true,
          nome: true,
          tipo: true,
          totalParticipacoes: true,
          totalAngariado: true,
          estado: true,
        },
        orderBy: { totalParticipacoes: 'desc' },
        take: 10,
      }),
      prisma.participacao.groupBy({
        by: ['estadoPagamento'],
        where: {
          createdAt: { gte: desde },
          jogo: { evento: aldeiaFilter },
        },
        _count: { id: true },
        _sum: { valorPagoCents: true },
      }),
    ]);

    return NextResponse.json({
      periodo,
      desde: desde.toISOString(),
      resumo: {
        totalJogos,
        jogosAtivos,
        totalParticipacoes,
        receitaTotal: fromCents(toCents(receitaTotal._sum.valorCentsPagoCents || 0)),
      },
      participacoesPorDia: Object.entries(
        participacoesPorDia.reduce((acc: Record<string, number>, p: { createdAt: Date }) => {
          const data = p.createdAt.toISOString().slice(0, 10);
          acc[data] = (acc[data] || 0) + 1;
          return acc;
        }, {}),
      ).map(([data, count]) => ({ data, count })),
      jogosPorTipo: (jogosPorTipo as any[]).map((j: { tipo: string | null; _count: { id: number } }) => ({
        tipo: j.tipo,
        count: j._count.id,
      })),
      topJogos: (topJogos as any[]).map((j: { id: string; nome: string; tipo: string; totalParticipacoes: number; totalAngariado: number; estado: string }) => ({
        id: j.id,
        nome: j.nome,
        tipo: j.tipo,
        participacoes: j.totalParticipacoes,
        angariado: fromCents(toCents(j.totalAngariado || 0)),
        estado: j.estado,
      })),
      pagamentos: (estadoPagamentos as any[]).map((p: { estadoPagamento: string | null; _count: { id: number }; _sum: { valorPago: number | null } }) => ({
        estado: p.estadoPagamento,
        count: p._count.id,
        total: fromCents(toCents(p._sum.valorCentsPagoCents || 0)),
      })),
    });
  } catch (error) {
    console.error('Erro ao buscar analytics:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
