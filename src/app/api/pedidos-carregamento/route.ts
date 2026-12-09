import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { requireAldeiaAccess } from '@/lib/auth/requireAldeiaAccess';
import { getPaginationFromRequest, createPagination, createPaginatedResponse } from '@/lib/pagination';
import { executeWithRetry } from '@/lib/transaction-retry';
import { fromCents, hasExactCents } from '@/lib/money';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request) as any;
    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const url = new URL(request.url);
    const aldeiaId = url.searchParams.get('aldeiaId');
    const estado = url.searchParams.get('estado');
    const { page, limit } = getPaginationFromRequest(request);

    const where: Record<string, unknown> = {};

    const globalAdminRole = user.role === 'super_admin'
      ? null
      : await prisma.userGlobalRole.findFirst({
          where: { userId: user.id, role: { name: 'SUPER_ADMIN' } },
          select: { roleId: true },
        });
    const isSuperAdmin = user.role === 'super_admin' || Boolean(globalAdminRole?.roleId);
    if (isSuperAdmin) {
      // Acesso global deliberado.
    } else if (user.role === 'vendedor' && user.aldeiaId) {
      const tenantDenied = await requireAldeiaAccess(user.id, user.aldeiaId);
      if (tenantDenied) return tenantDenied;
      where.vendedorId = user.id;
      where.aldeiaId = user.aldeiaId;
    } else if (user.aldeiaId) {
      const tenantDenied = await requireAldeiaAccess(user.id, user.aldeiaId);
      if (tenantDenied) return tenantDenied;
      where.aldeiaId = user.aldeiaId;
    } else {
      return NextResponse.json({ error: 'Âmbito de aldeia não resolvido' }, { status: 403 });
    }

    if (aldeiaId && !isSuperAdmin && aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Acesso negado à aldeia solicitada' }, { status: 403 });
    }
    if (aldeiaId && isSuperAdmin) where.aldeiaId = aldeiaId;
    if (estado) where.estado = estado as any;

    const permissionDenied = await requireAnyOfPermissions(
      user.id,
      ['EXECUTE_VENDA', 'MANAGE_ALDEIA'],
      isSuperAdmin ? undefined : user.aldeiaId,
    );
    if (permissionDenied) return permissionDenied;

    const { skip, take } = createPagination(page, limit);

    const [pedidos, total] = await Promise.all([
      prisma.pedidoCarregamento.findMany({
        where,
        include: {
          user: { select: { id: true, nome: true, telefone: true } },
          vendedor: { select: { id: true, nome: true, telefone: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.pedidoCarregamento.count({ where }),
    ]);

    return NextResponse.json(createPaginatedResponse(pedidos, total, page, limit));
  } catch (error) {
    console.error('Erro ao listar pedidos:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request) as any;
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const body = await request.json();
    const { pedidoId, acao } = body; // acao: 'confirmar' | 'rejeitar'

    if (!pedidoId || !acao) {
      return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
    }

    const pedido = await prisma.pedidoCarregamento.findUnique({
      where: { id: pedidoId },
      include: {
        user: { select: { id: true, nome: true, telefone: true } },
        vendedor: { select: { id: true, nome: true, telefone: true } },
      },
    });

    if (!pedido) {
      return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }

    // O tenant é obtido exclusivamente do pedido persistido, nunca do body/query.
    if (user.role === 'super_admin') {
      // Excepção global explícita.
    } else if (user.role === 'vendedor') {
      if (pedido.vendedorId !== user.id || !user.aldeiaId || pedido.aldeiaId !== user.aldeiaId) {
        return NextResponse.json({ error: 'Não autorizado a confirmar este pedido' }, { status: 403 });
      }
      const tenantDenied = await requireAldeiaAccess(user.id, pedido.aldeiaId);
      if (tenantDenied) return tenantDenied;
    } else {
      const tenantDenied = await requireAldeiaAccess(user.id, pedido.aldeiaId);
      if (tenantDenied) return tenantDenied;
    }

    const permissionDenied = await requireAnyOfPermissions(
      user.id,
      ['EXECUTE_VENDA', 'MANAGE_ALDEIA'],
      user.role === 'super_admin' ? undefined : pedido.aldeiaId,
    );
    if (permissionDenied) return permissionDenied;

    if (acao !== 'confirmar' && acao !== 'rejeitar') {
      return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
    }
    if (pedido.estado !== 'pendente') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    if (acao === 'confirmar' && (!Number.isSafeInteger(pedido.valorCents) || pedido.valorCents <= 0)) {
      return NextResponse.json({ error: 'Valor de carregamento inválido' }, { status: 400 });
    }

    // A transição de estado e, na confirmação, o crédito e o movimento
    // financeiro são confirmados ou revertidos em conjunto.
    const pedidoAtualizado = await executeWithRetry(() =>
      prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const claim = await tx.pedidoCarregamento.updateMany({
          where: { id: pedidoId, aldeiaId: pedido.aldeiaId, estado: 'pendente' },
          data: {
            estado: acao === 'confirmar' ? 'confirmado' : 'cancelado',
            pagamentoConfirmado: acao === 'confirmar',
          },
        });
        if (claim.count !== 1) throw new Error('PEDIDO_JA_PROCESSADO');

        if (acao === 'confirmar') {
          await tx.transacao.create({
            data: {
              userId: pedido.userId,
              tipo: 'carregamento_saldo',
              valorCents: pedido.valorCents,
              descricao: 'Carregamento via vendedor confirmado',
              estado: 'concluido',
              dadosAdicionais: { pedidoId: pedido.id, vendedorId: pedido.vendedorId },
            },
          });
          await tx.user.update({
            where: { id: pedido.userId },
            data: { saldoCents: { increment: pedido.valorCents } },
          });
        }

        return tx.pedidoCarregamento.findUniqueOrThrow({ where: { id: pedidoId } });
      }),
    );

    // TODO: Enviar notificações ao utilizador
    // Notificar utilizador sobre resultado do pedido
    try {
      await (prisma.notificacao as any).create({
        data: {
          userId: pedido.userId,
          tipo: 'sistema',
          titulo: acao === 'confirmar' ? '✅ Carregamento Confirmado' : '❌ Carregamento Rejeitado',
          mensagem: acao === 'confirmar' 
            ? `O seu carregamento de €${fromCents(pedido.valorCents).toFixed(2)} foi confirmado pelo vendedor ${pedido.vendedor?.nome || 'desconhecido'}. O saldo foi adicionado à sua conta.`
            : `O seu pedido de carregamento de €${fromCents(pedido.valorCents).toFixed(2)} foi rejeitado pelo vendedor ${pedido.vendedor?.nome || 'desconhecido'}.`,
          estado: 'pendente',
          dadosAdicionais: {
            pedidoId: pedido.id,
            valorCents: pedido.valorCents,
            acao,
            vendedor: pedido.vendedor ? { 
              nome: pedido.vendedor.nome, 
              telefone: pedido.vendedor.telefone 
            } : null,
            user: {
              nome: pedido.user?.nome,
              telefone: pedido.user?.telefone
            }
          }
        }
      });
    } catch (error) {
      console.error('Erro ao criar notificação para utilizador:', error);
      // Don't fail the request if notification fails
    }

    return NextResponse.json({ 
      success: true, 
      data: pedidoAtualizado 
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'PEDIDO_JA_PROCESSADO') {
      return NextResponse.json({ error: 'Pedido já processado' }, { status: 400 });
    }
    console.error('Erro ao processar pedido:', error);
    const errMsg = error instanceof Error ? error.message : 'Erro desconhecido';
    return NextResponse.json({ error: 'Erro interno do servidor', details: errMsg }, { status: 500 });
  }
}