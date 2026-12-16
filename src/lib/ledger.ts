/**
 * Ledger compensations — estorno / reembolso / chargeback.
 * Valores sempre em integer cents.
 */
import type { Prisma, PrismaClient, TipoMovimento, TipoTransacao } from '@prisma/client';

type Tx = Prisma.TransactionClient | PrismaClient;

export type CreateMovimentoParams = {
  userId: string;
  valorCents: number;
  tipo: TipoTransacao;
  descricao?: string;
  referencia?: string;
  clientRequestId?: string;
  metodoPagamento?: string;
  dadosAdicionais?: Prisma.InputJsonValue;
  tipoMovimento?: TipoMovimento;
  movimentoOriginalId?: string;
};

export async function createMovimento(tx: Tx, params: CreateMovimentoParams) {
  if (!Number.isSafeInteger(params.valorCents)) {
    throw new Error('valorCents deve ser inteiro seguro');
  }
  return tx.transacao.create({
    data: {
      userId: params.userId,
      valorCents: params.valorCents,
      tipo: params.tipo,
      tipoMovimento: params.tipoMovimento ?? 'NORMAL',
      descricao: params.descricao,
      referencia: params.referencia,
      clientRequestId: params.clientRequestId,
      metodoPagamento: params.metodoPagamento,
      dadosAdicionais: params.dadosAdicionais,
      movimentoOriginalId: params.movimentoOriginalId,
      estado: 'concluido',
    },
  });
}

export type EstornoParams = {
  originalId: string;
  motivo: string;
  adminId?: string;
  clientRequestId?: string;
  tipoMovimento?: Extract<TipoMovimento, 'ESTORNO' | 'REEMBOLSO' | 'CHARGEBACK' | 'COMPENSACAO'>;
};

export async function estornar(tx: Tx, params: EstornoParams) {
  const original = await tx.transacao.findUnique({ where: { id: params.originalId } });
  if (!original) throw new Error('MOVIMENTO_ORIGINAL_NAO_ENCONTRADO');

  const tipoMovimento = params.tipoMovimento ?? 'ESTORNO';
  const clientRequestId = params.clientRequestId ?? `estorno:${params.originalId}:${tipoMovimento}`;

  const existing = await tx.transacao.findUnique({
    where: { userId_clientRequestId: { userId: original.userId, clientRequestId } },
  });
  if (existing) return { movimento: existing, duplicate: true as const };

  const valorCents = -original.valorCents;
  const movimento = await createMovimento(tx, {
    userId: original.userId,
    valorCents,
    tipo: original.tipo,
    tipoMovimento,
    movimentoOriginalId: original.id,
    descricao: params.motivo,
    clientRequestId,
    referencia: original.referencia ?? undefined,
    dadosAdicionais: {
      motivo: params.motivo,
      adminId: params.adminId ?? null,
      originalValorCents: original.valorCents,
    },
  });

  if (original.valorCents !== 0) {
    await tx.user.update({
      where: { id: original.userId },
      data: { saldoCents: { increment: valorCents } },
    });
  }

  if (params.adminId) {
    await tx.auditLog.create({
      data: {
        userId: params.adminId,
        action: `ledger.${tipoMovimento.toLowerCase()}`,
        resource: 'transacao',
        resourceId: movimento.id,
        metadata: {
          originalId: original.id,
          valorCents,
          motivo: params.motivo,
        },
      },
    });
  }

  return { movimento, duplicate: false as const };
}

export async function reembolsar(tx: Tx, params: Omit<EstornoParams, 'tipoMovimento'>) {
  return estornar(tx, { ...params, tipoMovimento: 'REEMBOLSO' });
}

export async function chargeback(tx: Tx, params: Omit<EstornoParams, 'tipoMovimento'>) {
  return estornar(tx, { ...params, tipoMovimento: 'CHARGEBACK' });
}
