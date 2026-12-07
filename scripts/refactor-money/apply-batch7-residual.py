#!/usr/bin/env python3
"""Batch 7 residual: migrate remaining API selects to *Cents fields."""
from pathlib import Path

def ensure_import(t, names="fromCents"):
    if "from '@/lib/money'" in t:
        if "fromCents" not in t and "fromCents" in names:
            t = t.replace("from '@/lib/money'", "from '@/lib/money'")
        return t
    lines = t.splitlines(keepends=True)
    idx = 0
    for i, l in enumerate(lines):
        if l.startswith("import "):
            idx = i + 1
    lines.insert(idx, f"import {{ {names} }} from '@/lib/money';\n")
    return "".join(lines)

def sub(path, pairs):
    p = Path(path)
    if not p.exists():
        print("missing", path)
        return
    t = p.read_text()
    for a, b in pairs:
        t = t.replace(a, b)
    t = t.replace("valorPagoCentsCents", "valorPagoCents")
    t = t.replace("saldoCentsCents", "saldoCents")
    t = t.replace("precoCentsCents", "precoCents")
    t = t.replace("valorCentsCents", "valorCents")
    p.write_text(t)
    print("ok", path)

# cashbox
sub("src/app/api/vendedor/cashbox/route.ts", [
    ("select: { saldo: true }", "select: { saldoCents: true }"),
    ("data: { userId: user.id, saldo: 0 }", "data: { userId: user.id, saldoCents: 0 }"),
])
p = Path("src/app/api/vendedor/cashbox/route.ts")
t = p.read_text()
if "fromCents(cashbox.saldoCents)" not in t and "saldoCents" in t:
    t = t.replace("saldo: cashbox.saldo", "saldo: fromCents(cashbox.saldoCents)")
    t = t.replace("cashbox.saldoCentsCents", "cashbox.saldoCents")
if "saldo: fromCents" in t:
    t = ensure_import(t, "fromCents")
p.write_text(t)
print("cashbox final")

# stripe webhook
sub("src/app/api/stripe/webhook/route.ts", [
    ("valorPago: true", "valorPagoCents: true"),
    ("select: { id: true, valor: true }", "select: { id: true, valorCents: true }"),
    ("p.valorPago", "p.valorPagoCents"),
    ("paymentLedger.valor", "paymentLedger.valorCents"),
    ("data: { saldo: { increment: fromCents(valorCents ?? 0) } }", "data: { saldoCents: { increment: valorCents ?? 0 } }"),
    ("data: { saldo: { increment: cashbackValor } }", "data: { saldoCents: { increment: toCents(cashbackValor) } }"),
    ("data: { saldo: { increment:", "data: { saldoCents: { increment:"),
])

# ranking
sub("src/app/api/ranking/route.ts", [
    ("_sum: { valor: true }", "_sum: { valorCents: true }"),
    ("_sum: { valorPago: true }", "_sum: { valorPagoCents: true }"),
    (". _sum.valorPago", ". _sum.valorPagoCents"),
])
p = Path("src/app/api/ranking/route.ts")
t = p.read_text().replace("._sum.valorPago", "._sum.valorPagoCents").replace("._sum.valor", "._sum.valorCents")
t = t.replace("valorPagoCentsCents", "valorPagoCents").replace("valorCentsCents", "valorCents")
p.write_text(t)

# simple select replacements
for path, pairs in [
    ("src/app/api/public/stats/route.ts", [("_sum: { valorPago: true }", "_sum: { valorPagoCents: true }")]),
    ("src/app/api/numeros-jogados/route.ts", [("valorPago: true", "valorPagoCents: true"), ("preco: true", "precoCents: true")]),
    ("src/app/api/admin/vendedores/route.ts", [("saldo: true,", "saldoCents: true,"), ("select: { id: true, valor: true, estado: true }", "select: { id: true, valorCents: true, estado: true }")]),
    ("src/app/api/export/relatorio/route.ts", [("comissaoTotal: true, saldo: true", "comissaoTotalCents: true, saldoCents: true")]),
    ("src/app/api/eventos/route.ts", [("preco: true", "precoCents: true")]),
    ("src/app/api/eventos/[id]/route.ts", [("preco: true", "precoCents: true")]),
    ("src/app/api/public/aldeia/[slug]/route.ts", [("preco: true", "precoCents: true")]),
    ("src/app/api/verificar-publico/route.ts", [("preco: true", "precoCents: true")]),
    ("src/app/api/jogos/[id]/exportar/route.ts", [("valorPago: true", "valorPagoCents: true")]),
    ("src/app/api/jogos/[id]/estatisticas/route.ts", [("valorPago: true", "valorPagoCents: true")]),
    ("src/app/api/jogos/[id]/detail/route.ts", [("_sum: { valorPago: true }", "_sum: { valorPagoCents: true }")]),
    ("src/app/api/jogos/[id]/numeros/[numero]/route.ts", [("valorPago: true", "valorPagoCents: true")]),
    ("src/app/api/financeiro/route.ts", [("valorPago: true", "valorPagoCents: true")]),
    ("src/lib/reconcile-game-totals.ts", [("select: { valorPago: true, estadoPagamento: true }", "select: { valorPagoCents: true, estadoPagamento: true }")]),
    ("src/lib/saf-t.ts", [("valorPago: true", "valorPagoCents: true")]),
]:
    sub(path, pairs)

# numeros-jogados field access
p = Path("src/app/api/numeros-jogados/route.ts")
if p.exists():
    t = p.read_text().replace(".valorPago", ".valorPagoCents").replace(".preco", ".precoCents")
    t = t.replace("valorPagoCentsCents", "valorPagoCents").replace("precoCentsCents", "precoCents")
    p.write_text(t)

p = Path("src/lib/reconcile-game-totals.ts")
if p.exists():
    t = p.read_text().replace(".valorPago", ".valorPagoCents").replace("valorPagoCentsCents", "valorPagoCents")
    p.write_text(t)

p = Path("src/lib/saf-t.ts")
if p.exists():
    t = p.read_text().replace(".valorPago", ".valorPagoCents").replace("valorPagoCentsCents", "valorPagoCents")
    p.write_text(t)

print("batch7 residual done")
