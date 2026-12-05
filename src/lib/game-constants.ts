/**
 * Limites e constantes de UI/negócio dos jogos.
 * Evitar hardcodes espalhados pelo frontend.
 */

export const EUROMILHOES_TOTAL_NUMEROS = 50;
export const EUROMILHOES_MAX_SELECAO = 50;

export const RASPADINHA_SLOTS = 9;
export const RASPADINHA_REVEAL_THRESHOLD = 0.6;

export const RIFA_MAX_NUMEROS_POR_PARTICIPACAO = 20;

export const POIO_RANDOM_OPTIONS = [1, 3, 5, 10, 15, 20, 30] as const;
export const RIFA_RANDOM_OPTIONS = [1, 2, 3, 5, 10, 20] as const;
export const EUROMILHOES_RANDOM_OPTIONS = [1, 2, 3, 4, 5] as const;

/** Tipos que usam commit/reveal de sorteio final (não raspadinha nem euromilhões oficial). */
export const TIPOS_SORTEIO_COMMIT_REVEAL = [
  'rifa',
  'tombola',
  'poio_da_vaca',
] as const;

export type TipoSorteioCommitReveal =
  (typeof TIPOS_SORTEIO_COMMIT_REVEAL)[number];

export function isTipoSorteioCommitReveal(
  tipo: string,
): tipo is TipoSorteioCommitReveal {
  return (TIPOS_SORTEIO_COMMIT_REVEAL as readonly string[]).includes(tipo);
}
