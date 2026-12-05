# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous #8)  
> Estado: **pré-comercial** — comercialização bloqueada nos P0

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
| P1-1 | Float → cêntimos | 🟡 helpers; cashback, comissões, cofre, wallet, stripe webhook, reconcile |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| P2-6 | Índice de docs históricos | ✅ `docs/ARCHIVE_INDEX.md` |
| P2-x | Constantes partilhadas nos hooks de jogos | ✅ rifa / poio / euro |
| CI | Unit tests limpos (rate-limit no postgres-mfa) | ✅ |
| CI | E2E Playwright | 🟡 flaky / a investigar |

---

## Sessão #8

- Unit tests CI verdes após exclude de `rate-limit.test.ts`
- Stripe webhook: cashback + comparações de montante via `toCents`/`mulCents`/`fromCents`
- Wallet `carregar`: normalização de valor via money helpers
- `postgres-mfa`: passo dedicado para rate-limit
- E2E: placeholder `/verificar` alinhado com UI actual

## Sessão #7

- CI: excluir rate-limit do Vitest default
- Wallet `adjust` via money helpers

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
