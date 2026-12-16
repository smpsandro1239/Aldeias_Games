import { toCents } from '@/lib/money';

/**
 * Compara montantes monetários em euros ao cêntimo.
 * Rejeita valores não finitos, zero ou negativos para evitar créditos inválidos.
 * Usa toCents para o mesmo arredondamento que o resto do domínio monetário.
 */
export function amountMatches(expected: number, received: number): boolean {
  if (
    !Number.isFinite(expected) ||
    !Number.isFinite(received) ||
    expected <= 0 ||
    received <= 0
  ) {
    return false;
  }

  try {
    return toCents(expected) === toCents(received);
  } catch {
    return false;
  }
}
