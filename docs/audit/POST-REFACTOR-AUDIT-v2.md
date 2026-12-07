# POST-REFACTOR-AUDIT v2

**Data:** 2026-12-07  
**HEAD:** `ed701b0907fd4e3ae71f8febc7d9c6dd4777716b`  
**Pré-requisitos:** Ciclos A–D deste scope.

---

## Tabela (8 critérios)

| # | Critério | Estado | Evidência |
|---|----------|--------|-----------|
| 1 | 0 writes Float monetários Prisma em `src/app` | **PASS** | grep `saldo: 0` / `saldo: {` → NONE após P0 |
| 2 | 0 `Math.round(*100)` fora de `money.ts` | **PASS** | wallet-balance usa `toCents(parseFloat(amount))` |
| 3 | 22 campos migration = Int | **PASS** | inalterado; 22/22 Int |
| 4 | Migration 00000003 em PG16 fresh | **INCONCLUSIVE** | sem Docker/PG neste ambiente |
| 5 | SUM(ledger)===saldoCents | **PARTIAL** | script CI corrigido; runtime SQL não executado |
| 6 | movimentoOriginalId funcional | **PARTIAL** | schema + `src/lib/ledger.ts` + teste unitário; sem E2E DB |
| 7 | Idempotência 2 paralelas | **PARTIAL** | testes sequenciais; paralelismo não re-executado |
| 8 | E2E crédito→compra→cancel→saldo | **PARTIAL** | endpoint `cancelar` existe; Playwright E2E não corrido |

**Declaração:** **Refactor verificado parcial: 3 PASS + 4 PARTIAL + 1 INCONCLUSIVE (0 FAIL de regressão P0 aberta).**  
**Não** se declara 8/8 PASS.

---

## Commits deste scope

| Ciclo | SHA | Link |
|-------|-----|------|
| A P0 | `4198768` | https://github.com/smpsandro1239/Aldeias_Games/commit/4198768c55b9a864c0cbf90f84aa351d05def57e |
| C/D ledger+wallet | `ed701b0` | https://github.com/smpsandro1239/Aldeias_Games/commit/ed701b0907fd4e3ae71f8febc7d9c6dd4777716b |
| C migration SQL | `405142a` | https://github.com/smpsandro1239/Aldeias_Games/commit/405142aaf17af1782827c86e8163cd8163bf173e |

### Greps pós-P0 (critério 1)
```
rg -n '\bsaldo:\s*0\b|\bsaldo:\s*\{' src/app --type ts
→ NONE
registar: saldoCents: 0
```

### Critério 2
```
wallet-balance: toCents(parseFloat(amount)) ×2
Math.round(parseFloat(amount)*100) → 0
```

### Critério 6 (schema em ed701b0)
- `tipoMovimento TipoMovimento @default(NORMAL)`
- `movimentoOriginalId String?` + relation Compensacao
- `enum TipoMovimento { NORMAL ESTORNO CHARGEBACK REEMBOLSO COMPENSACAO }`
- `src/lib/ledger.ts` — `estornar` / `reembolsar` / `chargeback`
- `src/app/api/participacoes/[id]/cancelar/route.ts`
- `prisma/migrations/00000004_add_ledger_compensations/migration.sql`
- `src/__tests__/unit/ledger-estorno.test.ts`

### Critério 5 tooling
`scripts/verify-seed-ledger-ci.sh` usa `u."saldoCents"` / `t."valorCents"`.

---

## Ainda em aberto (não P0 código)

1. Correr `00000003` + `00000004` em PG16 fresh (CI/Neon) e anexar output.
2. Correr `verify-seed-ledger-ci.sh` com DATABASE_URL real.
3. Vitest `ledger-estorno` + teste concorrência paralelo.
4. Playwright E2E crédito→compra→cancelar.

---

## P0 anteriores

- **P0-REGISTAR-SALDO:** FECHADO — https://github.com/smpsandro1239/Aldeias_Games/commit/4198768c55b9a864c0cbf90f84aa351d05def57e
- **P0-SEED-VERIFY-SCRIPT:** FECHADO — mesmo commit
