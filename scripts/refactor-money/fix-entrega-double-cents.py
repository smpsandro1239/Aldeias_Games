#!/usr/bin/env python3
from pathlib import Path
p = Path("src/lib/entrega-saldo.ts")
t = p.read_text().replace("valorCentsCents", "valorCents")
assert "valorCentsCents" not in t
p.write_text(t)
print("fixed")
