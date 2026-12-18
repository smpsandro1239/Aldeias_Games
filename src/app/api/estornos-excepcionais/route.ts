import { NextRequest, NextResponse } from 'next/server';
import { EstornoExcepcionalEstado, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    if (!['vendedor', 'aldeia_admin', 'super_admin'].includes(user.role)) {
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    }

    const params = new URL(request.url).searchParams;
    const estadoParam = params.get('estado');
    if (estadoParam && !Object.values(EstornoExcepcionalEstado).includes(estadoParam as EstornoExcepcionalEstado)) {
      return NextResponse.json({ error: 'Filtro estado inválido' }, { status: 400 });
    }
    const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get('pageSize') ?? '20', 10) || 20));
    const requestedAldeia = params.get('aldeiaId');
    if (user.role !== 'super_admin' && !user.aldeiaId) {
      return NextResponse.json({ error: 'Utilizador sem aldeia associada' }, { status: 403 });
    }

    const where: Prisma.EstornoExcepcionalWhereInput = {
      ...(estadoParam ? { estado: estadoParam as EstornoExcepcionalEstado } : {}),
      ...(user.role === 'super_admin'
        ? (requestedAldeia ? { aldeiaId: requestedAldeia } : {})
        : { aldeiaId: user.aldeiaId as string }),
      ...(params.get('responsavelId') ? { responsavelResolucaoId: params.get('responsavelId') as string } : {}),
    };
    const sort = params.get('ordenarPor') === 'estadoAtualizadoEm'
      ? { estadoAtualizadoEm: 'desc' as const }
      : { criadoEm: 'desc' as const };
    const [items, total] = await Promise.all([
      prisma.estornoExcepcional.findMany({
        where,
        orderBy: sort,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { transicoes: { orderBy: { createdAt: 'asc' } } },
      }),
      prisma.estornoExcepcional.count({ where }),
    ]);

    return NextResponse.json({ items, total, page, pageSize });
  } catch (error) {
    console.error('Erro ao listar estornos excepcionais:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
