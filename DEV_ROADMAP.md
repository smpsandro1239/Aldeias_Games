# Aldeias Games — Roadmap

> Última actualização: 06/12/2026 11:12 WET  
> Estado: **pré-comercial** — POST /api/participacoes OK; P1-1 alargado

---

## P0 — Só com Sandro

| ID | Item | Estado |
|----|------|--------|
| P0-1…P0-6 | Stripe/MB WAY sandbox, Neon, AG-004, RGPD, ledger schema | 🔴 |

## P1 / P2

| ID | Item | Estado |
|----|------|--------|
| P1-1 | Float → cêntimos | 🟢 rotas críticas + agregações + `hasExactCents` |
| CI | Lint/typecheck/unit | 🟡 a validar no HEAD |

## Sessão #18

- `hasExactCents` em `src/lib/money.ts` + testes
- Validação unificada: pedido-depósito, entrega-saldo, MB WAY carregamento
- Analytics / stats / financeiro / rentabilidade / vendedor já em cêntimos (sessões #16–17)

## Feito (sessões recentes)

- Restauro post-handler via Actions + cashback em cêntimos
- Webhook MB WAY `tryToCents` / `amountMatches`
- Comissão dashboard vendedor, convert-prize, apostas custo/cashback
