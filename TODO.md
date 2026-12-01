## POS-03 — enum diff e deploy schema (01/12/2026)

- [x] Comparar enums: 21 declarados no Prisma, 21 na Neon; nomes e valores coincidem exactamente.
- [x] Inventariar catálogo Neon: 159 índices, 122 constraints, 73 FKs e 548 colunas. Isto é inventário, não prova equivalência.
- [!] P0 deploy: `.github/workflows/deploy.yml` executa Prisma generate e db push sem `--schema`; o schema default é SQLite. O CI PostgreSQL gera e selecciona explicitamente `schema.postgres.prisma`, mas o deploy não o faz.
- [ ] Confirmar, sem revelar o segredo, se DATABASE_URL de produção aponta para Neon/PostgreSQL. Não executar deploy antes de resolver a selecção explícita do schema.
- [ ] Separar migração de BD do deploy da aplicação; não usar db push em produção enquanto o drift estiver por reconciliar.
- [ ] Completar diff de índices, constraints, FKs, defaults e tipos contra Prisma.
- [ ] Confirmar associação do projecto Neon ao ambiente de produção.

## POS-03 — checksum e drift de schema Neon (01/12/2026)

- [x] SHA-256 do ficheiro `20260528222901_add_tombola_fields/migration.sql` coincide exactamente com `_prisma_migrations.checksum`: `c04bd88708bf699323c0c18fb765fc29b1d9c06c951602915c8e26c648c65a74`.
- [!] Vercel: ligação actual não expõe projectos Git ligados ao repositório nem deployments visíveis. Isto não prova ausência de deploy; pode ser outra equipa/conta. Neon observada ainda não está comprovadamente ligada à DATABASE_URL de produção.
- [x] Comparação de tabelas: 48/48 modelos Prisma correspondem a tabelas presentes na Neon; quatro tabelas adicionais são internas/junções Prisma.
- [!] Drift confirmado: faltam em `two_factor_auths` as colunas `lastUsedToken` e `backupCodes`; em `jogos` e `sorteios` falta `clientSeedCommit`.
- [!] Não executar `db push` na branch default: os campos 2FA e sorteios precisam de análise de impacto e correcção aditiva controlada.
- [ ] Completar diff de tipos, defaults, índices, constraints, FKs e enums.
- [ ] Confirmar projecto Neon como alvo do deploy através de configuração não sensível ou logs do ambiente correcto.
- [ ] Fazer ensaio numa branch Neon temporária apenas com plano autorizado de criação/eliminação. Nesta etapa não foi criada branch Neon.
- [x] Nenhum dado ou schema Neon foi alterado; consultas apenas de leitura.

## POS-03 — verificação read-only da Neon (01/12/2026)

- [x] Encontrado projecto Neon com nome exacto `aldeias-games`; branch default `main`, BD `neondb`, servidor PostgreSQL 15.20. A associação à DATABASE_URL de produção ainda carece de confirmação no deploy.
- [x] Consultada `_prisma_migrations`: existe exactamente um registo concluído, `20260528222901_add_tombola_fields`; `20260504172718_add_numero_vendido` não consta do histórico aplicado observado.
- [x] Catálogo read-only: 52 tabelas, 548 colunas; `webhook_events`, `participacoes` e `vendedor_cashbox_transactions` existem; `pos_operations` ainda não existe.
- [!] A duplicação de DDL entre migrations é risco de reprodutibilidade hipotética, mas não prova que ambas tenham sido aplicadas na Neon observada. O estado actual inclui objectos que não se explicam apenas pelo registo baseline; provável sincronização posterior por `db push` carece de confirmação.
- [!] CI PostgreSQL 16 não coincide com o PostgreSQL 15.20 observado no projecto Neon. Incluir PG15 na validação ou planear migração explícita de versão.
- [ ] Confirmar que o projecto Neon é o alvo real de produção, comparar checksum da migration aplicada e gerar diff do schema esperado vs catálogo numa branch isolada.
- [ ] Não executar `migrate deploy`, `migrate resolve` nem alterações na branch Neon default nesta fase.
- [x] Auditoria actualizada em `docs/POS-03-SCHEMA-MIGRATIONS-AUDIT.md`; consulta exclusivamente read-only, sem alterações de dados/schema.
- [ ] POS-03 aberta; POS-04 bloqueada.

## POS-03 — auditoria do schema Prisma e migrations (01/12/2026)

- [x] Confirmado que existe um único schema versionado, `prisma/schema.prisma`, com provider SQLite; `schema.postgres.prisma` é gerado pela CI a partir dele e não está versionado.
- [x] Confirmado que a CI PostgreSQL usa o schema gerado e `prisma db push`; o deploy usa `prisma generate` e `prisma db push` sem indicar explicitamente o schema PostgreSQL nem executar `prisma migrate deploy`.
- [x] Identificada divergência entre `migration_lock.toml` (PostgreSQL) e o provider do schema principal (SQLite).
- [x] As migrations-base `20260504172718` e `20260528222901` repetem criação de `UserRole` e da tabela `users`; a segunda não pode ser aplicada sequencialmente depois da primeira numa BD vazia. As migrations analisadas também não criam `webhook_events`, existente no schema actual.
- [x] Confirmado que `Participacao.userId` é opcional e que a rota permite compras anónimas com dados de contacto; idempotência não pode depender exclusivamente de uma conta de jogador.
- [x] Confirmado que `WebhookEvent` já tem unique composto provider/eventId, mas não substitui uma operação POS nem uma inbox/outbox de recuperação.
- [x] Criado `docs/POS-03-SCHEMA-MIGRATIONS-AUDIT.md` com evidência, riscos e sequência recomendada.
- [ ] Confirmar provider/schema efectivo da BD de produção e estado de `_prisma_migrations` por acesso controlado, sem expor credenciais.
- [ ] Decidir estratégia única: `db push` com gates formais ou migrations Prisma reconciliadas/baselined. Não executar `migrate deploy` sobre o histórico actual.
- [ ] Só depois da decisão, desenhar migration aditiva de `PosOperation` e validar geração/compatibilidade SQLite + PostgreSQL 16.
- [ ] Nenhum schema, migration, endpoint ou código de produção foi alterado; não foram executados testes nem Prisma CLI. POS-03 aberta; POS-04 bloqueada.

## POS-03 — finding adicional da segunda ronda (01/12/2026)

- [x] Primeira execução do PR #24 no PostgreSQL 16.16: **8/9 testes passaram**. Os cenários novos de Euromilhões e raspadinha passaram; o cenário Poio revelou uma discrepância real no mapeamento HTTP.
- [x] O handler Poio lança `A coordenada A5 já foi vendida`, mas a rota só converte para HTTP 400 mensagens que contenham `já foi vendido`. O resultado actual para a colisão concorrente é HTTP 500, apesar de a transacção fazer rollback e preservar uma única venda/um único movimento de caixa.
- [ ] A expectativa do teste foi ajustada para caracterizar HTTP 500 sem alterar produção. A suite completa precisa de nova execução PostgreSQL 16.
- [ ] A correcção do mapeamento de erro pertence a uma intervenção de produção posterior, fora do âmbito POS-03; não alterar silenciosamente nesta fase.

## POS-03 — segunda ronda de caracterização (01/12/2026)

- [x] Criada branch isolada `test/pos-03-game-concurrency-round-2` a partir do HEAD `6fe77272be1e2de21f07c82349f7f760654a6ba2`; a `main` permanece intacta.
- [x] Acrescentados cenários PostgreSQL 16 para disputa concorrente da mesma coordenada de Poio da Vaca, do mesmo número na mesma grelha de Euromilhões e consumo concorrente sem reposição do pool de raspadinhas.
- [x] Os novos testes verificam participações, stock, totais e movimentos da caixa; os dois primeiros exigem uma única venda válida, e o teste de raspadinha exige que dois bilhetes consumam dois elementos do pool.
- [ ] Os três novos cenários ainda não foram executados. Aguardam CI PostgreSQL 16; não declarar aprovação antes dos resultados.
- [ ] Continua pendente o teste de contexto activo para utilizador multi-aldeia. A rota actual não possui contrato POS explícito de selecção/validação de contexto.
- [ ] Continua pendente a recuperação de pagamento externo aceite pelo fornecedor sem referência persistida. Depende de intenção persistente e integração futura; o teste MB WAY actual apenas prova que pendente não entra na caixa.
- [ ] POS-04 permanece bloqueada. Sem alterações a schema, migrations ou código de produção nesta ronda.

### Triagem dos gates de qualidade do merge PR #23

- [x] Artefacto ESLint descarregado e analisado: **128 erros e 1337 avisos**, distribuídos por 622 ficheiros analisados; 100 erros são `react-hooks/set-state-in-effect`, 17 `react-hooks/immutability`, 4 `react-hooks/preserve-manual-memoization`, 4 `react-hooks/purity`, 1 `react-hooks/static-components`, 1 `react-hooks/use-memo` e 1 `@typescript-eslint/no-empty-object-type`.
- [x] Avisos dominantes: 670 `no-explicit-any`, 412 `no-unused-vars`, 222 `no-console`, 24 `react-hooks/exhaustive-deps` e 9 `@next/next/no-img-element`.
- [x] Security Audit de produção: 10 vulnerabilidades — 1 crítica, 4 altas e 5 moderadas. A saída identifica `cross-spawn` (crítica), Zod <4.6.6 (alta) e a cadeia `@sentry/nextjs` → `glob`/ `minimatch` (moderadas).
- [ ] Não foram alteradas dependências nem regras ESLint. A correcção fica separada da POS e exige triagem por dependência/ficheiro e validação de compatibilidade.

## F-02.2 — Hook offline e auditoria de transporte (01/12/2026)

- [x] Auditoria de `src/lib/api-client.ts`: cliente partilhado com pedidos GET e operações mutáveis; inclui refresh de sessão por `fetch`. Não ligar uma fila genérica a este cliente sem política explícita por operação.
- [x] Pesquisa de consumidores: `fetchWithRetry` não tem consumidores de produção; `OfflineProvider` monta o hook mas descarta o seu retorno.
- [x] Identificados fluxos financeiros/mutáveis no cliente partilhado (participações, pagamentos, carregamentos, confirmações de pedidos e cofre). Repetição automática de POST/PATCH/PUT/DELETE não é segura sem idempotency key e contrato do endpoint.
- [x] CI do commit `ba46ba615a810af24c4e34761c009acd298b6d78`, run `46556516833`: TypeScript passou; Vitest falhou ao importar `@testing-library/react` porque o peer dependency `@testing-library/dom` não está instalado; 575 testes passaram, 11 foram ignorados, 59 ficheiros passaram e 1 suite falhou. Playwright/build não executaram por falha anterior.
- [x] O mesmo run reportou ESLint: 128 errors e 1336 warnings (1464 problemas). O job continua a falhar; não confundir esta contagem com aprovação.
- [x] Commit `618f1bb9e5f1b2d0d0a9ab1f9fa9fa33bb50c9b5`: teste offline alterado para usar `act` de React e `createRoot`, removendo a dependência de `@testing-library/react` que exigia o peer ausente.
- [ ] Validar o commit `618f1bb9e5f1b2d0d0a9ab1f9fa9fa33bb50c9b5` na CI (runs `46593370086`, `46593370171`, `46593370092` ainda em execução na última consulta).
- [ ] Definir política de fila offline opt-in por operação, com idempotência explícita; não reenviar automaticamente mutações financeiras.
- [ ] Cobrir falha de ligação durante drenagem da fila e cleanup/desmontagem.
- [ ] Decidir se `use-game-participation.ts` é legado a descontinuar ou fluxo a recuperar; preservar a auditoria de pagamentos até decisão.
- [ ] Obter nova contagem ESLint e reduzir os erros sem desactivar regras.

## F-02 — Correcção da atomicidade de carregamentos (01/12/2026)

- [x] `PUT /api/carregamento/[id]`: claim condicional por `id + estado pendente + tentativaUsada=false`, crédito do jogador, incremento da cashbox e movimento `RECEBIDO_DO_JOGADOR` na mesma transacção Prisma.
- [x] A confirmação PUT usa `executeWithRetry` e devolve HTTP 400 quando outra operação já reclamou o pedido.
- [x] A notificação PUT usa `pedido.userId` e é best-effort após o commit, evitando erro HTTP 500 depois do dinheiro estar creditado.
- [x] `PATCH /api/pedidos-carregamento`: transição condicional `pendente` e, na confirmação, criação do movimento `Transacao` e crédito da carteira na mesma transacção.
- [x] Testes PG16 verificam o resultado HTTP, saldo e movimentos financeiros nos cenários de repetição e confirmação.
- Commits anteriores de código: `357beb8`, `249319b`, `f0a256b`, `d77c0d4`, `e5ce4fe`, `12890bf`.
- [x] CI observada para o código anterior: PostgreSQL 16 passou 5/5 testes de carregamentos e 6/6 MFA; job principal passou TypeScript, Vitest, build e Playwright.
- [x] F-02.1 implementada no commit `833b41127c8a73185236f84406b8b5954264d0f6`: a suite intercepta a leitura Prisma real do pedido, aguarda ambas as chamadas observarem o estado pendente e só depois liberta as duas para disputar o claim condicional. Aplicada aos cenários concorrentes PUT e confirmação administrativa.
- [x] A barreira tem timeout de segurança de 15 segundos e asserções explícitas de que ambas as leituras observaram `pendente`; a operação de leitura continua a consultar PostgreSQL real.
- [ ] Executar e inspeccionar a nova suite no PostgreSQL 16 via GitHub Actions. Até esse resultado, F-02.1 está **implementada, por validar**.
- [ ] Resolver o job ESLint: falha global anterior com 133 errors e 1337 warnings; separar erros preexistentes dos eventualmente introduzidos na F-02.
- [ ] Resolver o Security Audit: 9 vulnerabilidades anteriores (5 moderate, 4 high), incluindo Zod <4.6.6 e minimatch via glob/Sentry; avaliar actualizações compatíveis sem `npm audit fix --force`.
- [ ] Executar testes locais de aceitação em PostgreSQL 16 antes da comercialização; a CI não substitui validação operacional local.

# REGISTO MESTRE DE TRABALHO — ALDEIAS GAMES

> **Fonte de verdade operacional para as próximas sessões.** Esta secção resume o que já foi analisado, o que foi corrigido e o que falta. As secções históricas abaixo mantêm-se como arquivo; não reabrir um item marcado como concluído sem nova evidência, regressão ou alteração do código.
>
> Estados: [x] concluído com evidência indicada; [ ] pendente; **Corrigido, por validar** significa que existe alteração mas falta CI/teste final. A análise/auditoria e a correção são estados diferentes.

## Cofre global — rota e fluxo E2E validados (30/11/2026)

- Commit de correcção E2E: `972a6f9ed0eef01a6dedad91e8b63f640eeaa442`; CI run `46453308185`.
- PostgreSQL 16 MFA: sucesso. Job `ci`: sucesso — TypeScript, Vitest, build Next.js e Playwright concluídos. Playwright: **67 passaram, 3 ignorados, 0 falhas**.
- O teste `e2e/cofre-cashbox-flow.spec.ts` passou (27,6 s): vendedor deposita cashbox no cofre e administrador confirma. A navegação directa com `page.addInitScript` eliminou o redireccionamento indesejado observado na execução anterior; as asserções dos três separadores e exactamente três tabs foram aprovadas.
- Os testes real-DB do cofre também passaram: confirmação/rejeição de depósitos, prevenção de duplo crédito concorrente, reservas de caixa, isolamento entre aldeias, reservas/concorrência de levantamentos e reconciliação global Super Admin. Isto valida os cenários cobertos pelos testes; não equivale a uma auditoria integral de todas as operações financeiras.
- Deploy Vercel run `46453308060`: sucesso. Não foi feita alteração de código de produção nesta correcção.
- Gates ainda falhados: ESLint run `46453308185` — 133 erros e 1336 avisos; Security Audit run `46453308136` — 9 vulnerabilidades de produção (5 moderadas, 4 altas). Zod <4.6.6 exige actualização breaking para 4.6.7; não executar `npm audit fix --force` sem migração e testes.
- Conclusão: a falha de navegação do teste do cofre global está resolvida e validada na CI. Manter a dívida de lint e segurança aberta; não declarar o projecto globalmente limpo/pronto.

## F-01 — Atomicidade de carregamentos e pedidos de carregamento (30/11/2026)

- [ ] Preparar testes de reprodução para os endpoints de confirmação de carregamento contra PostgreSQL 16 (não alterar código de produção nesta fase).
- [x] Criado `src/__tests__/integration/postgres/carregamento-atomicity.test.ts`: `PUT /api/carregamento/[id]` (concorrência, repetição por password, falha de notificação pós-crédito), `PATCH /api/pedidos-carregamento` (repetição de confirmação) e `POST /api/admin/pedidos-carregamento/[id]/confirmar` (concorrência — claim já atómico).
- [x] Job `postgres-mfa` do `.github/workflows/ci.yml` passa a correr o novo ficheiro (`Test carregamento atomicity against PostgreSQL 16`).
- [ ] Executar a suite no PostgreSQL 16 (CI); bloqueado localmente — PostgreSQL 16 indisponível neste ambiente.
- [ ] Apresentar evidência de falha actual (F-01: sem claim condicional no `PUT /api/carregamento/[id]`, sem guard de estado no `PATCH /api/pedidos-carregamento`) antes de qualquer alteração de código.
- [ ] Aplicar correção (claim condicional + transação única) e revalidar no PostgreSQL 16.

## 0. Baseline actual

> Nota de interpretação: os `[x]` nas tabelas de auditoria A01/A02/A03 significam **finding analisado e registado**. Não significam correcção concluída. A secção 1 e os estados explícitos de validação são a fonte para saber o que foi efectivamente corrigido.

- Repositório: `smpsandro1239/Aldeias_Games`
- Branch de trabalho: `main`
- HEAD de referência documental: `972a6f9ed0eef01a6dedad91e8b63f640eeaa442` (cofre global E2E validado; lint e auditoria de segurança pendentes).
- Plataforma: Next.js 16, React 19, TypeScript, Prisma 6.19.3; SQLite nos testes/ambiente de desenvolvimento e PostgreSQL/Neon em produção (confirmar configuração efectiva por ambiente).
- Não declarar produção pronta enquanto houver P0/P1 ou gates de CI/Security por validar.
- CI do HEAD histórico `a6c2cd37174a9418a6e14548149e482148f4d7fb`: TypeScript passou; Vitest passou (58 ficheiros/568 testes); build Next.js, preparação SQLite, seed e Playwright E2E (67 passaram) passaram. O job de lint falhou (132 erros/1339 avisos). Security Audit falhou com 9 vulnerabilidades de produção (5 moderadas/4 altas). Deploy Vercel construiu os artefactos, mas a publicação falhou por quota `api-deployments-free-per-day` (limite diário; mensagem indica nova tentativa após 24 horas).

## Validação fechada — HEAD `a6c2cd37174a9418a6e14548149e482148f4d7fb` (30/11/2026)

- [x] Job `ci` (run `46420247020`): sucesso. TypeScript passou; Vitest 58 ficheiros/568 testes passaram; build Next.js passou; SQLite e seed E2E passaram; Playwright 67 passaram.
- [x] Testes de verificação explícita do email OAuth foram incluídos na suite Vitest aprovada; o fluxo Google rejeita claim ausente, `false` e string `"true"`.
- [ ] Job `lint`: falhou, 132 erros e 1339 avisos (run `46420247020`). Não suprimir regras; corrigir por grupos.
- [ ] Security Audit (run `46420247503`): falhou com 9 vulnerabilidades de produção (5 moderadas, 4 altas). `glob`/`minimatch` indicam correcção não-major via `npm audit fix`; Zod <4.6.6 requer migração breaking para 4.6.7, não executar `--force` sem migração/testes.
- [ ] Deploy Vercel (run `46420247078`): build e preparação da base de dados passaram; publicação bloqueada pelo limite `api-deployments-free-per-day`, com mensagem de tentar novamente em 24 horas. Não houve deployment.

## 1. Trabalho concluído — não repetir

### 1.1 RBAC e exposição de dados
- [x] Corrigida a resolução de permissões globais vs locais; permissões locais deixam de ser herdadas sem contexto de aldeia. Commits `214d361`, `354351b`.
- [x] Adicionados testes de integração para impedir permissões locais sem contexto. Commit `5887014`.
- [x] Removidos campos sensíveis (incluindo hash de palavra-passe) da resposta da API RBAC. Commit `ca715fd`.
- [x] Migração RBAC contextual em sete endpoints financeiros. Commit `82e4f2a`.
- [x] Serviço de depósitos valida tenant do pedido e do vendedor, usa claim condicional e bloqueia processamento cross-tenant. Commits `88fc346`, `f14c76a`.
- [x] Bloqueios RBAC/tenant já identificados em A02 estão inventariados abaixo; não repetir a auditoria inicial desses mesmos pontos. Reabrir apenas para validar correcção ou regressão.

### 1.2 Cofre, depósitos e levantamentos
- [x] Rotas de histórico, resumo, reconciliação, pedidos de depósito e levantamentos passaram a resolver/validar contexto de aldeia. Commit `82e4f2a`.
- [x] Depósitos: validar correspondência entre aldeia do pedido e aldeia do vendedor; claim condicional impede processamento duplicado/cross-tenant. Commit `88fc346`.
- [x] Erro de depósito fora do âmbito convertido em HTTP 403. Commit `f14c76a`.
- [x] Levantamentos: impedir que o criador auto-aprove quando existem vários administradores activos; a regra está no serviço e não apenas na rota. Commit `94c250b`.
- [x] Levantamentos: reserva de fundos, rejeição/libertação de reserva, rollback e claim condicional já têm testes real-DB escritos em `cofre-withdrawal.test.ts`; validação CI da versão mais recente ainda pendente.
- [x] Reconciliação: saldo esperado da caixa subtrai pagamentos de prémios e levantamentos da caixa; depósitos do cofre contam apenas movimentos confirmados do tipo `deposito`. Commit `412a205`.
- [x] Testes unitários dos cálculos contabilísticos criados em `src/__tests__/unit/cofre-reconciliation.test.ts`.
- [x] Investigada a hipótese de truncagem da consulta de reconciliação: query não tem `take` nem paginação; só a lista apresentada é limitada a 20 movimentos. Não voltar a tratar truncagem da query como defeito sem nova evidência.
- [x] Teste de auto-aprovação em `cofre-flow.test.ts` corrigido para criar primeiro e segundo administradores na própria aldeia de teste; actor do pedido e da confirmação passou a ser o primeiro administrador dessa aldeia. Commit `1c9c511`; abrangido por CI Vitest com sucesso no HEAD `b2e3e9b`.

### 1.3 Auditorias de segurança já realizadas
- [x] A01 — auditoria inicial de autenticação/JWT/MFA/sessões concluída em modo de leitura: 14 findings registados (4 P0, 8 P1, 2 P2). A auditoria inicial não equivale a correcção.
- [x] A02 — auditoria inicial RBAC/multi-tenant concluída em modo de leitura: 9 findings registados (3 P0, 6 P1).
- [x] A03 — auditoria de endpoints iniciada; primeira amostra de 36 endpoints financeiros/RBAC analisada e várias rotas adicionais de jogos, aldeias, eventos e sorteios inspeccionadas. A contagem única global ainda não foi reconciliada; A03 não está concluída.

## 2. A01 — autenticação, JWT, MFA e sessões

**Estado:** análise inicial concluída; A01-002 corrigido no código e coberto por CI; restantes findings continuam por corrigir. Os vistos nos itens abaixo indicam que o finding foi identificado/inventariado, não que esteja corrigido. A correcção exige estado separado e evidência.

- [x] A01-001 — OAuth pode emitir JWT sem conclusão de MFA para administradores (P0).
- [x] A01-002 — associação Google sem validação obrigatória de `email_verified` (P0); corrigido nos commits `fd0e67a` e `a6c2cd3`, com Vitest aprovado no CI do HEAD `a6c2cd3`. Google exige boolean `true`; Apple aceita boolean `true` ou string `"true"`.
- [x] A01-003 — setup MFA pode substituir segredo/desactivar sem TOTP actual (P0).
- [x] A01-009 — MFA não é obrigatório para todos os administradores (P0).
- [x] A01-004 — consumo TOTP não atómico/replay concorrente (P1).
- [x] A01-005 — consumo de backup codes não atómico/replay concorrente (P1).
- [x] A01-006 — rotação refresh token não atómica (P1).
- [x] A01-007 — alteração/recuperação de palavra-passe não invalida refresh tokens existentes (P1).
- [x] A01-008 — token de recuperação pode ser usado concorrentemente (P1).
- [x] A01-010 — segredo TOTP sem cifragem aplicacional (P1).
- [x] A01-011 — logout não invalida JWT já emitido até expirar (P1).
- [x] A01-013 — modelo PasswordReset partilhado entre reset e verificação de email sem finalidade diferenciada (P1).
- [x] A01-012 — resposta JSON inclui JWT apesar do cookie HTTP-only (P2).
- [x] A01-014 — OAuth sem mecanismo de refresh equivalente (P2).
- [ ] A01-001/A01-009: unificar login password/OAuth com desafio MFA temporário e cookie separado; exigir MFA a todos os administradores, incluindo configuração inicial sem sessão normal.
- [ ] A01-003: impedir substituição/desactivação de MFA sem prova do factor actual; proteger configuração inicial com fluxo de desafio.
- [ ] A01-004/A01-005: consumo atómico TOTP e backup codes; os helpers actuais ainda fazem leitura seguida de update e não são atómicos apesar dos comentários existentes.
- [ ] A01-006/A01-007/A01-008/A01-011: rotação concorrente, revogação de sessões, reset de palavra-passe e invalidação efectiva de JWT.
- [ ] A01-010/A01-012/A01-013/A01-014: cifragem do segredo, remoção de JWT do JSON, finalidade dos tokens de recuperação e estratégia de refresh OAuth.
- [ ] Implementar por fatias verticais, com testes de integração/concorrência; não marcar A01 como concluída antes de validar todos os caminhos.

## 3. A02 — RBAC e isolamento multi-tenant

**Estado:** auditoria inicial concluída; algumas correcções parciais listadas na secção 1.

- [x] A02-001 — permissões locais reconhecidas globalmente sem contexto (P0); correcção em `resolvePermissions` já submetida.
- [x] A02-002 — GET de vendedores sem validação suficiente do tenant (P0); finding identificado, validar correcção endpoint.
- [x] A02-003 — moderador pode promover membro a administrador (P0); finding identificado, correcção pendente.
- [x] A02-004 — atribuição de funções sem validação de âmbito/hierarquia (P1).
- [x] A02-005 — atribuição de permissões sem validação de tenant/hierarquia (P1).
- [x] A02-006 — endpoint RBAC devolvia campos escalares sensíveis do utilizador (P1); resposta minimizada em commit `ca715fd`.
- [x] A02-007 — contexto de aldeia ambíguo em `getFullUserFromRequest` (P1).
- [x] A02-008 — sistemas paralelos de autorização (P1).
- [x] A02-009 — endpoint de transacções sem isolamento explícito (P1).
- [ ] Validar individualmente cada endpoint A02 após as alterações; corrigir findings ainda abertos, sem repetir a descoberta inicial.

## 4. A03 — auditoria endpoint a endpoint

**Estado:** em curso. Não declarar concluída até reconciliar inventário com os 137 endpoints identificados no início da auditoria.

### 4.1 Findings já identificados
- [x] A03-001 — `GET /api/mbway/status`: falta autenticação/ownership do transactionId (P1).
- [x] A03-002 — `POST /api/mbway/payment`: referência do fornecedor não associada de forma segura ao registo interno (P1).
- [x] A03-003 — Stripe checkout aceita montante fornecido pelo cliente sem validação suficiente do preço oficial (P1).
- [x] A03-004 — Stripe refund: autorização contextual, falha do fornecedor, stock e concorrência carecem de correcção (P0 preliminar).
- [x] A03-005 — financeiro: contexto/aldeia fornecido por query sem isolamento suficiente (P0).
- [x] A03-006 — GET comissões sem permissão explícita suficiente (P1).
- [x] A03-007 — alterações de comissão sem validação do tenant do vendedor (P1).
- [x] Findings A02 repetidos em admin/transacções, admin/vendedores e endpoints RBAC foram correlacionados; não contar como findings novos.

### 4.2 Áreas/rotas já inspeccionadas — não repetir leitura inicial
- [x] Carteira, caixa, cofre, depósitos, levantamentos e reconciliação.
- [x] Pagamentos Stripe/MB WAY, callbacks, webhooks e rotas de estado.
- [x] Administração financeira, transacções, vendedores, entregas e pedidos de carregamento.
- [x] Participações, apostas, prémios, provas, números ocupados e jogos.
- [x] Aldeias, membros, registo/entrada e gestão de funções.
- [x] Eventos, templates, recorrência e processamento agendado.
- [x] Sorteios, sorteios externos/teste, Euromilhões e eliminações.
- [ ] Consolidar lista exacta de endpoints e estado (analisado/corrigido/testado) sem contar duas vezes rotas já incluídas em A02.
- [ ] Abrir e concluir a revisão dos endpoints ainda não inspeccionados; cobrir exactamente os 137 identificados ou reconciliar a contagem real do repositório.
- [ ] Para cada endpoint, registar método, autenticação, permissão contextual, ownership, tenant, validação, rate limit, atomicidade, auditoria e teste.

## 5. Integridade financeira — cofre e cashbox

- [x] Reservas de levantamentos descontam pedidos pendentes ao calcular saldo disponível.
- [x] Rejeição liberta reserva sem debitar o cofre.
- [x] Confirmação usa claim condicional do estado pendente e débito condicional do saldo.
- [x] Estado, débito e AuditLog ficam na transacção chamadora; rollback deve reverter os três.
- [x] Duas confirmações concorrentes têm teste real-DB escrito para verificar uma confirmação, um débito e uma auditoria.
- [x] Teste de cenário com vários administradores bloqueia auto-aprovação.
- [ ] Teste de cenário com um administrador confirma explicitamente auto-aprovação.
- [ ] Confirmar na CI que os testes de concorrência, rollback, rejeição e política passam.
- [ ] **Implementado, por validar em CI:** teste real-DB da rota `GET /api/cofre/reconciliacao` em `cofre-reconciliacao-route.test.ts`: duas aldeias, vendedores, caixas/movimentos, cofres, depósitos pendentes, tentativa cross-tenant (403) e visão global Super Admin.
- [ ] **Implementado, por validar em CI:** corrigida a agregação global do Super Admin; `totalDepositadoVault` e `saldoVault` passam a somar os cofres de todas as aldeias quando não existe `aldeiaId` específico. Antes, a rota devolvia zero nesses dois totais apesar de devolver o detalhe por aldeia.
- [ ] Rever semântica contabilística dos tipos de movimentos com todos os pontos de criação antes de considerar a reconciliação encerrada.

## 6. Pagamentos e webhooks

- [x] MB WAY: webhook classifica carregamento/participação através de registos internos, não por tipo arbitrário do payload.
- [x] MB WAY: associação usa `Participacao.referenciaPagamento` e `Transacao.referencia`, não pesquisa em JSON livre.
- [x] MB WAY: endpoint de estado exige uma referência interna única e ownership do utilizador.
- [x] MB WAY: POST bloqueia cobrança de jogo sem `participacaoId` interno e rejeita combinações incompatíveis.
- [x] Stripe: webhook exige `payment_status=paid`, moeda EUR e montante positivo; sessão é persistida como referência e deduplicada.
- [x] Stripe/MB WAY: eventos webhook falhados podem ser recuperados; claims concorrentes e duplicados têm testes escritos.
- [ ] MB WAY: criar intenção/participação antes de chamar fornecedor; resolver callback antecipado, falha do fornecedor e libertação de stock.
- [ ] Stripe: validar preço oficial, quantidade, stock, aldeia e ownership antes de criar Checkout Session.
- [ ] Stripe: validar idempotência, montante, moeda e estados em todos os caminhos de refund/chargeback.
- [ ] Executar testes real-DB e E2E dos fluxos completos após refactor.

## 7. Qualidade, dependências e produto

- [ ] ESLint: baseline observado no run `46412961499` — 132 erros e 1326 avisos. Reduzir por módulos sem desactivar regras.
- [ ] Security Audit: run `46412961387` reporta 9 vulnerabilidades de produção: 5 moderadas e 4 altas. Cadeias identificadas incluem glob/minimatch e Zod (<4.6.6) via dependências Zod/Vercel. Fazer plano de actualização compatível; sem `--force`.
- [ ] A01 e A02: implementar as correcções pendentes com testes.
- [ ] UX/acessibilidade: WCAG 2.2 AA, contraste, teclado, foco, responsividade e estados loading/error/empty.
- [ ] RGPD: retenção, consentimento, exportação, anonimização e apagamento.
- [ ] Backups: demonstrar backup externo e restauro num ambiente seguro.
- [ ] Relatório de análise crítica das 10 áreas; sem scores até inspeccionar evidências suficientes.
- [ ] Smoke tests de produção após deployment autorizado e com gates verdes.

## 8. Última validação observada e falhas conhecidas

### HEAD `c86eeba7db486e1719ad387601838ef69b237788`
- [x] Run CI `46412961499` terminou com falha.
- [x] Job lint: 132 erros e 1326 avisos; não é regressão causada pelo trabalho financeiro, mas dívida técnica já existente.
- [x] Job CI: TypeScript/build executaram; Vitest: 559 passaram e 1 falhou (560 total).
- [x] Falha única: `cofre-flow.test.ts` ainda esperava bloqueio absoluto da auto-aprovação, apesar da política documentada permitir aprovação pelo único administrador. Este é um teste desactualizado, não prova de falha da regra de concorrência.
- [x] Unit tests `cofre-reconciliation.test.ts` passaram na execução: 3 testes aprovados.
- [x] Security Audit `46412961387` falhou com 9 advisories de produção (5 moderadas, 4 altas); Zod <4.6.6 requer upgrade breaking para Zod 4.6.7; glob/minimatch têm correcções disponíveis via actualização não-forçada.
- [ ] Confirmar CI após alinhar o teste legado e acrescentar teste positivo de auto-aprovação com um único administrador.
- [ ] Confirmar Security Audit após plano de actualização de dependências.
- [ ] Deployment do commit `94c250b` ficou pendente/cancelado na sequência dos commits de documentação; consultar estado actual antes de qualquer conclusão.

## 9. Próxima sequência obrigatória

1. Corrigir teste legado e provar os dois ramos da política de auto-aprovação.
2. Esperar CI e inspeccionar resultados completos; corrigir qualquer falha adicional.
3. Criar teste de isolamento multi-tenant para reconciliação.
4. Confirmar atomicidade de confirmação concorrente: uma transição, um débito e uma auditoria.
5. Continuar A03 a partir do inventário ainda não inspeccionado, não voltar a auditar rotas já marcadas.
6. Retomar A01 P0: MFA em OAuth, email_verified Google, setup MFA e MFA obrigatório para administradores.
7. Corrigir findings P0 financeiros (Stripe refund, preço checkout, financeiro, comissões) com testes.
8. Tratar ESLint e dependências em ciclos separados.

---

## Histórico detalhado anterior

# TODO — Aldeias Games

> Lista de trabalho ativa. A lista histórica permanece em `todolist.md`; não marcar tarefas como concluídas sem evidência de validação.

## Prioridade crítica

- [x] **P0 — Regressão HMAC MBWay:** `processWebhookCallback` foi restaurada. No commit `e0d5734`, o typecheck e a suite Vitest passaram, incluindo os testes de assinatura/callback. Manter cobertura de assinatura válida, adulterada, truncada e credenciais vazias.
- [x] **P0 — Teste de gestão de membros após normalização de rota:** teste atualizado para importar `membros/[userId]`; o build Next.js gerou as rotas `[userId]` e `[userId]/role`, e a suite Vitest passou.
- [x] **P0 — Privacidade em `GET /api/apostas`:** resposta pública reduzida aos dados mínimos; ownership e isolamento por vendedor/aldeia implementados. Typecheck e Vitest passaram no commit `e0d5734`.
- [x] **P0 — Robustez do relógio oficial:** validação de HTTP, `unixtime` finito e data válida; testes para timestamp ausente e HTTP 503 incluídos na suite Vitest aprovada.
- [x] **P0 — Build com URL base inválida:** parsing defensivo de `NEXT_PUBLIC_BASE_URL`, fallback para `VERCEL_URL` e domínio canónico. Build Next.js passou no commit `e0d5734`.
- [x] **P0 — Preparação da base de dados E2E:** `.github/workflows/ci.yml` executa `prisma db push` e `prisma db seed` antes do Playwright; ambos os passos passaram no run `44160756845`.
- [ ] **P0 — Dependências de produção:** `npm audit --omit=dev --audit-level=high` continua a falhar. O audit completo de `c5c9d9c` reportou 29 vulnerabilidades (4 moderadas, 25 altas); o audit de produção reporta 12 (4 moderadas, 8 altas). `npm audit fix` não encontrou atualizações seguras aplicáveis; as correções sugeridas exigem majors como Prisma 7, Vitest 3 e Zod 4. Planear atualizações por dependência e validar compatibilidade; não usar `--force` em bloco.
- [ ] **P0 — CI de segurança:** manter o workflow de auditoria independente e obter `npm audit --omit=dev --audit-level=high` sem vulnerabilidades altas/críticas. O workflow `dependency-remediation.yml` foi ajustado no commit `c5c9d9c` para aceitar `workflow_dispatch` e não ocultar falhas do `npm audit fix`; validar a execução antes de aceitar atualizações.
- [ ] **P0 — Webhooks/pagamentos:** continuar revisão de idempotência, ownership, estado e montante em todos os fluxos Stripe/MB WAY; as correções MB WAY existentes passaram typecheck/Vitest, mas falta validação E2E integrada.

## Prioridade alta

- [ ] **P1 — Dívida técnica ESLint:** o job ESLint continua a falhar. O log de `e0d5734` aponta erros de regras como `ban-ts-comment` (incluindo `@ts-ignore`/`@ts-nocheck`) e avisos de variáveis/imports não usados, `no-console` e `no-explicit-any`. Foram corrigidos dois grupos de Hooks no commit `a52243b` (chamada condicional de `usePathname` e helper puro `useNumeroState` renomeado para `getNumeroState`, além de interfaces vazias); aguarda nova medição CI. Continuar por módulos, sem desativar regras globalmente.
- [ ] **P1 — Segurança de autenticação e autorização:** completar auditoria endpoint a endpoint (RBAC, CSRF, rate limiting, isolamento multi-tenant e PII).
- [ ] **P1 — Integridade financeira:** rever concorrência e idempotência em todos os fluxos de carteira, caixa, cofre, pagamentos e webhooks.
- [ ] **P1 — Compatibilidade de dependências:** rever PRs Dependabot individualmente; não integrar atualizações major sem typecheck, testes e build.
- [ ] **P1 — Logs client-side:** concluir a revisão de `console.log` em páginas de jogos e componentes client; remover ou condicionar logs de depuração em produção.

## Prioridade média

- [x] **P2 — Recorrência mensal:** cálculo partilhado entre criação, cron e pré-visualização; correção do overflow de dias 30/31. Typecheck e suite Vitest passaram no commit `e0d5734`.
- [ ] **P2 — Qualidade do frontend:** auditoria de acessibilidade, estados de erro/loading e consistência dos componentes.
- [ ] **P2 — Backups:** validar backup externo e procedimento de restauro com evidência operacional.
- [ ] **P2 — Relatório de análise crítica:** concluir auditoria das 10 áreas do `ANALISE_CRITICA_PROMPT.md`, com evidências `ficheiro:linha`, matriz de risco e plano de ação. Não atribuir score sem percorrer os ficheiros relevantes.

## Bloqueios externos

- **Vercel:** no commit `e0d5734`, o build de produção foi concluído, mas o deployment foi recusado por quota diária (`api-deployments-free-per-day`; retry indicado em 24 horas). Não classificar como falha de código.

## Regras de conclusão

Uma tarefa só passa a concluída depois de executar os testes relevantes e verificar o resultado do CI. Falhas de infraestrutura ou serviços externos devem ser registadas como bloqueios, não como defeitos de código.


## E2E — correção da configuração JWT do CI (17/11/2026)

- [ ] Validar o CI após os commits `bf39331` e `89c3448`.
- [x] Diagnóstico: os 8 testes E2E falhados dependiam de login; o endpoint devolvia HTTP 500 durante a geração do JWT.
- [x] Causa identificada no código: `src/lib/auth.ts` rejeita segredos que contenham os placeholders `secret`, `changeme`, etc.; o valor anterior `ci-test-secret-key-for-testing-only` continha literalmente `secret`.
- [x] Atualizado `.github/workflows/ci.yml` e `.github/workflows/dependency-remediation.yml` para usar um segredo de teste com comprimento e diversidade suficientes, sem substrings proibidas.
- [ ] Confirmar que login, refresh token e os restantes fluxos E2E passam com a configuração corrigida.


## Reavaliação CI após correção JWT (18/11/2026)

- [x] Consultado o run mais recente disponível da branch main: 44186738714 (commit 90b3d94).
- [x] A correção JWT removeu o bloqueio generalizado de login: Playwright passou de 55 aprovados/8 falhados para 64 aprovados/3 falhados (3 ignorados).
- [ ] P0 — E2E cofre/cashbox: e2e/cofre-cashbox-flow.spec.ts falha no fluxo de depósito/confirmação; inspecionar estado inicial do vendedor e permissões/estado do depósito antes de alterar expectativas.
- [ ] P0 — E2E compra raspadinha: e2e/login-compra-raspadinha.spec.ts encontra o botão Saldo Aldeias desativado; investigar saldo e elegibilidade da conta seed, não forçar clique nem contornar validação financeira.
- [ ] P1 — E2E verificação pública: e2e/verificacao-publica.spec.ts encontra o estado Válida, mas a asserção adicional /verificada com sucesso/i não corresponde à mensagem renderizada em src/app/verificar/page.tsx; alinhar o teste com o contrato real da API/UI após inspecionar a resposta concreta.
- [ ] P1 — ESLint: run 44186738714 continua com 214 erros e 1309 avisos; os erros incluem @ts-ignore e @ts-nocheck em vários módulos. Corrigir por grupos e não suprimir regras.
- [ ] P0 — Security Audit: run 44186738753 mantém 12 advisories de produção (4 moderados, 8 altos), incluindo picomatch (ReDoS) e zod <4.6.6 (esgotamento de memória); mapear dependências diretas/transitivas e atualizar de forma compatível.
- [ ] P1 — Deploy: run 44186739242 confirma build concluído e falha apenas no deploy por quota Vercel api-deployments-free-per-day; aguardar reset/quota ou rever plano, sem tratar como regressão de código.
- [ ] Revalidar typecheck, Vitest, Playwright e build após cada correção; nenhuma das três falhas E2E deve ser marcada como resolvida antes de nova execução verde.


## Estabilização do teste de estatísticas diárias — 18/11/2026

- [x] Diagnóstico da falha no run `44254577712`: as oito participações de teste eram distribuídas por uma janela móvel de sete horas a partir de `new Date()`; quando a suite corria perto das 07:00 UTC, os registos atravessavam a meia-noite UTC e a agregação correta devolvia dois dias.
- [x] Corrigido `src/__tests__/integration/real-db/jogos-estatisticas.test.ts` no commit `3c8cc5e`: a janela de dados passa a ser ancorada às 12:00 UTC do dia de execução, mantendo as oito participações no mesmo dia sem alterar a lógica de produção nem enfraquecer as asserções.
- [ ] Validar no CI do commit `3c8cc5e` que o teste passa e confirmar que não existem regressões.
- [ ] ESLint continua com 214 erros/1309 avisos no último run observado; remediar por módulos.
- [ ] Security Audit continua com 12 vulnerabilidades de produção (4 moderadas/8 altas); mapear dependências e atualizar com compatibilidade.
- [ ] Deploy Vercel: build passou, publicação bloqueada pela quota diária gratuita; aguardar reposição da quota antes de nova publicação.


## Correção de hook de acessibilidade — 18/11/2026

- [x] Corrigido `src/hooks/useAccessibility.ts` no commit `0a73470`: `useRef` e `useEffect` deixaram de ser chamados dentro de uma callback criada por `useCallback`; `useFocusTrap` passou a ser um hook autónomo, com dependências explícitas (`enabled` e `onEscape`).
- [ ] Confirmar ESLint e typecheck no CI do commit `0a73470`; não declarar resolvido antes da validação.


## Redução de erros ESLint — 18/11/2026

- [x] No commit `234c1ad`, substituídas declarações `let` por `const` em quatro rotas (`api/eventos/[id]`, `api/jogos`, `api/participacoes/[id]/prova`, `api/push/vapid-keys`), porque o ESLint confirmou que essas variáveis não eram reatribuídas.
- [ ] Validar no CI se os quatro erros `prefer-const` foram eliminados e verificar typecheck/testes.
- [ ] Continuar os restantes erros por grupos; não converter automaticamente variáveis mutáveis nem desativar regras.


## Endpoint público de verificação — 18/11/2026

- [x] Corrigido `src/proxy.ts` no commit `f656a3c`: `/api/verificar-publico` passa a estar explicitamente na lista de rotas públicas e recebe rate limit de 20 pedidos/minuto por IP.
- [ ] Validar no CI que a rota pública funciona sem sessão, que a limitação responde HTTP 429 após exceder o limite e que o build continua a passar.
- [ ] Rever a confiança no identificador IP do proxy e o comportamento de rate limiting quando a base de dados está indisponível.


## Segunda ronda de limpeza ESLint — 18/11/2026

- [x] No commit `963ccfc`, convertidas para `const` declarações assinaladas pelo ESLint como não reatribuídas em seis rotas API: entregas-saldo admin, comissões, exportação de relatório, RGPD, setup-status e entrega-saldo vendedor.
- [ ] Validar no CI a redução adicional de seis erros `prefer-const`, sem alterações à lógica funcional.


## Terceira ronda ESLint e validação — 18/11/2026

- [x] No CI `44256083812` (commit `36d02a5`), ESLint reduziu de 207 para 201 erros; os seis `prefer-const` das rotas alteradas desapareceram.
- [x] O mesmo job confirma TypeScript, Vitest e build Next.js concluídos com sucesso; a preparação SQLite e o seed E2E também passaram.
- [x] Removido `require('@/lib/db')` de `src/lib/aldeia-progress.ts`, substituindo-o por import estático de `prisma`; removido o `@ts-ignore` redundante sobre a importação Prisma. Commit `61844dc`.
- [ ] Validar o commit `61844dc` no CI, incluindo lint e testes de integração.
- [ ] O ESLint continua a reportar 201 erros e 1309 avisos. Persistem, entre outros, `@ts-nocheck`, `@ts-ignore`, imports `require`, `prefer-const` e regras Next.js; continuar por grupos e sem desativar regras.
- [ ] O Security Audit `44256083954` mantém 12 vulnerabilidades de produção (4 moderadas, 8 altas): `glob`, `minimatch`, `picomatch` e `zod`. As correções automáticas de Zod exigem major upgrade; não aplicar `--force` sem migração.
- [ ] O Playwright do CI `44256083812` estava ainda em execução na última consulta; não declarar os fluxos E2E aprovados até terminar.


## Quarta ronda ESLint — correções prefer-const — 18/11/2026

- [x] Corrigidas declarações não reatribuídas em `scripts/migrate-apostas-poio.ts`, `scripts/replace-design-tokens-extended.js`, `scripts/replace-design-tokens.js`, `src/__tests__/integration/game-lifecycle.test.ts`, `src/__tests__/integration/real-db/membros-gestao.test.ts`, `src/components/qr-code-generator.tsx` e `src/features/admin/hooks/use-admin-crud-handlers.tsx`.
- [x] Cada alteração limita-se a `let` → `const`, sem alterar valores ou fluxos.
- [ ] Validar a redução dos erros `prefer-const` no CI dos commits `66a70ff` a `039a6f9`; não foi possível executar ESLint localmente neste ambiente.
- [ ] Permanecem erros de lint não tratados: `@ts-nocheck` em testes/configuração/seeds, `@ts-ignore` em imports Prisma e rotas, `require()` em scripts/testes/rotas, além de duas regras Next.js e uma interface vazia.


## Quarta ronda ESLint — correções prefer-const — 18/11/2026

- [x] Corrigidas declarações não reatribuídas em `scripts/migrate-apostas-poio.ts`, `scripts/replace-design-tokens-extended.js`, `scripts/replace-design-tokens.js`, `src/__tests__/integration/game-lifecycle.test.ts`, `src/__tests__/integration/real-db/membros-gestao.test.ts`, `src/components/qr-code-generator.tsx` e `src/features/admin/hooks/use-admin-crud-handlers.tsx`.
- [x] As alterações limitam-se a `let` → `const`, sem alterar os valores ou fluxos.
- [ ] Validar a redução dos erros `prefer-const` no CI; não foi possível executar ESLint localmente neste ambiente.
- [ ] Permanecem erros de lint relacionados com `@ts-nocheck`, `@ts-ignore`, `require()`, regras Next.js e uma interface vazia.


## Quinta ronda ESLint — regras de tipos e Next.js — 18/11/2026

- [x] `src/hooks/use-eventos.ts`: `UpdateEventoData` passou de interface vazia que estendia `Partial<CreateEventoData>` para alias equivalente.
- [x] `src/app/not-found.tsx`: navegação interna para `/` passou a usar `next/link`.
- [x] `src/app/docs/page.tsx`: Swagger UI passou a ser carregado com `next/script` e `strategy="afterInteractive"`, em vez de elemento `<script>` síncrono.
- [ ] Validar estas três correções no CI; não foram executados testes locais.


## Sexta ronda ESLint — imports CommonJS nos módulos TypeScript — 18/11/2026

- [x] Substituídos `require('crypto')` por imports estáticos de `node:crypto` no OAuth Google e nos testes `game-lifecycle`, `game-logic` e `raspadinha`.
- [x] O teste de spy passou a observar `crypto.createHash` através do módulo importado.
- [ ] Validar lint, typecheck e Vitest no CI; não foram executados testes locais neste ambiente.


## Oitava ronda — controlo de concorrência do CI/CD — 18/11/2026

- [x] CI: cancelar execuções antigas da mesma branch quando chega um novo commit.
- [x] Security Audit: cancelar auditorias obsoletas da mesma branch.
- [x] Deploy: serializar deployments sem cancelar um deployment que já esteja a executar; ignorar alterações exclusivamente Markdown/documentação.
- [ ] Validar sintaxe e comportamento dos workflows no GitHub Actions após o push.


## Continuação — correção de regressão TypeScript e CI — 18/11/2026

- [x] Reavaliado o commit `fdc9d6f7b9f401ee90e33bab10a6dc24177e37c0` e consultados os workflows CI, Security Audit e Deploy.
- [x] Identificada regressão em `src/lib/aldeia-progress.ts`: `Aldeia.moedaInterna` é `Float` no schema Prisma, mas o código usava `Prisma.Decimal` e `.toNumber()`. Remover a conversão incompatível e somar valores numéricos (`number`), preservando a regra de recompensa.
- [ ] Validar no CI o typecheck e os testes após a correção; não foram executados testes locais.
- [ ] O ESLint no run `44257802393` apresenta 180 erros e 1309 avisos (face a 201 erros na medição anterior). Permanecem `ban-ts-comment`, `@ts-nocheck` e outros erros; continuar por contexto.
- [ ] Security Audit `44257802349` continua a falhar; o audit completo reporta 29 vulnerabilidades (4 moderadas, 25 altas), sem remediação automática segura confirmada.
- [ ] Deploy `44257802457` falhou; consultar o log completo antes de classificar a causa. A quota Vercel anterior não deve ser assumida como causa deste run sem evidência.


## Continuação — teste de hash compatível com Node.js — 18/11/2026

- [x] O CI do commit `eee7131` confirmou que o typecheck passa após a correcção de `moedaInterna`.
- [x] Vitest: 528 passaram e 1 falhou em `src/__tests__/unit/game-logic.test.ts`; o teste tentava usar `vi.spyOn` sobre `node:crypto.createHash`, cuja propriedade não pode ser redefinida no runtime Node.js.
- [x] Substituído o teste intrusivo por uma verificação do contrato observável do identificador (`AG-` + 8 dígitos hexadecimais + timestamp base36), mantendo o comportamento de produção inalterado.
- [ ] Validar a suite Vitest completa no CI seguinte; não foram executados testes locais.
- [ ] Lint continua com 180 erros e 1309 avisos; não foram removidas supressões de tipos em massa.
- [ ] Security Audit mantém 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- [ ] Deploy Vercel recusado por quota diária `api-deployments-free-per-day`; o build de artefactos chegou à fase de publicação.


## Diagnóstico e correção dos E2E de autenticação — 18/11/2026

- Run CI analisado: `44264364771`, commit `75e2dd2`. TypeScript, 529 testes Vitest e build passaram; Playwright terminou com 65 aprovados, 2 falhados e 3 ignorados.
- Causa comum identificada nos dois testes falhados: a aplicação corre com `NODE_ENV=production` no servidor `next start` do Playwright. Em produção, `src/lib/auth.ts` define o cookie de sessão como `__Host-auth-token`; os testes estavam a injectar `auth-token`, que só é reconhecido fora de produção. Assim, os pedidos do browser não tinham sessão autenticada.
- Consequências observadas: o dashboard do vendedor não conseguia carregar as APIs autenticadas; a carteira devolvia saldo indisponível e o método Saldo Aldeias ficava desativado, apesar de o seed atribuir saldo ao administrador.
- Corrigidos os dois testes para injectar o cookie `__Host-auth-token` com atributos exigidos pelo prefixo (`Secure`, `Path=/`, sem Domain), e para guardar também o utilizador devolvido pelo login no `localStorage`, conforme o contrato esperado pelo frontend.
- No fluxo do vendedor, as esperas genéricas por `networkidle` foram substituídas por esperas pelos separadores funcionais Caixa/Pendentes; a página pode manter pedidos de rede activos sem que isso signifique que a interface não esteja pronta.
- Removidos os dois `@ts-nocheck` destes testes; a tipagem Playwright passa a ser verificada normalmente.
- [ ] Validar os dois testes no próximo Playwright e confirmar que o pagamento é debitado e o depósito é confirmado sem contornar validações de saldo, permissões ou estado.
- [ ] Revalidar lint, typecheck, Vitest e build; a última medição continua a indicar 180 erros ESLint/1309 avisos e 12 advisories de produção (4 moderados, 8 altos).
- [ ] Deploy Vercel continua sem nova tentativa até a quota diária estar disponível.


## Prompt mestre e correcção de autenticação E2E — 18/11/2026

- [x] Criado `PROMPT_CONCLUSAO_AUTONOMA.md` com protocolo de arranque, regras de segurança, prioridades P0/P1/P2, ciclos de execução, critérios de aceitação para produção e formato de relatório.
- [x] Adicionado ao `AGENTS.md` o requisito de leitura do prompt mestre antes de cada continuação.
- [x] CI run `44268750503`: typecheck, Vitest, build, preparação SQLite e seed passaram; Playwright: 65 passaram, 2 falharam, 3 ignorados.
- [x] Causa das duas falhas E2E identificada: fixture `request` isolado + injecção manual via `addCookies`; a rota de login já emite cookie httpOnly de produção.
- [x] Testes alterados para usar `page.context().request` e verificar explicitamente o cookie `__Host-auth-token`; validação CI ainda pendente.
- [x] Workflow de deployment passa a ignorar alterações exclusivas em `e2e/**` e `playwright.config.ts`, evitando deployments de produção por alterações apenas de testes.
- [ ] Validar novamente os dois fluxos E2E sem contornar autenticação, saldo, permissões ou estados financeiros.
- [ ] Resolver os 178 erros ESLint e 1309 avisos por grupos pequenos, sem desactivar regras.
- [ ] Resolver as 12 vulnerabilidades de produção (4 moderadas, 8 altas), incluindo migrações compatíveis de dependências.
- [ ] Repetir deployment apenas quando a quota Vercel estiver disponível e os gates de CI/segurança estiverem aprovados.


## Infraestrutura CI e compilação de produção — 18/11/2026

- [x] Typecheck passou e Vitest passou (529 testes) no CI `44297294757`.
- [x] Diagnóstico da instalação Playwright: runner `ubuntu-latest` resolveu para Ubuntu 26.04, não suportado pelo Playwright 1.60.0; runners de lint e CI fixados em `ubuntu-24.04`.
- [x] Diagnóstico do build Vercel: `playwright.config.ts` era incluído no typecheck de produção, mas `@playwright/test` é dependência dev. Configuração Playwright excluída do tsconfig da aplicação.
- [ ] Validar novo CI: Chromium, build, seed e E2E após fixar Ubuntu 24.04.
- [ ] Validar build Vercel após excluir o config de testes do tsconfig.
- [ ] ESLint mantém 159 erros e 1309 avisos; tratar primeiro supressões/imports e depois erros React Compiler/hooks por grupos.
- [ ] Security Audit mantém 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- [ ] Deploy de produção depende de build aprovado e quota Vercel disponível.


## React Compiler — primeiro grupo de correcções (18/11/2026)

- [x] CI `44298140640`: typecheck, Vitest (529), build, SQLite, seed e Playwright passaram; E2E: 67 aprovados, 3 ignorados.
- [x] Runners CI em Ubuntu 24.04 e exclusão de `playwright.config.ts` do tsconfig da aplicação validados.
- [x] Build Vercel passou; deploy bloqueado exclusivamente pela quota diária de deployments.
- [ ] ESLint: 159 erros/1309 avisos no último run.
- [ ] Preparadas correcções para evitar setState síncrono em effects e referências a funções antes da declaração nas páginas Entregas e Pedidos; o reset da paginação passou para os eventos de filtro/pesquisa.
- [ ] Na página Euromilhões, removido estado de montagem redundante e substituído efeito de pré-selecção por valor derivado. Aguardam CI.
- [ ] Security Audit continua com 12 vulnerabilidades de produção.


## Correcção da página Euromilhões e estado CI — 18/11/2026

- [x] Corrigido o marcador textual acidental na página `src/app/admindashboard/euromilhoes/page.tsx`, que causou erro de sintaxe TypeScript no CI `44299258443`.
- [x] Substituído o estado `ready` baseado em effect por `useSyncExternalStore` com snapshot de servidor falso/cliente verdadeiro, preservando a renderização client-only sem setState num effect.
- [x] CI anterior `44298140640`: typecheck, 529 Vitest, build, seed e E2E passaram (67 aprovados, 3 ignorados).
- [ ] Revalidar typecheck, lint, Vitest, build e E2E após a correcção.
- [ ] ESLint no run `44299258443`: 153 erros e 1305 avisos.
- [ ] Security Audit: 12 vulnerabilidades de produção.


## ESLint — remoção de supressões e imports CommonJS (18/11/2026)

- [x] CI `44299680572`: job principal passou; Vitest 529/529 e Playwright 67 aprovados, 3 ignorados. Typecheck e build passaram.
- [x] ESLint medido em 153 erros e 1306 avisos. Primeiro grupo explícito: quatro `@ts-nocheck`, cinco `@ts-ignore` e três scripts com `require()`.
- [x] Removidas as quatro directivas `@ts-nocheck`; substituídas supressões `@ts-ignore` por `@ts-expect-error` localizadas; scripts Node convertidos para imports ESM nativos.
- [ ] Confirmar no CI que as supressões esperadas correspondem a erros reais e que os scripts continuam executáveis no Node 24.
- [ ] Continuar a tratar os restantes erros ESLint sem desactivar regras.
- [ ] Resolver as 12 vulnerabilidades reportadas no audit de produção: glob/minimatch (moderadas), picomatch (alta) e zod (alta), com actualizações compatíveis e lockfile regenerado.
- [ ] Deployment Vercel bloqueado por quota `api-deployments-free-per-day`; build de artefactos passou.


## Ajuste das supressões de tipos — 18/11/2026

- [x] CI `44301485563`: identificou que três `@ts-expect-error` em imports Prisma/Sentry eram desnecessárias (TS2578); foram removidas.
- [x] ESLint desceu de 153 para 138 erros; o primeiro grupo de `@ts-nocheck`/CommonJS foi resolvido.
- [ ] Revalidar typecheck e build após remover as três directivas não utilizadas.
- [ ] Continuar os erros React Compiler/hooks (principalmente setState síncrono em effects e referências antes da declaração), sem desactivar regras.


## React Query — remoção de efeitos de carregamento (18/11/2026)

- [x] CI `44302130079`: typecheck, Vitest 529/529, build, SQLite, seed e Playwright 67/67 passaram (3 ignorados).
- [x] Deployment Vercel `44302130095`: build de artefactos passou; publicação recusada por quota diária, bloqueio externo.
- [x] Migrada a leitura de entregas administrativas para `useQuery`, com cache por utilizador e refetch após operações; removido o efeito que disparava actualizações de estado.
- [x] Migrada a leitura de pedidos de carregamento para `useQuery`, com cache por utilizador/estado e refetch após confirmação.
- [ ] Validar o novo grupo React Query no CI e confirmar redução dos erros ESLint.
- [ ] Continuar correcções React Compiler/hooks por componentes, sem desactivar regras.


## React Query — tratamento de falhas de leitura (18/11/2026)

- [x] Identificado que as queries de Entregas e Pedidos convertiam erros HTTP/rede em arrays vazios, fazendo a interface apresentar falsamente "Nenhum ... encontrado".
- [x] Removido o tratamento que engolia a excepção; o TanStack Query passa a receber o erro e a activar o estado de erro.
- [x] Adicionado estado de erro acessível com `role="alert"` e acção explícita "Tentar novamente" nas duas páginas.
- [ ] Validar typecheck, ESLint, Vitest e build no CI após os commits `c43ec9c` e `1148dd6`.
- [ ] Rever paginação: os endpoints devolvem respostas paginadas, enquanto as páginas actuais ainda fazem paginação local; confirmar que não se ocultam registos para conjuntos superiores ao limite da API.


## P0 — Integridade financeira das entregas de saldo

- [x] Identificado o risco de dupla confirmação: estado da entrega era actualizado fora da transacção que movimentava os saldos.
- [x] Extraída a operação para `src/lib/entrega-saldo.ts`; o claim condicional `updateMany({ where: { id, estado: estadoOrigem } })`, o débito/crédito das carteiras, os dois lançamentos e a leitura final decorrem na mesma transacção.
- [x] O débito do vendedor usa guarda atómica `saldo >= valor`; se não existir saldo suficiente, a excepção provoca rollback do estado e de todos os movimentos.
- [x] Confirmação, rejeição e conclusão usam transições condicionais; pedidos repetidos recebem HTTP 409.
- [x] Adicionado retry limitado para conflitos/deadlocks Prisma e SQLite (`P2034`, `SQLITE_BUSY`, database locked).
- [x] Criado `src/__tests__/integration/real-db/entregas-saldo.test.ts` com testes para concorrência, rollback por saldo insuficiente e rejeição repetida.
- [ ] Validar typecheck, lint, Vitest e build no CI do commit final; não marcar a correcção como validada até o teste real-DB passar.


## Continuação — integridade das entregas e CI (18/11/2026)

- [x] Consultado o CI real do commit `66c5ade`: TypeScript, Vitest, build e Playwright passaram; ESLint falhou com 136 erros e 1312 avisos.
- [x] Confirmada a causa do ESLint: regras React Hooks/Compiler (actualizações de estado síncronas em efeitos, referências antes da declaração, chamadas impuras durante render e memoização não preservada), distribuídas por páginas e componentes existentes. Não desactivar regras globalmente.
- [ ] Corrigir os erros ESLint por módulos, preservando o comportamento dos fluxos.
- [ ] Remediar as 4 vulnerabilidades altas de produção identificadas no CI; o Zod requer migração major para v4 e validação de compatibilidade.
- [x] Adicionar registo AuditLog transacional nas transições confirmar/rejeitar/concluir de entregas de saldo, com actor, aldeia, ação, estado e valor; garantir rollback da auditoria se a operação financeira falhar.
- [x] Restringir PATCH a `aldeia_admin` e `super_admin`, validar observações e reduzir a leitura prévia da entrega aos campos necessários.
- [ ] Validar no CI os novos testes de auditoria e as transições de entrega após o commit desta alteração; a revisão estática detetou e corrigiu desalinhamentos nos resultados de Promise.all antes da validação final.

- [x] Corrigir a criação de entregas: pedidos solicitados/confirmados/concluídos passam a reservar saldo; cálculo e criação são transacionais e serializados por vendedor.
- [ ] Validar concorrência da criação de entregas no CI (testes reais-DB adicionados com vendedores isolados para evitar interferência entre cenários).


## Cofre — concorrência de depósitos (18/11/2026)

- [x] Serializar criação de pedidos de depósito por caixa de vendedor e reservar logicamente os pedidos pendentes ao calcular o saldo disponível.
- [x] Confirmar depósitos com claim condicional do pedido e débito da caixa protegido por `saldo >= valor` na mesma transação do crédito no cofre, movimentos e auditoria.
- [x] Mover auditoria de criação/confirmação/rejeição para dentro da transação financeira.
- [x] Tratar notificações pós-transação como melhor esforço para não devolver erro ambíguo depois de uma operação financeira já confirmada.
- [ ] Validar testes de concorrência no CI e rever possíveis diferenças entre SQLite e PostgreSQL.

- [ ] **Cofre — validar regressão dos testes de concorrência:** o primeiro CI do commit `de56f40` revelou que os novos testes partilhavam o saldo do cofre com testes legados; isolados no fim da suite para não contaminar os valores de referência. Aguardar novo CI.

- [x] **Rota de confirmação do cofre:** os painéis de administrador passam a usar `PUT /api/cofre/confirmar-deposito/[id]`, mantendo a rota legada `pedido-deposito/[id]` fora do fluxo activo, conforme as regras do repositório.
- [ ] Validar a nova rota dedicada no CI após o commit.


## Continuação — levantamentos, ESLint e segurança (18/11/2026)

- [x] Criado `src/lib/cofre-withdrawal.ts` para serializar reservas por cofre, descontar levantamentos pendentes, validar montantes em cêntimos e criar `VaultTransaction` + `AuditLog` na mesma transação.
- [x] Integrado o helper no POST de `/api/cofre/levantamento`; a notificação aos administradores é best-effort depois do commit.
- [x] Integrado o helper no PUT de `/api/cofre/levantamento/[id]`; claim condicional, débito protegido, transição de estado e auditoria são atómicos. Notificações são posteriores ao commit.
- [x] Criado `src/__tests__/integration/real-db/cofre-withdrawal.test.ts` com cenários de reserva concorrente, confirmação concorrente, libertação após rejeição e rollback integral.
- [ ] Validar o conjunto de levantamentos no CI (TypeScript, Vitest, build e E2E); não declarar concluído antes do run correspondente.
- [x] Primeiro grupo ESLint: removida aleatoriedade durante render nos bilhetes Poio/Rifa; os identificadores e barras de código passaram a ser estáveis/determinísticos.
- [x] Segundo grupo ESLint: callbacks `startCamera`, `stopCamera` e `fetchAldeias` estabilizados com `useCallback` e declarados antes dos effects.
- [ ] Validar no CI a redução dos erros React Compiler/hooks; o baseline do run `44382179150` foi 136 erros e 1312 avisos.
- [ ] Zod 4: inventariar APIs incompatíveis (`.errors`, `z.record`, `z.enum`, transforms/refinements, coerções e inferências), mapear dependências transitivas e preparar migração em branch/commit isolado antes de atualizar lockfile.
- [ ] Segurança: obter novo `npm audit --omit=dev`, corrigir primeiro advisories transitivos não-major (glob/minimatch/picomatch) e migrar Zod 3→4 com testes de contrato, typecheck, Vitest e build.
- [ ] Auditoria financeira: rever pagamentos Stripe/MB WAY e idempotência de webhooks, débitos/créditos de carteira, cashbox, Vault e reconciliação entre saldos e movimentos.


## Auditoria de pagamentos, carteiras e reconciliação (18/11/2026)

- [ ] P0 — Stripe: garantir que o fluxo de compra define o tipo de evento no servidor; os hooks activos enviam jogoId sem metadata.tipo, enquanto o webhook só processa participação quando tipo=participacao. Validar preço oficial, moeda, ownership e quantidade.
- [ ] P0 — MB WAY: criar intenção/participação antes de iniciar pagamento e associar transactionId; os hooks actuais criam participação depois do pedido e não enviam participacaoId.
- [ ] P0 — Polling: tornar GET Stripe/MB WAY read-only; hoje alteram estado da participação sem executar todo o processamento financeiro (incluindo cashback).
- [ ] P1 — Webhooks: permitir retry controlado de eventos failed com claim condicional; tornar processamento idempotente por session.id/transactionId.
- [ ] P1 — MB WAY: ausência de carregamento pendente deve falhar explicitamente, não marcar webhook como concluído.
- [ ] P1 — Carteira: corrigir entrega de saldo do vendedor com débito condicional dentro da transacção; validar aldeia a partir da sessão.
- [ ] P1 — Ajustes: notificações pós-commit best-effort; mover leitura/cálculo de saldo para a transacção e criar auditoria estruturada.
- [ ] P1 — Carregamentos: validar vendedorId e aldeiaId no servidor e assegurar isolamento multi-tenant.
- [ ] P1 — Reconciliação: construir relatório read-only que compare User.saldo/Transacao, VendedorCashbox.saldo/VendedorCashboxTransaction e Vault.saldo/VaultTransaction, com referência aos pagamentos externos.
- [ ] Criado docs/AUDITORIA-PAGAMENTOS-CARTEIRAS-RECONCILIACAO.md com evidências, impactos, sequência de implementação e critérios de aceitação. Os riscos estão documentados, não corrigidos nem validados ainda.


## Pagamentos — consulta read-only e classificação Stripe (18/11/2026)

- [x] GET `/api/pagamentos/stripe` deixou de alterar participações; valida que a Checkout Session pertence ao utilizador autenticado.
- [x] GET `/api/pagamentos/mbway` deixou de alterar `estadoPagamento`; consulta apenas referências pertencentes ao utilizador autenticado.
- [x] POST Stripe deriva `metadata.tipo` no servidor: `jogoId` implica `participacao`; carregamento só é aceite com `tipo=carregamento_saldo` e sem `jogoId`.
- [x] Stripe envia apenas metadados operacionais permitidos (`userId`, `tipo`, `jogoId`, `eventoId`, `numeros`); removeu-se a associação insegura por `participacaoId` arbitrário do body.
- [x] Corrigida a página de sucesso: a API já devolve o montante em euros, pelo que a UI deixou de dividir novamente por 100.
- [x] Criados testes unitários para classificação Stripe, filtragem de metadados, ownership da sessão e consultas read-only Stripe/MB WAY.
- [ ] Validar o novo conjunto no CI (typecheck, Vitest, build, Playwright e lint); alterações ainda não marcadas como validadas.
- [ ] Próxima tarefa: associação persistente MB WAY participação↔transactionId; rever a ordem do fluxo e garantir cancelamento/libertação de stock em caso de falha do fornecedor.
- [ ] Stripe: validar preço oficial do jogo, quantidade, moeda e payment_status no webhook; reforçar idempotência por Checkout Session.


## Webhooks Stripe/MB WAY — retry e classificação (18/11/2026)

- [x] `claimWebhookEvent` permite recuperar eventos `failed` através de `updateMany` condicional; eventos `processing` e `completed` continuam bloqueados como duplicados.
- [x] Adicionados testes unitários e real-DB para retry após falha e bloqueio de claims concorrentes.
- [x] MB WAY classifica carregamento/participação por registos internos, não pelo tipo indicado no payload externo; referência inexistente ou ambígua não é marcada como concluída.
- [x] Stripe webhook exige sessão paga, moeda EUR e montante positivo; participações guardam `referenciaPagamento=session.id` e são deduplicadas por sessão dentro da transacção.
- [ ] Validar os novos testes e rotas em CI; o estado actual dos checks acessíveis mostra apenas falhas Vercel por quota, sem evidência de execução Vitest/TypeScript.
- [ ] MB WAY: ainda falta criar e associar a intenção de pagamento à participação antes do callback; o fluxo dos hooks precisa de ser refactorizado sem deixar stock reservado quando o fornecedor falha.
- [ ] Stripe: validar no servidor preço oficial, quantidade, stock, aldeia e ownership antes de criar Checkout Session; validar reembolsos/estornos.


## Webhooks — última revisão (18/11/2026)

- [x] Stripe: exigir `payment_status=paid`, `currency=eur` e `amount_total` inteiro positivo antes de qualquer crédito/participação.
- [x] Stripe: persistir `session.id` em `Participacao.referenciaPagamento` e verificar a referência dentro da transacção antes de criar novos bilhetes/cashback.
- [x] MB WAY: classificar a transacção a partir da BD; referências ausentes/ambíguas geram falha recuperável em vez de sucesso silencioso.
- [x] Página de sucesso Stripe deixou de afirmar que o saldo foi creditado antes de confirmar o processamento interno.
- [x] Actualizado `AGENTS.md`: retry `failed` e rota activa de confirmação de depósitos.
- [ ] TypeScript, Vitest, real-DB, Playwright e lint continuam sem validação observada para estes commits; não marcar como concluído.


## MB WAY — associação estrita por referência (18/11/2026)

- [x] Commit `3d71a310b2a18cc83be836f1df73a28b07911555`: `processParticipacao` deixou de procurar `transactionId` dentro de `dadosParticipacao` com `contains`; a associação usa exclusivamente `Participacao.referenciaPagamento`.
- A pesquisa em JSON livre podia produzir colisões ou associar uma referência externa a dados arbitrários. A ausência da referência dedicada passa a resultar em erro explícito, mantendo o evento `failed` e elegível para retry.
- [ ] Adicionar teste de integração do webhook MB WAY com referência ausente, referência válida e referência não correspondente.
- [ ] Resolver o P0 estrutural: criar intenção/participação antes do pedido ao fornecedor, validar ownership/montante/jogo e gerir cancelamento sem stock reservado.
- Validação local não executada neste ambiente; não declarar TypeScript/Vitest/Playwright aprovados para este commit.


## MB WAY — carregamentos por referência dedicada (18/11/2026)

- [x] Commit `84f67d2e2ab1d972a5a9da517530b06c7d4ad665`: `processCarregamento` deixou de procurar `transactionId` em JSON livre nas últimas 50 transacções; exige exclusivamente `Transacao.referencia`.
- A validação do montante (`verifyWebhookAmount`) já usa a mesma referência dedicada. As duas fases de validação e processamento ficam alinhadas e deixam de aceitar vias alternativas de associação.
- [ ] Criar testes de rota para carregamento com referência válida, inexistente e duplicada; executar Vitest/TypeScript/Playwright quando o ambiente de CI estiver disponível.
- [ ] Resolver a criação tardia da participação e do registo de carregamento antes da chamada ao fornecedor, incluindo o tratamento de callback antecipado e falha do fornecedor.
- Validação deste commit não executada localmente; não declarar testes aprovados.


## MB WAY — rejeição de referências ambíguas no endpoint de estado (18/11/2026)

- [x] Commit de código `a373fdcfdfe920a7ffdb1f50afc9b8bb6f19c959`: `GET /api/pagamentos/mbway` passa a exigir exactamente um registo interno (participação ou carregamento) e ownership correspondente ao utilizador autenticado.
- Antes, se a mesma referência existisse nos dois modelos e um deles pertencesse ao utilizador, o GET podia consultar e devolver o estado externo apesar da ambiguidade que o webhook rejeita.
- [x] Commit de testes `28288d4db1b262e8c6a1680258a226b6f19e76da`: adicionados casos para referência partilhada entre participação/carregamento e referência dividida entre dois proprietários; ambos exigem HTTP 404 e não chamam o fornecedor.
- [ ] Executar Vitest, TypeScript e CI; a alteração está implementada, mas ainda não validada por execução.
- [ ] O P0 estrutural permanece: hooks MB WAY não criam consistentemente uma participação/intenção antes do pedido ao fornecedor, e o callback antecipado continua possível.


## MB WAY — bloquear cobranças sem associação interna (18/11/2026)

- [x] Commit `8006d4af1316c41742ad46cffc830c5a06b16209`: o POST MB WAY rejeita pagamentos de jogo sem `participacaoId` e rejeita combinações de tipo/ID incompatíveis antes de contactar o fornecedor.
- [x] Commit `336dbb1ada163e12bd9ad6572d6a1af6c84af578`: adicionados testes unitários para cobrança de jogo sem participação e carregamento de saldo com participação simultânea; ambos devem falhar sem chamar o fornecedor.
- A finalidade é impedir que a aplicação inicie uma cobrança externa que não possa ser ligada a um registo financeiro interno. Os fluxos de jogo que ainda não enviam `participacaoId` passam a falhar de forma explícita, em vez de aceitar dinheiro sem capacidade de concluir a participação.
- [ ] Migrar os callsites dos jogos para criar/associar uma participação antes do pedido MB WAY, incluindo cancelamento/libertação segura de stock se o fornecedor recusar.
- [ ] Corrigir a janela de callback antecipado e a criação tardia do registo de carregamento de saldo.
- [ ] Executar Vitest, TypeScript, real-DB e E2E. Não há validação observada para estes commits; estado: **corrigido, por validar**.


## Cofre — continuação de segurança (30/11/2026)

- [x] Aplicar contexto de aldeia nas rotas de histórico, resumo, reconciliação, pedidos de depósito e levantamentos.
- [x] Verificar aldeia do pedido e do vendedor no serviço de confirmação de depósitos; bloquear processamento cross-tenant.
- [x] Impedir auto-aprovação de levantamento no serviço financeiro, sem depender apenas de uma verificação na rota.
- [x] Acrescentar testes real-DB para libertação de reserva após rejeição e bloqueio de auto-aprovação, com aldeias isoladas por cenário.
- [ ] Aguardar CI/TypeScript/Vitest/build e Security Audit do HEAD `558265e`.
- [ ] Adicionar teste real-DB de isolamento da reconciliação entre duas aldeias.
- [ ] Adicionar teste de concorrência real para duas confirmações de levantamentos e verificar exactamente um débito por pedido.
- [ ] Rever se o endpoint de reconciliação calcula saldos a partir de movimentos completos e não de janelas limitadas de histórico.


## Reconciliação do cofre — tarefas abertas (30/11/2026)

- [x] Corrigir saldo esperado da caixa para subtrair pagamentos de prémios em dinheiro e movimentos `LEVANTAMENTO_COFRE`.
- [x] Somar apenas movimentos `deposito` confirmados no indicador de depósitos do cofre.
- [x] Adicionar testes unitários dos cálculos contabilísticos.
- [ ] Executar e validar `cofre-reconciliation.test.ts` e workflows CI/Security Audit.
- [ ] Implementar teste de integração da rota de reconciliação com duas aldeias e validar isolamento real por tenant.
- [ ] Decidir a política de auto-aprovação: `AGENTS.md` permite quando existe apenas um administrador, mas o código actual proíbe sempre. Alinhar documentação e regra de negócio antes de alterar.
- [ ] Testar concorrência de duas confirmações do mesmo levantamento e confirmar que só ocorre um débito.


## Levantamentos e reconciliação — actualização (30/11/2026)

- [x] Alinhar a regra de auto-aprovação com `AGENTS.md`: permitida apenas quando há um único administrador activo na aldeia; bloqueada quando há mais de um.
- [x] Acrescentar teste real-DB da proibição de auto-aprovação em aldeias com vários administradores.
- [x] Investigar alegada truncagem do histórico da reconciliação: a query actual não usa `take` nem paginação; apenas a lista apresentada ao utilizador é limitada a 20 movimentos. Não tratar como defeito confirmado.
- [ ] Confirmar que os testes de concorrência/rollback passam na CI após `94c250b`.
- [ ] Testar isolamento da rota de reconciliação entre duas aldeias.
- [ ] Revalidar débito único, transição única e registo único de auditoria em aprovações concorrentes.


## A01-MFA-ATOMIC-01 — implementação transaccional (30/11/2026)

- [x] Criado `src/lib/mfa-challenge.ts`: consumo do factor, activação inicial e consumo do desafio executados na mesma transacção Prisma.
- [x] Ordem de escrita definida: `TwoFactorAuth` antes de `RateLimit`. Se o desafio já tiver sido consumido, a excepção provoca rollback do factor.
- [x] TOTP inválido não altera `lastUsedToken` nem consome o desafio.
- [x] Setup inicial grava `enabled=true` e hashes SHA-256 dos 10 backup codes na mesma transacção; os códigos em claro só são devolvidos após commit.
- [x] Rota `POST /api/auth/mfa/challenge/verify` só emite access/refresh tokens depois do commit da operação atómica.
- [x] Adicionado teste de integração PostgreSQL 16 para factor inválido, concorrência TOTP vs backup code, setup e rollback.
- [ ] Execução PostgreSQL 16, TypeScript, Vitest geral, ESLint e build: aguardar CI do commit desta fase.
- [ ] OAuth Google/Apple E2E e revogação de sessões continuam pendentes; não fazem parte desta alteração.
- [ ] Deploy Vercel continua condicionado pela quota de deployments e não é considerado validado.

 
## POS-03 — caracterização financeira PostgreSQL 16 (01/12/2026)

- [x] Criar suite de integração PostgreSQL 16 para caracterizar o circuito actual de participações, sem alterações de produção ou schema.
- [x] Cobrir vendas concorrentes com números distintos e repetidos, atomicidade de stock/participações/caixa e corrida de débitos de carteira/cashback.
- [x] Cobrir isolamento entre aldeias e distinção entre MB WAY pendente e dinheiro recebido.
- [x] Adicionar cenário de resposta perdida após commit que demonstra a ausência actual de idempotência na rota existente.
- [x] Integrar a suite no job PostgreSQL 16 da CI.
- [ ] Aguardar execução CI PostgreSQL 16; não declarar os testes aprovados antes da evidência.
- [ ] A idempotência de `PosOperation` e a recuperação de pagamentos externos continuam sem teste executável até existirem contrato/API e persistência autorizados nas fases seguintes.


## Segurança — triagem confirmada do Security Audit (01/12/2026)

- [x] Branch isolada criada: `security/dependency-remediation`, a partir do HEAD actual da `main` `5f75aae0453d5e323e592f113a73e1dcdda5d816`. Nenhuma alteração foi feita na `main`.
- [x] PR #24 foi entretanto integrado: merge commit `5f75aae0453d5e323e592f113a73e1dcdda5d816`. A segunda ronda POS-03 está, portanto, integrada na `main`; isto não corrige o HTTP 500 do Poio nem a ausência de idempotência.
- [x] Verificado o estado real da branch `main`: GitHub devolve `protected=false` e `protection.enabled=false`. A branch NÃO está protegida por branch protection rules neste momento; não assumir o contrário.
- [x] Log do job `audit` (run `46678291171`, job `142752346579`) confirma 10 ocorrências reportadas: 5 moderadas, 4 altas e 1 crítica. As causas distintas visíveis no relatório são: `cross-spawn` 7.0.0–7.0.6 (crítica, GHSA-ghv9-86vm-4v8m), `glob` 9.0.0–14.0.5 e `minimatch` 7.0.0–11.0.0 (moderadas, cadeia Sentry), e Zod <4.6.6 (alta, GHSA-mrhx-c7xc-m3w5).
- [x] Lockfile actual fixa `cross-spawn@7.0.6`, `zod@3.25.76`, `@sentry/nextjs@10.78.0`, `glob@13.0.7` e `glob/node_modules/minimatch@10.2.6`. O manifesto declara Zod `^3.24.0`, Sentry `^10.49.0` e `@vercel/blob` `^2.8.2`.
- [x] A proposta automática do audit para Zod instala `4.6.7` e é explicitamente breaking (`npm audit fix --force`); proibido aplicar em bloco. A cadeia `@vercel/blob → @vercel/oidc → @vercel/cli-config → zod` também introduz Zod vulnerável transitivo.
- [ ] Resolver primeiro `cross-spawn` via actualização transitiva controlada e lockfile regenerado por npm; validar instalação, build, testes e audit. Não editar manualmente integridade/versões do lockfile.
- [ ] Investigar actualização compatível de `@vercel/blob` / `@vercel/oidc` / `@vercel/cli-config` para reduzir a cópia transitiva vulnerável; confirmar se a dependência directa Zod 3 continua a manter o finding.
- [ ] Planear migração Zod 3→4 por inventário dos schemas e compatibilidade de `@hookform/resolvers`; sem migração antes de testes de regressão e validação de API.
- [ ] A cadeia Sentry tem findings moderados: verificar releases corrigidas e actualizar de forma compatível, sem assumir que a versão instalada `10.78.0` está limpa (o advisory abrange até `11.10.0`).
- [ ] Não foram alterados código, dependências, lockfile, schema, migrations ou dados. A ferramenta GitHub disponível permite editar ficheiros, mas não executar npm/terminal local; a resolução de dependências só pode ser considerada concluída após lockfile gerado por npm e CI observada.

## POS-03 — estado após integração PR #24 (01/12/2026)

- [x] PR #24 integrado na `main` às 15:25 UTC; merge commit `5f75aae0453d5e323e592f113a73e1dcdda5d816`.
- [x] CI observada no run `46678291277`: job principal SUCCESS, PostgreSQL/MFA SUCCESS, ESLint FAILURE. O job PostgreSQL reportou suite financeira POS 9/9 na execução anterior indicada na auditoria.
- [ ] O teste Poio continua a caracterizar HTTP 500 para a colisão concorrente; corrigir mapeamento de erro numa alteração de produção isolada, com teste que exija resposta 409 (ou 400 se o contrato funcional documentado assim o definir), rollback intacto e um único movimento financeiro.
- [ ] Idempotência, contexto activo multi-aldeia e recuperação de pagamentos externos continuam pendentes; POS-04 mantém-se bloqueada.


## CI pós-merge PR #24 — HEAD da main (01/12/2026)

- [x] HEAD confirmado: `5f75aae0453d5e323e592f113a73e1dcdda5d816` (merge PR #24).
- [x] Run CI `46678809350`: job `ci` SUCCESS; job `postgres-mfa` SUCCESS; job `lint` FAILURE. A falha continua no passo ESLint; artefacto `eslint-report-46678809350` criado (ID `15505081622`). A contagem actual ainda não foi descarregada/analisada, pelo que não assumir que permanece exactamente em 128.
- [x] Run Security Audit `46678809338`: FAILURE; o gate executa `npm audit --omit=dev --audit-level=high`. O relatório pós-merge continua a ser bloqueio.
- [x] Run Deploy `46678809257`: build Vercel concluído, mas deploy de produção recusado pelo limite `api-deployments-free-per-day` (>100 deployments/24h); não houve publicação deste HEAD.
- [x] A CI principal e o job PostgreSQL passaram no merge commit, mas o conjunto de gates não está verde devido a ESLint e Security Audit. Não declarar o merge como validação integral nem a publicação como concluída.
- [ ] Descarregar/analisar o artefacto ESLint do run pós-merge para obter baseline exacta no HEAD actual.
- [ ] Resolver a quota Vercel fora do código; não repetir deploy até a janela/limite permitir ou o plano ser ajustado.


### ESLint — artefacto pós-merge analisado (01/12/2026)

- [x] Descarregado e analisado `eslint-report-46678809350.zip` (artefacto `15505081622`) do HEAD `5f75aae0453d5e323e592f113a73e1dcdda5d816`.
- [x] Resultado exacto: 622 ficheiros; 85 com erros; 128 erros; 1 337 avisos; 0 erros fatais; 0 problemas corrigíveis automaticamente.
- [x] Regras de erro: `react-hooks/set-state-in-effect` 100; `react-hooks/immutability` 17; `react-hooks/preserve-manual-memoization` 4; `react-hooks/purity` 4; `react-hooks/static-components` 1; `react-hooks/use-memo` 1; `@typescript-eslint/no-empty-object-type` 1.
- [x] Avisos dominantes mantêm-se: `no-explicit-any` 670; `no-unused-vars` 412; `no-console` 222; `react-hooks/exhaustive-deps` 24; `@next/next/no-img-element` 9.
- [x] A contagem pós-merge é exactamente igual à auditoria anterior: não houve redução nem regressão numérica detectável neste gate.
- [ ] Iniciar correcções de lint em branch/tarefa própria, por regra e módulo, começando pelos ficheiros POS; sem alterações globais de configuração ou supressões.


## Triagem detalhada ESLint — módulos POS/carteira/cofre (artefacto pós-merge 46678809350)

### Erros por ficheiro — evidência do JSON ESLint

| Ficheiro | Linha(s) | Regra | Erros |
|---|---:|---|---:|
| `src/features/vendedor/pos-view.tsx` | 70, 72, 107, 109 | `react-hooks/purity` | 4 |
| `src/features/vendedor/use-offline-sales.ts` | 22, 78 | `react-hooks/set-state-in-effect` | 2 |
| `src/features/vendedor/vendedor-cashbox.tsx` | 88, 89, 93 | `react-hooks/set-state-in-effect` | 3 |
| `src/features/vendedor/pedidos-inline.tsx` | 62 | `react-hooks/set-state-in-effect` | 1 |
| `src/features/vendedor/vendedor-dashboard.tsx` | 81 | `react-hooks/immutability` | 1 |
| `src/hooks/use-game-participation.ts` | 52, 74, 112, 198 | hooks (3 regras) | 4 |
| `src/components/providers/wallet-provider.tsx` | 42 | `react-hooks/set-state-in-effect` | 1 |
| `src/components/wallet/wallet-balance.tsx` | 47, 515 | `react-hooks/immutability` | 2 |
| `src/components/wallet/wallet-card.tsx` | 26, 53 | `no-empty-object-type`, `set-state-in-effect` | 2 |
| `src/features/admin/admin-cofre.tsx` | 76 | `react-hooks/set-state-in-effect` | 1 |
| `src/features/admin/reconciliacao-cofre.tsx` | 41 | `react-hooks/set-state-in-effect` | 1 |
| `src/app/vendedordashboard/page.tsx` | 20 | `react-hooks/set-state-in-effect` | 1 |
| `src/app/vendedordashboard/pedidos/page.tsx` | 40, 45 | `set-state-in-effect`, `immutability` | 2 |

- [x] A extração do artefacto confirma **25 erros** nestes módulos POS/vendedor/carteira/cofre listados acima; não confundir este subconjunto com os 128 erros globais.
- [x] Em `pos-view.tsx`, as quatro ocorrências são `Date.now()` usadas para criar ID e timestamp nas duas vias de armazenamento offline (sem conectividade e catch após falha de venda).
- [!] Finding funcional associado: o `catch` de `onSell(saleData)` guarda automaticamente uma nova venda offline para qualquer excepção. Se o servidor tiver confirmado/commitado a venda mas a resposta se perder, a venda pode ser enfileirada para nova submissão. Sem chave idempotente estável partilhada entre tentativa online e sincronização offline, há risco de duplicação; requer teste de falha após commit antes de alterar este fluxo.
- [ ] Prioridade 0: auditar e testar o caminho online → timeout/erro de resposta → fila offline → sincronização, com identidade idempotente persistente por intenção de venda e confirmação inequívoca do resultado remoto.
- [ ] Prioridade 1: corrigir os 25 erros identificados por ficheiro, mantendo semântica de loading, paginação, sincronização offline e estado externo do modal; não remover efeitos necessários nem aplicar supressões globais.
- [ ] Não foram alterados ficheiros de aplicação; esta é triagem estática baseada no artefacto e leitura da implementação actual.

## Poio — contrato de erro a corrigir

- [x] Confirmada a implementação actual: `src/app/api/participacoes/_lib/poio.ts` lança `A coordenada A5 já foi vendida`; `src/app/api/participacoes/route.ts` classifica conflitos apenas com `error.message.includes('já foi vendido')`. A divergência singular/feminino explica o 500 observado.
- [ ] Preferir erro tipado/código de domínio (por exemplo `POIO_COORDINATE_ALREADY_SOLD`) ou classificação explícita de conflito, em vez de depender de substring linguística. Manter rollback e mapear para HTTP 409 Conflict para colisão concorrente; manter HTTP 400 para coordenada inválida/duplicada no payload conforme contrato actual.
- [ ] Acrescentar teste da rota que exige 409 para a segunda venda concorrente e prova que participação, stock, totais e movimentos de caixa só reflectem uma venda. Não basta teste unitário do handler.


## Auditoria do ciclo POS online/offline — evidência adicional (01/12/2026)

### Âmbito e estado de utilização

- [x] Lidos `src/features/vendedor/pos-view.tsx` e `src/features/vendedor/use-offline-sales.ts` na `main` em `5f75aae0453d5e323e592f113a73e1dcdda5d816`.
- [x] Pesquisa de referências `POSView` encontrou a definição e a exportação em `src/components/modals/index.ts`, mas nenhuma montagem/instanciação no código pesquisável. Assim, o risco está confirmado no componente legado disponível no repositório, mas a sua utilização em produção não está demonstrada; antes de o tratar como incidente activo, confirmar se existe consumidor dinâmico ou código fora do índice.

### Defeitos confirmados no componente offline

1. `pos-view.tsx`: quando `onSell(saleData)` lança, o `catch` cria um registo offline novo com `offline_${Date.now()}`, sem preservar qualquer identificador da tentativa online. Uma resposta perdida depois do commit pode originar nova operação.
2. `use-offline-sales.ts`: o sincronizador envia apenas `jogoId`, `quantidade`, `metodoPagamento` e `dadosCliente`; descarta `id`, `timestamp`, `numeros` e qualquer identidade da operação. Para rifas/Euromilhões, isto também perde a selecção numérica original.
3. O sincronizador ignora o valor devolvido por `onSell`. Mesmo que este devolva `{success:false}`, a venda não é classificada como falhada.
4. Após o ciclo, o sincronizador executa sempre `setPendingSales([])` e remove a chave de `localStorage`, incluindo quando uma ou mais tentativas lançam excepção. Isto pode eliminar vendas ainda não confirmadas.
5. A escrita em `localStorage` ocorre dentro do updater de `setPendingSales`; deve ser revista para evitar efeitos laterais dentro de actualizadores React e condições de corrida entre múltiplas sincronizações.
6. Não há lock/mutex para impedir duas chamadas simultâneas a `syncOfflineSales` (botão manual + evento online ou re-render/efeito), nem estado por operação para distinguir pendente, em processamento, confirmada e falhada.

### Evidência do backend e teste PostgreSQL existente

- [x] `src/app/api/participacoes/route.ts` não lê nem valida o cabeçalho `Idempotency-Key`; o endpoint aceita repetição da mesma operação como uma nova participação.
- [x] `src/__tests__/integration/postgres/pos-characterization.test.ts` já contém um teste explícito: envia duas vezes o mesmo payload de raspadinha com a mesma chave `same-pos-operation-key`, espera duas respostas HTTP 201 e confirma duas participações, stock reduzido em duas unidades, caixa +10€ e dois movimentos. A ausência de idempotência no backend é, portanto, caracterizada por teste existente; não é apenas uma hipótese.
- [x] O mesmo ficheiro de caracterização testa isolamento entre aldeias e concorrência, mas a presença do teste não prova que a suite tenha passado no último workflow: requer execução CI com PostgreSQL 16.
- [!] A API actual aceita o cabeçalho nos testes, mas ignora-o na implementação. Não existe tabela/modelo `PosOperation` no schema consultado, nem restrição única equivalente para a chave POS.

### Requisitos para implementação segura — não executar sem desenho completo

- [ ] Definir chave de idempotência criada uma única vez por intenção de venda e persistida antes da primeira tentativa; a mesma chave deve acompanhar online, fallback offline, reload e cada retry.
- [ ] Definir escopo único da chave (pelo menos tenant/aldeia + vendedor + chave) e hash canónico do payload. Reutilização da chave com payload diferente deve devolver conflito, nunca reaproveitar resultado.
- [ ] Persistir operação e resultado no servidor com constraint única e reserva concorrente atómica. A criação da operação, participações, stock, carteira/caixa, totais e movimentos financeiros tem de ficar na mesma transacção PostgreSQL, ou usar estados/reservas explicitamente recuperáveis sem duplicar efeitos.
- [ ] Repetição da mesma chave e payload deve devolver o resultado original sem reexecutar qualquer efeito financeiro; operação em processamento deve ter comportamento de retry/consulta definido.
- [ ] Cliente offline só remove uma operação da fila depois de confirmação explícita do servidor de estado terminal aceite; erros de rede, 5xx, resposta inválida e `success:false` mantêm a operação para retry ou revisão.
- [ ] Preservar todos os campos do payload, incluindo números/coordenadas, dados do cliente, método, quantidade e versão/identidade do jogo.
- [ ] Implementar lock de sincronização e recuperação após crash/reload; não marcar operação como concluída apenas porque a chamada HTTP resolveu sem erro.
- [ ] Adicionar testes para: commit + resposta perdida + retry; duas requisições concorrentes com a mesma chave; mesma chave com payload diferente; reinício/reload com fila persistida; erro 500 durante sincronização; resposta `success:false`; falha intermédia numa fila com várias operações; preservação de números; dupla invocação do sincronizador.
- [ ] A prova financeira deve verificar contagens e somas de participações, stock, saldo, cashbox, movimentos e totais de jogo/evento, não apenas o status HTTP.

### Decisão de auditoria

- [x] O backend sem idempotência está comprovado pelo teste de caracterização e pela ausência de leitura do header na rota.
- [x] O hook offline contém defeitos independentes de perda de dados e remoção prematura da fila.
- [!] A utilização actual de `POSView` não está comprovada: só foram encontrados a definição e o barrel export. Não afirmar que o percurso é actualmente executado pelos vendedores até localizar o consumidor real.
- [ ] Não foi alterado código de aplicação, schema Prisma, migrations ou dados. Esta actualização é documental e baseada em leitura estática/teste existente; não foram executados Vitest, PostgreSQL, Playwright ou build nesta intervenção.


## POS-03 — rastreio do fluxo de venda efectivamente usado pelo vendedor (01/12/2026)

### Entrada funcional e consumidores activos

- [x] Confirmado que `src/app/vendedordashboard/page.tsx` monta `VendedorDashboard` através de import dinâmico.
- [x] Confirmado que a acção rápida **Jogos** no dashboard chama `router.push("/jogos")`; não existe um ecrã POS dedicado montado no dashboard actual.
- [x] Confirmado que `src/app/jogos/page.tsx` lista os jogos e encaminha por tipo para `/jogos/raspadinha-premium`, `/jogos/poio-da-vaca`, `/jogos/rifa` ou `/jogos/euromilhoes`, preservando o `jogoId` no URL.
- [x] Logo, a utilização de `POSView` continua não demonstrada; porém, o fluxo de venda utilizado pelo vendedor é identificável: dashboard vendedor → Jogos → página específica do jogo → modal de pagamento → hook de jogo → API.

### Fluxos por tipo de jogo

| Tipo | Hook activo | Operação de escrita observada |
|---|---|---|
| Rifa | `src/app/jogos/rifa/use-rifa-game.ts` | `POST /api/participacoes`, com `dadosParticipacao.numeros` e quantidade seleccionada |
| Euromilhões | `src/app/jogos/euromilhoes/use-euromilhoes-game.ts` | `POST /api/participacoes`, com números seleccionados e `grelhaId` |
| Poio da Vaca | `src/app/jogos/poio-da-vaca/use-poio-game.ts` | `POST /api/participacoes`, com coordenadas convertidas a partir dos quadrados seleccionados |
| Raspadinha | `src/app/jogos/raspadinha-premium/use-raspadinha-game.ts` | `POST /api/participacoes`, uma participação por compra |

- [x] A página Poio actualmente consultada usa o endpoint unificado `/api/participacoes`; não confundir com o endpoint legado `/api/apostas`, que ainda existe no repositório mas não é o callsite deste hook.
- [x] Os quatro hooks acima chamam `apiRequest` directamente e não enviam `Idempotency-Key`.
- [x] O hook partilhado `src/hooks/use-game-participation.ts` não foi encontrado como consumidor de produção; as páginas activas usam os hooks específicos e/ou `useGamePage`.

### Offline — distinção entre detecção e fila POS

- [x] `OfflineProvider` está montado no layout raiz, mas só chama `useOfflineDetection()`.
- [x] `useOfflineDetection` detecta conectividade e mostra notificações; a sua fila `retryQueueRef` é apenas em memória, não persistente, e o método `fetchWithRetry` não tem consumidores de produção identificados.
- [x] `useOfflineSales` só é importado por `POSView`; não foi encontrado outro consumidor.
- [x] Consequência: o percurso de venda actualmente alcançável a partir do dashboard não está ligado à fila persistente de `useOfflineSales`. A promessa de POS offline do README não está demonstrada neste percurso activo. Não assumir que as vendas do fluxo actual ficam guardadas quando a ligação cai.

### Risco MB WAY observado no percurso activo

- [x] `useGamePage.processarPagamento` inicia `POST /api/pagamentos/mbway` antes de chamar o callback que cria a participação, sem enviar `participacaoId`.
- [x] O mesmo padrão de iniciar o MB WAY antes da participação existe no fluxo Poio; a criação da participação ocorre depois da resposta do fornecedor.
- [!] O contrato obrigatório registado em `AGENTS.md` exige que uma cobrança de jogo seja associada a um `participacaoId` persistido e validado antes de contactar o fornecedor. Os callsites activos observados não cumprem esse contrato; o endpoint pode recusá-los de forma fail-closed. A integração MB WAY não deve ser contornada: requer intenção/participação persistente antes da cobrança e tratamento de callback antecipado/falha.

### Conclusão e próxima sequência

- [x] Identificado o fluxo de venda actual do vendedor; a auditoria já não depende de encontrar um consumidor de `POSView`.
- [ ] Desenhar um contrato único de operação POS que cubra os quatro hooks específicos, com identidade persistente e payload canónico antes da primeira tentativa.
- [ ] Auditar a transacção completa de `POST /api/participacoes` e o escopo multi-tenant/vendedor antes de adicionar a reserva idempotente.
- [ ] Integrar fila offline persistente apenas depois de definir estados terminais, recuperação e idempotência no servidor; não usar a fila genérica de `useOfflineDetection` para mutações financeiras.
- [ ] Corrigir o fluxo MB WAY em tarefa coordenada: persistir participação/intenção, validar ownership/montante e só depois iniciar a cobrança.
- [ ] Acrescentar testes PostgreSQL 16 e E2E por tipo de jogo, incluindo resposta perdida, retry concorrente, reload offline, números/coordenadas preservados e efeitos financeiros únicos.
- [ ] Nenhum código de produção, schema, migration ou dado financeiro foi alterado nesta ronda; não foram executados testes. A análise é estática e baseada nos ficheiros da main `5f75aae0453d5e323e592f113a73e1dcdda5d816`.


## POS-03 — auditoria transaccional do endpoint activo (01/12/2026)

- [x] Reaberta a implementação completa de `POST /api/participacoes` na main `5f75aae0453d5e323e592f113a73e1dcdda5d816`.
- [x] O endpoint faz validação/autorização antes da transacção: sessão, permissão `EXECUTE_VENDA`, jogo/estado, método aceite, aldeia do vendedor, stock observado, limites por utilizador e validação inicial do handler. A reserva idempotente terá de ser colocada antes de qualquer efeito mutável, sem permitir que validações externas à transacção se tornem a autoridade final para stock/ocupação.
- [x] Dentro de `executeWithRetry(() => prisma.$transaction(...))` são feitos: decremento condicional de stock e incrementos dos totais do jogo; validação concorrente do handler; criação das participações; `postCreate` do jogo; actualização dos totais do evento; débito de carteira e movimentos `Transacao`; cashback; incremento de `VendedorCashbox` e criação de `VendedorCashboxTransaction` para dinheiro. Estes efeitos principais estão agrupados na mesma transacção.
- [!] A transacção contém também acessos ao cliente global `prisma` em vez de `tx` para consultar admins e criar notificações quando o stock chega a zero. Esses efeitos não pertencem à transacção que os envolve; avaliar e corrigir com cuidado (idealmente usar `tx`), evitando notificações de stock esgotado se a venda acabar por reverter.
- [x] O email de bilhete é enviado depois do commit e é best-effort; não deve fazer parte da operação financeira nem ser usado como sinal de confirmação da venda.
- [x] A resposta HTTP 201 é construída depois do commit; uma falha de transporte após o commit continua a permitir repetição e duplicação, porque não existe registo durável da chave/resultado no endpoint.
- [x] A rota ainda não lê `Idempotency-Key`, não calcula hash canónico do payload e não tem modelo/tabela de operação POS. O teste de caracterização existente demonstra a repetição duplicada.
- [!] Há validações feitas antes da transacção com leituras potencialmente obsoletas (por exemplo, stock e limites por utilizador). A transacção revalida stock com update condicional e o handler pode revalidar ocupação; a implementação idempotente deve manter esses guards e garantir que todas as decisões concorrentes relevantes continuam protegidas na BD.

### Implicações para a implementação

1. Introduzir registo durável da operação com unicidade por âmbito de tenant/vendedor/chave e hash estável do payload normalizado. O âmbito tem de acomodar operações anónimas com dadosCliente sem permitir colisões entre vendedores/aldeias.
2. Fazer claim/reserva da chave dentro da mesma transacção PostgreSQL que cria participações e efeitos financeiros; não criar primeiro um registo de chave numa transacção independente sem estratégia de recuperação, pois isso cria estados órfãos em caso de falha.
3. Persistir a resposta terminal necessária para devolver o mesmo resultado nas repetições; uma chave reutilizada com payload diferente deve resultar em 409.
4. Rever a utilização de `executeWithRetry`: retries internos de serialização/transacção podem repetir a função; a reserva única deve estar desenhada para ser segura também nesses retries.
5. Mover leituras/escritas relacionadas com a notificação de stock para `tx` ou para uma outbox transaccional, sem efectuar efeitos externos dentro da transacção.
6. Não considerar uma resposta HTTP 201 isolada como prova suficiente: testar no PostgreSQL 16 as contagens e somas de participações, stock, jogo/evento, carteira, cashback, cashbox e movimentos.

- [ ] Ainda não foi alterado schema, código, migrations ou dados. Não foram executados testes nesta ronda; conclusões baseadas em leitura estática do handler e dos tipos/schema consultados.


## POS-03 — contrato de idempotência desenhado (01/12/2026)

- [x] Criada a especificação `docs/POS-03-IDEMPOTENCY-CONTRACT.md` na branch documental.
- [x] O contrato define chave UUID persistida antes da primeira tentativa, canonicalização server-side, `payloadHash`, `scopeHash`, unicidade global da chave, validação do actor/tenant no replay e HTTP 409 para reutilização incompatível.
- [x] Para dinheiro/saldo, a operação, efeitos financeiros e snapshot de resposta são escritos na mesma transacção PostgreSQL; colisão de chave é resolvida depois do rollback da transacção concorrente, lendo o registo commitado.
- [x] Para MB WAY/Stripe, foi separado o ciclo de vida externo: intenção/participação pendente antes da cobrança, referência de correlação persistida, inbox para callback antecipado, reconciliação de timeout ambíguo e cancelamento/expiração com guards transaccionais. Não manter transacção SQL aberta durante chamadas de rede.
- [x] A fila offline proposta é específica POS, IndexedDB, preserva payload integral dos quatro jogos, usa locking entre separadores e só remove após estado terminal confirmado. Não reutiliza o retry genérico.
- [x] Foram registados códigos HTTP, estados, salvaguardas e 13 grupos de testes de aceitação PostgreSQL 16.
- [!] A especificação é uma proposta técnica documentada, ainda não executada nem aprovada por testes. Não altera schema, migrations, endpoints ou cliente. A política exacta de reserva/expiração de stock por pagamento externo e o suporte real do fornecedor a idempotência/correlation reference precisam de confirmação antes da implementação.
- [ ] Próximo passo: revisão do schema dual SQLite/PostgreSQL e das migrations existentes, incluindo estratégia aditiva e compatibilidade com compras públicas/anónimas, antes de criar `PosOperation`.
