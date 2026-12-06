# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 06/12/2026 (sessão autonomous #9)  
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
| P1-1 | Float → cêntimos | 🟡 helpers; cashback, comissões, cofre, wallet, stripe/mbway webhooks & pagamentos |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| P2-6 | Índice de docs históricos | ✅ `docs/ARCHIVE_INDEX.md` |
| P2-x | Constantes partilhadas nos hooks de jogos | ✅ rifa / poio / euro |
| CI | Unit tests limpos (rate-limit no postgres-mfa) | ✅ |
| CI | E2E Playwright | ✅ (CI #2019 success) |

---

## Sessão #9

- CI #2019 **success** (unit + E2E)
- MB WAY webhook: cashback + ledger/participação cents via money helpers
- `pagamentos/mbway` e `pagamentos/stripe`: toCents
- Admin comissão vendedor via mulCents
- `postgres-mfa`: passo dedicado rate-limit.test.ts

## Sessão #8

- Unit tests CI verdes após exclude de `rate-limit.test.ts`
- Stripe webhook + wallet carregar/adjust via money helpers
- E2E placeholder `/verificar` alinhado

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
