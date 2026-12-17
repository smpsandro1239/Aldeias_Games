#!/usr/bin/env python3
from pathlib import Path

# carregamento/[id]
p = Path("src/app/api/carregamento/[id]/route.ts")
if p.exists():
    t = p.read_text()
    t = t.replace("data: { saldo: { increment: pedido.valor } }", "data: { saldoCents: { increment: pedido.valorCents } }")
    t = t.replace("update: { saldo: { increment: pedido.valor } }", "update: { saldoCents: { increment: pedido.valorCents } }")
    t = t.replace("valor: pedido.valor,", "valorCents: pedido.valorCents,")
    p.write_text(t)
    print("carregamento")

# euromilhoes sortear
p = Path("src/app/api/euromilhoes/grelhas/[id]/sortear/route.ts")
if p.exists():
    t = p.read_text()
    if "toCents" not in t:
        if "from '@/lib/money'" in t:
            t = t.replace("} from '@/lib/money'", ", toCents } from '@/lib/money'")
        else:
            lines = t.splitlines(keepends=True)
            idx = 0
            for i, l in enumerate(lines):
                if l.startswith("import "):
                    idx = i + 1
            lines.insert(idx, "import { toCents } from '@/lib/money';\n")
            t = "".join(lines)
    t = t.replace("data: { saldo: { increment: premioValor } }", "data: { saldoCents: { increment: toCents(premioValor) } }")
    t = t.replace("valor: premioValor,", "valorCents: toCents(premioValor),")
    p.write_text(t)
    print("euromilhoes")

# stripe webhook residual
p = Path("src/app/api/stripe/webhook/route.ts")
if p.exists():
    t = p.read_text()
    t = t.replace("valor: -valorTotal,", "valorCents: -toCents(valorTotal),")
    t = t.replace("valor: cashbackValor,", "valorCents: toCents(cashbackValor),")
    p.write_text(t)
    print("stripe")

# claim-premio
p = Path("src/app/api/participacoes/[id]/claim-premio/route.ts")
if p.exists():
    t = p.read_text()
    if "toCents" not in t:
        if "fromCents" in t and "from '@/lib/money'" in t:
            t = t.replace("import { fromCents }", "import { fromCents, toCents }")
            t = t.replace("import { fromCents,", "import { fromCents, toCents,")
        elif "from '@/lib/money'" not in t:
            lines = t.splitlines(keepends=True)
            idx = 0
            for i, l in enumerate(lines):
                if l.startswith("import "):
                    idx = i + 1
            lines.insert(idx, "import { toCents } from '@/lib/money';\n")
            t = "".join(lines)
    t = t.replace("valor: -prizeAmount,", "valorCents: -toCents(prizeAmount),")
    t = t.replace("valor: prizeAmount,", "valorCents: toCents(prizeAmount),")
    p.write_text(t)
    print("claim-premio")

print("phase2b done")
