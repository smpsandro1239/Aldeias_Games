#!/usr/bin/env python3
import base64, pathlib
root = pathlib.Path("scripts/refactor-money/patches")
parts = []
i = 0
while True:
    p = root / f"ph_b64_{i}.txt"
    if not p.exists():
        break
    parts.append(p.read_text().strip())
    i += 1
data = base64.b64decode("".join(parts))
out = pathlib.Path("src/app/api/participacoes/post-handler.ts")
out.write_bytes(data)
assert b"precoEfetivoCents" in data
assert b"valorPagoCents: precoEfetivoCents" in data
assert b"toCents(precoEfetivo)" not in data
print("wrote", len(data), "chunks", i)
