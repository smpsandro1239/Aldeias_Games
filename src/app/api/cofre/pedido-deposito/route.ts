import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { executeWithRetry } from '@/lib/transaction-retry';
import { criarDepositoSchema } from '@/lib/validations';
import { aldeiaScopeDenied } from '@/lib/rbac/aldeia-scope';
import { criarPedidoDepositoCofre } from '@/lib/cofre-deposit';
import { hasExactCents, toCents } from '@/lib/money';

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
          vendedorId: user.id,
          actorUserId: user.id,
          aldeiaId,
          valorCents: toCents(valor),
          descricao,
          referencias,
          isAdmin,
          ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
            || request.headers.get('x-real-ip') || undefined,
          userAgent: request.headers.get('user-agent') || undefined,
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
              tipo: 'deposito_criado' as const,
              titulo: 'Novo pedido de depósito no cofre',
              mensagem: `Pedido de ${valor.toFixed(2)}€ aguarda aprovação.`,
              dados: JSON.stringify({ pedidoId: result.id, valor }),
            })),
          });
        }
      }
    } catch (notifErr) {
      console.warn('Falha ao notificar admins do depósito:', notifErr);
    }

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    if (error.message === 'SALDO_INSUFICIENTE_CAIXA' || error.message === 'CAIXA_INSUFICIENTE') {
      return NextResponse.json({ error: 'Saldo disponível insuficiente na caixa, considerando os pedidos pendentes' }, { status: 400 });
    }
    if (error.message === 'VALOR_DEPOSITO_INVALIDO') {
      return NextResponse.json({ error: 'Valor de depósito inválido' }, { status: 400 });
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
    const estado = url.searchParams.get('estado');
    const aldeiaIdParam = url.searchParams.get('aldeiaId');
    const where: Prisma.PedidoDepositoCofreWhereInput = {};

    let permissionAldeiaId: string | undefined;
    if (user.role === 'vendedor') {
      permissionAldeiaId = user.aldeiaId || undefined;
      if (!permissionAldeiaId) return NextResponse.json({ error: 'Aldeia não encontrada' }, { status: 400 });
      where.vendedorId = user.id;
      where.aldeiaId = permissionAldeiaId;
    } else if (user.role === 'aldeia_admin' || user.role === 'super_admin') {
      if (aldeiaIdParam) {
        const scopeDenied = aldeiaScopeDenied(user, aldeiaIdParam);
        if (scopeDenied) return scopeDenied;
        permissionAldeiaId = aldeiaIdParam;
        where.aldeiaId = aldeiaIdParam;
      } else if (user.aldeiaId) {
        permissionAldeiaId = user.aldeiaId;
        where.aldeiaId = user.aldeiaId;
      }
    } else {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    const requiredPermission = user.role === 'vendedor' ? 'EXECUTE_VENDA' : 'MANAGE_ALDEIA';
    const denied = await requireAnyOfPermissions(user.id, [requiredPermission], permissionAldeiaId);
    if (denied) return denied;

    if (estado) where.estado = estado as any;

    const pedidos = await prisma.pedidoDepositoCofre.findMany({
      where,
      include: {
        vendedor: { select: { id: true, nome: true, email: true } },
        criadoPor: { select: { id: true, nome: true } },
        confirmadoPor: { select: { id: true, nome: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return NextResponse.json({ success: true, data: pedidos });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro ao listar pedidos de depósito:', error);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
