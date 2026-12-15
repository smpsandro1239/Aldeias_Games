import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { addCents, fromCents, mulCents } from '@/lib/money';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const denied = await requirePermission(user.id, 'EXECUTE_VENDA');
    if (denied) return denied;

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const amanha = new Date(hoje);
    amanha.setDate(amanha.getDate() + 1);

    // Fetch Comissao config
    const comissaoConfig = await prisma.comissao.findFirst({
        where: { vendedorId: user.id }
    });
    const percentual = comissaoConfig?.percentual ?? 5; // Default 5%; zero is an explicit opt-out

    // Fetch Apostas (Poio da Vaca / Rifas Livro)
    const [apostasHoje, apostasTotais] = await Promise.all([
      prisma.aposta.findMany({
        where: { vendedorId: user.id, pago: true, createdAt: { gte: hoje, lt: amanha } },
        include: { jogo: { select: { nome: true, precoCents: true } } },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.aposta.findMany({
        where: { vendedorId: user.id, pago: true },
        include: { jogo: { select: { nome: true, precoCents: true } } }
      })
    ]);

    // Fetch Participacoes (Raspadinhas e Rifas Digitais POS)
    const [partHoje, partTotais] = await Promise.all([
        prisma.participacao.findMany({
            where: { vendedorId: user.id, estadoPagamento: 'concluido', createdAt: { gte: hoje, lt: amanha } },
            include: { jogo: { select: { nome: true } } },
            orderBy: { createdAt: 'desc' }
        }),
        prisma.participacao.findMany({
            where: { vendedorId: user.id, estadoPagamento: 'concluido' }
        })
    ]);

    // Toda a agregação permanece em cêntimos até à resposta HTTP.
    const valorApostaCents = (a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { nome: true; precoCents: true } } } }>): number => {
      let numeros: unknown;
      try {
        numeros = JSON.parse(a.numeros || "[]");
      } catch {
        throw new Error(`Aposta ${a.id} contém JSON de números inválido; totalização financeira abortada.`);
      }
      if (!Array.isArray(numeros)) {
        throw new Error(`Aposta ${a.id} não contém uma lista de números válida; totalização financeira abortada.`);
      }
      return mulCents((a.jogo.precoCents || 0), numeros.length);
    };
    const valorAposta = (a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { nome: true; precoCents: true } } } }>) =>
      fromCents(valorApostaCents(a));

    const valorHojeApostasCents = apostasHoje.reduce(
      (acc: number, a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { nome: true; precoCents: true } } } }>) =>
        addCents(acc, valorApostaCents(a)),
      0,
    );
    const valorTotalApostasCents = apostasTotais.reduce(
      (acc: number, a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { nome: true; precoCents: true } } } }>) =>
        addCents(acc, valorApostaCents(a)),
      0,
    );
    const valorHojePartCents = partHoje.reduce(
      (acc: number, p: Prisma.ParticipacaoGetPayload<{ include: { jogo: { select: { nome: true } } } }>) =>
        addCents(acc, (p.valorPagoCents || 0)),
      0,
    );
    const valorTotalPartCents = partTotais.reduce(
      (acc: number, p) => addCents(acc, (p.valorPagoCents || 0)),
      0,
    );

    const valorHojeCents = addCents(valorHojeApostasCents, valorHojePartCents);
    const valorTotalCents = addCents(valorTotalApostasCents, valorTotalPartCents);
    const valorHoje = fromCents(valorHojeCents);
    const valorTotal = fromCents(valorTotalCents);

    const vendasHoje = apostasHoje.length + partHoje.length;
    const vendasTotal = apostasTotais.length + partTotais.length;

    const movimentosComissao = await prisma.transacao.findMany({
      where: { userId: user.id, tipo: 'comissao', valorCents: { gt: 0 } },
      select: { valorCents: true, estado: true },
    });
    const somaComissao = (estado: string) => movimentosComissao
      .filter((movimento) => movimento.estado === estado)
      .reduce((total, movimento) => addCents(total, movimento.valorCents), 0);
    const comissaoPendenteCents = somaComissao('pendente');
    const comissaoDisponivelCents = somaComissao('disponivel');
    const levantamentoPendenteCents = somaComissao('levantamento_pendente');
    const comissaoLevantadaCents = somaComissao('levantada');
    const comissaoAnuladaCents = somaComissao('anulada');
    const comissaoTotalCents = addCents(addCents(comissaoPendenteCents, comissaoDisponivelCents), addCents(levantamentoPendenteCents, comissaoLevantadaCents));
    const comissaoTotal = fromCents(comissaoTotalCents);

    // The seller holds cash but some sales might be digital/Stripe/MBWay.
    // Let's filter cash sales only to calculate what they need to hand over explicitly.
    const dinheiroEmMaoApostasCents = apostasTotais.reduce(
      (acc: number, a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { nome: true; precoCents: true } } } }>) =>
        addCents(acc, valorApostaCents(a)),
      0,
    ); // Apostas are always physical cash in POS
    const dinheiroEmMaoPartCents = partTotais
      .filter((p) => p.metodoPagamento === 'dinheiro')
      .reduce((acc, p) => addCents(acc, (p.valorPagoCents || 0)), 0);

    const totalDinheiroLivreCents = addCents(dinheiroEmMaoApostasCents, dinheiroEmMaoPartCents);
    const levantamentosComissaoNumerario = await prisma.transacao.findMany({
      where: { userId: user.id, tipo: 'comissao', estado: 'levantada', valorCents: { lt: 0 }, metodoPagamento: 'dinheiro' },
      select: { valorCents: true },
    });
    const comissaoLevantadaEmNumerarioCents = levantamentosComissaoNumerario.reduce((sum, movimento) => addCents(sum, Math.abs(movimento.valorCents)), 0);
    // Só a comissão efectivamente paga em numerário pode ser abatida ao dinheiro a entregar.
    const aEntregar = fromCents(Math.max(0, totalDinheiroLivreCents - comissaoLevantadaEmNumerarioCents));

    // Build History (Ultimas Vendas Hoje)
    const historicoApostas = apostasHoje.map((a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { nome: true; precoCents: true } } } }>) => ({
        id: a.id,
        valor: valorAposta(a),
        metodoPagamento: 'dinheiro', // POS mostly uses cash initially
        createdAt: a.createdAt.toISOString(),
        jogo: { nome: a.jogo.nome },
        tipo: 'aposta' as const,
    }));

    const historicoPart = partHoje.map((p: Prisma.ParticipacaoGetPayload<{ include: { jogo: { select: { nome: true } } } }>) => ({
        id: p.id,
        valor: p.valorPagoCents,
        metodoPagamento: p.metodoPagamento,
        createdAt: p.createdAt.toISOString(),
        jogo: { nome: p.jogo.nome },
        tipo: 'participacao' as const,
    }));

    const ultimasVendas = [...historicoApostas, ...historicoPart]
        .sort((a: { createdAt: string }, b: { createdAt: string }) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 10); // top 10 do dia

    const data = {
      vendasHoje,
      valorHoje,
      vendasTotal,
      valorTotal,
      comissaoTotal,
      comissaoPendente: fromCents(comissaoPendenteCents),
      comissaoDisponivel: fromCents(comissaoDisponivelCents),
      levantamentoPendente: fromCents(levantamentoPendenteCents),
      comissaoLevantada: fromCents(comissaoLevantadaCents),
      comissaoAnulada: fromCents(comissaoAnuladaCents),
      aEntregar,
      ultimasVendas,
    };

    return NextResponse.json({ success: true, data });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro no dashboard vendedor:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
