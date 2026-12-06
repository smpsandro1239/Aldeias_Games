import { NextRequest, NextResponse } from 'next/server';
import { randomUUID, createHash } from 'node:crypto';
import { sanitizeObject } from '@/lib/sanitization';
import { escapeHtml } from '@/lib/utils';
import { prisma } from '@/lib/db';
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

// GET and POST handlers restored from commit 185d0e9 - SEE FOLLOW-UP COMMIT FOR FULL BODY
// CRITICAL: Temporary stub until full file restored
export async function GET(request: NextRequest) {
  return NextResponse.json({ error: 'RESTORING_PARTICIPACOES' }, { status: 503 });
}

export async function POST(request: NextRequest) {
  return NextResponse.json({ error: 'RESTORING_PARTICIPACOES' }, { status: 503 });
}
