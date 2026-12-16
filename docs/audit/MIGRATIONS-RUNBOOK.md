# Runbook — deploy de migrations PostgreSQL

## Âmbito e pré-condições

Este procedimento prepara a base de dados para a comercialização do Aldeias Games. **A Neon actual é descartável**, contém dados fictícios e será substituída. Não existe requisito de preservar os dados actuais.

- Executar numa janela de manutenção, com acesso administrativo à Neon e Vercel.
- Confirmar que o commit contendo baseline, migration incremental, seeds corrigidos e este runbook está integrado em `main`.
- Confirmar os GitHub Actions relevantes verdes.
- Ter acesso ao projecto Neon, ao painel Vercel e aos secrets necessários.
- Não executar este procedimento contra a Neon actual como se fosse uma migração de dados a preservar.
- Não usar `prisma db pull` para alterar `prisma/schema.prisma`.
- Não usar `prisma migrate resolve` para contornar falhas de deploy.

## Estratégia para comercialização

1. **Criar um ponto de restauro operacional da Neon actual.** Apesar de descartável, registar o estado/branch e a opção de restore disponível no painel Neon antes de apagar ou substituir. Confirmar que o ponto de restauro está acessível e anotar a janela de retenção.
2. **Apagar/substituir a Neon actual** apenas depois de confirmar o ponto de restauro e a intenção de descarte. Não copiar dados fictícios para a nova base.
3. **Criar uma Neon nova e vazia**, com PostgreSQL compatível com a versão testada (PostgreSQL 16), e obter a connection string directa adequada a migrations.
4. **Configurar a nova base** como `DATABASE_URL` no ambiente de execução de migrations e gerar o schema PostgreSQL derivado:
   ```bash
   node scripts/gen-postgres-schema.js
   npx prisma@6.19.3 migrate deploy --schema prisma/schema.postgres.prisma
   ```
   O comando deve aplicar `00000000_baseline`, `00000001_add_saldo_inicial` e `00000002_unique_saldo_inicial`. Se falhar, parar e diagnosticar; não marcar migrations como aplicadas manualmente.
5. **Executar os seeds corrigidos (trabalho 3b)** apenas depois de a implementação de ledger inicial estar integrada e testada. Os seeds devem criar as entradas `saldo_inicial` idempotentemente e de forma transaccional. Não executar seeds antigos que atribuam saldo sem correspondente transacção de ledger.
6. **Executar a reconciliação do ledger (trabalho 3c)** em `--dry-run`, rever o relatório e só usar `--apply` com autorização operacional explícita e evidência guardada.
7. **Apontar Vercel para a Neon nova** actualizando os secrets/variáveis de ambiente em todos os ambientes aplicáveis. Fazer redeploy e confirmar que a aplicação liga à base nova. Nunca colocar connection strings em logs, commits ou documentação.
8. **Executar verificações de smoke test** de autenticação, isolamento multi-tenant, leitura de saldo e ledger, e fluxos financeiros em modo de teste antes de abrir o serviço.

## Verificação pós-deploy

Executar as consultas na Neon nova usando uma sessão administrativa. Guardar os resultados (sem credenciais nem dados pessoais) no registo de release.

### Enums

```sql
SELECT t.typname AS enum_name, e.enumlabel AS enum_value
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname, e.enumsortorder;
```

Confirmar 21 tipos enum e que `TipoTransacao` inclui `saldo_inicial`.

### Índices parciais

```sql
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'transacoes_comissao_referencia_unique',
    'transacoes_pagamento_externo_referencia_unique',
    'transacoes_carregamento_referencia_unique',
    'participacoes_mbway_referencia_unique',
    'direito_esquecimento_one_pending_per_user'
  )
ORDER BY indexname;
```

Confirmar seis resultados e que cada definição contém a cláusula `WHERE`.

### Estado de migrations e tabelas

```sql
SELECT migration_name, finished_at, rolled_back_at
FROM _prisma_migrations
ORDER BY started_at;

SELECT count(*) AS application_tables
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
  AND table_name <> '_prisma_migrations';
```

Confirmar as três migrations activas concluídas sem rollback e pelo menos 41 tabelas aplicacionais (a CI de referência reportou 52).

## Rollback / recuperação

- **Antes da substituição:** o ponto de restauro/restore da Neon actual é a salvaguarda para recuperar o ambiente anterior, dentro da janela de retenção disponibilizada pela Neon.
- **Após criar a Neon nova:** se o deploy falhar, não apontar Vercel para uma base incompleta. Manter a aplicação sem tráfego/produção, preservar logs e corrigir a causa. Para voltar ao ambiente anterior, restaurar a Neon a partir do ponto de restauro registado ou reactivar a branch/base antiga, se ainda existir e estiver dentro da retenção.
- **Depois de a nova base receber dados reais:** não apagar nem recriar a base como rollback. Usar o mecanismo de restore/PITR da Neon para um ponto anterior ao incidente, avaliando perda de dados e consistência com operações externas. Coordenar a recuperação com a indisponibilidade da aplicação e reconciliação financeira.
- Não existe rollback automático de migrations PostgreSQL neste runbook. Não remover enums/índices/tabelas manualmente para tentar reverter parcialmente uma baseline aplicada.

## Registo obrigatório

Guardar data/hora, SHA do commit, run CI, identificador do projecto/branch Neon (nunca a connection string), resultado de cada consulta, resultado dos smoke tests e ponto de restauro utilizado. O responsável deve aprovar explicitamente a passagem a tráfego real.
