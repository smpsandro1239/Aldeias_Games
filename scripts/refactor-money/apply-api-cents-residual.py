#!/usr/bin/env python3
"""Bulk residual *Cents migration for API routes + key libs."""
from pathlib import Path
import re

ROOTS = [Path("src/app/api"), Path("src/lib")]

RENAMES_ACCESS = [
    (r"\.valorDinheiroAlternative\b(?!Cents)", ".valorDinheiroAlternativeCents"),
    (r"\.premioValor\b(?!Cents)", ".premioValorCents"),
    (r"\.valorPago\b(?!Cents)", ".valorPagoCents"),
    (r"\.bonusMeta\b(?!Cents)", ".bonusMetaCents"),
    (r"\.custoQuadrado\b(?!Cents)", ".custoQuadradoCents"),
    (r"\.valorPremioVaca\b(?!Cents)", ".valorPremioVacaCents"),
    (r"\.custoPremioDinheiro\b(?!Cents)", ".custoPremioDinheiroCents"),
    (r"\.valorCompraVaca\b(?!Cents)", ".valorCompraVacaCents"),
    (r"\.comissaoTotal\b(?!Cents)", ".comissaoTotalCents"),
    (r"\.precoMensal\b(?!Cents)", ".precoMensalCents"),
    (r"\.valor\b(?!Cents)", ".valorCents"),
    (r"\.preco\b(?!Cents)", ".precoCents"),
    (r"\.comissao\b(?!Cents|Percentual|Ativa|Total)", ".comissaoCents"),
    (r"\.saldo\b(?!Cents)", ".saldoCents"),
]

SELECT_TRUE = [
    (r"\bvalorDinheiroAlternative:\s*true\b", "valorDinheiroAlternativeCents: true"),
    (r"\bpremioValor:\s*true\b", "premioValorCents: true"),
    (r"\bvalorPago:\s*true\b", "valorPagoCents: true"),
    (r"\bbonusMeta:\s*true\b", "bonusMetaCents: true"),
    (r"\bvalor:\s*true\b", "valorCents: true"),
    (r"\bpreco:\s*true\b", "precoCents: true"),
    (r"\bcomissao:\s*true\b", "comissaoCents: true"),
    (r"\bsaldo:\s*true\b", "saldoCents: true"),
]

WRITE_KEYS = [
    (r"\bpremioValor:", "premioValorCents:"),
    (r"\bbonusMeta:", "bonusMetaCents:"),
    (r"\bvalorDinheiroAlternative:", "valorDinheiroAlternativeCents:"),
]

changed = []
for root in ROOTS:
    if not root.exists():
        continue
    for f in root.rglob("*.ts"):
        t = f.read_text()
        orig = t
        for pat, rep in RENAMES_ACCESS + SELECT_TRUE + WRITE_KEYS:
            t = re.sub(pat, rep, t)
        t = t.replace("_sum: { valor: true }", "_sum: { valorCents: true }")
        t = t.replace("aggregate._sum.valor", "aggregate._sum.valorCents")
        t = t.replace("_sum.valor", "_sum.valorCents")
        if t != orig:
            f.write_text(t)
            changed.append(str(f))

specific = {
    "src/app/api/eventos/process-recurring/route.ts": [
        ("preco: jogo.precoCents,", "precoCents: jogo.precoCents,"),
        ("preco: jogo.preco,", "precoCents: jogo.precoCents,"),
    ],
    "src/app/api/euromilhoes/recorrentes/route.ts": [
        ("preco: precoNum,", "precoCents: Math.round(Number(precoNum) * 100),"),
    ],
}
for path, pairs in specific.items():
    p = Path(path)
    if not p.exists():
        continue
    t = p.read_text()
    for a, b in pairs:
        if a in t:
            t = t.replace(a, b)
    p.write_text(t)
    changed.append(path)

for root in ROOTS:
    if not root.exists():
        continue
    for f in root.rglob("*.ts"):
        t = f.read_text()
        nt = t.replace("CentsCents", "Cents")
        if nt != t:
            f.write_text(nt)

p = Path("src/app/api/jogos/route.ts")
if p.exists():
    t = p.read_text()
    bad = "custoQuadrado: data.custoQuadradoCents: custoQuadrado != null ? toCents(custoQuadrado) : null,"
    if bad in t:
        t = t.replace(bad, "custoQuadrado: data.custoQuadrado,")
        p.write_text(t)

p = Path("src/app/api/jogos/recorrentes/route.ts")
if p.exists():
    t = p.read_text()
    t = t.replace(
        "if (!Number.isFinite(jogo.precoCents) || jogo.precoCents <= 0 || !hasExactCents(jogo.precoCents)) {",
        "if (!Number.isSafeInteger(jogo.precoCents) || jogo.precoCents <= 0) {",
    )
    t = t.replace("precoCents: fromCents(jogo.precoCents),", "precoCents: jogo.precoCents,")
    # if still has preco: from old
    t = t.replace("preco: jogo.precoCents,", "precoCents: jogo.precoCents,")
    t = t.replace("preco: jogo.preco,", "precoCents: jogo.precoCents,")
    p.write_text(t)

print(f"changed {len(set(changed))} files")
for c in sorted(set(changed)):
    print(c)
