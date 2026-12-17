# Política de ledger inicial dos seeds

Data: 03/12/2026  
Estado: implementado; validação completa dos três pontos de entrada pendente de um run CI verde no workflow dedicado. Execução em produção não realizada.

## Objectivo

Qualquer utilizador criado por um seed com `saldoCents > 0` tem de possuir exactamente uma transacção inicial `saldo_inicial`, com o mesmo valor do saldo inicial do utilizador. O saldo da conta continua a ser o valor operacional da carteira; a transacção é o registo contabilístico de abertura, não um segundo crédito.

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

O workflow dedicado `.github/workflows/migration-seed-validation.yml` concluiu com **SUCCESS** no run [47186095181](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47186095181).

Output real:
```text
Prisma migration diff:
-- This is an empty migration.
OK: sem drift — zero DDL statements.

seed-full.ts: users=6; ledger_entries=6; mismatch=0
seed.ts: users=5; ledger_entries=5; mismatch=0
seed-minimal.ts: users=5; ledger_entries=5; mismatch=0
```

Os três datasets foram executados em bases PostgreSQL 16 isoladas. Total confirmado: **16/16 utilizadores positivos com ledger inicial correspondente**, sem divergências (6 + 5 + 5).

Os testes de reconciliação e concorrência foram executados no job `migration-validation` do run [47186095181](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47186095181):
- dry-run detectou uma entrada em falta e não escreveu;
- apply criou uma entrada e um AuditLog;
- dry-run posterior encontrou zero entradas em falta;
- duas execuções concorrentes e um rerun mantiveram exactamente uma linha;
- AuditLog de reconciliação confirmado.

A validação de migration também demonstrou zero DDL no diff semântico entre o histórico de migrations e o schema Prisma PostgreSQL.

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
SELECT u.id, u.saldoCents, COALESCE(SUM(t.valorCents), 0) AS ledger
FROM users u
LEFT JOIN transacoes t
  ON t."userId" = u.id AND t.tipo = 'saldo_inicial'
GROUP BY u.id, u.saldoCents
HAVING u.saldoCentsCents > 0
   AND u.saldoCents <> COALESCE(SUM(t.valorCents), 0);
```

**Não executar o reconciliador em produção por rotina.** A evidência CI não equivale a uma reconciliação da base de dados de produção. A Neon de teste actual é descartável e não foi usada por estes testes.
