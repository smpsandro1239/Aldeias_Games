# Relatório de execução e continuidade — Neon P0 (15/12/2026)

**Repositório:** `smpsandro1239/Aldeias_Games`  
**HEAD de referência desta auditoria:** `956c0f584943c380440cbc28b6dfba7ecc718540`  
**Alvo:** Neon `aldeias-games`, projecto `cold-hill-52744899`, branch de produção `br-patient-pond-abyxtlgb`, PostgreSQL 15.  
**Estado:** schema e histórico reconciliados; validação operacional e reconciliação financeira histórica ainda abertas.

Este documento é um diário de execução: separa operações realizadas, observações de leitura, conclusões de código e tarefas ainda por provar. Não substitui os runbooks nem autoriza novas escritas em produção.

## 1. Alterações efectuadas na Neon

### 1.1 Ponto de recuperação anterior ao DDL

Foi criada antes das alterações a branch:

- Nome: `KEEP-backup-neon-live-before-ddl-20261215`
- ID: `br-bitter-hat-abse3mx5`
- Parent: `br-patient-pond-abyxtlgb`
- LSN do parent: `0/1F8E6710`
- Timestamp do parent: `2026-12-15T09:13:48Z`
- Estado: pronta, PostgreSQL 15, não protegida.

O plano Neon Free rejeitou a protecção de branches (HTTP 422) e o limite de snapshots impediu um snapshot manual adicional. **Não apagar esta branch.** Não a descrever como protegida nem como substituto de um dump externo recuperável.

### 1.2 Migration de reconciliação

Migration: `20261215060000_reconcile_neon_legacy_schema`  
Ficheiro de referência: `prisma/migrations/20261215060000_reconcile_neon_legacy_schema/migration.sql`  
Commit do conteúdo usado: `8b79cdf51be0f2e1f0d5f555d0e6156d81875494`.

- Testada previamente numa branch isolada PostgreSQL 15.
- Aplicada na branch de produção através de **53 statements SQL individuais**; todos foram reportados como SUCCESS.
- Não foi executado `prisma migrate deploy` na produção.
- A execução não foi uma transacção única; não presumir atomicidade global da sequência. Os 53 statements terminaram sem erro.
- O preflight bloqueia NULL em campos obrigatórios, NaN/Infinity e valores fora de Int32; preserva NULL nos campos nullable.
- As 22 conversões Float→Int cents foram verificadas por contagem de linhas, NULLs e soma de cêntimos: 22/22 correspondências reportadas.
- Contagens antes/depois reportadas: users 7, aldeias 3, eventos 2, jogos 8, participações 18, transações 8, numeros_vendidos 4, vaults 1, planos 1, prémios 9, vendas 0, cashbox transactions 11 e vault transactions 2.
- O diff estrutural antes/depois não apresentou DROP; `aldeias.isPublic` e `sorteios_jogoId_idx` permaneceram presentes.

### 1.3 Arquivo e reconstrução do histórico Prisma

- Criado `migration_archive."_prisma_migrations_legacy_archive"`.
- Copiados 24 registos legados.
- Antes de remover os registos operacionais legados, comparação bidireccional `EXCEPT ALL`: 24 na origem, 24 no arquivo, zero diferenças.
- Removidas as 24 entradas legadas da tabela operacional e inseridas 11 entradas correspondentes à cadeia local.
- Consulta posterior confirmou 24 entradas arquivadas, 24 nomes distintos, todas concluídas e nenhuma revertida.
- As 11 entradas locais foram verificadas por SQL e os checksums SHA-256 foram comparados com os ficheiros reais: 11/11 coincidentes.
- A comparação do arquivo de 24 entradas com a tabela operacional de 11 entradas, feita depois da separação, naturalmente devolve 35 diferenças; não é uma comparação de integridade válida entre conjuntos com finalidades diferentes. A validação correcta do arquivo foi a comparação bidireccional efectuada antes da remoção, com zero diferenças.
- **Não afirmar que a CLI Prisma foi executada.** O histórico foi registado por SQL equivalente a `migrate resolve --applied`; `prisma migrate status --schema=prisma/schema.postgres.prisma` continua pendente.

### 1.4 Schema financeiro observado após DDL

A consulta de catálogo encontrou 26 colunas `*Cents` do tipo PostgreSQL `integer`, com nullability verificada. Foram também confirmadas as FKs de movimentos originais e tabelas de patrocínio indicadas no plano principal.

## 2. Estado da aplicação e deployment

- A integração Vercel consultada não expôs projectos nem deployments para `aldeiasgame`.
- Não foi possível confirmar o deployment que recebe tráfego após a reconciliação.
- O deployment conhecido anteriormente (`dpl_9KwWgtA8bSc1nJsq4in2gtvgTsr9`, SHA `672c1ebbb364253105cac8ca54b94e371d88383d`) não foi revalidado.
- Os pedidos HTTP a `/api/health`, `/api/aldeias`, `/api/jogos` e `/api/eventos` não forneceram respostas verificáveis; não declarar os endpoints corrigidos.
- A rotação da password Neon previamente exposta e a actualização segura de `DATABASE_URL` na Vercel continuam pendentes.
- `CRON_SECRET` continua por configurar em Production.
- Não colocar segredos em commits, logs ou mensagens.

## 3. Reconciliação financeira read-only

### 3.1 Contagens e limites da fórmula inicial

A consulta inicial simples encontrou cinco utilizadores cujo `saldoCents` não coincide com a soma de todas as transacções, zero divergências na caixa do vendedor e uma aparente divergência no cofre.

**A soma simples de todos os movimentos não é, isoladamente, uma regra contabilística válida.** Tem de distinguir saldo de abertura, tipos de movimento, estado e operações pendentes.

### 3.2 Carteiras dos utilizadores

Consulta de leitura na branch live:

- 7 utilizadores no total; 5 com saldo positivo.
- Os cinco utilizadores positivos foram criados entre `2026-06-11 23:13:29.272` e `2026-06-11 23:13:30.806`.
- Saldos observados: um com 99.500 cêntimos e quatro com 100.000 cêntimos.
- Nenhum dos cinco tem uma transacção `saldo_inicial`; a consulta devolveu zero movimentos desse tipo.
- Os cinco têm 8 transacções no total: 7 associadas a um utilizador e 1 a outro; os restantes três não têm transacções.
- A única transacção `carregamento_saldo` observada é de 5.000 cêntimos, criada em `2026-06-11 23:13:32.546`, com `estado=NULL` e `referencia=NULL`. O saldo actual desse utilizador é 100.000 cêntimos. A proximidade temporal com a criação das contas é um indício de fixture/teste, não prova suficiente da origem nem do efeito económico.
- As sete transacções do utilizador com maior actividade foram criadas em 10/08/2026 e têm `estado=NULL`; incluem prémios e pagamentos de jogo. Não classificar estes movimentos como liquidados sem conhecer a semântica histórica dos registos.

**Conclusão:** a ausência de movimentos de abertura é observada; a origem e o valor contabilístico correcto desses saldos ainda não estão provados. Não inserir `saldo_inicial`, não alterar saldos e não criar compensações com base apenas na igualdade aritmética.

### 3.3 Código de seeds e contas de teste

Foram inspeccionados os seguintes ficheiros na branch `main` do HEAD de referência:

- `prisma/seed-ledger.ts`: implementa `createInitialLedgerEntries`, cria uma entrada `saldo_inicial` com referência `seed_inicial_<userId>` para cada utilizador positivo recebido e usa o índice parcial para idempotência.
- `prisma/seed.ts`, `prisma/seed-minimal.ts` e `prisma/seed-full.ts`: importam o helper e chamam-no dentro da transacção interactiva do seed.
- `scripts/reconcile-seed-ledger.ts`: tem modos explícitos `--dry-run`/`--apply`, allow-flag e bloqueio de `NODE_ENV=production`. A allowlist inclui quatro das contas positivas observadas, mas não inclui `jogador2@escola.pt`.
- `src/scripts/check-test-users.ts`: cria ou actualiza quatro contas de teste directamente com `saldoCents`; não chama `createInitialLedgerEntries` nem cria `Transacao`. A configuração actual desse script define montantes de 100.000, 10.000, 5.000 e 2.000 cêntimos. Os saldos actuais na Neon não coincidem integralmente com esses valores configurados; por isso, o script é um **caminho de código capaz de criar a lacuna**, mas não prova que tenha originado exactamente os registos actualmente observados.
- A quinta conta positiva observada (`jogador2@escola.pt`) não consta da lista de quatro contas de `check-test-users.ts` nem da allowlist actual do reconciliador.

A evidência CI anterior (PostgreSQL 16, 16/16 utilizadores de seed com ledger) prova os três seeds testados em bases isoladas; não prova que scripts auxiliares ou dados históricos de produção estejam reconciliados.

### 3.4 Carregamento presencial — divergência de implementação confirmada

Foi inspeccionado `src/app/api/carregamento/[id]/route.ts`:

- O `PUT` reclama o pedido por compare-and-swap e abre uma transacção Prisma.
- Dentro da transacção incrementa `User.saldoCents`, incrementa `VendedorCashbox.saldoCents` e cria `VendedorCashboxTransaction(RECEBIDO_DO_JOGADOR)`.
- **Não cria `Transacao(tipo='carregamento_saldo')` para a carteira.**
- A notificação é best-effort após o commit.
- O teste PostgreSQL `carregamento-atomicity.test.ts` valida concorrência, saldo e movimento de caixa para este endpoint, mas não verifica a existência do movimento de carteira.
- Em contraste, `PATCH /api/pedidos-carregamento` e `POST /api/admin/pedidos-carregamento/[id]/confirmar` criam `Transacao(carregamento_saldo)` e actualizam o saldo dentro da mesma transacção.

Isto é uma lacuna concreta de código e de cobertura: um carregamento presencial confirmado pelo endpoint do vendedor pode aumentar a carteira sem produzir o movimento correspondente no ledger. A correcção deve criar a transacção da carteira dentro do mesmo callback transaccional, usando a identidade do pedido como referência idempotente e preservando o claim já existente; o teste deve exigir exactamente um movimento após confirmação concorrente e repetição. Não alterar dados históricos em produção como parte dessa correcção.

## 4. Caixa e cofre

- A caixa do vendedor não apresentou divergências no cálculo agregado executado.
- O cofre apresenta saldo de 10.000 cêntimos, um depósito confirmado de +10.000 e um levantamento pendente de +5.000.
- Somar o levantamento pendente ao saldo contabilístico produz uma falsa divergência. O saldo de 10.000 cêntimos corresponde ao depósito confirmado; a operação pendente não deve ser tratada como movimento liquidado.

## 5. Workflows e estado do código

No SHA `956c0f584943c380440cbc28b6dfba7ecc718540`, foram reportados como SUCCESS:

- CI: run `49506961136`
- Audit Cycle 0: run `49506961157`
- Security Audit: run `49506961130`
- Migration & Seed Validation: run `49506961434`
- Executor financeiro: SKIPPED por filtro de paths.

Estes resultados são evidência CI desse SHA; não substituem o `migrate status`, o deployment, os testes HTTP ou a reconciliação financeira de produção.

## 6. Próximas acções, por ordem

1. Corrigir `PUT /api/carregamento/[id]` para criar `Transacao(carregamento_saldo)` dentro da mesma transacção do claim, crédito de carteira e caixa; acrescentar assertions ao teste PostgreSQL de concorrência/replay.
2. Rever `src/scripts/check-test-users.ts`: impedir que crie/actualize saldos positivos sem o ledger inicial correspondente. Alinhar a allowlist do reconciliador com a população real apenas depois de confirmar a origem das contas; não aplicar automaticamente.
3. Identificar a origem exacta da quinta conta e da transacção de 5.000 cêntimos sem referência/estado; analisar os sete movimentos históricos do utilizador administrador com estado NULL. Não inferir que são pagamentos concluídos.
4. Executar CI e registar SHA, run IDs, jobs e assertions após as correcções.
5. Obter um meio seguro de executar a CLI Prisma contra a Neon e confirmar `prisma migrate status --schema=prisma/schema.postgres.prisma`.
6. Recuperar acesso ao projecto Vercel, confirmar deployment e validar health, aldeias, jogos, eventos, login/session/refresh e logs.
7. Rodar a password Neon e configurar `DATABASE_URL`/ `CRON_SECRET` na Vercel através de canal seguro.
8. Só depois de uma reconciliação por origem/tipo/estado e evidência aprovada, decidir se algum movimento histórico deve ser corrigido.

## 7. Restrições de execução preservadas

- `prisma/schema.prisma` permanece a fonte de verdade.
- `prisma/schema.postgres.prisma` é gerado por `scripts/gen-postgres-schema.js`, está ignorado por desenho e não deve ser versionado nem adicionado com `git add -f`.
- Não alterar os saldos, não inserir movimentos históricos e não executar o reconciliador em produção sem decisão explícita específica.
- Não executar novas migrations/DDL em produção como parte da correcção do carregamento.
- Não apagar a branch de backup Neon.
- Não considerar a landing page ou pagamentos reais como autorizados.

## 8. Referências internas

- Plano principal: `docs/audit/NEON-RECONCILIACAO-PLANO.md`
- Política de ledger dos seeds: `docs/audit/SEED-LEDGER.md`
- Inventário de movimentos: `docs/audit/INVENTARIO-MOVIMENTOS-FINANCEIROS.md`
- Riscos: `docs/audit/RISCOS.md`
- Runbook de migrations: `docs/audit/MIGRATIONS-RUNBOOK.md`
