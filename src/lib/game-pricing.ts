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

export function getPrecoEfetivo(jogo: JogoPrecoFields): number {
  if (jogo.tipo === 'poio_da_vaca') {
    const unit = jogo.custoQuadrado ?? jogo.preco;
    if (typeof unit === 'number' && Number.isFinite(unit) && unit > 0) {
      return unit;
    }
    return 0;
  }
  if (typeof jogo.preco === 'number' && Number.isFinite(jogo.preco) && jogo.preco > 0) {
    return jogo.preco;
  }
  return 0;
}

/**
 * Ao criar/actualizar Poio, garantir que `preco` e `custoQuadrado` ficam alinhados.
 * Preferência: custoQuadrado se definido, senão preco.
 */
export function syncPoioPrecoFields(input: {
  preco?: number;
  custoQuadrado?: number;
}): { preco: number; custoQuadrado: number } {
  const unit =
    typeof input.custoQuadrado === 'number' && input.custoQuadrado > 0
      ? input.custoQuadrado
      : typeof input.preco === 'number' && input.preco > 0
        ? input.preco
        : 0;
  return { preco: unit, custoQuadrado: unit };
}
