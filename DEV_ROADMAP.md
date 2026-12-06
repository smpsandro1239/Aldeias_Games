# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 06/12/2026 (sessão autonomous #10)  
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
| P1-1 | Float → cêntimos | 🟡 quase completo em rotas financeiras; schema/ledger P0 |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| P2-6 | Índice de docs históricos | ✅ `docs/ARCHIVE_INDEX.md` |
| P2-x | Constantes partilhadas nos hooks de jogos | ✅ rifa / poio / euro |
| CI | Unit + E2E + rate-limit postgres-mfa | ✅ (#2019, #2023) |

---

## Sessão #10

- CI #2023 **success** (incl. rate-limit no postgres-mfa)
- MB WAY `pagamentos` + `webhook`: toCents / cashback helpers
- Restos `Math.round(*100)`: validações de 2 casas (OK manter)

## Sessão #9

- Admin comissão, pagamentos/stripe, CI rate-limit step
- CI #2019 success

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
