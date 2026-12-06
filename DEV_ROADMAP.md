# Aldeias Games — Roadmap de Desenvolvimento

> Última actualização: 06/12/2026 (sessão autonomous #12)  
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
| P1-1 | Float → cêntimos | 🟡 rotas financeiras migradas; schema/ledger P0 |
| P1-2 | Ledger | 🟡 aguarda P0-6 |
| P2-2 | QR real + `/verificar` id/hash | ✅ |
| CI | Unit + E2E + rate-limit postgres-mfa | ✅ (#2019, #2023) |

---

## Sessão #12

- Stripe webhook: `valorTotal` + crédito saldo via `fromCents`
- Admin vendedores-stats: comissão via `toCents/mulCents/fromCents`
- Modal esvaziar-saco: `toCents` no fingerprint de idempotência

## Sessão #11

- Restaurado `pagamentos/mbway` + webhook MB WAY money helpers

## Bloqueado sem ti

Sandbox pagamentos, Neon produção, decisões ledger/refunds, KMS.
