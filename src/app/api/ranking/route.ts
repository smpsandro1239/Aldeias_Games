import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { fromCents, toCents } from '@/lib/money';
import { getFullUserFromRequest } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const aldeiaId = searchParams.get('aldeiaId');
    const tipo = searchParams.get('tipo') || 'all'; // all, vendas, jogos, premios
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const offset = (page - 1) * limit;

    let rankings: any[] = [];

    if (tipo === 'vendas' || tipo === 'all') {
      // Ranking de vendedores por vendas
      const vendedores = await prisma.user.findMany({
        where: {
          role: 'vendedor',
          ...(aldeiaId ? { aldeiaId } : {}),
        },
        select: {
          id: true,
          nome: true,
          aldeia: { select: { nome: true } },
        },
        take: 100,
      });

      const vendasData = await prisma.transacao.groupBy({
        by: ['userId'],
        where: {
          userId: { in: vendedores.map((v: any) => v.id) },
          tipo: { in: ['venda', 'pagamento'] as any },
        },
        _count: { id: true },
        _sum: { valorCents: true },
      });

      const rankingVendas = vendedores.map((v: any) => {
        const venda = vendasData.find((vd: { userId: string; _sum: { valor: number | null }; _count: { id: number } }) => vd.userId === v.id);
        return {
          tipo: 'vendas',
          userId: v.id,
          nome: v.nome,
          aldeia: v.aldeia?.nome,
          totalVendas: fromCents(toCents(venda?._sum?.valorCents || 0)),
          numTransacoes: venda?._count?.id || 0,
        };
      }).sort((a: { totalVendas: number }, b: { totalVendas: number }) => b.totalVendas - a.totalVendas);

      rankings = [...rankings, ...rankingVendas];
    }

    if (tipo === 'jogos' || tipo === 'all') {
      // Ranking de jogadores por participação
      const jogadores = await prisma.user.findMany({
        where: {
          role: 'user',
          ...(aldeiaId ? { aldeiaId } : {}),
        },
        select: {
          id: true,
          nome: true,
          aldeia: { select: { nome: true } },
        },
        take: 100,
      });

      const participacoesData = await prisma.participacao.groupBy({
        by: ['userId'],
        where: {
          userId: { in: jogadores.map((j: any) => j.id) },
        },
        _count: { id: true },
        _sum: { valorPagoCents: true },
      });

      const rankingJogos = jogadores.map((j: any) => {
        const part = participacoesData.find((p: any) => p.userId === j.id);
        return {
          tipo: 'jogos',
          userId: j.id,
          nome: j.nome,
          aldeia: j.aldeia?.nome,
          totalJogos: part?._count?.id || 0,
          totalGasto: fromCents(toCents(part?._sum?.valorPagoCents || 0)),
        };
      }).sort((a: { totalJogos: number }, b: { totalJogos: number }) => b.totalJogos - a.totalJogos);

      rankings = [...rankings, ...rankingJogos];
    }

    if (tipo === 'premios' || tipo === 'all') {
      // Ranking de jogadores por prémios ganhos
      const jogadores = await prisma.user.findMany({
        where: {
          role: 'user',
          ...(aldeiaId ? { aldeiaId } : {}),
        },
        select: {
          id: true,
          nome: true,
          aldeia: { select: { nome: true } },
        },
        take: 100,
      });

      const premiosData = await prisma.participacao.groupBy({
        by: ['userId'],
        where: {
          userId: { in: jogadores.map((j: any) => j.id) },
          ganhador: true,
          AND: [{
            OR: [
              { jogo: { isNot: { tipo: 'raspadinha' } } },
              { revelado: true },
            ],
          }],
        },
        _count: { id: true },
        _sum: { valorPagoCents: true },
      });

      const rankingPremios = jogadores.map((j: any) => {
        const prem = premiosData.find((p: any) => p.userId === j.id);
        return {
          tipo: 'premios',
          userId: j.id,
          nome: j.nome,
          aldeia: j.aldeia?.nome,
          totalPremios: prem?._count?.id || 0,
          totalGanho: fromCents(toCents(prem?._sum?.valorPagoCents || 0)),
        };
      }).sort((a: { totalPremios: number }, b: { totalPremios: number }) => b.totalPremios - a.totalPremios);

      rankings = [...rankings, ...rankingPremios];
    }

    // Aplicar paginação
    const total = rankings.length;
    rankings = rankings.slice(offset, offset + limit);

    // Adicionar posição (ajustada para offset)
    rankings = rankings.map((r, i) => ({ ...r, posicao: offset + i + 1 }));

    return NextResponse.json({ data: rankings, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('Erro no ranking:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
