#!/usr/bin/env python3
"""Apply cofre cents renames (batch 5). Idempotent where possible."""
from pathlib import Path
import re

ROOT = Path("src/app/api/cofre")

def ensure_from_cents(t: str) -> str:
    if "fromCents" in t and "from '@/lib/money'" in t:
        return t
    if "from '@/lib/money'" in t:
        if "fromCents" not in t:
            t = re.sub(
                r"import \{([^}]+)\} from '@/lib/money'",
                lambda m: "import { " + m.group(1).strip().rstrip(",") + ", fromCents } from '@/lib/money'",
                t,
                count=1,
            )
        return t
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, "import { fromCents } from '@/lib/money';\n")
    return "".join(lines)

for path in sorted(ROOT.rglob("*.ts")):
    t = path.read_text()
    orig = t
    t = t.replace('SUM(ABS("valor"))', 'SUM(ABS("valorCents"))')
    t = t.replace("select: { saldo: true }", "select: { saldoCents: true }")
    t = t.replace("valor: true,", "valorCents: true,")
    t = t.replace("valor: true }", "valorCents: true }")
    t = re.sub(r"\bvault\?\.saldo\b", "vault?.saldoCents", t)
    t = re.sub(r"\bvault\.saldo\b", "vault.saldoCents", t)
    t = re.sub(r"\bcashbox\?\.saldo\b", "cashbox?.saldoCents", t)
    t = re.sub(r"\bcashbox\.saldo\b", "cashbox.saldoCents", t)
    t = re.sub(r"\bcb\.saldo\b", "cb.saldoCents", t)
    t = re.sub(r"\btx\.valor\b", "tx.valorCents", t)
    t = re.sub(r"pedido\.valor\b", "pedido.valorCents", t)
    t = t.replace("{ saldo: 0 }", "{ saldoCents: 0 }")
    t = t.replace("toCents(vault.saldoCents)", "vault.saldoCents")
    t = t.replace("levantamento.valor", "levantamento.valorCents")
    if t != orig:
        t = ensure_from_cents(t)
        path.write_text(t)
        print("api", path)

for lib in ["src/lib/cofre-deposit.ts", "src/lib/cofre-withdrawal.ts"]:
    p = Path(lib)
    t = p.read_text()
    t = t.replace('SUM(ABS("valor"))', 'SUM(ABS("valorCents"))')
    t = t.replace("select: { saldo: true }", "select: { saldoCents: true }")
    t = t.replace("select: { id: true, saldo: true }", "select: { id: true, saldoCents: true }")
    t = t.replace("toCents(vault.saldo)", "vault.saldoCents")
    t = t.replace("toCents(cashbox?.saldo ?? 0)", "cashbox?.saldoCents ?? 0")
    t = t.replace("const saldoCentimos = toCents(cashbox?.saldo ?? 0);", "const saldoCentimos = cashbox?.saldoCents ?? 0;")
    t = t.replace("const saldoCentimos = toCents(vault.saldo);", "const saldoCentimos = vault.saldoCents;")
    t = t.replace("where: { userId: input.vendedorId, saldo: { gte: input.valor } }",
                  "where: { userId: input.vendedorId, saldoCents: { gte: toCents(input.valor) } }")
    t = t.replace("valor: input.valor,", "valorCents: toCents(input.valor),")
    t = t.replace("valor: pedido.valor,", "valorCents: pedido.valorCents,")
    t = t.replace("valor: fromCents(valorCentimos),", "valorCents: valorCentimos,")
    t = t.replace("valor: levantamento.valor,", "valorCents: levantamento.valorCents,")
    t = t.replace("update: { saldo: { increment: input.valor } }",
                  "update: { saldoCents: { increment: toCents(input.valor) } }")
    t = t.replace("create: { aldeiaId: input.aldeiaId, saldo: input.valor }",
                  "create: { aldeiaId: input.aldeiaId, saldoCents: toCents(input.valor) }")
    t = t.replace("where: { id: cashbox.id, saldo: { gte: pedido.valor } }",
                  "where: { id: cashbox.id, saldoCents: { gte: pedido.valorCents } }")
    t = t.replace("data: { saldo: { decrement: pedido.valor } }",
                  "data: { saldoCents: { decrement: pedido.valorCents } }")
    t = t.replace("create: { aldeiaId: pedido.aldeiaId, saldo: pedido.valor }",
                  "create: { aldeiaId: pedido.aldeiaId, saldoCents: pedido.valorCents }")
    t = t.replace("update: { saldo: { increment: pedido.valor } }",
                  "update: { saldoCents: { increment: pedido.valorCents } }")
    t = t.replace("saldo: { gte: levantamento.valor }", "saldoCents: { gte: levantamento.valorCents }")
    t = t.replace("data: { saldo: { decrement: levantamento.valor } }",
                  "data: { saldoCents: { decrement: levantamento.valorCents } }")
    p.write_text(t)
    print("lib", lib)

print("batch5 apply done")
