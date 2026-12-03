# Auditoria do squash de migrations

## Decisão e motivo

O histórico anterior continha 25 migrations. A migration 2 era um dump integral do schema (1114 linhas), o que tornava a sequência histórica redundante e difícil de auditar como evolução incremental. Foi adoptada uma nova história de migrations: baseline inicial gerada a partir do schema actual e uma migration incremental posterior para `saldo_inicial`.

As 25 migrations anteriores foram preservadas, sem eliminação, em `prisma/migrations_archive/` para rastreabilidade histórica. A pasta activa `prisma/migrations/` contém:

- `00000000_baseline/migration.sql` — baseline gerada pelo Prisma CLI.
- `00000001_add_saldo_inicial/migration.sql` — adiciona o valor `saldo_inicial` ao enum `TipoTransacao`.
- `migration_lock.toml` — provider PostgreSQL.

## Geração e conteúdo da baseline

A baseline contém 1497 linhas e foi gerada por `prisma migrate diff`, não escrita manualmente. O schema PostgreSQL é derivado de `prisma/schema.prisma` através de `scripts/gen-postgres-schema.js`.

Comando de regeneração, a partir da raiz do repositório:

```bash
node scripts/gen-postgres-schema.js
npx prisma@6.19.3 migrate diff --from-empty \
  --to-schema-datamodel prisma/schema.postgres.prisma \
  --script > prisma/migrations/00000000_baseline/migration.sql
```

Depois da geração, voltar a acrescentar e rever os cinco índices parciais PostgreSQL abaixo. Estes índices não são expressáveis integralmente no Prisma schema e têm de permanecer na baseline:

1. `transacoes_comissao_referencia_unique`
2. `transacoes_pagamento_externo_referencia_unique`
3. `transacoes_carregamento_referencia_unique`
4. `participacoes_mbway_referencia_unique`
5. `direito_esquecimento_one_pending_per_user`

A regeneração não está completa até os cinco índices estarem presentes e a validação de migrations em PostgreSQL 16 passar.

## Enums e schema de referência

O schema contém **21 enums**, não 16:

- 16 enums iniciais/históricos.
- 5 enums adicionais: `VaultTipo`, `VaultEstado`, `CashboxTipo`, `DepositoEstado` e `GrelhaEstado`.

O baseline reproduziu os 21 enums. A expectativa anterior de 16 no teste de CI estava desactualizada e foi corrigida para 21, com comentário explicativo no workflow.

**`prisma/schema.prisma` é a fonte de verdade absoluta do modelo de dados.** `prisma/schema.postgres.prisma` é um artefacto derivado para operações PostgreSQL. Não usar `db pull` para substituir o schema de referência nem reconstruir o modelo a partir da Neon actual.

## Validação automatizada

O workflow CI aplica as migrations activas de raiz numa instância limpa PostgreSQL 16, através de `prisma migrate deploy`, e valida:

- enum `TipoTransacao` incluindo `saldo_inicial`;
- contagem de 21 enums;
- pelo menos 41 tabelas aplicacionais;
- presença e natureza parcial dos cinco índices;
- inserção de uma transacção `saldo_inicial`;
- inserção de uma transacção `pagamento_jogo`.

Evidência do run **47150512128**: SUCCESS. O log reportou 52 tabelas, 21 enums, os cinco índices esperados e as duas linhas de transacção inseridas e consultadas com os tipos correctos. A CI valida uma base efémera de teste; não executa migrations na Neon.

## Neon e comercialização

A Neon actual contém apenas dados fictícios e é considerada descartável. Antes da comercialização será apagada/substituída por uma Neon nova e vazia, seguindo integralmente `MIGRATIONS-RUNBOOK.md`. Não preservar os dados actuais, não executar `db pull` e não executar `migrate resolve` na Neon actual como parte deste processo.

A decisão de substituir a Neon não dispensa backup/ponto de restauro operacional antes da mudança, nem a verificação pós-deploy na nova base de dados.
