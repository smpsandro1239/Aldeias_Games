#!/usr/bin/env python3
"""Complete seed-full.ts money fields -> *Cents."""
from pathlib import Path
import re

p = Path("prisma/seed-full.ts")
if not p.exists():
    raise SystemExit("missing seed-full")
t = p.read_text()

def euro_field(text, field, new_field):
    def repl(m):
        val = m.group(1)
        cents = int(round(float(val) * 100))
        return f"{new_field}: {cents}"
    return re.sub(rf"\b{re.escape(field)}:\s*(-?\d+(?:\.\d+)?)", repl, text)

t = t.replace("saldo: u.saldo", "saldoCents: u.saldoCents")
for field, newf in [
    ("saldo", "saldoCents"),
    ("preco", "precoCents"),
    ("valorPago", "valorPagoCents"),
    ("precoMensal", "precoMensalCents"),
    ("valorDinheiroAlternative", "valorDinheiroAlternativeCents"),
    ("premioValor", "premioValorCents"),
    ("bonusMeta", "bonusMetaCents"),
    ("custoQuadrado", "custoQuadradoCents"),
    ("valorPremioVaca", "valorPremioVacaCents"),
    ("custoPremioDinheiro", "custoPremioDinheiroCents"),
    ("valorCompraVaca", "valorCompraVacaCents"),
    ("comissaoTotal", "comissaoTotalCents"),
]:
    t = euro_field(t, field, newf)

t = re.sub(
    r"\bcomissao:\s*(-?\d+(?:\.\d+)?)",
    lambda m: f"comissaoCents: {int(round(float(m.group(1))*100))}",
    t,
)
# vault/cashbox/venda valor:
for pat in [
    r"\bvalor:\s*(-?\d+(?:\.\d+)?)(\s*,\s*descricao:)",
    r"\bvalor:\s*(-?\d+(?:\.\d+)?)(\s*,\s*referencia:)",
    r"\bvalor:\s*(-?\d+(?:\.\d+)?)(\s*,\s*comissao)",
    r"\bvalor:\s*(-?\d+(?:\.\d+)?)(\s*,\s*(?:estado|tipo|userId|vendedorId|aldeiaId))",
]:
    t = re.sub(pat, lambda m: f"valorCents: {int(round(float(m.group(1))*100))}{m.group(2)}", t)

p.write_text(t)
# gates
bad = re.findall(r"\b(saldo|preco|valorPago|precoMensal|premioValor|bonusMeta):\s*-?\d", t)
bad = [b for b in bad if "Cents" not in b]
if bad:
    raise SystemExit(f"residual: {bad[:10]}")
print("seed-full 100% cents")
