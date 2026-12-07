import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';
import { calcularSaldoEsperadoCashbox, calcularTotalDepositosVault } from '@/lib/cofre-reconciliation';
import { fromCents, subCents, toCents } from '@/lib/money';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const aldeiaId = searchParams.get('aldeiaId') || user.aldeiaId;

    if (!aldeiaId && user.role !== 'super_admin') {
      return NextResponse.json({ error: 'Aldeia não encontrada' }, { status: 400 });
    }

    if (aldeiaId) {
      const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
      if (scopeDenied) return scopeDenied;
    }

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', aldeiaId || undefined);
    if (denied) return denied;

    const whereAldeia = aldeiaId ? { aldeiaId } : {};

    // Fetch sellers with cashbox in this aldeia
    const vendedores = await prisma.user.findMany({
      where: {
        role: { in: ['vendedor', 'aldeia_admin', 'super_admin'] },
        aldeiaId: aldeiaId || undefined,
        cashbox: { isNot: null },
      },
      include: {
        cashbox: {
          include: {
            transacoes: {
              orderBy: { createdAt: 'desc' },
              take: 20,
            }
          }
        }
      }
    });

    // Agregar todo o histórico na BD; carregar apenas os últimos 20 movimentos
    // por caixa para apresentação. A reconciliação nunca depende da janela da UI.
    const cashboxIds = vendedores
      .map((vendedor) => vendedor.cashbox?.id)
      .filter((id): id is string => Boolean(id));
    const cashboxTotals = cashboxIds.length > 0
      ? await prisma.$queryRaw<Array<{ cashboxId: string; tipo: string; total: number }>>(
          Prisma.sql`
            SELECT "cashboxId", "tipo", SUM(ABS("valorCents")) AS "total"
            FROM "vendedor_cashbox_transactions"
            WHERE "cashboxId" IN (${Prisma.join(cashboxIds)})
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

    // Fetch vault for the aldeia
    const vault = aldeiaId
      ? await prisma.vault.findUnique({
          where: { aldeiaId },
          include: {
            transacoes: {
              where: {
                OR: [
                  { estado: 'confirmado', tipo: 'deposito' },
                  { estado: 'pendente', tipo: 'levantamento' },
                ],
              },
            }
          }
        })
      : null;

    // Fetch pending deposits
    const pendentes = await prisma.pedidoDepositoCofre.findMany({
      where: {
        ...whereAldeia,
        estado: 'pendente',
      },
      include: {
        vendedor: { select: { id: true, nome: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Fetch all Aldeias for super_admin
    const todasAldeias = user.role === 'super_admin' && !aldeiaId
      ? await prisma.aldeia.findMany({
          where: {},
          include: {
            vault: {
              include: {
                transacoes: {
                where: {
                  OR: [
                    { estado: 'confirmado', tipo: 'deposito' },
                    { estado: 'pendente', tipo: 'levantamento' },
                  ],
                },
              }
              }
            },
            _count: { select: { users: { where: { role: 'vendedor', deletedAt: null } } } }
          }
        })
      : null;

    // Build per-seller reconciliation from complete DB aggregates.
    const vendedoresData = vendedores.map((v) => {
      const transacoes = v.cashbox?.transacoes || [];
      const totals = v.cashbox
        ? totalsByCashboxId.get(v.cashbox.id) || {
            totalRecebido: 0,
            totalDepositado: 0,
            totalPagoAoJogador: 0,
            totalLevantado: 0,
          }
        : {
            totalRecebido: 0,
            totalDepositado: 0,
            totalPagoAoJogador: 0,
            totalLevantado: 0,
          };
      const saldoEsperado =
        totals.totalRecebido -
        totals.totalDepositado -
        totals.totalPagoAoJogador -
        totals.totalLevantado;
      const saldoReal = v.cashbox?.saldoCents ?? 0;

      return {
        id: v.id,
        nome: v.nome,
        email: v.email,
        role: v.role,
        deletedAt: v.deletedAt,
        saldoCashbox: saldoReal,
        ...totals,
        saldoEsperado,
        discrepancia: saldoReal - saldoEsperado,
        transacoes,
      };
    });

    // Vault data
    const vaultData = vault ? (() => {
      const levantamentosPendentes = vault.transacoes.filter(
        (tx: { tipo: string; estado: string }) => tx.tipo === 'levantamento' && tx.estado === 'pendente',
      );
      const totalLevantamentosPendentes = levantamentosPendentes.reduce(
        (sum: number, tx: { valor: number }) => sum + tx.valorCents,
        0,
      );
      return {
        saldo: vault.saldoCents,
        saldoReservadoLevantamentos: totalLevantamentosPendentes,
        saldoDisponivel: fromCents(subCents(vault.saldoCents, toCents(totalLevantamentosPendentes))),
        totalLevantamentosPendentes,
        numLevantamentosPendentes: levantamentosPendentes.length,
        totalDepositos: calcularTotalDepositosVault(vault.transacoes),
        numDepositos: vault.transacoes.filter(
          (tx: { tipo: string; estado: string }) => tx.tipo === 'deposito' && tx.estado === 'confirmado',
        ).length,
      };
    })() : null;

    // Aldeias data for super_admin
    const aldeiasData = todasAldeias?.map((a: Prisma.AldeiaGetPayload<{ include: { vault: { include: { transacoes: { where: { estado: 'confirmado' } } } }; _count: { select: { users: { where: { role: 'vendedor'; deletedAt: null } } } } } }>) => ({
      id: a.id,
      nome: a.nome,
      saldoCofre: a.vault?.saldoCents ?? 0,
      saldoReservadoLevantamentos: a.vault?.transacoes
        .filter((tx: { tipo: string; estado: string }) => tx.tipo === 'levantamento' && tx.estado === 'pendente')
        .reduce((sum: number, tx: { valor: number }) => sum + tx.valorCents, 0) ?? 0,
      saldoDisponivel: a.vault
        ? fromCents(subCents(
            toCents(a.vault.saldoCents),
            toCents(a.vault.transacoes
              .filter((tx: { tipo: string; estado: string }) => tx.tipo === 'levantamento' && tx.estado === 'pendente')
              .reduce((sum: number, tx: { valor: number }) => sum + tx.valorCents, 0)),
          ))
        : 0,
      totalDepositado: a.vault ? calcularTotalDepositosVault(a.vault.transacoes) : 0,
      numVendedores: a._count.users,
    })) ?? [];

    // General totals. In global Super Admin mode there is no single vault;
    // aggregate the per-aldeia vaults instead of returning a misleading zero.
    const totalDepositadoVaultGeral = vaultData?.totalDepositos
      ?? todasAldeias?.reduce(
        (sum: number, a: any) => sum + (a.vault ? calcularTotalDepositosVault(a.vault.transacoes) : 0),
        0,
      )
      ?? 0;
    const saldoVaultGeral = vaultData?.saldo
      ?? todasAldeias?.reduce((sum: number, a: any) => sum + (a.vault?.saldoCents ?? 0), 0)
      ?? 0;
    const totalLevantamentosPendentesGeral = vaultData?.totalLevantamentosPendentes
      ?? todasAldeias?.reduce((sum: number, a: any) => sum + (a.vault?.transacoes ?? [])
        .filter((tx: { tipo: string; estado: string }) => tx.tipo === 'levantamento' && tx.estado === 'pendente')
        .reduce((subtotal: number, tx: { valor: number }) => subtotal + tx.valorCents, 0), 0)
      ?? 0;
    const numLevantamentosPendentesGeral = vaultData?.numLevantamentosPendentes
      ?? todasAldeias?.reduce((sum: number, a: any) => sum + (a.vault?.transacoes ?? []).filter(
        (tx: { tipo: string; estado: string }) => tx.tipo === 'levantamento' && tx.estado === 'pendente',
      ).length, 0)
      ?? 0;
    const saldoVaultDisponivelGeral = fromCents(
      subCents(toCents(saldoVaultGeral), toCents(totalLevantamentosPendentesGeral)),
    );

    const totalRecebidoGeral = vendedoresData.reduce((sum: number, v: { totalRecebido: number }) => sum + v.totalRecebido, 0);
    const totalDepositadoGeral = vendedoresData.reduce((sum: number, v: { totalDepositado: number }) => sum + v.totalDepositado, 0);
    const totalPagoAoJogadorGeral = vendedoresData.reduce((sum: number, v: { totalPagoAoJogador: number }) => sum + v.totalPagoAoJogador, 0);
    const totalLevantadoCashboxGeral = vendedoresData.reduce((sum: number, v: { totalLevantado: number }) => sum + v.totalLevantado, 0);
    const saldoCashboxGeral = vendedoresData.reduce((sum: number, v: { saldoCashbox: number }) => sum + v.saldoCashbox, 0);
    const saldoEsperadoGeral = vendedoresData.reduce((sum: number, v: { saldoEsperado: number }) => sum + v.saldoEsperado, 0);
    const discrepancias = vendedoresData.filter((v: { discrepancia: number }) => Math.abs(v.discrepancia) > 0.01);

    return NextResponse.json({
      success: true,
      data: {
        aldeia: aldeiaId ? {
          id: aldeiaId,
          nome: user.aldeia?.nome || (await prisma.aldeia.findUnique({ where: { id: aldeiaId }, select: { nome: true } }))?.nome,
        } : null,
        resumo: {
          totalRecebido: totalRecebidoGeral,
          totalDepositadoVault: totalDepositadoVaultGeral,
          totalDepositadoCashbox: totalDepositadoGeral,
          totalPagoAoJogador: totalPagoAoJogadorGeral,
          totalLevantadoCashbox: totalLevantadoCashboxGeral,
          saldoCashboxGeral,
          saldoEsperadoGeral,
          saldoVault: saldoVaultGeral,
          saldoVaultReservadoLevantamentos: totalLevantamentosPendentesGeral,
          saldoVaultDisponivel: saldoVaultDisponivelGeral,
          levantamentosPendentesValor: totalLevantamentosPendentesGeral,
          levantamentosPendentesCount: numLevantamentosPendentesGeral,
          pendentesValor: pendentes.reduce((sum: number, p: Prisma.PedidoDepositoCofreGetPayload<{ include: { vendedor: { select: { id: true; nome: true } } } }>) => sum + p.valor, 0),
          pendentesCount: pendentes.length,
        },
        discrepanciaGeral: saldoCashboxGeral - saldoEsperadoGeral,
        vendedoresComDiscrepancia: discrepancias.length,
        vendedores: vendedoresData,
        pendentes,
        vault: vaultData,
        aldeias: aldeiasData.length > 0 ? aldeiasData : undefined,
      }
    });
  } catch (error) {
    console.error('Error fetching reconciliation:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
