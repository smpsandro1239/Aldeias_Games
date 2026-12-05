/**
 * Compromisso de sorteio antes das vendas (provably-fair).
 *
 * Publica `hashSorteio` na criação do jogo (modo app) sem fechar o jogo.
 * O reveal continua a exigir fecho + participações pagas.
 */

import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { computeCommitHash } from '@/lib/lottery-utils';
import { isTipoSorteioCommitReveal } from '@/lib/game-constants';

export interface PreSaleCommitResult {
  serverSeed: string;
  commitSalt: string;
  hashSorteio: string;
  committedAt: Date;
  committedAtIso: string;
}

export function shouldPreCommitOnCreate(
  tipo: string,
  modoSorteio?: string | null,
): boolean {
  const modo = modoSorteio || 'app';
  return isTipoSorteioCommitReveal(tipo) && modo === 'app';
}

export function buildPreSaleCommit(jogoId: string): PreSaleCommitResult {
  const serverSeed = crypto.randomBytes(64).toString('hex');
  const commitSalt = crypto.randomBytes(32).toString('hex');
  const committedAt = new Date();
  const committedAtIso = committedAt.toISOString();
  const hashSorteio = computeCommitHash(
    serverSeed,
    commitSalt,
    jogoId,
    committedAtIso,
    null,
  );
  return { serverSeed, commitSalt, hashSorteio, committedAt, committedAtIso };
}

/**
 * Persiste compromisso pré-venda dentro de uma transacção Prisma já aberta.
 * Não altera `estado` do jogo (permanece aberto para vendas).
 */
export async function persistPreSaleCommit(
  tx: Prisma.TransactionClient,
  params: {
    jogoId: string;
    userId: string;
    aldeiaId: string;
    jogoNome: string;
    commit: PreSaleCommitResult;
    requestMeta?: { ip?: string; userAgent?: string };
  },
): Promise<void> {
  const { jogoId, userId, aldeiaId, jogoNome, commit, requestMeta } = params;

  const claimed = await tx.jogo.updateMany({
    where: {
      id: jogoId,
      hashSorteio: null,
      seedSorteio: null,
      isFinalizado: false,
    },
    data: {
      seedSorteio: commit.serverSeed,
      hashSorteio: commit.hashSorteio,
    },
  });
  if (claimed.count !== 1) {
    throw new Error('PRE_SALE_COMMIT_FAILED');
  }

  await tx.sorteio.create({
    data: {
      seed: commit.serverSeed,
      hash: commit.hashSorteio,
      resultado: '',
      fase: 'pendente',
      preCommitHash: commit.hashSorteio,
      commitSalt: commit.commitSalt,
      clientSeedCommit: null,
      createdAt: commit.committedAt,
      jogoId,
    },
  });

  await tx.auditLog.create({
    data: {
      userId,
      aldeiaId,
      action: 'sorteio.pre_commit',
      resource: 'sorteio',
      resourceId: jogoId,
      ip: requestMeta?.ip,
      userAgent: requestMeta?.userAgent,
      metadata: {
        jogoNome,
        commitHash: commit.hashSorteio,
        commitSalt: commit.commitSalt,
        timestamp: commit.committedAtIso,
        fase: 'pre_venda',
      },
    },
  });
}
