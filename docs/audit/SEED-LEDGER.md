# Política de ledger inicial dos seeds

Data: 03/12/2026  
Estado: implementado e validado em PostgreSQL 16 no CI; execução em produção não realizada.

## Objectivo

Qualquer utilizador criado por um seed com `saldo > 0` tem de possuir exactamente uma transacção inicial `saldo_inicial`, com o mesmo valor do saldo inicial do utilizador. O saldo da conta continua a ser o valor operacional da carteira; a transacção é o registo contabilístico de abertura, não um segundo crédito.

## Referência e idempotência

- Referência determinística: `seed_inicial_<userId>`.
- Índice PostgreSQL UNIQUE parcial: `transacoes_saldo_inicial_referencia_unique`.
- Âmbito do índice: apenas linhas `tipo = 'saldo_inicial'` e referência não nula.
- O helper `prisma/seed-ledger.ts` verifica primeiro a existência e usa `INSERT ... ON CONFLICT ... DO NOTHING`, inferindo o índice parcial. Duas execuções concorrentes não duplicam a entrada.
- A preparação local do índice é idempotente; a migration `00000002_unique_saldo_inicial` é a fonte de verdade em PostgreSQL.

## Atomicidade

Os três pontos de entrada (`prisma/seed.ts`, `prisma/seed-minimal.ts` e `prisma/seed-full.ts`) executam o seed completo dentro de uma transacção interactiva Prisma:
- timeout: 30 segundos;
- maxWait: 5 segundos;
- a preparação do índice ocorre antes da transacção;
- qualquer falha no seed ou na criação do ledger reverte as alterações dessa execução.

## Reconciliação

Script: `scripts/reconcile-seed-ledger.ts`.

O script exige simultaneamente:
- argumento `--dry-run` ou `--apply`;
- `SEED_LEDGER_RECONCILE_ALLOW=1`;
- `NODE_ENV` diferente de `production`.

`--dry-run` é read-only: identifica utilizadores de seed com saldo positivo sem a referência esperada e não cria transacções nem AuditLogs.

`--apply` cria apenas entradas em falta, em transacção, com a mesma referência determinística e um AuditLog `seed.ledger.reconciled` por entrada criada. A operação não deve ser executada em produção sem revisão explícita, backup e autorização operacional.

## Evidência CI (PostgreSQL 16)

No run de CI `47179852965`:
- `seed-full.ts`: 6 utilizadores com saldo positivo, 6 entradas iniciais, 0 linhas divergentes.
- `seed.ts`: 5 utilizadores com saldo positivo, 5 entradas iniciais, 0 linhas divergentes.
- `seed-minimal.ts`: 5 utilizadores com saldo positivo, 5 entradas iniciais, 0 linhas divergentes.
- Total de fixtures positivas cobertas, somando os três datasets isolados: 16 (6 + 5 + 5).

Testes de reconciliação e concorrência no mesmo job:
- dry-run detectou uma entrada em falta e não escreveu;
- apply criou uma entrada e um AuditLog;
- dry-run posterior encontrou zero entradas em falta;
- duas execuções concorrentes e um rerun mantiveram exactamente uma linha;
- AuditLog de reconciliação confirmado.

Output SQL do seed completo:
```text
Ledger mismatch rows: 0
Positive-balance users: 6
Initial ledger entries: 6
```

Os datasets standard e minimal foram verificados separadamente no mesmo job, cada um com 0 divergências e 5 utilizadores positivos/5 entradas.

## Runbook para produção (ainda não executado)

1. Confirmar janela de manutenção e identificar inequivocamente a base de dados de destino.
2. Fazer backup verificável e registar o ponto de restauro.
3. Aplicar migrations aprovadas, incluindo `00000002_unique_saldo_inicial`, após revisão do estado do schema.
4. Executar primeiro `--dry-run` com `SEED_LEDGER_RECONCILE_ALLOW=1` num ambiente controlado e guardar o output.
5. Rever todos os candidatos e confirmar que pertencem efectivamente aos utilizadores de seed.
6. Só com aprovação explícita, executar `--apply`.
7. Repetir `--dry-run`; resultado esperado: `missingLedgerEntries: 0`.
8. Executar a consulta de reconciliação abaixo; resultado esperado: zero linhas.
9. Guardar logs, AuditLogs, SHA do código, versão da migration e evidência do backup.

Consulta de controlo:

```sql
SELECT u.id, u.saldo, COALESCE(SUM(t.valor), 0) AS ledger
FROM users u
LEFT JOIN transacoes t
  ON t."userId" = u.id AND t.tipo = 'saldo_inicial'
GROUP BY u.id, u.saldo
HAVING u.saldo > 0
   AND u.saldo <> COALESCE(SUM(t.valor), 0);
```

**Não executar o reconciliador em produção por rotina.** A evidência CI não equivale a uma reconciliação da base de dados de produção. A Neon de teste actual é descartável e não foi usada por estes testes.
