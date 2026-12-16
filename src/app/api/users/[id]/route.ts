import { NextRequest, NextResponse } from 'next/server';
import { Prisma, RoleName } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { logCRUD as logAudit } from '@/lib/audit';

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const adminUser = await getFullUserFromRequest(request);
    
    if (!adminUser) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(adminUser.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const targetUser = await prisma.user.findUnique({
      where: { id },
      select: { id: true, nome: true, email: true, telefone: true, role: true, aldeiaId: true, deletedAt: true }
    });

    if (!targetUser || targetUser.deletedAt) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });

    if (adminUser.role === 'aldeia_admin' && adminUser.aldeiaId !== targetUser.aldeiaId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    return NextResponse.json({ data: targetUser });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const adminUser = await getFullUserFromRequest(request);
    
    if (!adminUser) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(adminUser.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser || targetUser.deletedAt) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });

    if (adminUser.role === 'aldeia_admin' && adminUser.aldeiaId !== targetUser.aldeiaId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }

    const body = await request.json();
    const updateData: Prisma.UserUpdateInput = {};
    if (body.nome) updateData.nome = body.nome;
    if (body.telefone !== undefined) updateData.telefone = body.telefone;
    if (body.role) {
       if (adminUser.role === 'aldeia_admin' && body.role === 'super_admin') {
         return NextResponse.json({ error: 'Proibido' }, { status: 403 });
       }
       updateData.role = body.role;
    }
    if (body.aldeiaId !== undefined && adminUser.role !== 'super_admin') {
      return NextResponse.json(
        { error: 'Apenas o Super Admin pode alterar a aldeia de um utilizador' },
        { status: 403 }
      );
    }

    if (body.aldeiaId !== undefined && adminUser.role === 'super_admin') {
      const newAldeiaId = typeof body.aldeiaId === 'string' ? body.aldeiaId.trim() : '';
      const motivo = typeof body.motivo === 'string' ? body.motivo.trim() : '';

      if (!newAldeiaId) {
        return NextResponse.json({ error: 'A aldeia de destino é obrigatória' }, { status: 400 });
      }
      if (!motivo) {
        return NextResponse.json({ error: 'O motivo da mudança é obrigatório' }, { status: 400 });
      }
      if (targetUser.role !== 'user' || (body.role !== undefined && body.role !== 'user')) {
        return NextResponse.json({ error: 'A migração de aldeia só é permitida para jogadores' }, { status: 400 });
      }

      if (targetUser.aldeiaId !== newAldeiaId) {
        const migration = await prisma.$transaction(async (tx) => {
          const current = await tx.user.findUnique({
            where: { id },
            select: { id: true, aldeiaId: true, saldoCents: true, role: true, deletedAt: true },
          });
          if (!current || current.deletedAt || current.role !== 'user' || !current.aldeiaId) {
            return { status: 404 as const, error: 'Jogador não encontrado ou sem aldeia de origem válida' };
          }

          if (current.saldoCents > 0) {
            return { status: 400 as const, error: 'Esvazie o saldo antes de mover o jogador' };
          }
          if (current.saldoCents !== 0) {
            return { status: 400 as const, error: 'O saldo do jogador tem de ser exactamente zero antes da mudança' };
          }

          const pendingCount = await tx.participacao.count({
            where: {
              userId: id,
              estadoPagamento: { in: ['pendente', 'processando'] },
            },
          });
          if (pendingCount > 0) {
            return { status: 400 as const, error: 'Existem participações pendentes ou em processamento' };
          }

          const destination = await tx.aldeia.findUnique({
            where: { id: newAldeiaId },
            select: { id: true },
          });
          if (!destination) {
            return { status: 400 as const, error: 'A aldeia de destino não existe' };
          }

          const updateResult = await tx.user.updateMany({
            where: {
              id,
              aldeiaId: current.aldeiaId,
              saldoCents: 0,
              deletedAt: null,
              role: 'user',
            },
            data: {
              aldeiaId: newAldeiaId,
              ...(body.nome ? { nome: body.nome } : {}),
              ...(body.telefone !== undefined ? { telefone: body.telefone } : {}),
              ...(body.comissaoAtiva !== undefined ? { comissaoAtiva: body.comissaoAtiva } : {}),
            },
          });
          if (updateResult.count !== 1) {
            return { status: 409 as const, error: 'O jogador foi alterado durante a operação; tente novamente' };
          }

          const memberRole = await tx.role.upsert({
            where: { name: RoleName.MEMBRO },
            create: { name: RoleName.MEMBRO, description: 'Membro de aldeia' },
            update: {},
          });
          await tx.userAldeiaRole.deleteMany({ where: { userId: id } });
          await tx.userAldeiaRole.create({
            data: { userId: id, aldeiaId: newAldeiaId, roleId: memberRole.id },
          });
          await tx.userPermission.deleteMany({
            where: { userId: id, aldeiaId: { not: null } },
          });

          await tx.auditLog.create({
            data: {
              userId: adminUser.id,
              aldeiaId: newAldeiaId,
              action: 'USER_ALD_EIA_MIGRATION',
              resource: 'user',
              resourceId: id,
              metadata: {
                aldeiaOrigem: current.aldeiaId,
                aldeiaDestino: newAldeiaId,
                motivo,
                adminId: adminUser.id,
              },
              ip: request.headers.get('x-forwarded-for') || 'unknown',
              userAgent: request.headers.get('user-agent') || 'unknown',
            },
          });

          const updated = await tx.user.findUniqueOrThrow({
            where: { id },
            select: { id: true, nome: true, email: true, role: true, aldeiaId: true },
          });
          return { status: 200 as const, data: updated };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

        if ('error' in migration) {
          return NextResponse.json({ error: migration.error }, { status: migration.status });
        }
        return NextResponse.json({ success: true, data: migration.data });
      }
    }
    if (body.comissaoAtiva !== undefined) {
       updateData.comissaoAtiva = body.comissaoAtiva;
    }

     const updated = await prisma.user.update({
       where: { id },
       data: updateData,
       select: { id: true, nome: true, email: true, role: true, aldeiaId: true }
     });

      // Audit log for user update
      await logAudit(
        adminUser.id,
        'update',
        'user',
        id,
        {
          old: { nome: targetUser.nome, role: targetUser.role, aldeiaId: targetUser.aldeiaId },
          new: { nome: updated.nome, role: updated.role, aldeiaId: updated.aldeiaId }
        },
        request.headers.get('x-forwarded-for') || 'unknown',
        request.headers.get('user-agent') || 'unknown'
      );

     return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const adminUser = await getFullUserFromRequest(request);
    
    if (!adminUser) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const denied = await requirePermission(adminUser.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser || targetUser.deletedAt) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });

    if (adminUser.role === 'aldeia_admin' && adminUser.aldeiaId !== targetUser.aldeiaId) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 });
    }
    
    if (adminUser.id === id) {
      return NextResponse.json({ error: 'Não pode eliminar o próprio utilizador' }, { status: 400 });
    }

     // A remoção administrativa desactiva a conta; não apaga ledger financeiro,
     // participações, comissões, vendas ou movimentos de caixa.
     const deletedAt = new Date();
     await prisma.$transaction(async (tx) => {
       const result = await tx.user.updateMany({
         where: { id, deletedAt: null },
         data: {
           deletedAt,
           deletedReason: 'Desactivado por administrador',
         },
       });
       if (result.count !== 1) {
         throw new Error('A conta já foi desactivada ou deixou de existir');
       }
       await tx.refreshToken.updateMany({
         where: { userId: id, revoked: false },
         data: { revoked: true },
       });
     });

      // Audit log
      await logAudit(
        adminUser.id,
        'delete',
        'user',
        id,
        { nome: targetUser.nome, email: targetUser.email, role: targetUser.role },
        request.headers.get('x-forwarded-for') || 'unknown',
        request.headers.get('user-agent') || 'unknown'
      );

     return NextResponse.json({
       success: true,
       message: 'Utilizador desactivado. O histórico financeiro foi preservado.',
     });
  } catch (error) {
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
