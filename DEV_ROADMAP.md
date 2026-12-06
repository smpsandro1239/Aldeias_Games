# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 15:15 WET  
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
