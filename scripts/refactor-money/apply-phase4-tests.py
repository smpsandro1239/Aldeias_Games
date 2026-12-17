#!/usr/bin/env python3
"""Phase 4: migrate unit/integration tests DB money fields to *Cents."""
from pathlib import Path
import re

FILES = [
  "src/__tests__/unit/stripe-webhook-reservation.test.ts",
  "src/__tests__/unit/mbway-webhook-reservation.test.ts",
  "src/__tests__/unit/mbway-webhook-topup.test.ts",
  "src/__tests__/unit/mbway-payment-persistence.test.ts",
  "src/__tests__/unit/cofre-operations.test.ts",
  "src/__tests__/integration/real-db/participacao-flow.test.ts",
  "src/__tests__/integration/real-db/participacao-delete-protection.test.ts",
  "src/__tests__/integration/real-db/participacao-read-permission.test.ts",
  "src/__tests__/integration/real-db/cofre-flow.test.ts",
  "src/__tests__/integration/real-db/webhook-replay.test.ts",
  "src/__tests__/integration/real-db/raspadinha-reveal-owner.test.ts",
  "src/__tests__/integration/real-db/rgpd.test.ts",
]

for f in FILES:
    p = Path(f)
    if not p.exists():
        print("missing", f)
        continue
    t = p.read_text()
    orig = t
    t = re.sub(
        r"\bvalorPago:\s*([0-9]+(?:\.[0-9]+)?)",
        lambda m: f"valorPagoCents: {int(round(float(m.group(1))*100))}",
        t,
    )
    t = re.sub(
        r"saldo:\s*\{\s*increment:\s*([0-9]+(?:\.[0-9]+)?)\s*\}",
        lambda m: f"saldoCents: {{ increment: {int(round(float(m.group(1))*100))} }}",
        t,
    )
    t = re.sub(
        r"saldo:\s*\{\s*decrement:\s*([0-9]+(?:\.[0-9]+)?)\s*\}",
        lambda m: f"saldoCents: {{ decrement: {int(round(float(m.group(1))*100))} }}",
        t,
    )
    t = re.sub(
        r"saldo:\s*\{\s*gte:\s*([0-9]+(?:\.[0-9]+)?)\s*\}",
        lambda m: f"saldoCents: {{ gte: {int(round(float(m.group(1))*100))} }}",
        t,
    )
    t = t.replace("saldo: { increment:", "saldoCents: { increment:")
    t = t.replace("saldo: { decrement:", "saldoCents: { decrement:")
    t = t.replace("saldo: { gte:", "saldoCents: { gte:")
    t = re.sub(
        r"\bvalor:\s*(-?[0-9]+(?:\.[0-9]+)?)\s*,\s*\n(\s*)tipo:",
        lambda m: f"valorCents: {int(round(float(m.group(1))*100))},\n{m.group(2)}tipo:",
        t,
    )
    t = t.replace("pedido.valor", "pedido.valorCents")
    t = t.replace("levantamento.valor", "levantamento.valorCents")
    t = t.replace("jogo.preco", "jogo.precoCents")
    t = t.replace("vault.saldo", "vault.saldoCents")
    if t != orig:
        p.write_text(t)
        print("patched", f)
    else:
        print("no change", f)
print("phase4 tests done")
