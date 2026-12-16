#!/usr/bin/env python3
"""Batch 6: migrate remaining lib money fields to cents."""
from pathlib import Path
import re

p = Path("src/lib/entrega-saldo.ts")
t = p.read_text()
t = t.replace("saldo: { gte: entrega.valor }", "saldoCents: { gte: entrega.valorCents }")
t = t.replace("data: { saldo: { decrement: entrega.valor } }", "data: { saldoCents: { decrement: entrega.valorCents } }")
t = t.replace("data: { saldo: { increment: entrega.valor } }", "data: { saldoCents: { increment: entrega.valorCents } }")
t = t.replace("valor: -entrega.valor,", "valorCents: -entrega.valorCents,")
t = t.replace("valor: entrega.valor,", "valorCents: entrega.valorCents,")
t = t.replace(
    "(!Number.isFinite(entrega.valor) || entrega.valor <= 0 || !hasExactCents(entrega.valor))",
    "(!Number.isSafeInteger(entrega.valorCents) || entrega.valorCents <= 0)",
)
t = t.replace("entrega.valor", "entrega.valorCents")
t = t.replace("valor: entrega.valorCents,", "valor: fromCents(entrega.valorCents),")
t = t.replace("valorCents: fromCents(entrega.valorCents),", "valorCents: entrega.valorCents,")
t = t.replace("valorCents: -fromCents(entrega.valorCents),", "valorCents: -entrega.valorCents,")
if "fromCents" not in t and "from '@/lib/money'" not in t:
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, "import { fromCents } from '@/lib/money';\n")
    t = "".join(lines)
elif "fromCents" not in t:
    t = t.replace("import { hasExactCents", "import { fromCents, hasExactCents")
p.write_text(t)
print("entrega-saldo")

p = Path("src/lib/solicitar-entrega-saldo.ts")
t = p.read_text()
t = t.replace("_sum: { valor: true }", "_sum: { valorCents: true }")
t = t.replace("angariado._sum.valor", "angariado._sum.valorCents")
t = t.replace("reservado._sum.valor", "reservado._sum.valorCents")
t = t.replace("toCents(totalAngariado)", "totalAngariado")
t = t.replace("toCents(totalReservado)", "totalReservado")
t = t.replace("valor: fromCents(valorCentimos),", "valorCents: valorCentimos,")
t = t.replace("valor: entrega.valor,", "valor: fromCents(entrega.valorCents),")
p.write_text(t)
print("solicitar")

p = Path("src/lib/auth.ts")
t = p.read_text().replace("saldo: true,", "saldoCents: true,")
p.write_text(t)
print("auth")

p = Path("src/lib/oauth-handler.ts")
t = p.read_text().replace("saldo: 0,", "saldoCents: 0,")
p.write_text(t)
print("oauth")

p = Path("src/lib/db-init.ts")
t = p.read_text()
t = re.sub(r"saldo: (\d+(?:\.\d+)?)", lambda m: f"saldoCents: {int(float(m.group(1))*100)}", t)
t = t.replace("update: { nome: u.nome, saldo: u.saldo }", "update: { nome: u.nome, saldoCents: u.saldoCents }")
t = t.replace("saldo: u.saldo", "saldoCents: u.saldoCents")
p.write_text(t)
print("db-init")

p = Path("src/lib/cofre-reconciliation.ts")
t = p.read_text()
t = t.replace("valor: number", "valorCents: number")
t = t.replace("movimento.valor", "movimento.valorCents")
p.write_text(t)
print("cofre-reconciliation")
print("batch6 done")
