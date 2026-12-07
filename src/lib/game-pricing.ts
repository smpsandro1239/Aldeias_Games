/**
 * Resolução canónica do preço unitário de um jogo (euros na fronteira).
 *
 * Regra:
 * - Poio da Vaca: custo por quadrado; preco espelha-o.
 * - Restantes: preco unitário.
 * Aceita campos legados (preco/custoQuadrado em euros) ou *Cents.
 */

import { fromCents } from "@/lib/money";

export interface JogoPrecoFields {
  tipo: string;
  preco?: number | null;
  custoQuadrado?: number | null;
  precoCents?: number | null;
  custoQuadradoCents?: number | null;
}

function isPositiveFinite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function unitEuros(jogo: JogoPrecoFields): number {
  if (isPositiveFinite(jogo.precoCents)) return fromCents(jogo.precoCents);
  if (isPositiveFinite(jogo.preco)) return jogo.preco;
  return 0;
}

function unitQuadradoEuros(jogo: JogoPrecoFields): number {
  if (isPositiveFinite(jogo.custoQuadradoCents)) return fromCents(jogo.custoQuadradoCents);
  if (isPositiveFinite(jogo.custoQuadrado)) return jogo.custoQuadrado;
  return 0;
}

export function getPrecoEfetivo(jogo: JogoPrecoFields): number {
  if (jogo.tipo === "poio_da_vaca") {
    const q = unitQuadradoEuros(jogo);
    if (q > 0) return q;
    return unitEuros(jogo);
  }
  return unitEuros(jogo);
}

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
