#!/usr/bin/env python3
from pathlib import Path
p = Path("src/app/api/admin/vendedores/route.ts")
t = p.read_text()
old = "comissao: result.transacao.valor,"
new = "comissao: fromCents(result.transacao.valorCents),"
if old not in t and new not in t:
    # try without trailing
    if "result.transacao.valor" in t:
        t = t.replace("result.transacao.valor", "fromCents(result.transacao.valorCents)")
    else:
        raise SystemExit("pattern not found")
else:
    t = t.replace(old, new)
p.write_text(t)
assert "fromCents(result.transacao.valorCents)" in t
print("ok")
