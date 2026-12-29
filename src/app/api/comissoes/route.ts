import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { hasExactCents } from '@/lib/money';

const commissionSchema = z.object({
  vendedorId: z.string().min(1).max(64),
  percentual: z.number().finite().min(0).max(50),
  metaVendas: z.number().finite().min(0).max(100000000).refine(hasExactCents, { message: 'A meta deve ter no máximo duas casas decimais' }).nullable().optional(),
  bonusMetaCents: z.number().int().min(0).max(100000000).nullable().optional(),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const url = new URL(request.url);
    const requestedVendedorId = url.searchParams.get('vendedorId');
    const where: Prisma.TransacaoWhereInput = { tipo: 'comissao' };

    if (user.role === 'vendedor') {
      // Um vendedor só consulta as próprias comissões; ignora qualquer ID do URL.
      where.userId = user.id;
    } else if (user.role === 'aldeia_admin') {
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Administrador sem aldeia associada' }, { status: 403 });
      }
      const denied = await requirePermission(user.id, 'MANAGE_ALDEIA', user.aldeiaId);
      if (denied) return denied;
      where.user = { is: { aldeiaId: user.aldeiaId, role: 'vendedor' } };
      if (requestedVendedorId) {
        where.AND = [{ userId: requestedVendedorId }];
      }
    } else if (user.role === 'super_admin') {
      const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
      if (denied) return denied;
      if (requestedVendedorId) where.userId = requestedVendedorId;
    } else {
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    }

    const [comissoes, estados] = await Promise.all([
      prisma.transacao.findMany({
        where,
        include: { user: { select: { id: true, nome: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.transacao.groupBy({
        by: ['estado'],
        where: { ...where, valorCents: { gt: 0 } },
        _sum: { valorCents: true },
      }),
    ]);
    const totals = new Map(estados.map((row) => [row.estado ?? 'sem_estado', row._sum.valorCents ?? 0]));
    const resumo = {
      pendenteCents: totals.get('pendente') ?? 0,
      disponivelCents: totals.get('disponivel') ?? 0,
      levantamentoPendenteCents: totals.get('levantamento_pendente') ?? 0,
      levantadaCents: totals.get('levantada') ?? 0,
      anuladaCents: totals.get('anulada') ?? 0,
      historicoSemEstadoCents: totals.get('sem_estado') ?? 0,
    };

    return NextResponse.json({
      success: true,
      data: {
        comissoes,
        resumo,
        totalComissao: resumo.pendenteCents + resumo.disponivelCents + resumo.levantamentoPendenteCents + resumo.levantadaCents,
      },
    });
  } catch (err: unknown) {
    console.error('Erro ao listar comissões:', err);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    if (user.role !== 'super_admin' && user.role !== 'aldeia_admin') {
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    }

    const denied = await requirePermission(
      user.id,
      'MANAGE_ALDEIA',
      user.role === 'aldeia_admin' ? user.aldeiaId ?? undefined : undefined,
    );
    if (denied) return denied;

    if (user.role === 'aldeia_admin' && !user.aldeiaId) {
      return NextResponse.json({ error: 'Administrador sem aldeia associada' }, { status: 403 });
    }

    const parsed = commissionSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dados inválidos', details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { vendedorId, percentual, metaVendas, bonusMetaCents } = parsed.data;
    const vendedor = await prisma.user.findUnique({
      where: { id: vendedorId },
      select: { id: true, role: true, aldeiaId: true, deletedAt: true },
    });

    if (!vendedor || vendedor.role !== 'vendedor' || vendedor.deletedAt) {
      return NextResponse.json({ error: 'Vendedor não encontrado ou inactivo' }, { status: 404 });
    }
    if (!vendedor.aldeiaId) {
      return NextResponse.json({ error: 'O vendedor não está associado a uma aldeia' }, { status: 409 });
    }
    if (user.role === 'aldeia_admin' && vendedor.aldeiaId !== user.aldeiaId) {
      return NextResponse.json({ error: 'Não pode configurar comissões de outra aldeia' }, { status: 403 });
    }

    // A chave única por vendedor impede configurações duplicadas mesmo sob concorrência.
    const comissao = await prisma.comissaoCents.upsert({
      where: { vendedorId },
      create: {
        vendedorId,
        percentual,
        metaVendas: metaVendas ?? null,
        bonusMetaCents: bonusMetaCents ?? null,
        aldeiaId: vendedor.aldeiaId,
      },
      update: {
        percentual,
        metaVendas: metaVendas ?? null,
        bonusMetaCents: bonusMetaCents ?? null,
        aldeiaId: vendedor.aldeiaId,
      },
    });

    return NextResponse.json({ success: true, data: comissao });
  } catch (err: unknown) {
    console.error('Erro ao configurar comissão:', err);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
