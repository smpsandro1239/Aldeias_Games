# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 15:46 WET  
> Estado: **pré-comercial** — validações exact-cent do código de aplicação aprovadas; migração do schema e backfill ainda não iniciados.

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD, ledger schema | 🔴 |

## P1 / P2

| ID | Item | Estado |
|----|------|--------|
| P1-1 | Float → cêntimos | 🟡 helpers, validações de entrada e fluxos críticos testados; migration 1bc/backfill por fazer |
| CI | Lint/typecheck/unit/build/E2E/PostgreSQL | 🟢 runs `47664638287`, `47664638279`, `47664638335` SUCCESS |

## Sessões #16–#21 (resumo)

- Restauro `post-handler` via Actions; cashback em cêntimos
- Rentabilidade, financeiro, vendedor, stats, analytics em cêntimos
- `hasExactCents` com tolerância IEEE-754 rigorosa e validação em carregamentos, cofre, entrega, Stripe, Euromilhões, prémios, jogos e comissões
- Gerador 1a confirmado byte-a-byte alinhado com os artefactos runtime
- Ranking: totais normalizados via `toCents`/`fromCents`

## Ainda legado (aceitável até rollout controlado)

- Colunas Prisma continuam em euros Float; migration 1bc não iniciada
- Conversor decimal estrito, relatório de inválidos, BIGINT overflow e rollback ainda por implementar
- UI `toFixed(2)` só para display
- npm audit: 6 vulnerabilidades (1 low, 5 high); não forçar upgrades major/Prisma 7 sem validação


## Follow-up 06/12/2026 — cobertura dos produtores

- `POST /api/planos`, criação de jogos Euromilhões e recorrências passam a validar preços/prémios exactos ao cêntimo.
- Cron Euromilhões e cron de jogos recorrentes falham fechado perante valores históricos inválidos.
- CI `47666037352`: SUCCESS — 595 Vitest passed / 4 skipped; 130 Playwright passed / 3 skipped; TypeScript, build, lint e PostgreSQL 16 SUCCESS.
- Cycle 0 `47666037384`, Migration & Seed Ledger `47666037345` e Security Audit `47666037318`: SUCCESS.
- P1-1 continua 🟡: a aplicação foi endurecida, mas schema Float, backfill, conversor estrito e rollback continuam pendentes.


## Conversor estrito — 06/12/2026

- Fundação `BigInt` criada e testada em `scripts/refactor-money/strict-decimal.ts`.
- CI `47667920652`: SUCCESS — 620 Vitest passed / 4 skipped; 130 Playwright passed / 3 skipped; TypeScript, build, lint e PostgreSQL 16 SUCCESS.
- Cycle 0 `47667920705`, Migration & Seed Ledger `47667920681`, Security Audit `47667920759`: SUCCESS.
- P1-1 continua 🟡: parser criado, mas ainda falta integrar ao executor 1bc, gerar relatório de inválidos e provar rollback antes da migration.
