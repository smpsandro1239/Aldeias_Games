import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { createUserSchema } from '@/lib/validations';
import bcrypt from 'bcryptjs';
import { getPaginationFromRequest, createPagination, createPaginatedResponse } from '@/lib/pagination';

export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const aldeiaId = searchParams.get('aldeiaId');
    const { page, limit } = getPaginationFromRequest(request);

    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (user.role === 'aldeia_admin') {
      where.aldeiaId = user.aldeiaId;
    } else if (aldeiaId) {
      where.aldeiaId = aldeiaId;
    }

    const { skip, take } = createPagination(page, limit);

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          nome: true,
          email: true,
          telefone: true,
          role: true,
          aldeiaId: true,
          vaultPinEnabled: true,
          comissaoAtiva: true,
          emailVerificado: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.user.count({ where }),
    ]);

    return NextResponse.json(createPaginatedResponse(users, total, page, limit));
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminUser = await getFullUserFromRequest(request);

    if (!adminUser) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(adminUser.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const body = await request.json();
    const validation = createUserSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json({ error: 'Dados inválidos', details: validation.error.issues }, { status: 400 });
    }

    const data = validation.data;

    if (adminUser.role === 'aldeia_admin') {
      if (data.role === 'super_admin') {
         return NextResponse.json({ error: 'Não pode criar super_admin' }, { status: 403 });
      }
      data.aldeiaId = adminUser.aldeiaId as string;
    }

    // Validação de aldeia obrigatória para certos papéis
    if ((data.role === 'vendedor' || data.role === 'aldeia_admin') && !data.aldeiaId) {
      return NextResponse.json(
        { error: 'Vendedores e administradores de aldeia devem estar vinculados a uma aldeia' },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) {
      return NextResponse.json({ error: 'Email já registado' }, { status: 400 });
    }

    // Validate aldeiaId references an existing aldeia
    if (data.aldeiaId) {
      const aldeiaExists = await prisma.aldeia.findUnique({
        where: { id: data.aldeiaId },
        select: { id: true }
      });
      if (!aldeiaExists) {
        return NextResponse.json({ error: 'Aldeia não encontrada' }, { status: 400 });
      }
    }

    const hashedPassword = await bcrypt.hash(data.password, 10);

    const newUser = await prisma.user.create({
      data: {
        nome: data.nome,
        email: data.email,
        password: hashedPassword,
        telefone: data.telefone,
        role: data.role as any,
        aldeiaId: data.aldeiaId,
      },
      select: { id: true, nome: true, email: true, role: true, aldeiaId: true }
    });

    return NextResponse.json({ success: true, data: newUser }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
