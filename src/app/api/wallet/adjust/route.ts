import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { fromCents } from '@/lib/money';

const MAX_ADJUSTMENT_CENTS = 10_000_000;

export async function POST(request: NextRequest) {
  let idempotency: { scope: string; key: string; requestHash: string } | null = null;

  try {
    const user = await getFullUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

    const { z } = await import('zod');
    const adjustSchema = z.object({
      userId: z.string().min(1).max(64).optional(),
      valorCents: z.number().int().safe().refine(
        (value) => value !== 0 && Math.abs(value) <= MAX_ADJUSTMENT_CENTS,
        { message: 'valorCents fora da faixa permitida' },
      ),
      tipo: z.enum(['credito', 'debito', 'entrega_admin', 'ajuste', 'carregamento']),
      descricao: z.string().max(500).optional(),
      aldeiaId: z.string().max(64).optional(),
    });
    const parsed = adjustSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Dados inválidos', details: parsed.error.flatten() }, { status: 400 });
    }
    const { userId, valorCents, tipo, descricao, aldeiaId } = parsed.data;

    const isVendorDelivery = tipo === 'entrega_admin' && user.role === 'vendedor';
    if (!isVendorDelivery) {
      const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
      if (denied) return denied;
    }

    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim() || '';
    if (idempotencyKey) {
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
        return NextResponse.json({ error: 'Chave de idempotência inválida' }, { status: 400 });
      }
      const scope = `wallet-adjust:${user.id}`;
      const requestHash = createHash('sha256').update(JSON.stringify({
        userId: user.id,
        targetUserId: userId || null,
        valorCents,
        tipo,
        descricao: descricao || null,
        aldeiaId: aldeiaId || null,
      })).digest('hex');
      idempotency = { scope, key: idempotencyKey, requestHash };
      const existing = await prisma.posOperation.findUnique({
        where: { scope_key: { scope, key: idempotencyKey } },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return NextResponse.json({ error: 'Chave de idempotência já utilizada com dados diferentes' }, { status: 409 });
        }
        if (!existing.response || !existing.statusCode) {
          return NextResponse.json(
            { error: 'Operação ainda em processamento; repita a mesma chave' },
            { status: 409, headers: { 'Retry-After': '1' } },
          );
        }
        return NextResponse.json(existing.response, { status: existing.statusCode });
      }
    }

    const saveIdempotency = async (tx: any, response: Prisma.InputJsonValue) => {
      if (!idempotency) return;
      await tx.posOperation.create({
        data: {
          scope: idempotency.scope,
          key: idempotency.key,
          requestHash: idempotency.requestHash,
          response,
          statusCode: 200,
        },
      });
    };

    if (isVendorDelivery) {
      if (valorCents >= 0) {
        return NextResponse.json({ error: 'valorCents deve ser negativo para entrega' }, { status: 400 });
      }
      const targetAldeiaId = user.aldeiaId;
      if (!targetAldeiaId || (aldeiaId && aldeiaId !== targetAldeiaId)) {
        return NextResponse.json(
          { error: 'A aldeia da entrega não corresponde à sessão do vendedor' },
          { status: 403 },
        );
      }

      const debitCents = Math.abs(valorCents);
      let result: { saldoCents: number };
      try {
        result = await prisma.$transaction(async (tx) => {
          const debit = await tx.user.updateMany({
            where: {
              id: user.id,
              aldeiaId: targetAldeiaId,
              deletedAt: null,
              saldoCents: { gte: debitCents },
            },
            data: { saldoCents: { decrement: debitCents } },
          });
          if (debit.count !== 1) throw new Error('SALDO_INSUFICIENTE_OU_ALDEIA_DIVERGENTE');

          const updatedUser = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
          await tx.transacao.create({
            data: {
              valorCents,
              tipo: 'transferencia_vendedor_admin',
              descricao: descricao || 'Entrega de dinheiro à aldeia',
              userId: user.id,
              dadosAdicionais: {
                aldeiaId: targetAldeiaId,
                entregaConfirmada: false,
              },
            },
          });

          const response = {
            success: true,
            message: `Entregue ${fromCents(debitCents)}€ com sucesso`,
            novoSaldo: fromCents(updatedUser.saldoCents),
          };
          await saveIdempotency(tx, response);
          return { saldoCents: updatedUser.saldoCents };
        });
      } catch (error) {
        if (error instanceof Error && error.message === 'SALDO_INSUFICIENTE_OU_ALDEIA_DIVERGENTE') {
          return NextResponse.json({ error: 'Saldo insuficiente ou aldeia inválida' }, { status: 400 });
        }
        throw error;
      }

      try {
        const adminUsers = await prisma.user.findMany({
          where: { aldeiaId: targetAldeiaId, role: 'aldeia_admin' },
          select: { id: true },
        });
        await Promise.all(adminUsers.map((admin) => prisma.notificacao.create({
          data: {
            userId: admin.id,
            tipo: 'sistema',
            titulo: 'Dinheiro Recebido',
            mensagem: `O vendedor ${user.nome} entregou ${fromCents(debitCents)}€ à aldeia.`,
          },
        })));
      } catch (notificationError) {
        console.error('Entrega registada; falhou apenas a notificação aos administradores:', notificationError);
      }

      return NextResponse.json({
        success: true,
        message: `Entregue ${fromCents(debitCents)}€ com sucesso`,
        novoSaldo: fromCents(result.saldoCents),
      });
    }

    if (tipo === 'entrega_admin') {
      return NextResponse.json(
        { error: 'Tipo de movimento não permitido para ajuste administrativo' },
        { status: 400 },
      );
    }
    if (!userId || valorCents <= 0) {
      return NextResponse.json({ error: 'Dados inválidos: userId e valorCents positivo são obrigatórios' }, { status: 400 });
    }
    if (!descricao || descricao.trim().length < 3) {
      return NextResponse.json(
        { error: 'Motivo/descrição é obrigatório para ajustes de saldo' },
        { status: 400 },
      );
    }

    const tipoTransacao = tipo === 'carregamento'
      ? 'carregamento_saldo'
      : tipo === 'debito'
        ? 'levantamento'
        : 'deposito';
    const deltaCents = tipo === 'debito' ? -valorCents : valorCents;

    const targetUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!targetUser) return NextResponse.json({ error: 'Utilizador não encontrado' }, { status: 404 });
    if (user.role !== 'super_admin' &&
        (!targetUser.aldeiaId || targetUser.aldeiaId !== user.aldeiaId)) {
      return NextResponse.json(
        { error: 'Não pode ajustar o saldo de um utilizador de outra aldeia' },
        { status: 403 },
      );
    }

    type WalletAdjustmentResult = {
      updatedUser: Awaited<ReturnType<typeof prisma.user.findUniqueOrThrow>>;
      transacao: Awaited<ReturnType<typeof prisma.transacao.create>>;
      saldoAntesCents: number;
      saldoDepoisCents: number;
    };
    let result: WalletAdjustmentResult;
    try {
      result = await prisma.$transaction(async (tx) => {
        const scopedWhere = user.role === 'super_admin'
          ? { id: userId, deletedAt: null }
          : { id: userId, aldeiaId: user.aldeiaId, deletedAt: null };
        const where = deltaCents < 0
          ? { ...scopedWhere, saldoCents: { gte: Math.abs(deltaCents) } }
          : scopedWhere;

        const updated = await tx.user.updateMany({
          where,
          data: { saldoCents: { increment: deltaCents } },
        });
        if (updated.count !== 1) {
          throw new Error(deltaCents < 0
            ? 'SALDO_INSUFICIENTE_OU_UTILIZADOR_ALTERADO'
            : 'UTILIZADOR_ALTERADO_DURANTE_AJUSTE');
        }

        const updatedUser = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        const saldoAntesCents = updatedUser.saldoCents - deltaCents;
        const saldoDepoisCents = updatedUser.saldoCents;
        const transacao = await tx.transacao.create({
          data: {
            valorCents: deltaCents,
            tipo: tipoTransacao,
            descricao,
            referencia: user.id,
            userId,
            dadosAdicionais: {
              auditTrail: {
                adminId: user.id,
                adminEmail: user.email,
                adminNome: user.nome,
                saldoAntesCents,
                saldoDepoisCents,
                valorAjusteCents: deltaCents,
                tipoAjuste: tipo,
                motivo: descricao,
                timestamp: new Date().toISOString(),
                ip: request.headers.get('x-forwarded-for') ||
                  request.headers.get('x-real-ip') || 'unknown',
              },
            },
          },
        });

        await saveIdempotency(tx, {
          success: true,
          message: 'Saldo ajustado com sucesso',
          data: {
            novoSaldo: fromCents(saldoDepoisCents),
            saldoAntes: fromCents(saldoAntesCents),
            saldoDepois: fromCents(saldoDepoisCents),
            transacaoId: transacao.id,
          },
        });
        return { updatedUser, transacao, saldoAntesCents, saldoDepoisCents };
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'SALDO_INSUFICIENTE_OU_UTILIZADOR_ALTERADO') {
        return NextResponse.json(
          { error: 'Saldo insuficiente ou utilizador alterado durante a operação' },
          { status: 400 },
        );
      }
      if (error instanceof Error && error.message === 'UTILIZADOR_ALTERADO_DURANTE_AJUSTE') {
        return NextResponse.json(
          { error: 'Utilizador não encontrado, anonimizado ou alterado durante a operação' },
          { status: 400 },
        );
      }
      throw error;
    }

    try {
      await prisma.notificacao.create({
        data: {
          userId,
          tipo: 'sistema',
          titulo: 'Saldo Ajustado',
          mensagem: `O seu saldo foi ajustado em ${deltaCents >= 0 ? '+' : ''}${fromCents(deltaCents).toFixed(2)}€ por um administrador. Motivo: ${descricao}`,
          dados: JSON.stringify({
            saldoAntesCents: result.saldoAntesCents,
            saldoDepoisCents: result.saldoDepoisCents,
            valorAjusteCents: deltaCents,
            tipoAjuste: tipo,
            motivo: descricao,
          }),
        },
      });
    } catch (notificationError) {
      console.error('Saldo ajustado; falhou apenas a notificação ao utilizador:', notificationError);
    }

    return NextResponse.json({
      success: true,
      message: 'Saldo ajustado com sucesso',
      data: {
        novoSaldo: fromCents(result.updatedUser.saldoCents),
        saldoAntes: fromCents(result.saldoAntesCents),
        saldoDepois: fromCents(result.saldoDepoisCents),
        transacaoId: result.transacao.id,
      },
    });
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
    if (code === 'P2002' && idempotency) {
      const existing = await prisma.posOperation.findUnique({
        where: { scope_key: { scope: idempotency.scope, key: idempotency.key } },
      });
      if (existing && existing.requestHash === idempotency.requestHash &&
          existing.response && existing.statusCode) {
        return NextResponse.json(existing.response, { status: existing.statusCode });
      }
      if (existing && existing.requestHash !== idempotency.requestHash) {
        return NextResponse.json(
          { error: 'Chave de idempotência já utilizada com dados diferentes' },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: 'Operação concorrente ainda em processamento; repita a mesma chave' },
        { status: 409, headers: { 'Retry-After': '1' } },
      );
    }
    console.error('Erro ao ajustar saldo:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
