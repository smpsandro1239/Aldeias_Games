import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const jogo = await prisma.jogo.findUnique({
      where: { id },
      include: {
        evento: {
          select: { id: true, nome: true, slug: true, estado: true, dataInicio: true, dataFim: true, aldeia: { select: { id: true, nome: true } } },
        },
        premios: { select: { id: true, nome: true, descricao: true, valorDinheiroAlternativeCents: true, ordem: true } },
        _count: {
          select: {
            participacoes: { where: { estadoPagamento: 'concluido' } },
          },
        },
      },
    });

    if (!jogo) {
      return NextResponse.json({ error: 'Jogo não encontrado' }, { status: 404 });
    }

    const winnerWhere = {
      jogoId: id,
      estadoPagamento: 'concluido' as const,
      ...(jogo.tipo === 'raspadinha' ? { revelado: true } : {}),
    };
    const [totalAngariado, ganhadores, premiosEntregues, pendentes] = await Promise.all([
      prisma.participacao.aggregate({
        where: { jogoId: id, estadoPagamento: 'concluido' },
        _sum: { valorPagoCents: true },
      }),
      prisma.participacao.count({
        where: { ...winnerWhere, ganhador: true },
      }),
      prisma.participacao.count({
        where: { ...winnerWhere, ganhador: true, premioEntregue: true },
      }),
      prisma.participacao.count({
        where: { jogoId: id, estadoPagamento: 'pendente' },
      }),
    ]);

    let config = null;
    try {
      const parsed = jogo.configuracao ? JSON.parse(jogo.configuracao) : null;
      // O pool é estado operacional privado: nunca o devolver ao cliente.
      if (parsed) {
        const { pool, probabilidadeVitoria, odds, ...safe } = parsed;
        config = safe;
      }
    } catch {}

    const vendidos = jogo.stockInicial - jogo.stockAtual;

    // A rota de detalhe também é consumida por clientes públicos; nunca serializar a seed persistida.
    const { seedSorteio: _seedSorteio, ...jogoPublico } = jogo;

    return NextResponse.json({
      ...jogoPublico,
      configuracao: config,
      totalParticipacoes: jogo._count.participacoes,
      totalAngariado: totalAngariado._sum.valorCentsPagoCents || 0,
      stockAtual: jogo.stockAtual,
      stockInicial: jogo.stockInicial,
      vendidos,
      pendentes,
      ganhadores,
      premiosEntregues,
      premiosPendentes: ganhadores - premiosEntregues,
      poolRestante: [],
    });
  } catch (error) {
    console.error('Erro ao buscar detalhes do jogo:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
