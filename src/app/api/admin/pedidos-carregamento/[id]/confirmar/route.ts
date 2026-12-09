import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { requireAldeiaAccess } from '@/lib/auth/requireAldeiaAccess';
import { executeWithRetry } from '@/lib/transaction-retry';
import { logger } from '@/lib/logger';
import { fromCents } from '@/lib/money';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const { id } = await context.params;

    const pedido = await prisma.pedidoCarregamento.findUnique({
      where: { id },
    });

    if (!pedido) {
      return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }

    if (user.role !== 'super_admin') {
      const tenantDenied = await requireAldeiaAccess(user.id, pedido.aldeiaId);
      if (tenantDenied) return tenantDenied;
    }
    const permissionDenied = await requirePermission(
      user.id,
      'MANAGE_ALDEIA',
      user.role === 'super_admin' ? undefined : pedido.aldeiaId,
    );
    if (permissionDenied) return permissionDenied;

    if (pedido.estado !== 'pendente') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    if (!Number.isSafeInteger(pedido.valorCents) || pedido.valorCents <= 0) {
      return NextResponse.json({ error: 'Valor de carregamento inválido' }, { status: 400 });
    }

    await executeWithRetry(() => prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await tx.pedidoCarregamento.updateMany({
        where: { id, aldeiaId: pedido.aldeiaId, estado: 'pendente' },
        data: {
          estado: 'confirmado',
          pagamentoConfirmado: true,
          confirmadoPorId: user.id,
          confirmadoAt: new Date(),
        },
      });

      if (updated.count === 0) {
        throw new Error('PEDIDO_JA_PROCESSADO');
      }

      await tx.user.update({
        where: { id: pedido.userId },
        data: {
          saldoCents: {
            increment: pedido.valorCents,
          },
        },
      });

      await tx.transacao.create({
        data: {
          userId: pedido.userId,
          valorCents: pedido.valorCents,
          tipo: 'carregamento_saldo',
          descricao: `Carregamento confirmado - ${pedido.metodoPagamento || 'dinheiro'}`,
          estado: 'concluido',
          metodoPagamento: pedido.metodoPagamento || 'dinheiro',
          clientRequestId: pedido.clientRequestId,
          requestHash: pedido.requestHash,
        },
      });

      await tx.notificacao.create({
        data: {
          userId: pedido.userId,
          tipo: 'sistema',
          titulo: 'Carregamento confirmado',
          mensagem: `O carregamento de €${fromCents(pedido.valorCents).toFixed(2)} foi confirmado e creditado na tua carteira.`,
          estado: 'pendente',
          dadosAdicionais: {
            pedidoId: id,
            valor: fromCents(pedido.valorCents),
            metodoPagamento: pedido.metodoPagamento || 'dinheiro',
            saldoCreditado: true,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: pedido.aldeiaId,
          action: 'pedido_carregamento.confirmado',
          resource: 'pedido_carregamento',
          resourceId: id,
          ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
            || request.headers.get('x-real-ip')
            || null,
          userAgent: request.headers.get('user-agent')?.substring(0, 500) || null,
          metadata: {
            userId: pedido.userId,
            valorCents: pedido.valorCents,
            metodoPagamento: pedido.metodoPagamento || 'dinheiro',
            estadoAnterior: 'pendente',
            estadoNovo: 'confirmado',
          },
        },
      });
    }));

    logger.info('Carregamento confirmado', {
      pedidoId: id,
      userId: pedido.userId,
      valor: fromCents(pedido.valorCents),
      confirmadoPor: user.id,
    });

    return NextResponse.json({
      success: true,
      message: 'Pedido confirmado com sucesso',
      valorCents: pedido.valorCents,
      valor: fromCents(pedido.valorCents),
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg === 'PEDIDO_JA_PROCESSADO') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    logger.error('Erro ao confirmar carregamento', { error: msg });
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
