import crypto from 'crypto';

/**
 * Utilitários partilhados do fluxo provably-fair (commit + reveal).
 */

// Prefixo para distinguir o commit da client seed de outras hashes
const CLIENT_SEED_PREFIX = 'clientSeed:';

export function hashClientSeed(clientSeed: string): string {
  return crypto.createHash('sha256').update(`${CLIENT_SEED_PREFIX}${clientSeed}`).digest('hex');
}


/**
 * Commitment público do sorteio. Inclui a server seed, salt, jogo e
 * timestamp exacto que fica persistido no registo Sorteio.createdAt.
 */
export function computeCommitHash(
  serverSeed: string,
  commitSalt: string,
  jogoId: string,
  timestamp: string,
  clientSeedCommit?: string | null,
): string {
  return crypto
    .createHash('sha256')
    .update(`${serverSeed}:${clientSeedCommit ?? 'no-client-seed'}:${commitSalt}:${jogoId}:${timestamp}`)
    .digest('hex');
}

export function computeFinalHash(serverSeed: string, clientSeed: string): string {
  return crypto.createHash('sha256').update(`${serverSeed}:${clientSeed}`).digest('hex');
}

export function isValidSha256Hash(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}

// Reduz os 256 bits completos do hash a [0, max-1]. A utilização do hash
// completo evita desperdiçar entropia (não truncar para os primeiros 48 bits).
export function hashToIndex(hash: string, max: number): number {
  if (!isValidSha256Hash(hash)) {
    throw new Error('Hash SHA-256 inválido para selecção determinística');
  }
  if (!Number.isSafeInteger(max) || max <= 0) {
    throw new RangeError('max tem de ser um inteiro positivo seguro');
  }
  return Number(BigInt(`0x${hash}`) % BigInt(max));
}