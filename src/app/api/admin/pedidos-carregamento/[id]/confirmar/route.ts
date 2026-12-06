import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { executeWithRetry } from '@/lib/transaction-retry';
import { logger } from '@/lib/logger';
import { hasExactCents } from '@/lib/money';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const { id } = await context.params;

    // Buscar pedido
    const pedido = await prisma.pedidoCarregamento.findUnique({
      where: { id },
    });

    if (!pedido) {
      return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }

    // HIGH #8: aldeia_admin só pode confirmar pedidos da sua própria aldeia
    if (user.role === 'aldeia_admin' && pedido.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Sem permissão para confirmar pedidos de outra aldeia' }, { status: 403 });
    }

    if (pedido.estado !== 'pendente') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    if (!Number.isFinite(pedido.valor) || pedido.valor <= 0 || !hasExactCents(pedido.valor)) {
      return NextResponse.json({ error: 'Valor de carregamento inválido' }, { status: 400 });
    }

    // Atomicidade: atualizar pedido + creditar saldo + criar transação numa única
    // transação. updateMany com estado='pendente' funciona como lock anti-raça.
    await executeWithRetry(() => prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await tx.pedidoCarregamento.updateMany({
        where: { id, estado: 'pendente' },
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

      // Adicionar saldo ao utilizador (usar pedido.userId, não pedido.id)
      await tx.user.update({
        where: { id: pedido.userId },
        data: {
          saldo: {
            increment: pedido.valor,
          },
        },
      });

      // Criar transação (usar pedido.userId, não pedido.id)
      await tx.transacao.create({
        data: {
          userId: pedido.userId,
          valor: pedido.valor,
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
          mensagem: `O carregamento de €${pedido.valor.toFixed(2)} foi confirmado e creditado na tua carteira.`,
          estado: 'pendente',
          dadosAdicionais: {
            pedidoId: id,
            valor: pedido.valor,
            metodoPagamento: pedido.metodoPagamento || 'dinheiro',
            saldoCreditado: true,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          aldeiaId: pedido.aldeiaId,
          action: 'wallet.topup.confirmed',
          resource: 'pedido_carregamento',
          resourceId: id,
          ip: request.headers.get('x-forwarded-for') ?? undefined,
          userAgent: request.headers.get('user-agent') ?? undefined,
          metadata: {
            pedidoId: id,
            beneficiarioId: pedido.userId,
            valor: pedido.valor,
            metodoPagamento: pedido.metodoPagamento || 'dinheiro',
            clientRequestId: pedido.clientRequestId,
            requestHash: pedido.requestHash,
          },
        },
      });
    }));

    logger.info('Carregamento confirmado', {
      pedidoId: id,
      userId: pedido.userId,
      valor: pedido.valor,
      confirmadoPor: user.id,
    });

    return NextResponse.json({ 
      success: true, 
      message: 'Pedido confirmado com sucesso',
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg === 'PEDIDO_JA_PROCESSADO') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    logger.error('Erro ao confirmar pedido', { error });
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}