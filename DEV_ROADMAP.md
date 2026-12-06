# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 11:42 WET  
> Estado: **pré-comercial** — P1-1 (cêntimos) essencialmente concluído no código de aplicação

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD, ledger schema | 🔴 |

## P1 / P2

| ID | Item | Estado |
|----|------|--------|
| P1-1 | Float → cêntimos | 🟢 helpers + rotas críticas + agregações + `hasExactCents` |
| CI | Lint/typecheck/unit | 🟡 a validar no HEAD |

## Sessões #16–#20 (resumo)

- Restauro `post-handler` via Actions; cashback em cêntimos
- Rentabilidade, financeiro, vendedor, stats, analytics em cêntimos
- `hasExactCents` + validação unificada (depósito, entrega, MB WAY, wallet, Euromilhões)
- Ranking: totais normalizados via `toCents`/`fromCents`
- Restauros seguros de ficheiros grandes via workflows GitHub Actions

## Ainda legado (aceitável)

- Colunas Prisma em euros float (migração schema = P0)
- UI `toFixed(2)` só para display
