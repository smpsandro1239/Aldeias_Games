# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous #6)  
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
| P1-1 | Float → cêntimos | 🟡 helpers; cashback, comissões, amountMatches, cofre, entrega-saldo, stripe, reconcile |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| P2-6 | Índice de docs históricos | ✅ `docs/ARCHIVE_INDEX.md` |
| P2-x | Constantes partilhadas nos hooks de jogos | ✅ rifa / poio / euro |
| CI | Lint limpo + Vitest default sem real-db/postgres | ✅ |

---

## Sessão #6

- Corrigido `cofre-withdrawal.ts`: export `processarLevantamentoCofre` + `destino` em observações (não coluna Prisma)
- `cofre-deposit` / `cofre-withdrawal` / `solicitar-entrega-saldo`: validação e reservas via `toCents`/`fromCents`
- `stripe.ts` e `reconcile-game-totals.ts`: montantes em cêntimos via `money.ts`

## Sessão #5

- `calculateCommission`: percentagem + fixed em cêntimos (`toCents` / `mulCents` / `addCents`)
- `amountMatches`: alinhado com `toCents`
- Testes unitários: `payment-commissions.test.ts`
- Cashback (apostas) via money helpers

## Sessão #4

- Lint `/verificar`: bootstrap URL one-shot sem setState em cascata no effect
- `vitest.config.ts`: exclude `integration/real-db` e `integration/postgres` (job `ci`)
- Testes unitários: `rentabilidade.test.ts`, `game-pricing.test.ts`
- Typecheck estável após narrowing em `sorteios/route.ts`

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
