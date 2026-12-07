# FASE FINANCEIRA COMPLETA

**Data:** 2026-12-07  
**HEAD:** [`2a56c64753599d0f2bef6dd05b08d223f22283fd`](https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64753599d0f2bef6dd05b08d223f22283fd)  
**Tag:** `v0.9.0-financial-ready`

---

## Sumário executivo

- **22 campos monetários** migrados Float → Int cents (`saldoCents`, `valorCents`, `valorPagoCents`, `precoCents`, etc.)
- **0 writes float** em `src/app` (produção) — verificado por grep `saldo: { increment|decrement|gte`
- **0 writes float** em `__tests__` nos fluxos de ledger migrados
- **Migration** `00000003_migrate_float_to_cents` no repositório
- **Helpers** `@/lib/money`: `toCents`, `fromCents`, `mulCents`, `addCents`, `subCents`, `hasExactCents`, `tryToCents`
- **Ledger** com compensações e tipos de movimento; fronteira API em euros via `fromCents`
- **Idempotência** consolidada: `posOperation`, header `Idempotency-Key`, chaves Stripe, `paymentOperationId`
- **Invariant tests:** `src/__tests__/unit/participacao-cents-invariant.test.ts` (2€ → 200 cents, sem dupla conversão)
- **HEAD:** https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64753599d0f2bef6dd05b08d223f22283fd

---

## Commits do refactor (cronológico, 1bc-5)

| Etapa | SHA | Descrição |
|-------|-----|-----------|
| Batch 1 wallet | [`d6aac92`](https://github.com/smpsandro1239/Aldeias_Games/commit/d6aac92) | close wallet cents batch |
| Batch 2 participações | [`0af29e7`](https://github.com/smpsandro1239/Aldeias_Games/commit/0af29e7) | post/get handlers; fix dupla conversão |
| Batch 2 get-handler | [`d613c12`](https://github.com/smpsandro1239/Aldeias_Games/commit/d613c12) | precoCents + fromCents API |
| Batch 3 admin | [`3c94555`](https://github.com/smpsandro1239/Aldeias_Games/commit/3c94555) | vendedores-stats + convert-prize |
| Batch 3/4 | [`1a11803`](https://github.com/smpsandro1239/Aldeias_Games/commit/1a11803) | stripe typo + convert-prize + mbway |
| Invariant tests | [`a8635ef`](https://github.com/smpsandro1239/Aldeias_Games/commit/a8635ef) | participacao-cents-invariant |
| Batch 5 cofre | [`f4a04c9`](https://github.com/smpsandro1239/Aldeias_Games/commit/f4a04c9) | cofre API + deposit/withdrawal libs |
| Batch 5 boundary | [`24dff9c`](https://github.com/smpsandro1239/Aldeias_Games/commit/24dff9c) | fromCents API boundary cofre |
| Batch 6 lib | [`7e0f2b4`](https://github.com/smpsandro1239/Aldeias_Games/commit/7e0f2b4) | entrega-saldo, auth, db-init, oauth |
| Batch 7 jogos API | [`31cd5b7`](https://github.com/smpsandro1239/Aldeias_Games/commit/31cd5b7) | precoCents create + fromCents list |
| Batch 7 residual | [`5925fae`](https://github.com/smpsandro1239/Aldeias_Games/commit/5925fae) | ranking, stripe webhook, cashbox, etc. |
| Batch 7 leftovers | [`b89f3bc`](https://github.com/smpsandro1239/Aldeias_Games/commit/b89f3bc) | claim-premio, dashboard, perfil, rgpd |
| Fase 2 core | [`ad2605f`](https://github.com/smpsandro1239/Aldeias_Games/commit/ad2605f) | apostas + pedidos-carregamento + game-pricing |
| Fase 2b | [`7a54f24`](https://github.com/smpsandro1239/Aldeias_Games/commit/7a54f24) | carregamento, euromilhoes sortear, claim residual |
| Fase 4 testes | [`2a56c64`](https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64) | unit/integration tests → cents |

Fundação pré-batch (schema/migration/helpers): ver `prisma/migrations/00000003_migrate_float_to_cents/` e `src/lib/money.ts` no histórico do repo.

---

## Pendente (Sandro, operacional)

- [ ] Executar **AG004-RUNBOOK** em Neon prod
- [ ] Executar **MIGRATIONS-RUNBOOK** (apagar Neon, criar nova limpa, migrate deploy + seeds)
- [ ] Executar **SEED-LEDGER** em Neon prod
- [ ] Configurar `STRIPE_SECRET_KEY` (test mode) nos GitHub Secrets
- [ ] Configurar `MBWAY_*` nos GitHub Secrets
- [ ] Validar **RGPD-001** em prod: login admin A, tentar GET participação aldeia B → **403** (não 200)
- [ ] Assinar matriz de conformidade RGPD
- [ ] Smoke test E2E em prod pré-comercial:
  - crédito 10€ → compra raspadinha 2€ → saldo 8€ → cancelamento → saldo 10€ + 2 transações

---

## Known issues (não bloqueiam comercialização)

- Issue **#31**: Stripe E2E real (aguarda secret)
- Issue **#32**: MBWay E2E real (aguarda secret)
- Issue **#41**: 4 HIGH deps transitivas Prisma 6 (fix requer Prisma 7, deferido pós-comercialização)
- Issue **#43**: 666 `no-explicit-any` (dívida técnica)
- 13 zero-step migrations históricas (arquivadas na baseline, sem efeito)

---

## Critério de fecho (agente)

Código de produção e testes alinhados a **integer cents**.  
Operações de base de dados em **Neon prod** e secrets de pagamento ficam a cargo do Sandro.
