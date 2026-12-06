# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 06/12/2026 (sessão autonomous #10b)  
> Estado: **pré-comercial** — comercialização bloqueada nos P0

---

## 🚨 CRITICAL — Acção imediata

`src/app/api/pagamentos/mbway/route.ts` está **corrompido no main** (conteúdo placeholder).

**Restauro (no clone local):**

```bash
git show 4d5261e:src/app/api/pagamentos/mbway/route.ts > src/app/api/pagamentos/mbway/route.ts
# Aplicar money helpers:
# import { toCents } from '@/lib/money';
# Math.round(valor * 100) → toCents(valor)  (valorCentimos + amountCents)
git add src/app/api/pagamentos/mbway/route.ts
git commit -m "fix(pagamentos/mbway): restaurar ficheiro completo + toCents"
git push origin main
```

Ficheiro completo migrado disponível no ambiente da sessão: `artifacts/RESTORE_pagamentos_mbway_route.ts`

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD deploy, decisões ledger | 🔴 |

---

## P1 / P2 — Código autónomo

| ID | Item | Estado |
|----|------|--------|
| P1-3 | Pre-commit na criação | ✅ |
| P1-4 | Rentabilidade backend | ✅ + testes unitários |
| P1-5 | Preço efectivo Poio | ✅ (API + UI + testes) |
| P1-1 | Float → cêntimos | 🟡 quase completo; **mbway pay corrompido** |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| CI | Unit + E2E + rate-limit postgres-mfa | ✅ (#2019, #2023) |

---

## Sessão #10b

- CI #2023 success
- cofre/reconciliacao money helpers ✅
- pagamentos/mbway: **corrompido no push** — restauro manual necessário
- mbway/webhook: preparado localmente (toCents/cashback)

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
