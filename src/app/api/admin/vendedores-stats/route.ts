import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { fromCents } from '@/lib/money';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const url = new URL(request.url);
    const aldeiaId = url.searchParams.get('aldeiaId');

    const aldeiaFilter =
      user.role === 'aldeia_admin' && user.aldeiaId
        ? { aldeiaId: user.aldeiaId as string }
        : aldeiaId
          ? { aldeiaId }
          : {};

    // Fetch sellers
    const vendedores = await prisma.user.findMany({
      where: {
        role: 'vendedor',
        ...aldeiaFilter,
      },
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        aldeiaId: true,
      },
    });

    if (vendedores.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    // Fetch commission configs
    const comissoesConfig = await prisma.comissaoCents.findMany({
        where: { vendedorId: { in: vendedores.map((v) => v.id) } }
    });

    // Fetch their apostas (physical POS)
    const apostas = await prisma.aposta.findMany({
        where: { vendedorId: { in: vendedores.map((v) => v.id) }, pago: true },
        include: { jogo: { select: { precoCents: true } } }
    });

    // Fetch their participacoes (digital POS)
    const participacoes = await prisma.participacao.findMany({
        where: { vendedorId: { in: vendedores.map((v) => v.id) }, estadoPagamento: 'concluido' }
    });
    
    // A comissão exibida é a que foi efectivamente reconhecida no ledger,
    // não uma estimativa recalculada sobre o volume bruto de vendas.
    const commissionRows = await prisma.transacao.findMany({
      where: { userId: { in: vendedores.map((v) => v.id) }, tipo: 'comissao', valorCents: { gt: 0 } },
      select: { userId: true, valorCents: true, estado: true },
    });

    // Aggregate data
    const statsResult = vendedores.map((v) => {
        const config = comissoesConfig.find((c: any) => c.vendedorId === v.id);
        const percentual = config?.percentual ?? 5; // Default 5%; zero is an explicit opt-out
        
        const sellerApostas = apostas.filter((a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { precoCents: true } } } }>) => a.vendedorId === v.id);
        // Volumes em cêntimos (schema 1bc-4)
        const volumeApostasCents = sellerApostas.reduce((acc: number, a: Prisma.ApostaGetPayload<{ include: { jogo: { select: { precoCents: true } } } }>) => {
            let numCount = 1;
            try { numCount = JSON.parse(a.numeros || "[]").length; } catch(e){}
            return acc + (numCount * (a.jogo.precoCents || 0));
        }, 0);

        const sellerParticipacoes = participacoes.filter((p: any) => p.vendedorId === v.id);
        const volumeParticipacoesCents = sellerParticipacoes.reduce((acc: number, p: any) => acc + (p.valorPagoCents || 0), 0);

        const volumeTotalCents = volumeApostasCents + volumeParticipacoesCents;
        const volumeTotal = fromCents(volumeTotalCents);
        const totalVendas = sellerApostas.length + sellerParticipacoes.length;
        
        const sellerCommissions = commissionRows.filter((row) => row.userId === v.id);
        const sumState = (state: string) => sellerCommissions
          .filter((row) => row.estado === state)
          .reduce((sum, row) => sum + row.valorCents, 0);
        const pendenteCents = sumState('pendente');
        const disponivelCents = sumState('disponivel');
        const levantamentoPendenteCents = sumState('levantamento_pendente');
        const levantadaCents = sumState('levantada');
        const anuladaCents = sumState('anulada');
        const historicoSemEstadoCents = sellerCommissions
          .filter((row) => row.estado === 'concluido' || row.estado === null)
          .reduce((sum, row) => sum + row.valorCents, 0);
        const comissaoGanhasCents = pendenteCents + disponivelCents + levantamentoPendenteCents + levantadaCents;

        return {
            ...v,
            comissaoPercentual: percentual,
            metaVendas: config?.metaVendas || 0,
            volumeTotal,
            totalVendas,
            comissaoGanhas: fromCents(comissaoGanhasCents),
            comissaoPendente: fromCents(pendenteCents),
            comissaoDisponivel: fromCents(disponivelCents),
            levantamentoPendente: fromCents(levantamentoPendenteCents),
            jaPago: fromCents(levantadaCents),
            comissaoAnulada: fromCents(anuladaCents),
            historicoSemEstado: fromCents(historicoSemEstadoCents),
            saldoAberto: fromCents(disponivelCents),
        };
    });

    // Sort by sales volume
    statsResult.sort((a: { volumeTotal: number }, b: { volumeTotal: number }) => b.volumeTotal - a.volumeTotal);

    return NextResponse.json({
      success: true,
      data: statsResult
    });
  } catch (error) {
    console.error('Erro ao obter stats de vendedores:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
