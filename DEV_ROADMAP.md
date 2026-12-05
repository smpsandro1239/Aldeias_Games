# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous #5)  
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
| P1-1 | Float → cêntimos | 🟡 helpers + testes; cashback, comissões e amountMatches já via `money.ts` |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| P2-6 | Índice de docs históricos | ✅ `docs/ARCHIVE_INDEX.md` |
| P2-x | Constantes partilhadas nos hooks de jogos | ✅ rifa / poio / euro |
| CI | Lint limpo + Vitest default sem real-db/postgres | ✅ |

---

## Sessão #5

- `calculateCommission`: percentagem + fixed em cêntimos (`toCents` / `mulCents` / `addCents`)
- `amountMatches`: alinhado com `toCents` (mesmo arredondamento que o domínio monetário)
- Testes unitários: `payment-commissions.test.ts`
- Cashback (apostas) já usava money helpers desde #4

## Sessão #4

- Lint `/verificar`: bootstrap URL one-shot sem setState em cascata no effect
- `vitest.config.ts`: exclude `integration/real-db` e `integration/postgres` (job `ci`)
- Testes unitários: `rentabilidade.test.ts`, `game-pricing.test.ts`
- Typecheck estável após narrowing em `sorteios/route.ts`

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
