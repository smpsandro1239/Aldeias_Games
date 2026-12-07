import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { executeWithRetry } from '@/lib/transaction-retry';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';
import { processarPedidoDepositoCofre } from '@/lib/cofre-deposit';
import { fromCents } from '@/lib/money';

const schema = z.object({
  acao: z.enum(['confirmar', 'rejeitar']),
  observacoes: z.string().max(500).optional(),
}).strict();

/**
 * Endpoint legado mantido por compatibilidade.
 * Usa exactamente o mesmo serviço transaccional e claim condicional
 * do endpoint /api/cofre/confirmar-deposito/[id].
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ error: 'Identificador inválido' }, { status: 400 });
    }

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const pedido = await prisma.pedidoDepositoCofre.findUnique({
      where: { id },
      select: {
        id: true,
        vendedorId: true,
        aldeiaId: true,
        valorCents: true,
        estado: true,
      },
    });
    if (!pedido) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });

    const scopeDenied = aldeiaScopeDenied(user, pedido.aldeiaId);
    if (scopeDenied) return scopeDenied;
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', pedido.aldeiaId);
    if (denied) return denied;

    if (pedido.estado !== 'pendente') {
      return NextResponse.json({ error: 'Pedido já foi processado' }, { status: 409 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || request.headers.get('x-real-ip') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const resultado = await executeWithRetry(() =>
      prisma.$transaction((tx: Prisma.TransactionClient) =>
        processarPedidoDepositoCofre(tx, {
          pedidoId: id,
          acao: parsed.data.acao,
          observacoes: parsed.data.observacoes?.trim(),
          actorUserId: user.id,
          aldeiaId: pedido.aldeiaId,
          ip,
          userAgent,
        }),
      ),
    );

    try {
      await prisma.notificacao.create({
        data: {
          userId: pedido.vendedorId,
          tipo: parsed.data.acao === 'confirmar' ? 'deposito_confirmado' : 'deposito_rejeitado',
          titulo: parsed.data.acao === 'confirmar' ? 'Depósito confirmado' : 'Depósito rejeitado',
          mensagem: parsed.data.acao === 'confirmar'
            ? `O teu depósito de ${pedido.valorCents.toFixed(2)}€ foi confirmado por ${user.nome}.`
            : `O teu depósito de ${pedido.valorCents.toFixed(2)}€ foi rejeitado: ${parsed.data.observacoes?.trim() || 'Rejeitado'}.`,
          lida: false,
        },
      });
    } catch (notificationError) {
      console.error('Falha ao notificar vendedor sobre depósito:', notificationError);
    }

    return NextResponse.json({
      success: true,
      message: parsed.data.acao === 'confirmar' ? 'Depósito confirmado' : 'Depósito rejeitado',
      data: resultado,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'DEPOSITO_JA_PROCESSADO') {
      return NextResponse.json({ error: 'Pedido já foi processado' }, { status: 409 });
    }
    if (message === 'DEPOSITO_FORA_DO_ESCOPO') {
      return NextResponse.json({ error: 'Pedido fora do âmbito da aldeia' }, { status: 403 });
    }
    if (message === 'SALDO_INSUFICIENTE_CAIXA') {
      return NextResponse.json({ error: 'Saldo insuficiente na caixa do vendedor' }, { status: 409 });
    }
    console.error('Erro ao processar pedido de depósito (endpoint legado):', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
