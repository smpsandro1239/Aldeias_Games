#!/usr/bin/env python3
from pathlib import Path
p = Path("src/app/api/jogos/route.ts")
t = p.read_text()
bad = "custoQuadrado: data.custoQuadradoCents: custoQuadrado != null ? toCents(custoQuadrado) : null,"
good = "custoQuadrado: data.custoQuadrado,"
if bad not in t:
    if "data.custoQuadradoCents:" not in t:
        print("already fixed or different")
    else:
        raise SystemExit("unexpected form")
else:
    t = t.replace(bad, good)
    p.write_text(t)
assert "custoQuadradoCents:" not in t or "data.custoQuadradoCents:" not in t or "custoQuadrado: data.custoQuadrado," in t
print("fixed")
