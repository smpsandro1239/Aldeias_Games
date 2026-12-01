# POS-03 — auditoria do schema Prisma e estratégia de evolução da BD

**Data:** 01/12/2026  
**Branch auditada:** `security/dependency-remediation`  
**HEAD auditado:** `2610f344b0c725510992b0d00c61e0bef48b54fc`  
**Base funcional:** `main` em `5f75aae0453d5e323e592f113a73e1dcdda5d816`  
**Natureza:** auditoria estática dos ficheiros versionados; sem ligação à BD de produção, sem execução de Prisma CLI e sem alterações de schema/código.

## 1. Resultado executivo

A hipótese de existirem dois schemas Prisma mantidos em paralelo não corresponde ao repositório versionado.

- Existe um único schema versionado: `prisma/schema.prisma`.
- Esse schema declara `provider = "sqlite"`.
- O ficheiro `prisma/schema.postgres.prisma` não está versionado. É gerado durante a CI PostgreSQL por `scripts/gen-postgres-schema.js`, que copia o schema principal e substitui apenas o provider SQLite por PostgreSQL.
- O job PostgreSQL da CI usa esse schema gerado e executa `prisma db push`; não aplica migrations.
- O workflow de deploy executa `prisma db push` com o schema predefinido, sem gerar explicitamente o schema PostgreSQL nesse workflow.
- O `migration_lock.toml` declara `provider = "postgresql"`, mas o schema principal declara SQLite.
- As migrations SQL existentes são PostgreSQL e não representam integralmente o schema actual. As duas migrations iniciais analisadas repetem a criação de tipos e tabelas; não constituem uma cadeia segura de migrations aplicável sequencialmente a uma BD vazia.
- O modelo actual `WebhookEvent` existe no schema, mas não aparece nas duas migrations-base analisadas.

**Conclusão:** não é seguro criar agora uma migration de `PosOperation` e assumir que será aplicada pelo pipeline actual. Antes é necessário decidir e testar uma estratégia de schema/deploy coerente. A implementação POS-03 deve permanecer bloqueada nesta fase.

## 2. Schema e geração de cliente

### Evidência

1. `prisma/schema.prisma` começa com:
   - generator `prisma-client-js`;
   - datasource `db`;
   - `provider = "sqlite"`;
   - URL `env("DATABASE_URL")`.

2. A árvore Git contém `prisma/schema.prisma`, mas não contém `prisma/schema.postgres.prisma`.

3. `scripts/gen-postgres-schema.js`:
   - lê `prisma/schema.prisma`;
   - exige que o provider seja SQLite;
   - substitui somente `provider = "sqlite"` por `provider = "postgresql"`;
   - escreve `prisma/schema.postgres.prisma`.

4. A CI PostgreSQL executa o script acima, gera o Prisma Client com `--schema=prisma/schema.postgres.prisma` e prepara a BD com `prisma db push --schema=prisma/schema.postgres.prisma`.

### Implicação

Não há actualmente dois contratos de dados independentes para manter sincronizados. Há um schema-fonte SQLite e uma variante PostgreSQL gerada mecanicamente. A transformação só altera o provider; não prova por si só compatibilidade semântica de cada tipo, índice, default, JSON, constraint ou operação SQL.

A futura alteração de `PosOperation` terá de ser feita no schema-fonte e validada nos dois providers através do processo de geração existente. Não criar manualmente um segundo schema divergente.

## 3. Estratégia efectiva de migrations e deploy

### CI

O job `postgres-mfa`:
1. inicia PostgreSQL 16;
2. gera `schema.postgres.prisma`;
3. gera Prisma Client com esse schema;
4. executa `prisma db push --schema=prisma/schema.postgres.prisma`;
5. executa testes PostgreSQL.

O job principal usa SQLite e também executa `prisma db push` para preparar a BD E2E.

### Deploy

O workflow `.github/workflows/deploy.yml`:
1. executa `prisma generate` sem indicar `--schema`;
2. executa `prisma db push --skip-generate` sem indicar `--schema`;
3. prossegue para build/deploy Vercel.

O workflow não executa `prisma migrate deploy`. Também não invoca `scripts/gen-postgres-schema.js` antes do push.

**Risco a resolver:** a selecção do schema/provider usado no deploy tem de ser inequívoca e compatível com o formato real de `DATABASE_URL` de produção. A auditoria dos ficheiros não permite inferir o valor do segredo nem o provider da BD de produção; é necessária confirmação no ambiente de execução, sem expor credenciais.

### package.json

Os scripts de BD disponíveis são `db:push`, `db:generate` e `db:studio`. Não existe script de migração nem comando `migrate deploy` no fluxo de scripts apresentado.

## 4. Estado e qualidade das migrations versionadas

O `prisma/migrations/migration_lock.toml` declara PostgreSQL.

A árvore contém oito directórios de migration:
- `20260504172718_add_numero_vendido`
- `20260517134620_add_google_oauth_fields`
- `20260517220021_add_apple_id_field`
- `20260518024615_add_authprovider`
- `20260518041147_add_onboarding_completed`
- `20260522073026_add_experiencia_nivel_pontos_to_aldeia`
- `20260528222901_add_tombola_fields`
- `20260529002207_add_tombola_mode_field`

### Inconsistências verificadas

- A migration `20260504172718_add_numero_vendido` contém uma criação extensa de schema, incluindo `CREATE TYPE "UserRole"` e `CREATE TABLE "users"`.
- A migration `20260528222901_add_tombola_fields` também contém `CREATE TYPE "UserRole"` e `CREATE TABLE "users"`, sem guards `IF NOT EXISTS` nessas instruções.
- Logo, aplicar ambas sequencialmente desde uma BD vazia tentaria recriar objectos já criados e falharia. Não tratar a pasta actual como cadeia de migrations limpa/reproduzível.
- Ambas as migrations-base analisadas não criam `webhook_events`, apesar de `WebhookEvent` existir no schema actual.
- A migration `20260522073026` altera defaults e adiciona colunas de aldeia, mas a evolução global do schema não está reflectida de forma consistente nas migrations analisadas.
- O pipeline observado evita esta cadeia e sincroniza o estado pretendido com `db push`.

Isto não prova o estado de `_prisma_migrations` nem a estrutura exacta da BD de produção. Não foi possível consultar a BD real nesta auditoria.

## 5. Modelos actuais relevantes

### Participacao

O modelo `Participacao` inclui:
- `id` CUID;
- `dadosParticipacao` string;
- `valorPago` Float;
- `metodoPagamento` e `estadoPagamento`;
- `referenciaPagamento` e `dataPagamento`;
- `vendedorId`, dados de cliente e `userId?`;
- `numerosSelecionados?`, `grelhaId?`;
- relações para `Jogo`, `User`, vendedor, alterações e números vendidos.

O modelo não tem relação nem campo de chave idempotente. `userId` é opcional, o que permite participações sem conta. A chave idempotente não deve depender exclusivamente de `userId`.

### WebhookEvent

O modelo existe e tem:
- `provider`, `eventId`, `tipo?`, `status`, `metadata?`, timestamps;
- unicidade composta `@@unique([provider, eventId])).

É uma base de deduplicação de eventos externos, mas não substitui a operação POS nem uma inbox para callbacks ainda sem correlação. O helper actual reclama eventos novos ou eventos em estado `failed`; eventos `processing` e `completed` são tratados como duplicados.

### Implicações para compras públicas/anónimas

O schema permite `Participacao.userId = null`. A rota de criação também aceita utilizador não autenticado quando são fornecidos dados de contacto válidos. Portanto:
- a operação tem de ser identificável sem conta de jogador;
- o âmbito de replay deve incluir aldeia/jogo e identidade autorizada do vendedor ou um mecanismo seguro de identidade anónima;
- dados de contacto não devem ser armazenados em claro num hash de âmbito nem usados como único segredo;
- o replay tem de impedir que outra pessoa obtenha o snapshot de uma venda anónima apenas por conhecer a chave;
- vendedor/contexto/tenant devem ser resolvidos e validados no servidor.

## 6. Decisões necessárias antes de implementar PosOperation

1. **Fonte canónica:** manter schema SQLite como fonte e gerar PostgreSQL em CI/deploy, ou adoptar schema PostgreSQL como fonte e gerar/testar SQLite por processo explícito. Não manter cópias manuais sem validação de equivalência.
2. **Deploy:** definir explicitamente o schema Prisma usado para gerar o client e sincronizar a BD de produção. Confirmar o provider de produção sem divulgar segredos.
3. **Migrations:** escolher entre:
   - continuar com `db push` e assumir formalmente essa estratégia, incluindo análise de alterações destrutivas e gates de revisão; ou
   - reparar/adoptar migrations Prisma com baseline reconciliado, histórico de produção verificado e plano de transição. Não executar `migrate deploy` sobre o histórico actual sem reconstrução e validação.
4. **Compatibilidade:** validar a adição de campos/tabelas no SQLite e PostgreSQL 16, incluindo JSON, índices únicos, defaults, relações e constraints.
5. **Dados anónimos:** definir scope e autorização do replay sem obrigar a criar contas nem expor PII.
6. **Webhook:** decidir se o modelo actual é estendido ou se se introduz inbox/outbox separadas, sem reutilizar `WebhookEvent` como substituto de operação financeira.

## 7. Sequência recomendada

1. Confirmar provider e schema realmente usados em produção, por configuração não sensível e logs de deploy.
2. Fazer inventário do estado de schema real e da tabela `_prisma_migrations` através de acesso controlado; não executar alterações.
3. Reconciliar schema-fonte, schema PostgreSQL gerado e migrations versionadas.
4. Escolher e documentar uma estratégia única de evolução de BD.
5. Criar uma migration aditiva apenas depois da estratégia estar validada em cópia descartável de SQLite e PostgreSQL 16.
6. Testar rollback, geração dos dois Prisma Clients e deploy de staging antes de ligar o modelo ao endpoint.

## 8. Limites desta auditoria

- Leitura estática de ficheiros GitHub na branch indicada.
- Não houve ligação à Neon/BD de produção.
- Não foram consultados segredos, variáveis de ambiente ou dados de clientes.
- Não foi executado Prisma CLI, SQL, migration, build ou teste.
- Não foram alterados schema, migrations, endpoints ou código de produção.
- POS-03 permanece aberta; POS-04 permanece bloqueada.

## Referências internas

- `prisma/schema.prisma`
- `scripts/gen-postgres-schema.js`
- `prisma/migrations/migration_lock.toml`
- `.github/workflows/ci.yml`
- `.github/workflows/deploy.yml`
- `package.json`
- `src/app/api/participacoes/route.ts`
- `src/lib/webhook-helpers.ts`
- `docs/POS-03-IDEMPOTENCY-CONTRACT.md`
