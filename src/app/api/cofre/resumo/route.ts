import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const url = new URL(request.url);
    const aldeiaId = url.searchParams.get('aldeiaId') || user.aldeiaId;

    const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
    if (scopeDenied) return scopeDenied;

    if (!aldeiaId) {
      return NextResponse.json({ error: 'Aldeia não especificada' }, { status: 400 });
    }

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', aldeiaId);
    if (denied) return denied;

    const vault = await prisma.vault.findUnique({
      where: { aldeiaId },
      include: {
        transacoes: {
          orderBy: { dataCriacao: 'desc' },
          take: 20,
          select: {
            tipo: true,
            valor: true,
            estado: true,
            dataCriacao: true,
            descricao: true,
          }
        }
      }
    });

    const cashboxes = await prisma.vendedorCashbox.findMany({
      where: {
        user: { aldeiaId, role: { in: ['vendedor', 'aldeia_admin', 'super_admin'] } }
      },
      include: {
        user: { select: { id: true, nome: true, role: true } },
      }
    });

    // Os totais financeiros são agregados sobre o histórico completo.
    // Nunca calcular saldos acumulados a partir de uma lista limitada para UI.
    const cashboxTotals = cashboxes.length > 0
      ? await prisma.vendedorCashboxTransaction.groupBy({
          by: ['cashboxId', 'tipo'],
          where: { cashboxId: { in: cashboxes.map((cashbox) => cashbox.id) } },
          _sum: { valor: true },
        })
      : [];

    const totalsByCashboxId = new Map<string, {
      totalRecebido: number;
      totalDepositado: number;
      totalPagoAoJogador: number;
      totalLevantado: number;
    }>();

    for (const movement of cashboxTotals) {
      const totals = totalsByCashboxId.get(movement.cashboxId) || {
        totalRecebido: 0,
        totalDepositado: 0,
        totalPagoAoJogador: 0,
        totalLevantado: 0,
      };
      const amount = Math.abs(movement._sum.valor || 0);
      if (movement.tipo === 'RECEBIDO_DO_JOGADOR') totals.totalRecebido += amount;
      if (movement.tipo === 'DEPOSITADO_NO_COFRE') totals.totalDepositado += amount;
      if (movement.tipo === 'PAGO_AO_JOGADOR') totals.totalPagoAoJogador += amount;
      if (movement.tipo === 'LEVANTAMENTO_COFRE') totals.totalLevantado += amount;
      totalsByCashboxId.set(movement.cashboxId, totals);
    }

    const depositos = await prisma.pedidoDepositoCofre.findMany({
      where: { aldeiaId },
      select: {
        valor: true,
        estado: true,
        createdAt: true,
        confirmadoAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const now = new Date();
    const firstMonth = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const vaultTransactionsForChart = vault
      ? await prisma.vaultTransaction.findMany({
          where: {
            vaultId: vault.id,
            estado: 'confirmado',
            dataCriacao: { gte: firstMonth, lte: now },
          },
          select: { tipo: true, valor: true, dataCriacao: true },
        })
      : [];
    const months: Array<{ month: string; depositos: number; levantamentos: number; saldo: number }> = [];

    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const monthLabel = d.toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' });

      const vaultTx = vaultTransactionsForChart.filter((tx) => {
        const txDate = new Date(tx.dataCriacao);
        return txDate.getMonth() === d.getMonth() &&
               txDate.getFullYear() === d.getFullYear();
      });

      const depositosMes = vaultTx
        .filter((tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => tx.tipo === 'deposito')
        .reduce((sum: number, tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => sum + tx.valor, 0);

      const levantamentosMes = vaultTx
        .filter((tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => tx.tipo === 'levantamento')
        .reduce((sum: number, tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => sum + tx.valor, 0);

      months.push({
        month: monthLabel,
        depositos: depositosMes,
        levantamentos: levantamentosMes,
        saldo: depositosMes - levantamentosMes,
      });
    }

    const totalCashboxSaldo = cashboxes.reduce((sum: number, cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => sum + cb.saldo, 0);

    const cashboxPorRole = {
      vendedores: cashboxes.filter((cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => cb.user.role === 'vendedor').reduce((sum: number, cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => sum + cb.saldo, 0),
      adminsAldeia: cashboxes.filter((cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => cb.user.role === 'aldeia_admin').reduce((sum: number, cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => sum + cb.saldo, 0),
      superAdmins: cashboxes.filter((cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => cb.user.role === 'super_admin').reduce((sum: number, cb: Prisma.VendedorCashboxGetPayload<{ include: { user: { select: { id: true; nome: true; role: true } }; transacoes: { orderBy: { createdAt: 'desc' }; take: 200; select: { tipo: true; valor: true; createdAt: true } } } }>) => sum + cb.saldo, 0),
    };

    const [
      depositosConfirmados,
      depositosPendentes,
      levantamentosConfirmados,
      levantamentosPendentes,
    ] = await Promise.all([
      prisma.pedidoDepositoCofre.aggregate({
        where: { aldeiaId, estado: 'confirmado' },
        _sum: { valor: true },
      }),
      prisma.pedidoDepositoCofre.aggregate({
        where: { aldeiaId, estado: 'pendente' },
        _sum: { valor: true },
      }),
      vault
        ? prisma.vaultTransaction.aggregate({
            where: { vaultId: vault.id, tipo: 'levantamento', estado: 'confirmado' },
            _sum: { valor: true },
          })
        : Promise.resolve({ _sum: { valor: null } }),
      vault
        ? prisma.vaultTransaction.aggregate({
            where: { vaultId: vault.id, tipo: 'levantamento', estado: 'pendente' },
            _sum: { valor: true },
          })
        : Promise.resolve({ _sum: { valor: null } }),
    ]);
    const totalDepositosConfirmados = depositosConfirmados._sum.valor || 0;
    const totalDepositosPendentes = depositosPendentes._sum.valor || 0;
    const totalLevantamentosConfirmados = levantamentosConfirmados._sum.valor || 0;
    const totalLevantamentosPendentes = levantamentosPendentes._sum.valor || 0;

    const distribuicaoDinheiro = {
      cofre: vault?.saldo || 0,
      cashboxes: totalCashboxSaldo,
      porRole: cashboxPorRole,
      total: (vault?.saldo || 0) + totalCashboxSaldo,
    };

    const topCashboxes = cashboxes
      .map((cb) => ({
        userId: cb.user.id,
        nome: cb.user.nome,
        role: cb.user.role,
        saldo: cb.saldo,
        ...(totalsByCashboxId.get(cb.id) || {
          totalRecebido: 0,
          totalDepositado: 0,
          totalPagoAoJogador: 0,
          totalLevantado: 0,
        }),
      }))
      .sort((a, b) => b.saldo - a.saldo);

    const ultimasTransacoes = (vault?.transacoes || []).map((tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => ({
      tipo: tx.tipo,
      valor: tx.valor,
      descricao: tx.descricao,
      estado: tx.estado,
      data: tx.dataCriacao,
    }));

    return NextResponse.json({
      success: true,
      data: {
        resumo: {
          saldoCofre: vault?.saldo || 0,
          totalCashbox: totalCashboxSaldo,
          totalGeral: distribuicaoDinheiro.total,
          totalDepositosConfirmados,
          totalDepositosPendentes,
          totalLevantamentosConfirmados,
          totalLevantamentosPendentes,
        },
        distribuicaoDinheiro,
        historicoMensal: months,
        topCashboxes,
        ultimasTransacoes,
      }
    });
  } catch (error) {
    console.error('Error fetching financial summary:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
