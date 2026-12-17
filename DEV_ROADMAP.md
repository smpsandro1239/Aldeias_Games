# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 16:20 WET  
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


## Webhooks/confirmations legadas — 06/12/2026

- Stripe e MB WAY webhooks deixam de aceitar reservas/ledger Float com fracção de cêntimo.
- Confirmação administrativa de carregamento e confirmação financeira de entrega aplicam guard exact-cent antes de qualquer crédito/transferência.
- CI `47669328298`: SUCCESS — 622 Vitest passed / 4 skipped; 130 Playwright passed / 3 skipped; TypeScript, build, lint e PostgreSQL 16 SUCCESS.
- Cycle 0 `47669328331`, Migration & Seed Ledger `47669328326`, Security Audit `47669328345`: SUCCESS.
- P1-1 continua 🟡: parser pronto, mas backfill/migration e reconciliação de históricos pendentes.


## Carteira e comissões — 06/12/2026

- `/api/apostas` valida preço e saldo legados antes de debitar.
- `/api/admin/vendedores` valida o ledger base da comissão e agrega `comissaoTotal` em cêntimos.
- CI `47671035375`: SUCCESS — 623 Vitest passed / 4 skipped; 130 Playwright passed / 3 skipped; TypeScript, build, lint e PostgreSQL 16 SUCCESS.
- Cycle 0 `47671035303`, Migration & Seed Ledger `47671035277`, Security Audit `47671035377`: SUCCESS.
- P1-1 continua 🟡: todos estes guards reduzem risco de novas operações; dados históricos e schema Float continuam a exigir backfill controlado.


## Follow-up — segunda passagem 1bc (06/12/2026)

- Consumidores adicionais confirmados: wallet/ranking/exports de participações; checkout Stripe de planos; SQL raw e agregações da reconciliação de caixa/cofre; exports de Venda; configuração JSON de prémios/Poio.
- Bloqueio novo: Prisma `Int` no PostgreSQL é signed 32-bit (máximo €21.474.836,47). Confirmar máximos históricos antes de escolher Int ou BigInt.
- O workflow `refactor-money-executor.yml` só disponibiliza a subfase 1a; executor/scanner 1bc ainda não existe.
- Próximo gate: scanner read-only paginado em PostgreSQL 16, relatório por campo e garantia de zero writes; só depois migration aditiva.
- Nenhuma migration, alteração de schema ou backfill foi executado.
