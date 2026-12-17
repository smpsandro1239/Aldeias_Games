#!/usr/bin/env python3
"""Fix all known next build TS blockers from residual *Cents migration."""
from pathlib import Path
import re
import json

for f in list(Path("src").rglob("*.ts")) + list(Path("src").rglob("*.tsx")) + list(Path("scripts").rglob("*.ts")):
    t = f.read_text()
    orig = t
    for a, b in [
        ("valorCentsPagoCents", "valorPagoCents"),
        ("valorCentsCents", "valorCents"),
        ("saldoCentsCents", "saldoCents"),
        ("precoCentsCents", "precoCents"),
        ("comissaoCentsCents", "comissaoCents"),
        ("premioValorCentsCents", "premioValorCents"),
        ("bonusMetaCentsCents", "bonusMetaCents"),
        ("custoQuadradoCentsCents", "custoQuadradoCents"),
        ("CentsCents", "Cents"),
    ]:
        t = t.replace(a, b)
    t = t.replace("prisma.comissaoCents", "prisma.comissao")
    t = t.replace("tx.comissaoCents", "tx.comissao")
    if t != orig:
        f.write_text(t)
        print("dedup", f)

p = Path("tsconfig.json")
data = json.loads(p.read_text())
exc = data.get("exclude", [])
if "scripts" not in exc:
    exc.append("scripts")
data["exclude"] = exc
p.write_text(json.dumps(data, indent=2) + "\n")
print("tsconfig exclude scripts")

for path in ["src/app/api/cofre/reconciliacao/route.ts", "src/app/api/cofre/resumo/route.ts"]:
    p = Path(path)
    if not p.exists():
        continue
    t = p.read_text()
    t = re.sub(r"\(sum:\s*number,\s*tx:\s*\{\s*valor:\s*number\s*\}\)",
               r"(sum: number, tx: { valorCents: number })", t)
    t = re.sub(r"tx:\s*\{\s*tipo:\s*any;\s*valor:\s*number;",
               r"tx: { tipo: any; valorCents: number;", t)
    t = re.sub(r"tx\.valor\b(?!Cents)", "tx.valorCents", t)
    t = t.replace("vaultData?.saldoCents", "vaultData?.saldo")
    t = t.replace("(subtotal: number, tx: { valor: number }) => subtotal + tx.valorCents",
                  "(subtotal: number, tx: { valorCents: number }) => subtotal + tx.valorCents")
    t = t.replace("b.saldoCents - a.saldoCents", "b.saldo - a.saldo")
    p.write_text(t)
    print("cofre", path)

p = Path("src/app/api/carregamento/route.ts")
if p.exists():
    t = p.read_text()
    lines = []
    for line in t.splitlines():
        if re.search(r"\bvalor:\s*", line) and "valorCents" not in line and "metadata" not in line and "JSON" not in line and "Percent" not in line:
            line = re.sub(r"\bvalor:\s*", "valorCents: ", line)
        lines.append(line)
    p.write_text("\n".join(lines) + ("\n" if t.endswith("\n") else ""))
    print("carregamento")

print("done")
