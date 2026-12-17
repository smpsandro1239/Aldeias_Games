/**
 * Compromisso de sorteio antes das vendas (provably-fair).
 *
 * Publica `hashSorteio` na criação do jogo (modo app) sem fechar o jogo.
 * O reveal continua a exigir fecho + participações pagas.
 */

import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { computeCommitHash, isValidSha256Hash } from '@/lib/lottery-utils';
import { isTipoSorteioCommitReveal } from '@/lib/game-constants';

export interface PreSaleCommitResult {
  serverSeed: string;
  commitSalt: string;
  hashSorteio: string;
  committedAt: Date;
  committedAtIso: string;
  clientSeed: string;
  clientSeedCommit: string;
}


export function computeClientSeedCommit(clientSeed: string): string {
  return crypto.createHash('sha256').update(clientSeed, 'utf8').digest('hex');
}

export function isClientSeedRevealValid(
  storedCommit: string | null | undefined,
  revealedClientSeed: string | null | undefined,
): boolean {
  if (!storedCommit || !revealedClientSeed || !isValidSha256Hash(storedCommit)) return false;
  return computeClientSeedCommit(revealedClientSeed) === storedCommit;
}

export function getScheduledDrawAt(
  scheduledAt: Date | null | undefined,
  configuration: string | null | undefined,
): Date | null {
  if (scheduledAt instanceof Date && Number.isFinite(scheduledAt.getTime())) return scheduledAt;
  if (!configuration) return null;
  try {
    const config = JSON.parse(configuration) as Record<string, unknown>;
    const date = config.dataSorteio;
    const time = config.horaSorteio;
    if (typeof date !== 'string' || typeof time !== 'string') return null;
    const parsed = new Date(`${date}T${time}:00`);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  } catch {
    return null;
  }
}

export function isRevealWindowOpen(
  scheduledAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  // Jogos sem data de sorteio configurada (ex.: Poio) podem revelar após o fecho;
  // quando existe calendário, o reveal só é permitido a partir do instante marcado.
  if (scheduledAt == null) return true;
  return scheduledAt instanceof Date && Number.isFinite(scheduledAt.getTime()) && now >= scheduledAt;
}

export function buildRevealProvenance(
  commitAt: Date,
  revealedAt: Date,
  actor: string,
) {
  return {
    commitAt: commitAt.toISOString(),
    revealedAt: revealedAt.toISOString(),
    actor,
    algorithmVersion: 'sha256-v1' as const,
  };
}

export function shouldPreCommitOnCreate(
  tipo: string,
  modoSorteio?: string | null,
): boolean {
  const modo = modoSorteio || 'app';
  return isTipoSorteioCommitReveal(tipo) && modo === 'app';
}

export function buildPreSaleCommit(
  jogoId: string,
  suppliedClientSeedCommit?: string | null,
): PreSaleCommitResult {
  if (suppliedClientSeedCommit !== undefined) {
    if (suppliedClientSeedCommit === null) throw new Error('CLIENT_SEED_COMMIT_REQUIRED');
    if (!isValidSha256Hash(suppliedClientSeedCommit)) throw new Error('CLIENT_SEED_COMMIT_INVALID');
    throw new Error('CLIENT_SEED_COMMIT_MUST_BE_DERIVED_FROM_GENERATED_SEED');
  }
  const clientSeed = crypto.randomBytes(32).toString('hex');
  const clientSeedCommit = computeClientSeedCommit(clientSeed);
  const serverSeed = crypto.randomBytes(64).toString('hex');
  const commitSalt = crypto.randomBytes(32).toString('hex');
  const committedAt = new Date();
  const committedAtIso = committedAt.toISOString();
  const hashSorteio = computeCommitHash(
    serverSeed,
    commitSalt,
    jogoId,
    committedAtIso,
    clientSeedCommit,
  );
  return { serverSeed, clientSeed, clientSeedCommit, commitSalt, hashSorteio, committedAt, committedAtIso };
}

/**
 * Persiste compromisso pré-venda dentro de uma transacção Prisma já aberta.
 * Não altera `estado` do jogo (permanece aberto para vendas).
 */
export async function persistPreSaleCommit(
  tx: Prisma.TransactionClient,
  params: {
    jogoId: string;
    userId: string | null;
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
      clientSeedCommit: commit.clientSeedCommit,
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
      clientSeedCommit: commit.clientSeedCommit,
      clientSeed: commit.clientSeed,
      algorithmVersion: 'sha256-v1',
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
        algorithmVersion: 'sha256-v1',
        clientSeedCommit: commit.clientSeedCommit,
      },
    },
  });
}


/**
 * Verifica o compromisso pré-venda persistido no jogo e no registo Sorteio.
 * Não basta a presença isolada de hash/seed: os dois registos têm de coincidir
 * e o hash tem de ser recomputável com o salt, timestamp e client seed commit.
 */
export function isValidPreSaleCommit(
  jogo: {
    id: string;
    hashSorteio: string | null;
    seedSorteio: string | null;
    clientSeedCommit?: string | null;
  },
  sorteio: {
    seed: string;
    hash: string;
    preCommitHash: string | null;
    commitSalt: string | null;
    clientSeedCommit: string | null;
    clientSeed: string | null;
    fase: string;
    createdAt: Date;
  } | null,
): boolean {
  if (
    !jogo.hashSorteio ||
    !jogo.seedSorteio ||
    !isValidSha256Hash(jogo.hashSorteio) ||
    !sorteio ||
    sorteio.fase !== 'pendente' ||
    !sorteio.commitSalt ||
    !sorteio.clientSeedCommit ||
    !isValidSha256Hash(sorteio.clientSeedCommit) ||
    !isClientSeedRevealValid(sorteio.clientSeedCommit, sorteio.clientSeed) ||
    sorteio.hash !== jogo.hashSorteio ||
    sorteio.preCommitHash !== jogo.hashSorteio ||
    sorteio.seed !== jogo.seedSorteio ||
    (sorteio.clientSeedCommit ?? null) !== (jogo.clientSeedCommit ?? null)
  ) {
    return false;
  }

  return computeCommitHash(
    sorteio.seed,
    sorteio.commitSalt,
    jogo.id,
    sorteio.createdAt.toISOString(),
    sorteio.clientSeedCommit ?? null,
  ) === jogo.hashSorteio;
}
