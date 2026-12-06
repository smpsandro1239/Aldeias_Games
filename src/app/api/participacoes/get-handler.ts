import { NextRequest, NextResponse } from 'next/server';
import { randomUUID, createHash } from 'node:crypto';
import { sanitizeObject } from '@/lib/sanitization';
import { escapeHtml } from '@/lib/utils';
import { prisma } from '@/lib/db';
import { fromCents, mulCents, toCents } from '@/lib/money';
import { getFullUserFromRequest } from '@/lib/auth';
import { createParticipacaoSchema } from '@/lib/validations';
import { getPaginationFromRequest, createPaginatedResponse } from '@/lib/pagination';
import { sendTicketEmail } from '@/lib/email';
import { executeWithRetry } from '@/lib/transaction-retry';
import { createLogger, extractRequestContext } from '@/lib/logger';
import { isMethodAllowed } from '@/lib/payment-commissions';
import { resolvePermissions } from '@/lib/rbac/resolvePermissions';
import { requireAnyOfPermissions } from '@/lib/rbac/checkPermission';
import { Prisma } from '@prisma/client';

import { getGameHandler } from './_lib';
import { sanitizeScratchParticipation } from './_lib/security';

function stableSerialize(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(",")}}`;
}

function buildParticipacaoResponse(
  participacoes: any[],
  valorTotal: number,
  stripeOperationId: string | null
) {
  const safeParticipacoes = participacoes.map((participacao) =>
    sanitizeScratchParticipation(participacao)
  );
  const participacao = safeParticipacoes.length === 1 ? (() => {
    const p = safeParticipacoes[0];
    try {
      const dados = typeof p.dadosParticipacao === "string"
        ? JSON.parse(p.dadosParticipacao)
        : p.dadosParticipacao;
      return { ...p, grid: dados?.grid || null, hasWin: dados?.hasWin || false };
    } catch {
      return p;
    }
  })() : safeParticipacoes;

  return {
    success: true,
    participacao,
    valorTotal,
    ...(stripeOperationId ? { paymentOperationId: stripeOperationId } : {}),
  };
}

async function replayPosOperation(operation: {
  response: Prisma.JsonValue | null;
  statusCode: number | null;
}) {
  const stored = operation.response as {
    participacaoIds?: unknown;
    valorTotal?: unknown;
    stripeOperationId?: unknown;
  } | null;
  const ids = stored?.participacaoIds;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every((id): id is string => typeof id === "string") ||
    typeof stored?.valorTotal !== "number" ||
    (stored.stripeOperationId !== null && stored.stripeOperationId !== undefined &&
      typeof stored.stripeOperationId !== "string")
  ) {
    return NextResponse.json(
      { error: "Não foi possível reconstruir a resposta da operação POS." },
      { status: 409 }
    );
  }

  const records = await prisma.participacao.findMany({
    where: { id: { in: ids } },
    include: {
      jogo: { select: { id: true, nome: true, tipo: true, preco: true, configuracao: true } },
    },
  });
  const byId = new Map(records.map((record) => [record.id, record]));
  const ordered = ids.map((id) => byId.get(id)).filter((record) => record !== undefined);
  if (ordered.length !== ids.length) {
    return NextResponse.json(
      { error: "A operação POS foi registada, mas os registos associados já não estão disponíveis." },
      { status: 409 }
    );
  }

  const responseBody = buildParticipacaoResponse(
    ordered,
    stored.valorTotal,
    typeof stored.stripeOperationId === "string" ? stored.stripeOperationId : null
  );
  return NextResponse.json(responseBody, { status: operation.statusCode || 201 });
}

// GET - Listar participações
export async function GET(request: NextRequest) {
  try {
    const user = await getFullUserFromRequest(request);

    if (!user) {
      return NextResponse.json(
        { error: 'Não autorizado' },
        { status: 401 }
      );
    }

    // A consulta de participações inclui dados pessoais e financeiros.
    // O papel legado não substitui a capacidade explícita no tenant.
    if (user.role === 'aldeia_admin' || user.role === 'vendedor') {
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Utilizador sem aldeia atribuída' }, { status: 403 });
      }
      const permissions = await resolvePermissions(user.id, user.aldeiaId);
      const allowed = user.role === 'aldeia_admin'
        ? permissions.hasPermission('MANAGE_ALDEIA') || permissions.hasPermission('VIEW_VENDAS')
        : permissions.hasPermission('EXECUTE_VENDA') || permissions.hasPermission('VIEW_VENDAS');
      if (!allowed) {
        return NextResponse.json({ error: 'Permissão insuficiente para consultar participações' }, { status: 403 });
      }
    }

    const { page, limit } = getPaginationFromRequest(request);
    const skip = (page - 1) * limit;

     const url = new URL(request.url);
     const jogoId = url.searchParams.get('jogoId');
     const userId = url.searchParams.get('userId');
     const estadoPagamento = url.searchParams.get('estadoPagamento') as any || undefined;
     const ganhador = url.searchParams.get('ganhador');

     // Construir where
     let where: Record<string, unknown> = {};

     if (jogoId) {
       where.jogoId = jogoId;
     }

     if (estadoPagamento) {
       where.estadoPagamento = estadoPagamento;
     }

     if (ganhador === 'true' || ganhador === 'false') {
       where.ganhador = ganhador === 'true';
     }

     const aldeiaId = url.searchParams.get('aldeiaId');

     if (aldeiaId) {
       if (user.role === 'super_admin') {
         const jogosData = await prisma.jogo.findMany({
           where: { evento: { aldeiaId } },
           select: { id: true },
         });
         where = {
           ...where,
           jogoId: { in: jogosData.map((j: { id: string }) => j.id) },
         };
       } else if (user.role === 'aldeia_admin') {
         if (aldeiaId !== user.aldeiaId) {
           return NextResponse.json(
             { error: 'Não autorizado a consultar participações de outra aldeia' },
             { status: 403 }
           );
         }
       } else {
         return NextResponse.json(
           { error: 'Não autorizado' },
           { status: 403 }
         );
       }
     }

    if (user.role === 'super_admin') {
      if (userId) {
        where.userId = userId;
      }
    } else if (user.role === 'aldeia_admin') {
      const permissionDenied = await requireAnyOfPermissions(
        user.id,
        ['MANAGE_ALDEIA', 'VIEW_VENDAS'],
        user.aldeiaId ?? undefined
      );
      if (permissionDenied) return permissionDenied;

      const jogos = await prisma.jogo.findMany({
        where: {
          evento: {
            aldeiaId: user.aldeiaId as string,
          },
        },
        select: { id: true },
      });
      const jogoIds = jogos.map((j: { id: string }) => j.id);
      
      if (userId) {
        where = {
          ...where,
          AND: [
            { jogoId: { in: jogoIds } },
            { userId },
          ],
        };
      } else {
        where.jogoId = { in: jogoIds };
      }
    } else if (user.role === 'vendedor') {
      if (!user.aldeiaId) {
        return NextResponse.json({ error: 'Vendedor sem aldeia atribuída' }, { status: 403 });
      }
      const permissionDenied = await requireAnyOfPermissions(
        user.id,
        ['VIEW_VENDAS', 'EXECUTE_VENDA'],
        user.aldeiaId
      );
      if (permissionDenied) return permissionDenied;

      where.vendedorId = user.id;
    } else {
      const orConditions: Prisma.ParticipacaoWhereInput[] = [{ userId: user.id }];
      if (user.emailVerificado && user.email) {
        orConditions.push({ emailCliente: user.email });
      }
      where.OR = orConditions;
    }

    if (ganhador === 'true' || ganhador === 'false') {
      const existingAnd = where.AND;
      const andConditions = Array.isArray(existingAnd)
        ? existingAnd
        : existingAnd
          ? [existingAnd]
          : [];
      where = {
        ...where,
        AND: [
          ...andConditions,
          {
            OR: [
              { jogo: { is: { tipo: { not: 'raspadinha' } } } },
              { revelado: true },
            ],
          },
        ],
      };
    }

    const [participacoes, total] = await Promise.all([
      prisma.participacao.findMany({
        where,
        select: {
          id: true,
          valorPago: true,
          metodoPagamento: true,
          estadoPagamento: true,
          jogoId: true,
          userId: true,
          vendedorId: true,
          nomeCliente: true,
          telefoneCliente: true,
          emailCliente: true,
          ganhador: true,
          premioEntregue: true,
          createdAt: true,
          dadosParticipacao: true,
          hashParticipacao: true,
          hashRaspe: true,
          dadosVerificacao: true,
          seedRaspe: true,
          resultadoRaspe: true,
          revelado: true,
          dataRevelacao: true,
          grelhaId: true,
          user: {
            select: {
              id: true,
              nome: true,
              email: true,
            },
          },
          vendedor: {
            select: {
              id: true,
              nome: true,
            },
          },
          jogo: {
            select: {
              id: true,
              nome: true,
              tipo: true,
              preco: true,
              sorteado: true,
              dataSorteio: true,
              premioId: true,
              evento: {
                select: {
                  id: true,
                  nome: true,
                  aldeia: {
                    select: {
                      id: true,
                      nome: true,
                    },
                  },
                },
              },
              premios: {
                select: {
                  id: true,
                  nome: true,
                  ordem: true,
                  valorDinheiroAlternative: true,
                },
                orderBy: { ordem: 'asc' },
              },
            },
          },
          alteracoes: {
            select: {
              id: true,
              tipoAlteracao: true,
              dadosAnteriores: true,
              motivo: true,
              ip: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  nome: true,
                  email: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.participacao.count({ where }),
    ]);

    return NextResponse.json(
      createPaginatedResponse(
        participacoes.map((participacao) => sanitizeScratchParticipation(participacao)),
        total,
        page,
        limit
      )
    );
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error('Erro ao listar participações:', error);
    const errMsg = error instanceof Error ? error.message : 'Erro desconhecido';
    return NextResponse.json(
      { error: 'Erro interno do servidor', details: errMsg },
      { status: 500 }
    );
  }
}
