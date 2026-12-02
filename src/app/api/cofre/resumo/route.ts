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
        user: { select: { id: true, nome: true, role: true, deletedAt: true } },
      }
    });

    // Os totais financeiros são agregados sobre o histórico completo.
    // Nunca calcular saldos acumulados a partir de uma lista limitada para UI.
    const cashboxTotals = cashboxes.length > 0
      ? await prisma.$queryRaw<Array<{ cashboxId: string; tipo: string; total: number }>>(
          Prisma.sql`
            SELECT "cashboxId", "tipo", SUM(ABS("valor")) AS "total"
            FROM "vendedor_cashbox_transactions"
            WHERE "cashboxId" IN (${Prisma.join(cashboxes.map((cashbox) => cashbox.id))})
            GROUP BY "cashboxId", "tipo"
          `
        )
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
      const amount = Number(movement.total) || 0;
      if (movement.tipo === 'RECEBIDO_DO_JOGADOR') totals.totalRecebido += amount;
      if (movement.tipo === 'DEPOSITADO_NO_COFRE') totals.totalDepositado += amount;
      if (movement.tipo === 'PAGO_AO_JOGADOR') totals.totalPagoAoJogador += amount;
      if (movement.tipo === 'LEVANTAMENTO_COFRE') totals.totalLevantado += amount;
      totalsByCashboxId.set(movement.cashboxId, totals);
    }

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
        .reduce((sum: number, tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => sum + Math.abs(tx.valor), 0);

      const levantamentosMes = vaultTx
        .filter((tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => tx.tipo === 'levantamento')
        .reduce((sum: number, tx: { tipo: any; valor: number; estado: any; dataCriacao: Date; descricao: string }) => sum + Math.abs(tx.valor), 0);

      months.push({
        month: monthLabel,
        depositos: depositosMes,
        levantamentos: levantamentosMes,
        saldo: depositosMes - levantamentosMes,
      });
    }

    const totalCashboxSaldo = cashboxes.reduce((sum, cashbox) => sum + cashbox.saldo, 0);

    const cashboxPorRole = {
      vendedores: cashboxes.filter((cashbox) => cashbox.user.role === 'vendedor').reduce((sum, cashbox) => sum + cashbox.saldo, 0),
      adminsAldeia: cashboxes.filter((cashbox) => cashbox.user.role === 'aldeia_admin').reduce((sum, cashbox) => sum + cashbox.saldo, 0),
      superAdmins: cashboxes.filter((cashbox) => cashbox.user.role === 'super_admin').reduce((sum, cashbox) => sum + cashbox.saldo, 0),
    };

    const [depositoRequestsTotals, vaultWithdrawalTotals] = await Promise.all([
      prisma.$queryRaw<Array<{ estado: string; total: number }>>(
        Prisma.sql`
          SELECT "estado", SUM(ABS("valor")) AS "total"
          FROM "pedidos_deposito_cofre"
          WHERE "aldeiaId" = ${aldeiaId}
            AND "estado" IN ('confirmado', 'pendente')
          GROUP BY "estado"
        `
      ),
      vault
        ? prisma.$queryRaw<Array<{ estado: string; total: number }>>(
            Prisma.sql`
              SELECT "estado", SUM(ABS("valor")) AS "total"
              FROM "vault_transactions"
              WHERE "vaultId" = ${vault.id}
                AND "tipo" = 'levantamento'
                AND "estado" IN ('confirmado', 'pendente')
              GROUP BY "estado"
            `
          )
        : Promise.resolve([]),
    ]);
    const depositosPorEstado = new Map(
      depositoRequestsTotals.map((row) => [row.estado, Number(row.total) || 0]),
    );
    const levantamentosPorEstado = new Map(
      vaultWithdrawalTotals.map((row) => [row.estado, Number(row.total) || 0]),
    );
    const totalDepositosConfirmados = depositosPorEstado.get('confirmado') || 0;
    const totalDepositosPendentes = depositosPorEstado.get('pendente') || 0;
    const totalLevantamentosConfirmados = levantamentosPorEstado.get('confirmado') || 0;
    const totalLevantamentosPendentes = levantamentosPorEstado.get('pendente') || 0;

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
        deletedAt: cb.user.deletedAt,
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
