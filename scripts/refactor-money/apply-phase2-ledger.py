#!/usr/bin/env python3
from pathlib import Path

# game-pricing
Path("src/lib/game-pricing.ts").write_text('''/**
 * Resolu\xe7\xe3o can\xf3nica do pre\xe7o unit\xe1rio de um jogo (euros na fronteira).
 *
 * Regra:
 * - Poio da Vaca: custo por quadrado; preco espelha-o.
 * - Restantes: preco unit\xe1rio.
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
''')
print("game-pricing")

# pedidos-carregamento
p = Path("src/app/api/pedidos-carregamento/route.ts")
t = p.read_text()
t = t.replace(
    "if (acao === 'confirmar' && (!(pedido.valor > 0) || !Number.isFinite(pedido.valor) || !hasExactCents(pedido.valor)))",
    "if (acao === 'confirmar' && (!Number.isSafeInteger(pedido.valorCents) || pedido.valorCents <= 0))",
)
t = t.replace("valor: pedido.valor,", "valorCents: pedido.valorCents,")
t = t.replace("data: { saldo: { increment: pedido.valor } }", "data: { saldoCents: { increment: pedido.valorCents } }")
t = t.replace("\u20ac${pedido.valor.toFixed(2)}", "\u20ac${fromCents(pedido.valorCents).toFixed(2)}")
if "fromCents" not in t and "from '@/lib/money'" in t:
    t = t.replace("hasExactCents", "fromCents, hasExactCents", 1)
elif "fromCents" not in t:
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, "import { fromCents } from '@/lib/money';\n")
    t = "".join(lines)
p.write_text(t)
print("pedidos-carregamento")

# apostas
p = Path("src/app/api/apostas/route.ts")
t = p.read_text()
t = t.replace("preco: true", "precoCents: true, custoQuadradoCents: true")
t = t.replace("saldo: true", "saldoCents: true")
t = t.replace(
    "if (typeof user.saldo !== 'number' || !Number.isFinite(user.saldo) || !hasExactCents(user.saldo))",
    "if (!Number.isSafeInteger(user.saldoCents) || user.saldoCents < 0)",
)
t = t.replace("if (user.saldo < custoTotal)", "if (user.saldoCents < custoTotalCents)")
t = t.replace(
    "where: { id: user.id, saldo: { gte: custoTotal } },\n          data: { saldo: { decrement: custoTotal } },",
    "where: { id: user.id, saldoCents: { gte: custoTotalCents } },\n          data: { saldoCents: { decrement: custoTotalCents } },",
)
t = t.replace("valor: -custoTotal,", "valorCents: -custoTotalCents,")
t = t.replace(
    "const cashbackValor = fromCents(mulCents(custoTotalCents, cashbackPercent));",
    "const cashbackCents = mulCents(custoTotalCents, cashbackPercent);",
)
t = t.replace("data: { saldo: { increment: cashbackValor } }", "data: { saldoCents: { increment: cashbackCents } }")
t = t.replace("valor: cashbackValor,", "valorCents: cashbackCents,")
p.write_text(t)
print("apostas")
print("phase2 critical done")
