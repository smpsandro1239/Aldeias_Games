import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { executeWithRetry } from '@/lib/transaction-retry';
import { criarDepositoSchema } from '@/lib/validations';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';
import { criarPedidoDepositoCofre } from '@/lib/cofre-deposit';
import { hasExactCents } from '@/lib/money';

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const body = await request.json();
    const validation = criarDepositoSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: validation.error.issues },
        { status: 400 }
      );
    }

    const { valor, descricao, referencias, aldeiaId: bodyAldeiaId } = validation.data;
    if (!hasExactCents(valor)) {
      return NextResponse.json({ error: 'O valor deve ter no máximo duas casas decimais' }, { status: 400 });
    }

    const aldeiaId = bodyAldeiaId || user.aldeiaId;
    const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
    if (scopeDenied) return scopeDenied;
    if (!aldeiaId) {
      return NextResponse.json({ error: 'Aldeia não especificada' }, { status: 400 });
    }

    const isAdmin = user.role === 'aldeia_admin' || user.role === 'super_admin';
    const requiredPermission = isAdmin ? 'MANAGE_ALDEIA' : 'EXECUTE_VENDA';
    const denied = await requireAnyOfPermissions(user.id, [requiredPermission], aldeiaId);
    if (denied) return denied;

    const result = await executeWithRetry(() =>
      prisma.$transaction((tx: Prisma.TransactionClient) =>
        criarPedidoDepositoCofre(tx, {
          userId: user.id,
          vendedorId: isAdmin ? undefined : user.id,
          aldeiaId,
          valor,
          descricao,
          referencias,
          isAdmin,
        }),
      ),
    );

    // Notificar admins da aldeia (best-effort)
    try {
      if (aldeiaId) {
        const admins = await prisma.user.findMany({
          where: { aldeiaId, role: { in: ['aldeia_admin', 'super_admin'] } },
          select: { id: true },
        });
        if (admins.length > 0) {
          await prisma.notificacao.createMany({
            data: admins.map((a) => ({
              userId: a.id,
              tipo: 'deposito_cofre',
              titulo: 'Novo pedido de depósito no cofre',
              mensagem: `Pedido de ${valor.toFixed(2)}€ aguarda aprovação.`,
              dados: JSON.stringify({ pedidoId: (result as any)?.id, valor }),
            })),
          });
        }
      }
    } catch (notifErr) {
      console.warn('Falha ao notificar admins do depósito:', notifErr);
    }

    return NextResponse.json({ success: true, data: result });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    if (error.message === 'SALDO_INSUFICIENTE') {
      return NextResponse.json({ error: 'Saldo insuficiente na carteira' }, { status: 400 });
    }
    if (error.message === 'CAIXA_INSUFICIENTE') {
      return NextResponse.json({ error: 'Saldo insuficiente na caixa' }, { status: 400 });
    }
    console.error('Erro no pedido de depósito:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const url = new URL(request.url);
    const aldeiaId = url.searchParams.get('aldeiaId') || user.aldeiaId;
    const scopeDenied = aldeiaScopeDenied(user, aldeiaId);
    if (scopeDenied) return scopeDenied;

    const denied = await requireAnyOfPermissions(user.id, ['MANAGE_ALDEIA', 'EXECUTE_VENDA'], aldeiaId || undefined);
    if (denied) return denied;

    const where: Prisma.PedidoDepositoCofreWhereInput = {};
    if (aldeiaId) where.aldeiaId = aldeiaId;
    if (user.role === 'vendedor') where.vendedorId = user.id;

    const pedidos = await prisma.pedidoDepositoCofre.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        vendedor: { select: { id: true, nome: true } },
      },
    });

    return NextResponse.json({ success: true, data: pedidos });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro ao listar pedidos de depósito:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
