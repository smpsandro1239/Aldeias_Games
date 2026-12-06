import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getFullUserFromRequest } from '@/lib/auth';
import { requirePermission } from '@/lib/rbac/checkPermission';
import { fromCents, hasExactCents, toCents } from '@/lib/money';

export async function POST(request: NextRequest) {
  let idempotency: { scope: string; key: string; requestHash: string } | null = null;
  try {
    const user = await getFullUserFromRequest(request);

    // FIX (segurança): validação estrita do payload financeiro com Zod.
    // Antes, `valor` era aceite sem verificação de tipo/faixa — NaN, strings,
    // objetos ou valores absurdos podiam chegar diretamente às operações de
    // saldo (injecção financeira). Agora: número finito, precisão máxima de
    // dois decimais em euros, |valor| <= 100000 e campos limitados.
    const { z } = await import('zod');
    const adjustSchema = z.object({
      userId: z.string().min(1).max(64).optional(),
      valor: z.number().finite().refine((v) => hasExactCents(v), { message: 'valor deve ter no máximo duas casas decimais' }).refine((v) => Math.abs(v) <= 100000, { message: 'valor fora da faixa permitida' }),
      tipo: z.enum(['credito', 'debito', 'entrega_admin', 'ajuste', 'carregamento']),
      descricao: z.string().max(500).optional(),
      aldeiaId: z.string().max(64).optional(),
    });
    const parsed = adjustSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Dados inválidos', details: parsed.error.flatten() }, { status: 400 });
    }
    const { userId: bodyUserId, valor, tipo, descricao, aldeiaId: bodyAldeiaId } = parsed.data;

    if (!user) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const denied = await requirePermission(user.id, 'MANAGE_ALDEIA');
    if (denied) return denied;

    const targetUserId = bodyUserId || user.id;
    const aldeiaId = bodyAldeiaId || user.aldeiaId;

    // Idempotency key (optional)
    const idempotencyKey = request.headers.get('Idempotency-Key') || request.headers.get('idempotency-key');
    if (idempotencyKey) {
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ targetUserId, valor, tipo, descricao, aldeiaId }))
        .digest('hex');
      idempotency = { scope: `wallet-adjust:${user.id}`, key: idempotencyKey, requestHash };
    }

    const result = await prisma.$transaction(async (tx) => {
      if (idempotency) {
        const existing = await tx.posOperation.findUnique({
          where: { scope_key: { scope: idempotency.scope, key: idempotency.key } },
        });
        if (existing) {
          if (existing.requestHash !== idempotency.requestHash) {
            throw new Error('IDEMPOTENCY_CONFLICT');
          }
          return JSON.parse(existing.responseBody || '{}');
        }
      }

      const targetUser = await tx.user.findUnique({ where: { id: targetUserId } });
      if (!targetUser) throw new Error('USER_NOT_FOUND');

      const delta = tipo === 'debito' ? -valor : valor;
      const deltaCents = toCents(delta);

      if (deltaCents < 0) {
        const debited = await tx.user.updateMany({
          where: { id: targetUserId, saldo: { gte: fromCents(-deltaCents) } },
          data: { saldo: { decrement: fromCents(-deltaCents) } },
        });
        if (debited.count === 0) throw new Error('SALDO_INSUFICIENTE');
      } else if (deltaCents > 0) {
        await tx.user.update({
          where: { id: targetUserId },
          data: { saldo: { increment: fromCents(deltaCents) } },
        });
      }

      const updatedUser = await tx.user.findUnique({ where: { id: targetUserId } });
      if (!updatedUser) throw new Error('USER_NOT_FOUND');

      const valorAntes = fromCents(toCents(updatedUser.saldo) - deltaCents);

      const transacao = await tx.transacao.create({
        data: {
          userId: targetUserId,
          valor: fromCents(deltaCents),
          tipo: tipo === 'debito' ? 'ajuste_debito' : tipo === 'credito' ? 'ajuste_credito' : tipo,
          descricao: descricao || `Ajuste de saldo (${tipo}) por admin`,
          referencia: aldeiaId || undefined,
        },
      });

      const response = {
        success: true,
        data: {
          userId: targetUserId,
          valorAntes,
          valorDepois: updatedUser.saldo,
          delta: fromCents(deltaCents),
          transacaoId: transacao.id,
        },
      };

      if (idempotency) {
        await tx.posOperation.create({
          data: {
            scope: idempotency.scope,
            key: idempotency.key,
            requestHash: idempotency.requestHash,
            responseBody: JSON.stringify(response),
          },
        });
      }

      return response;
    });

    return NextResponse.json(result);
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    if (error.message === 'SALDO_INSUFICIENTE') {
      return NextResponse.json({ error: 'Saldo insuficiente' }, { status: 400 });
    }
    if (error.message === 'USER_NOT_FOUND') {
      return NextResponse.json({ error: 'Utilizador não encontrado' }, { status: 404 });
    }
    if (error.message === 'IDEMPOTENCY_CONFLICT') {
      return NextResponse.json({ error: 'Conflito de idempotência' }, { status: 409 });
    }
    console.error('Erro no ajuste de wallet:', error);
    return NextResponse.json({ error: 'Erro interno do servidor' }, { status: 500 });
  }
}
