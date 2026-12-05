# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous #7)  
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
| CI | Excluir rate-limit.test (Postgres) do Vitest default | ✅ |

---

## Sessão #7

- CI: `rate-limit.test.ts` excluído do job default (exige Postgres); correr no `postgres-mfa`
- Wallet `carregar` / `adjust`: normalização de valor via `toCents`/`fromCents`
- Stripe webhook: cashback via money helpers

## Sessão #6

- Corrigido `cofre-withdrawal.ts`: export `processarLevantamentoCofre` + `destino` em observações
- Cofre, entrega-saldo, stripe lib, reconcile via money helpers

## Sessão #5

- `calculateCommission` e `amountMatches` via money helpers + testes

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
