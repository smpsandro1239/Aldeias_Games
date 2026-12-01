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


## 9. Verificação read-only posterior na Neon — correcção e evidência operacional (01/12/2026)

Esta secção complementa e, onde indicado, prevalece sobre as limitações/hipóteses das secções anteriores. Foi possível consultar o projecto Neon disponível com o nome exacto `aldeias-games`, usando apenas operações de catálogo e SELECT read-only. Não foram lidos dados de clientes nem executado qualquer DDL/DML.

### Identificação do projecto e servidor

- Projecto Neon: `aldeias-games` (`cold-hill-52744899`).
- Branch default: `main` (`br-patient-pond-abyxtlgb`), sem protecção Neon.
- Base de dados: `neondb`.
- Servidor observado: PostgreSQL `15.20`.
- A associação deste projecto Neon à configuração de produção da aplicação ainda deve ser confirmada no ambiente de deploy; o nome coincide com o repositório, mas não foi lido qualquer segredo ou `DATABASE_URL`.

### Estado real de _prisma_migrations

A tabela `public._prisma_migrations` existe e contém exactamente um registo:

- `20260528222901_add_tombola_fields`
- `finished_at` preenchido.
- `rolled_back_at` nulo.
- `logs` vazio.

A migration `20260504172718_add_numero_vendido` não consta do histórico aplicado nesta base de dados. Assim, a duplicação de objectos entre os dois ficheiros é um problema de reprodutibilidade se ambos forem aplicados sequencialmente, mas **não demonstra que a base de dados observada tenha executado ambos**. A migration mais recente contém o baseline completo observado no histórico.

### Estrutura observada

Consulta read-only ao catálogo PostgreSQL:

- 52 tabelas em `public`.
- 548 colunas em `public`.
- `webhook_events`, `participacoes` e `vendedor_cashbox_transactions` existem.
- `pos_operations` ainda não existe.

Isto corrige a afirmação anterior de que a ausência de `webhook_events` nas migrations-base provava ausência da tabela na BD real: a tabela existe no estado actual da Neon. O histórico de migrations tem apenas um baseline; o estado actual inclui mais objectos do que a simples leitura desse registo permite explicar. É provável que tenham ocorrido sincronizações posteriores por `db push`, mas isso deve ser confirmado nos workflows/logs e no ambiente de deploy, não assumido como facto consumado.

### Consequências para a decisão

1. O ambiente Neon disponível está em PostgreSQL 15.20, enquanto a CI financeira referida anteriormente usa PostgreSQL 16. A matriz de testes deve incluir a versão real observada (15) ou a produção deve ser migrada deliberadamente para 16 após validação; não assumir equivalência sem testes.
2. Não há evidência para aplicar migrations históricas antigas à base de dados existente. Não executar `migrate deploy` nem `migrate resolve` como tentativa de reconciliação.
3. Antes de escolher `db push` ou migrations, confirmar que este projecto é efectivamente o alvo de produção, comparar o checksum da migration aplicada com o ficheiro versionado e gerar um diff entre schema Prisma esperado e catálogo real numa branch Neon descartável.
4. A futura migration de `PosOperation` deve ser testada numa branch Neon isolada, sem aplicação à branch default. A limpeza/aplicação de qualquer alteração na branch pai exige decisão explícita posterior.

### Limites da consulta

- Foram usados apenas metadados do projecto, catálogo e SELECT read-only.
- Não foram consultados segredos, strings de ligação, dados pessoais ou conteúdo de vendas.
- Não foi criado branch Neon nem alterado o schema.
- A branch default Neon estava sem protecção; não foi alterada.


## 10. Reconciliação adicional — checksum, deploy e colunas ausentes (01/12/2026)

### 10.1 Checksum da migration aplicada — correspondência exacta

Foi calculado SHA-256 sobre o conteúdo UTF-8 integral do ficheiro versionado `prisma/migrations/20260528222901_add_tombola_fields/migration.sql` e comparado com `public._prisma_migrations.checksum` na Neon.

- SHA-256 do ficheiro Git: `c04bd88708bf699323c0c18fb765fc29b1d9c06c951602915c8e26c648c65a74`.
- Checksum registado na Neon: exactamente igual.
- Resultado: **MATCH**.

Isto confirma que o único registo de migration observado corresponde byte-a-byte ao ficheiro actualmente versionado, segundo o checksum SHA-256 calculado. Não prova que o schema actual tenha sido criado exclusivamente por essa migration.

### 10.2 Associação à Vercel — ainda não confirmada

Foi consultada a ligação Vercel disponível para o repositório `smpsandro1239/Aldeias_Games` e pesquisados projectos pelo repositório/nome. A ligação devolveu zero projectos Git ligados ao repositório e zero deployments visíveis no âmbito da ligação Vercel actual.

Isto **não prova que a aplicação não esteja publicada na Vercel**: pode estar associada a outra equipa/conta ou fora do âmbito desta ligação. Também não permite confirmar que a Neon `aldeias-games` seja o destino de produção. Não foram lidos valores de variáveis de ambiente ou segredos.

Conclusão: requisito de confirmar a relação Neon ↔ deploy permanece aberto; não inferir a ligação pelo nome do projecto.

### 10.3 Comparação de tabelas e colunas — divergência confirmada

Foi comparada a lista de modelos/tabelas do `prisma/schema.prisma` com as tabelas/colunas reais em `public` na Neon, usando catálogo `information_schema` e descrições das tabelas. Resultado ao nível de tabelas:

- 48 modelos Prisma encontrados.
- Todas as 48 tabelas correspondentes existem na Neon.
- As quatro tabelas adicionais são as tabelas internas Prisma e tabelas de junção implícitas: `_prisma_migrations`, `_AldeiaAdmins`, `_AldeiaVendedores`, `_userBadges`.

Foram confirmadas quatro colunas presentes no schema Prisma, mas ausentes na Neon:

| Tabela | Colunas em falta na Neon |
|---|---|
| `two_factor_auths` | `lastUsedToken`, `backupCodes` |
| `jogos` | `clientSeedCommit` |
| `sorteios` | `clientSeedCommit` |

As descrições reais das três tabelas confirmaram estas ausências. Não foi feita qualquer tentativa de as adicionar.

Foram também observadas colunas adicionais na Neon correspondentes a campos enum do schema Prisma; o comparador estático inicial não interpretou enum fields, pelo que essas colunas não são classificadas como drift semântico. Antes de concluir uma reconciliação total, falta comparar tipos, defaults, índices, constraints, relações e enums de forma completa.

**Impacto:** existe drift real entre o schema versionado e a Neon observada. Em particular, os campos 2FA ausentes merecem prioridade de segurança e os campos de compromisso de seed afectam a integridade/auditabilidade do sorteio. Não executar `db push` directamente na branch default para corrigir o drift: isso pode alterar a BD real e requer análise de impacto e validação em branch descartável.

### 10.4 Limite sobre branch isolada

Não foi criada uma nova branch Neon nesta etapa. A criação deixaria um recurso persistente e a ferramenta disponível para remoção exige autorização explícita; não foi criada uma branch sem um plano autorizado de limpeza. A comparação foi read-only na branch default. O próximo diff/ensaio de migração deve ocorrer numa branch temporária cuja criação e eliminação estejam autorizadas e planeadas.

### 10.5 Estado actualizado

- Checksum: correspondência exacta confirmada.
- Associação Vercel ↔ Neon: não confirmada; ligação Vercel actual não expõe o projecto.
- Tabelas: 48/48 modelos correspondentes presentes.
- Colunas em falta: quatro, em três tabelas.
- Diff completo de tipos/defaults/índices/constraints: pendente.
- Schema e dados da Neon: inalterados.


## 11. Reconciliação estrutural adicional e pipeline de deploy (01/12/2026)

### 11.1 Enum types — correspondência exacta

Comparação de todos os enums declarados no `prisma/schema.prisma` com os tipos enum em `pg_type/pg_enum` no schema `public` da Neon:

- 21 enums declarados no Prisma.
- 21 enums encontrados na Neon.
- Nenhum enum em falta.
- Nenhum valor enum em falta ou adicional, segundo os nomes e ordenação comparados.

Resultado: **correspondência exacta dos enums** nesta comparação.

### 11.2 Inventário de índices e constraints reais

O catálogo PostgreSQL devolveu:

- 159 índices em `public`.
- 122 constraints.
- 73 foreign keys.
- 548 colunas.

Estes são inventários da Neon, não uma validação de equivalência com o Prisma. O diff completo de índices, unicidade, PK, FKs, acções ON DELETE/ON UPDATE, defaults e tipos ainda não foi concluído. Não declarar equivalência com base apenas nas contagens.

### 11.3 Defeito de configuração no workflow de deploy — evidência directa

Foi lido `.github/workflows/deploy.yml` na `main`. O pipeline executa:

1. `npx prisma@6.19.3 generate` sem `--schema`.
2. `npx prisma@6.19.3 db push --skip-generate` também sem `--schema`.

O schema default do repositório, `prisma/schema.prisma`, declara `provider = "sqlite"`. O workflow de CI PostgreSQL, pelo contrário, gera `prisma/schema.postgres.prisma` através de `scripts/gen-postgres-schema.js` e passa explicitamente `--schema=prisma/schema.postgres.prisma` aos comandos Prisma.

O workflow de deploy não gera esse schema PostgreSQL nem o selecciona. Se o segredo `DATABASE_URL` do job apontar para PostgreSQL/Neon, como é esperado mas ainda não confirmado sem ler o segredo, o deploy está a executar os comandos Prisma com o schema SQLite por omissão. Isto é uma incompatibilidade de configuração potencialmente bloqueante e deve ser tratada como P0 de deploy antes de voltar a executar o workflow contra produção.

Não foram lidos segredos, não foi executado o workflow e não foi alterado o ficheiro. A ligação concreta do segredo ao projecto Neon continua por confirmar. A correcção deve definir explicitamente o schema PostgreSQL no job de deploy, gerar o schema derivado antes dos comandos, e separar a evolução da base de dados da publicação da aplicação. Não se deve simplesmente adicionar `--schema` e continuar a executar `db push` em produção enquanto o drift não estiver reconciliado.

### 11.4 Estado da reconciliação

- Enums: correspondência exacta (21/21).
- Tabelas: 48/48 modelos correspondentes; quatro tabelas adicionais internas/junções.
- Colunas: quatro ausências confirmadas em três tabelas (secção 10.3).
- Índices/constraints/FKs: inventário obtido; equivalência ainda não comparada.
- Workflow deploy: usa schema Prisma default SQLite, sem gerar/seleccionar schema PostgreSQL.
- Neon ↔ segredo DATABASE_URL do deploy: associação não confirmada.
- Nenhuma alteração à Neon ou ao workflow nesta etapa.
