# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 09:45 WET  
> Estado: **pré-comercial** — POST /api/participacoes restaurado

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD, ledger | 🔴 |

## P1 / P2

| ID | Item | Estado |
|----|------|--------|
| P1-1 | Float → cêntimos | 🟡 rotas financeiras + cashback participações OK |
| CI | Lint/typecheck/unit | 🟡 a correr após restauro |

## Sessão #15

- **Restauro crítico**: `post-handler.ts` recuperado via GitHub Actions (`d928cbd`) desde `ad16578`
- **Cashback em cêntimos**: `fromCents(mulCents(toCents(...)))` aplicado via Actions (`f1f8251`)
- Técnica: workflows de emergência para contornar limite de tamanho do push MCP

## Feito (sessões anteriores)

- `tryToCents` no webhook MB WAY
- Comissão dashboard vendedor em cêntimos
- convert-prize comparação em cêntimos
- get-handler + route thin
