#!/usr/bin/env python3
from pathlib import Path

p = Path("prisma/schema.prisma")
t = p.read_text()
if "movimentoOriginalId" not in t:
    t = t.replace(
        "  tipo            TipoTransacao\n  descricao       String?",
        "  tipo            TipoTransacao\n  tipoMovimento        TipoMovimento  @default(NORMAL)\n  descricao       String?",
        1,
    )
    rel = '  user            User          @relation(fields: [userId], references: [id])'
    rel_new = rel + "\n  movimentoOriginalId  String?\n  movimentoOriginal    Transacao?     @relation(\"Compensacao\", fields: [movimentoOriginalId], references: [id])\n  compensacoes         Transacao[]    @relation(\"Compensacao\")"
    if rel not in t:
        raise SystemExit("user relation line not found")
    t = t.replace(rel, rel_new, 1)
    t = t.replace(
        "  @@index([createdAt])\n  @@map(\"transacoes\")",
        "  @@index([createdAt])\n  @@index([movimentoOriginalId])\n  @@map(\"transacoes\")",
        1,
    )
if "enum TipoMovimento" not in t:
    t = t.replace(
        "  saldo_inicial\n}\n\nenum UserRole",
        "  saldo_inicial\n}\n\nenum TipoMovimento {\n  NORMAL\n  ESTORNO\n  CHARGEBACK\n  REEMBOLSO\n  COMPENSACAO\n}\n\nenum UserRole",
        1,
    )
p.write_text(t)
assert "movimentoOriginalId" in t and "enum TipoMovimento" in t
print("schema patched")

p = Path("src/components/wallet/wallet-balance.tsx")
t = p.read_text()
if "from '@/lib/money'" not in t and 'from "@/lib/money"' not in t:
    lines = t.splitlines(keepends=True)
    idx = max((i for i, l in enumerate(lines) if l.startswith("import ")), default=-1) + 1
    lines.insert(idx, "import { toCents } from '@/lib/money';\n")
    t = "".join(lines)
t = t.replace("Math.round(parseFloat(amount) * 100)", "toCents(parseFloat(amount))")
p.write_text(t)
assert "Math.round(parseFloat(amount) * 100)" not in t
print("wallet patched")
