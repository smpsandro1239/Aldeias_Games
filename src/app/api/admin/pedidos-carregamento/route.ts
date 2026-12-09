import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { requireAldeiaAccess } from '@/lib/auth/requireAldeiaAccess';
import { logger } from '@/lib/logger';
import { fromCents } from '@/lib/money';
import { getPaginationFromRequest, createPagination, createPaginatedResponse } from '@/lib/pagination';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const globalAdminRole = user.role === 'super_admin'
      ? null
      : await prisma.userGlobalRole.findFirst({
          where: { userId: user.id, role: { name: 'SUPER_ADMIN' } },
          select: { roleId: true },
        });
    const isSuperAdmin = user.role === 'super_admin' || Boolean(globalAdminRole?.roleId);
    if (!isSuperAdmin) {
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Âmbito de aldeia não resolvido' }, { status: 403 });
      }
      const tenantDenied = await requireAldeiaAccess(user.id, user.aldeiaId);
      if (tenantDenied) return tenantDenied;
    }
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', isSuperAdmin ? undefined : (user.aldeiaId ?? undefined));
    if (denied) return denied;

    const searchParams = request.nextUrl.searchParams;
    const estado = searchParams.get('estado');
    const { page, limit } = getPaginationFromRequest(request);

    const where: Prisma.PedidoCarregamentoWhereInput = {};

    if (estado && estado !== 'todos') {
      where.estado = estado as any;
    }

    if (!isSuperAdmin) where.aldeiaId = user.aldeiaId!;

    const { skip, take } = createPagination(page, limit);

    const [pedidos, total] = await Promise.all([
      prisma.pedidoCarregamento.findMany({
        where,
        include: {
          user: {
            select: { id: true, nome: true, email: true, telefone: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.pedidoCarregamento.count({ where }),
    ]);

    const data = pedidos.map((p) => ({
      id: p.id,
      valorCents: p.valorCents,
      valor: fromCents(p.valorCents),
      estado: p.estado,
      metodoPagamento: p.metodoPagamento || 'dinheiro',
      createdAt: p.createdAt,
      userId: p.userId,
      user: p.user,
      vendedorId: p.vendedorId || '',
      vendedor: null,
      confirmadosPorId: p.confirmadoPorId || '',
      confirmadosPor: null,
    }));

    return NextResponse.json(createPaginatedResponse(data, total, page, limit));
  } catch (error) {
    logger.error('Erro ao buscar pedidos de carregamento', { error });
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}