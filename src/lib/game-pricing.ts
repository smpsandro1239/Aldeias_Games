/**
 * Resolução canónica do preço unitário de um jogo.
 *
 * Regra:
 * - Poio da Vaca: `custoQuadrado` é o preço por quadrado; `preco` deve espelhá-lo.
 * - Restantes: `preco` é o valor unitário.
 */

export interface JogoPrecoFields {
  tipo: string;
  preco?: number | null;
  custoQuadrado?: number | null;
}

function isPositiveFinite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

export function getPrecoEfetivo(jogo: JogoPrecoFields): number {
  if (jogo.tipo === "poio_da_vaca") {
    // custoQuadrado ≤ 0 ou ausente → fallback para preco (alinhado com syncPoioPrecoFields)
    if (isPositiveFinite(jogo.custoQuadrado)) return jogo.custoQuadrado;
    if (isPositiveFinite(jogo.preco)) return jogo.preco;
    return 0;
  }
  if (isPositiveFinite(jogo.preco)) return jogo.preco;
  return 0;
}

/**
 * Ao criar/actualizar Poio, garantir que `preco` e `custoQuadrado` ficam alinhados.
 * Preferência: custoQuadrado se definido e positivo, senão preco.
 */
export function syncPoioPrecoFields(input: {
  preco?: number;
  custoQuadrado?: number;
}): { preco: number; custoQuadrado: number } {
  const unit = isPositiveFinite(input.custoQuadrado)
    ? input.custoQuadrado
    : isPositiveFinite(input.preco)
      ? input.preco
      : 0;
  return { preco: unit, custoQuadrado: unit };
}
