import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';

const REQUEST_PREFIX = 'levantamento-comissao:';

function asObject(value: unknown): Prisma.InputJsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Prisma.InputJsonObject : {};
}

function isPayoutMethod(value: unknown): value is 'dinheiro' | 'transferencia' | 'mbway' {
  return value === 'dinheiro' || value === 'transferencia' || value === 'mbway';
}

/** Lista pedidos de levantamento pendentes apenas para administradores da aldeia. */
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (user.role !== 'super_admin' && user.role !== 'aldeia_admin') return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    if (user.role === 'aldeia_admin' && !user.aldeiaId) return NextResponse.json({ error: 'Administrador sem aldeia associada' }, { status: 403 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', user.role === 'aldeia_admin' ? user.aldeiaId ?? undefined : undefined);
    if (denied) return denied;
    const where = {
      tipo: 'comissao' as const,
      estado: 'levantamento_pendente',
      valorCents: { lt: 0 },
      ...(user.role === 'aldeia_admin' ? { user: { is: { aldeiaId: user.aldeiaId, role: 'vendedor' as const } } } : {}),
    };
    const rows = await prisma.transacao.findMany({
      where,
      include: { user: { select: { id: true, nome: true, email: true, aldeiaId: true } } },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    const pedidos = rows.filter((row) => asObject(row.dadosAdicionais).tipoOperacao === 'levantamento_comissao');
    return NextResponse.json({ success: true, data: pedidos });
  } catch (error) {
    console.error('Erro ao listar levantamentos de comissão:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

/** O vendedor pede o levantamento integral das comissões já disponíveis. */
export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (user.role !== 'vendedor') return NextResponse.json({ error: 'Apenas vendedores podem solicitar o levantamento das próprias comissões' }, { status: 403 });
    if (!user.aldeiaId) return NextResponse.json({ error: 'Vendedor sem aldeia associada' }, { status: 409 });
    const key = request.headers.get('Idempotency-Key')?.trim() ?? '';
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(key)) {
      return NextResponse.json({ error: 'Idempotency-Key obrigatório (16–128 caracteres)' }, { status: 400 });
    }
    const clientRequestId = REQUEST_PREFIX + key;

    const result = await prisma.$transaction(async (tx) => {
      const replay = await tx.transacao.findUnique({
        where: { userId_clientRequestId: { userId: user.id, clientRequestId } },
      });
      if (replay) return { replay: true, payout: replay };

      const available = await tx.transacao.findMany({
        where: { userId: user.id, tipo: 'comissao', estado: 'disponivel', valorCents: { gt: 0 } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, valorCents: true, referencia: true, dadosAdicionais: true },
      });
      if (available.length === 0) throw new Error('SEM_COMISSOES_DISPONIVEIS');
      const totalCents = available.reduce((sum, row) => sum + row.valorCents, 0);
      if (!Number.isSafeInteger(totalCents) || totalCents <= 0) throw new Error('TOTAL_COMISSAO_INVALIDO');

      for (const commission of available) {
        const changed = await tx.transacao.updateMany({
          where: { id: commission.id, userId: user.id, tipo: 'comissao', estado: 'disponivel', valorCents: commission.valorCents },
          data: {
            estado: 'levantamento_pendente',
            dadosAdicionais: {
              ...asObject(commission.dadosAdicionais),
              levantamentoSolicitadoEm: new Date().toISOString(),
              levantamentoRequestKey: key,
            },
          },
        });
        if (changed.count !== 1) throw new Error('COMISSOES_ALTERADAS_CONCORRENTEMENTE');
      }

      const payout = await tx.transacao.create({
        data: {
          userId: user.id,
          valorCents: -totalCents,
          tipo: 'comissao',
          tipoMovimento: 'NORMAL',
          descricao: 'Pedido de levantamento de comissões',
          referencia: `COMISSAO:LEVANTAMENTO:${key}`,
          clientRequestId,
          estado: 'levantamento_pendente',
          dadosAdicionais: {
            tipoOperacao: 'levantamento_comissao',
            commissionTransactionIds: available.map((row) => row.id),
            totalCents,
            solicitadoEm: new Date().toISOString(),
          },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: user.aldeiaId,
          action: 'VENDOR_COMMISSION_WITHDRAWAL_REQUESTED',
          resource: 'transacao',
          resourceId: payout.id,
          metadata: { totalCents, commissionCount: available.length, commissionTransactionIds: available.map((row) => row.id) },
        },
      });
      const admins = user.aldeiaId ? await tx.user.findMany({
        where: { aldeiaId: user.aldeiaId, role: 'aldeia_admin', deletedAt: null },
        select: { id: true },
      }) : [];
      if (admins.length) {
        await tx.notificacao.createMany({
          data: admins.map((admin) => ({
            userId: admin.id, tipo: 'levantamento_criado', titulo: 'Pedido de levantamento de comissão',
            mensagem: 'Um vendedor solicitou o levantamento das comissões disponíveis. Aguarda confirmação do pagamento.',
            dadosAdicionais: { payoutId: payout.id, vendedorId: user.id, totalCents },
          })),
        });
      }
      return { replay: false, payout };
    });
    return NextResponse.json({ success: true, alreadyProcessed: result.replay, data: result.payout }, { status: result.replay ? 200 : 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno';
    const status = message === 'SEM_COMISSOES_DISPONIVEIS' ? 409 : message === 'COMISSOES_ALTERADAS_CONCORRENTEMENTE' ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

/** Só um administrador autorizado da aldeia pode confirmar o pagamento comprovado. */
export async function PATCH(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (user.role !== 'super_admin' && user.role !== 'aldeia_admin') return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    const parsedBody = await request.json().catch(() => ({}));
    const body = parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
      ? parsedBody as Record<string, unknown>
      : {};
    const payoutId = typeof body.payoutId === 'string' ? body.payoutId : '';
    const referenciaPagamento = typeof body.referenciaPagamento === 'string' ? body.referenciaPagamento.trim().slice(0, 200) : '';
    const metodoPagamento = body.metodoPagamento;
    if (!payoutId || referenciaPagamento.length < 4 || !isPayoutMethod(metodoPagamento)) {
      return NextResponse.json({ error: 'payoutId, método de pagamento e referência comprovativa são obrigatórios' }, { status: 400 });
    }

    const payout = await prisma.transacao.findUnique({
      where: { id: payoutId },
      include: { user: { select: { id: true, role: true, aldeiaId: true } } },
    });
    if (!payout || payout.tipo !== 'comissao' || payout.valorCents >= 0 || payout.estado !== 'levantamento_pendente' || !payout.user || payout.user.role !== 'vendedor') {
      return NextResponse.json({ error: 'Pedido de levantamento não encontrado ou já processado' }, { status: 404 });
    }
    if (payout.userId === user.id) return NextResponse.json({ error: 'O vendedor não pode aprovar o próprio levantamento' }, { status: 403 });
    if (!payout.user.aldeiaId) return NextResponse.json({ error: 'Vendedor sem aldeia associada' }, { status: 409 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', user.role === 'aldeia_admin' ? payout.user.aldeiaId : undefined);
    if (denied) return denied;
    if (user.role === 'aldeia_admin' && user.aldeiaId !== payout.user.aldeiaId) return NextResponse.json({ error: 'Não pode aprovar levantamentos de outra aldeia' }, { status: 403 });

    const metadata = asObject(payout.dadosAdicionais);
    const ids = metadata.commissionTransactionIds;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === 'string')) {
      return NextResponse.json({ error: 'Pedido sem lista íntegra de comissões; requer reconciliação' }, { status: 409 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const sources = await tx.transacao.findMany({
        where: { id: { in: ids as string[] }, userId: payout.userId, tipo: 'comissao', estado: 'levantamento_pendente', valorCents: { gt: 0 } },
        select: { id: true, valorCents: true, dadosAdicionais: true },
      });
      const total = sources.reduce((sum, source) => sum + source.valorCents, 0);
      if (sources.length !== ids.length || total !== Math.abs(payout.valorCents)) throw new Error('RECONCILIACAO_LEVANTAMENTO_FALHOU');
      for (const source of sources) {
        const previous = asObject(source.dadosAdicionais);
        const claimed = await tx.transacao.updateMany({
          where: { id: source.id, estado: 'levantamento_pendente' },
          data: {
            estado: 'levantada',
            dadosAdicionais: { ...previous, levantadaEm: new Date().toISOString(), levantadaPor: user.id, referenciaPagamento, metodoPagamento },
          },
        });
        if (claimed.count !== 1) throw new Error('COMISSAO_ALTERADA_CONCORRENTEMENTE');
      }
      if (metodoPagamento === 'dinheiro') {
        const cashbox = await tx.vendedorCashbox.findUnique({ where: { userId: payout.userId }, select: { id: true } });
        if (!cashbox) throw new Error('CAIXA_VENDEDOR_NAO_ENCONTRADA');
        const cashClaim = await tx.vendedorCashbox.updateMany({
          where: { id: cashbox.id, saldoCents: { gte: total } },
          data: { saldoCents: { decrement: total } },
        });
        if (cashClaim.count !== 1) throw new Error('SALDO_CAIXA_INSUFICIENTE_PARA_LEVANTAMENTO');
        await tx.vendedorCashboxTransaction.create({ data: {
          cashboxId: cashbox.id, tipo: 'PAGO_AO_JOGADOR', valorCents: -total,
          descricao: 'Pagamento de comissões ao vendedor em numerário',
          referencia: payout.id, criadoPorId: user.id,
        } });
      }
      const payoutMetadata = asObject(payout.dadosAdicionais);
      const claimedPayout = await tx.transacao.updateMany({
        where: { id: payout.id, estado: 'levantamento_pendente' },
        data: {
          estado: 'levantada',
          metodoPagamento,
          dadosAdicionais: { ...payoutMetadata, confirmadoEm: new Date().toISOString(), confirmadoPor: user.id, referenciaPagamento, metodoPagamento },
        },
      });
      if (claimedPayout.count !== 1) throw new Error('LEVANTAMENTO_JA_PROCESSADO');
      await tx.auditLog.create({
        data: {
          userId: user.id, aldeiaId: payout.user.aldeiaId,
          action: 'VENDOR_COMMISSION_WITHDRAWAL_PAID', resource: 'transacao', resourceId: payout.id,
          metadata: { vendedorId: payout.userId, totalCents: Math.abs(payout.valorCents), referenciaPagamento, metodoPagamento, commissionTransactionIds: ids },
        },
      });
      await tx.notificacao.create({
        data: {
          userId: payout.userId, tipo: 'levantamento_confirmado', titulo: 'Comissão levantada',
          mensagem: 'O administrador confirmou o pagamento das tuas comissões. Consulta o histórico para ver a referência.',
          dadosAdicionais: { payoutId: payout.id, referenciaPagamento, metodoPagamento, totalCents: Math.abs(payout.valorCents) },
        },
      });
      return { payoutId: payout.id, totalCents: total, referenciaPagamento, metodoPagamento };
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro interno';
    const status = message === 'RECONCILIACAO_LEVANTAMENTO_FALHOU' || message === 'LEVANTAMENTO_JA_PROCESSADO' || message === 'COMISSAO_ALTERADA_CONCORRENTEMENTE' || message === 'SALDO_CAIXA_INSUFICIENTE_PARA_LEVANTAMENTO' ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
