# POST-REFACTOR AUDIT — verificação independente

**Data:** 2026-12-07  
**HEAD auditado:** `53365026bc14027b4ac9ddd9861be883de7cdf28` (main)  
**Método:** clone fresco; greps e leitura de schema/migration/testes; **sem** confiar em AUTO-PROMPT anteriores.  
**Ambiente:** sem Docker/PostgreSQL local — pontos 4–5–8 com limite de execução runtime.

---

## Tabela de verificação (8 pontos)

| # | Critério | Estado | Evidência |
|---|----------|--------|-----------|
| 1 | 0 campos monetários Float *escritos* em `src/app` via Prisma | **FAIL** | 1 write residual: `saldo: 0` em create user |
| 2 | 0 `Math.round(*100)` fora de `src/lib/money.ts` | **FAIL** | 2 ocorrências em `wallet-balance.tsx` |
| 3 | 22 campos da migration são `Int` em `schema.prisma` | **PASS** | 22/22 `*Cents Int` confirmados |
| 4 | Migration `00000003` applied em PG16 fresh | **INCONCLUSIVE** | Sem Docker/PG local; SQL presente e coerente |
| 5 | Seeds: `SUM(ledger) === saldoCents` | **FAIL tooling** / **INCONCLUSIVE runtime** | Script CI ainda usa `u.saldo` / `t.valor` |
| 6 | Ledger compensações (`movimentoOriginalId`) | **FAIL** | Campo **inexistente** no schema |
| 7 | Idempotência caixa/cofre: 2 paralelas → 1 | **PARTIAL** | Testes de duplicado sequencial; sem prova paralela executada |
| 8 | E2E crédito→compra→cancel→saldo | **FAIL / bloqueado** | Cancel formal **não implementado** (API bloqueia) |

**Declaração:** **regressões / lacunas encontradas** — **não** “refactor verificado” na íntegra dos 8 critérios.

---

## Detalhe por ponto

### 1) Writes monetários Float em `src/app`

**Comando:**
```bash
rg -n '\bsaldo:\s*(0|\{)' src/app --type ts
rg -n 'saldo:\s*\{\s*(increment|decrement|gte)' src/app --type ts
```

**Output real (relevante):**
```
src/app/api/aldeias/[id]/membros/registar/route.ts:66:
  data: { ..., saldo: 0 },
```
Nenhum `saldo: { increment|decrement|gte }` encontrado em `src/app`.

**FAIL** por **1 create** com `saldo` (legado) em vez de `saldoCents`.

**Ficheiro:** `src/app/api/aldeias/[id]/membros/registar/route.ts`

---

### 2) `Math.round(*100)` fora de `money.ts`

**Comando:**
```bash
rg -n 'Math\.round\([^)]*\*\s*100' src --type ts
```

**Output real:**
```
src/components/wallet/wallet-balance.tsx:254:
  const amountCents = Math.round(parseFloat(amount) * 100);
src/components/wallet/wallet-balance.tsx:294:
  const amountCents = Math.round(parseFloat(amount) * 100);
```

**FAIL.** Ficheiro: `src/components/wallet/wallet-balance.tsx`

---

### 3) 22 campos `Int` no schema

**Resultado:** **22/22 PASS** (todos os RENAME de `00000003` mapeados a `*Cents Int`).

Float residual fora dos 22 (métricas/taxas): `comissaoPercentual`, `valorMercadoVaca`, `custoMedioPrevisto`, `totalAngariado`, `amount`, etc.

---

### 4) Migration `00000003` em PG16 fresh

Docker/PG local indisponível. SQL estático coerente (22 RENAME + ROUND*100).

**INCONCLUSIVE** runtime.

---

### 5) Seeds: SUM(ledger) === saldoCents

`scripts/verify-seed-ledger-ci.sh` ainda usa `u.saldo` e `t.valor`.

**FAIL tooling** + **INCONCLUSIVE runtime**.

---

### 6) Compensações (`movimentoOriginalId`)

`rg movimentoOriginalId` → vazio. Modelo Transacao sem o campo. Refund Stripe desactivado.

**FAIL.**

---

### 7) Idempotência

posOperation + Idempotency-Key + unique clientRequestId. Testes sequenciais de duplicate; prova paralela não executada.

**PARTIAL.**

---

### 8) E2E crédito → compra → cancel → saldo

API bloqueia cancel formal de participação até existir fluxo de estorno.

**FAIL / bloqueado por design.**

---

## Regressões / lacunas

| ID | Severidade | Descrição |
|----|------------|-----------|
| R1 | **P0** | `registar` cria User com `saldo: 0` |
| R2 | **P1** | `wallet-balance.tsx` Math.round*100 fora de money.ts |
| R3 | **P0** | `verify-seed-ledger-ci.sh` colunas legadas |
| R4 | **P1** | `movimentoOriginalId` não implementado |
| R5 | **P1** | Cancel/reembolso participação não implementado |
| R6 | **P2** | Testes postgres pos-characterization ainda usam `.saldo` |
| R7 | Info | Float residual em métricas (fora dos 22) |

---

## Issues P0 abertas (sem correcção neste scope)

1. **P0-REGISTAR-SALDO** — `src/app/api/aldeias/[id]/membros/registar/route.ts:66`
2. **P0-SEED-VERIFY-SCRIPT** — `scripts/verify-seed-ledger-ci.sh`

Correcção = **novo scope** explícito.

---

## Declaração final

> **Regressões encontradas.**  
> O núcleo dos 22 campos está em Int e a maior parte dos writes de ledger usa *Cents, mas **não** se declara "refactor verificado" nos 8 critérios: 2 P0, falhas nos pontos 2, 5 (tooling), 6 e 8, e pontos 4/7 sem prova runtime completa.
