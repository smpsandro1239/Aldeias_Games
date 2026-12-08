import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { addCents, fromCents, toCents } from '@/lib/money';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    if (user.role === 'aldeia_admin' && !user.aldeiaId) {
      return NextResponse.json({ error: 'Aldeia não associada à conta' }, { status: 403 });
    }

    const url = new URL(request.url);
    const aldeiaId = url.searchParams.get('aldeiaId');
    const eventoId = url.searchParams.get('eventoId');

    const aldeiaFilter =
      user.role === 'aldeia_admin' && user.aldeiaId
        ? { aldeiaId: user.aldeiaId as string }
        : aldeiaId
          ? { aldeiaId }
          : {};

    const eventosWhere = { ...aldeiaFilter, ...(eventoId ? { id: eventoId } : {}) };
    const jogosWhere = eventoId ? { eventoId, evento: aldeiaFilter } : { evento: aldeiaFilter };
    const participacoesWhere = eventoId
      ? { jogo: { eventoId, evento: aldeiaFilter } }
      : { jogo: { evento: aldeiaFilter } };

    const [eventos, jogos, participacoes, vendas] = await Promise.all([
      prisma.evento.findMany({
        where: eventosWhere,
        select: { id: true, estado: true, createdAt: true },
      }),
      prisma.jogo.findMany({
        where: jogosWhere,
        select: { id: true, estado: true, tipo: true, createdAt: true },
      }),
      prisma.participacao.findMany({
        where: participacoesWhere,
        select: { valorPagoCents: true, createdAt: true, estadoPagamento: true, metodoPagamento: true },
      }),
      prisma.venda.findMany({
        where: {
          vendedor: user.role === 'aldeia_admin' ? { aldeiaId: user.aldeiaId as string } : aldeiaId ? { aldeiaId } : {},
        },
        select: { valorCents: true, comissaoCents: true, createdAt: true },
      }),
    ]);

    const eventosAtivos = eventos.filter((e: any) => e.estado === 'ativo').length;
    const jogosAtivos = jogos.filter((j: any) => j.estado === 'aberto').length;
    const totalAngariado = fromCents(
      participacoes
        .filter((p: any) => p.estadoPagamento === 'concluido')
        .reduce((acc: number, p: any) => addCents(acc, toCents(p.valorPagoCents)), 0),
    );

    const now = new Date();
    const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const evolucaoMensal: Record<string, { valor: number; participacoes: number }> = {};

    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' });
      evolucaoMensal[key] = { valor: 0, participacoes: 0 };
    }

    participacoes
      .filter((p: any) => p.estadoPagamento === 'concluido' && new Date(p.createdAt) >= firstDayOfMonth)
      .forEach((p: any) => {
        const key = new Date(p.createdAt).toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' });
        if (evolucaoMensal[key]) {
          evolucaoMensal[key].valorCents = fromCents(
            addCents(toCents(evolucaoMensal[key].valorCents), toCents(p.valorPagoCents)),
          );
          evolucaoMensal[key].participacoes += 1;
        }
      });

    const topVendedores = await prisma.user.findMany({
      where: {
        role: 'vendedor',
        ...(user.role === 'aldeia_admin' && user.aldeiaId ? { aldeiaId: user.aldeiaId as string } : aldeiaId ? { aldeiaId } : {}),
      },
      select: {
        id: true,
        nome: true,
        vendas: { select: { valorCents: true } },
      },
      take: 5,
    });

    const topVendedoresData = topVendedores.map((v: Prisma.UserGetPayload<{ select: { id: true; nome: true; vendas: { select: { valorCents: true } } } }>) => ({
      id: v.id,
      nome: v.nome,
      totalVendas: v.vendas.length,
      valorTotal: fromCents(v.vendas.reduce((acc: number, v: { valor: number }) => addCents(acc, toCents(v.valorCents)), 0)),
    })).sort((a: { valorTotal: number }, b: { valorTotal: number }) => b.valorTotal - a.valorTotal);

    const data = {
      totalEventos: eventos.length,
      eventosAtivos,
      totalJogos: jogos.length,
      jogosAtivos,
      totalParticipacoes: participacoes.filter((p: any) => p.estadoPagamento === 'concluido').length,
      totalAngariado,
      evolucaoMensal: Object.entries(evolucaoMensal)
        .map(([mes, v]) => ({ mes, ...v }))
        .reverse(),
      topVendedores: topVendedoresData,
      jogosPorTipo: jogos.reduce((acc: Record<string, number>, j: any) => {
        const tipoMap: Record<string, string> = {
          rifa: 'Rifas',
          euromilhoes: 'Euromilhões',
          poio_da_vaca: 'Poio da Vaca',
          raspadinha: 'Raspadinhas',
        };
        const tipo = tipoMap[j.tipo] || 'Outros';
        acc[tipo] = (acc[tipo] || 0) + 1;
        return acc;
      }, {}),
      vendasPorMetodo: participacoes
        .filter((p: any) => p.estadoPagamento === 'concluido')
        .reduce((acc: Record<string, number>, p: any) => {
          const metodo = p.metodoPagamento || 'dinheiro';
          acc[metodo] = fromCents(addCents(toCents(acc[metodo] || 0), toCents(p.valorPagoCents)));
          return acc;
        }, {}),
    };

    return NextResponse.json({ success: true, data });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro no dashboard stats:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
