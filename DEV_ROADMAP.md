# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 05/12/2026 (sessão autonomous #3)  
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
| P1-4 | Rentabilidade backend | ✅ |
| P1-5 | Preço efectivo Poio | ✅ (API + UI hook) |
| P1-1 | Float → cêntimos | 🟡 helpers only |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| P2-6 | Índice de docs históricos | ✅ `docs/ARCHIVE_INDEX.md` |
| P2-x | Constantes partilhadas nos hooks de jogos | ✅ rifa / poio / euro |

---

## Sessão #3

- `use-rifa-game` → `RIFA_MAX_NUMEROS_POR_PARTICIPACAO` + `RIFA_RANDOM_OPTIONS`
- `use-poio-game` → `POIO_RANDOM_OPTIONS` + `getPrecoEfetivo`
- `euromilhoes-types` → reexport de `@/lib/game-constants`
- `docs/ARCHIVE_INDEX.md` — mapa dos RELATORIO/ANALISE legados

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
