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

- `src/app/api/carregamento/[id]/route.ts`: claim condicional, crédito da carteira, incremento da cashbox e movimento de caixa na mesma transacção; notificação best-effort após commit.
- `src/app/api/pedidos-carregamento/route.ts`: claim condicional por estado pendente; confirmação, movimento `Transacao` e crédito do saldo atómicos.
- CI anterior: job PostgreSQL 16 passou 5/5 testes de carregamentos e 6/6 MFA; job principal passou TypeScript, Vitest, build e Playwright. Lint e Security Audit falharam e continuam pendentes.
- F-02.1: commit `833b41127c8a73185236f84406b8b5954264d0f6` introduz barreira determinística no teste de integração. Cada request executa `findUnique` real em PostgreSQL; o teste suspende ambas as respostas após confirmar que o pedido estava `pendente`, e liberta-as em conjunto para disputar o `updateMany`.
- A instrumentação aplica-se às corridas PUT e confirmação administrativa, é restaurada em `finally` e tem timeout de segurança de 15 segundos. As asserções exigem duas leituras do estado pendente.
- Estado da F-02.1: **implementada, por validar**. O commit da barreira ainda não tem resultado CI observado; não declarar prova determinística aprovada até o job PostgreSQL 16 passar.
- Sem execução local de npm/Vitest/PostgreSQL neste ambiente. Não foi alterado código de produção nesta subfase.
- Próximos gates: validar F-02.1 no CI; depois inventariar os 133 erros ESLint/1337 avisos e resolver as 9 vulnerabilidades reportadas pelo Security Audit sem actualizações breaking não avaliadas; concluir testes locais de aceitação antes da comercialização.

## Cofre global — navegação e fluxo E2E validados (30/11/2026)

- HEAD: `972a6f9ed0eef01a6dedad91e8b63f640eeaa442`; CI run `46453308185`.
- PostgreSQL 16 MFA: sucesso. Job principal `ci`: sucesso. Playwright: **67 passaram, 3 ignorados, zero falhas**.
- O cenário `e2e/cofre-cashbox-flow.spec.ts` passou em 27,6 s: o vendedor deposita o saldo da cashbox e o administrador confirma o depósito. Asserções da rota global e dos três separadores passaram.
- A alteração de fixture usa `page.addInitScript` antes de abrir a rota protegida, evitando a navegação intermédia por `/` que podia activar o redireccionamento automático de `src/app/page.tsx`. A hipótese da corrida fica corroborada pelo sucesso do teste após a alteração, embora não exista trace de falha porque esta execução passou.
- Testes real-DB de cofre/reconciliação passaram, incluindo confirmação e rejeição de depósitos, concorrência/duplo crédito, reservas, isolamento multi-tenant e agregação global Super Admin.
- Deploy Vercel run `46453308060`: sucesso. Esta ronda não alterou código de produção.
- ESLint run `46453308185`: falhou com 133 erros e 1336 avisos. Security Audit run `46453308136`: falhou com 9 vulnerabilidades (5 moderadas, 4 altas), incluindo Zod <4.6.6. Não executar `npm audit fix --force` sem migração e testes.
- Estado: falha de navegação E2E do cofre resolvida e validada; lint e segurança permanecem pendentes. Os testes não constituem prova de auditoria exaustiva de todo o sistema financeiro.

## F-01 — Atomicidade de carregamentos — preparação de testes (30/11/2026)

- HEAD: `f32ef7e`; branch `main`; working tree limpo; sem commit/push nesta fase.
- PostgreSQL 16 indisponível neste ambiente; suite de reprodução preparada e gateada (`describe.skipIf`) para execução no job `postgres-mfa` do CI.
- Criado `src/__tests__/integration/postgres/carregamento-atomicity.test.ts` com 5 cenários contra PostgreSQL 16 real:
  - `PUT /api/carregamento/[id]`: confirmação concorrente (duas submissões simultâneas com a mesma password) — invariante de crédito único;
  - `PUT /api/carregamento/[id]`: repetição com a mesma password após confirmação — bloqueio por `tentativaUsada`, sem re-credito;
  - `PUT /api/carregamento/[id]`: falha na notificação após o crédito — resposta 500 com dinheiro já creditado (coupling F-01);
  - `PATCH /api/pedidos-carregamento`: repetição de confirmação — sem guard de estado, re-credite o saldo (F-01);
  - `POST /api/admin/pedidos-carregamento/[id]/confirmar`: concorrência — claim `updateMany` + transação única (referência já corrigida).
- `.github/workflows/ci.yml`: novo step `Test carregamento atomicity against PostgreSQL 16` no job `postgres-mfa`.
- Estado: preparação concluída; execução dos testes bloqueada até PostgreSQL 16 estar disponível; nenhuma alteração de código de produção feita.

## Estado confirmado — código base `54b6d209e053c1ecbc36d63a4eb041904cd3cfa5` (30/11/2026)

- CI run `46431375710`: PostgreSQL 16 MFA passou (6/6 testes); TypeScript, Vitest geral e build Next.js passaram. Playwright terminou com falha: 66 passaram, 1 falhou e 3 foram ignorados. A falha ocorreu em `e2e/cofre-cashbox-flow.spec.ts:76`: o teste não encontrou o separador `Pendentes` após navegar para `/admindashboard/cofre`. A causa de autenticação/role/renderização ainda não está determinada; não ajustar a expectativa sem diagnóstico.
- ESLint falhou; mantém-se o inventário de 132 erros. Não desactivar regras nem reduzir severidade.
- Security Audit run `46431375714`: 9 vulnerabilidades de produção (5 moderadas, 4 altas). `glob`/`minimatch` indicam correcção não-major via `npm audit fix`; Zod <4.6.6 exige actualização major para 4.6.7. Não executar `--force` sem migração e testes.
- Deploy Vercel run `46431375834`: build e artefactos concluídos; publicação recusada pela quota `api-deployments-free-per-day` (“try again in 24 hours”). Não houve novo deployment.
- MFA atómico: suite real PostgreSQL 16 aprovada, 6 testes. Isto não fecha a auditoria MFA completa: OAuth, setup/reconfiguração, refresh rotation e revogação de sessões continuam pendentes.
- Próxima acção: a nova instrumentação E2E valida a sessão administrativa pela API e recolhe sinais não sensíveis caso o separador continue ausente; corrigir a causa demonstrada antes de marcar Playwright como aprovado.

# Continuação — 30/11/2026 — OAuth e MFA administrativo

## Estado da main e CI

- HEAD validado: `a6c2cd37174a9418a6e14548149e482148f4d7fb`.
- Commits OAuth: `fd0e67a` (validação explícita de email) e `a6c2cd3` (testes).
- CI run `46420247020`: job `ci` passou — Prisma Client, TypeScript, Vitest (58 ficheiros/568 testes), build Next.js, preparação SQLite, seed e Playwright (67 testes) passaram.
- Job ESLint falhou: 132 erros e 1339 avisos. Não foram desactivadas regras.
- Security Audit run `46420247503` falhou: 9 vulnerabilidades de produção (5 moderadas, 4 altas). O relatório identifica `glob` e `minimatch` com correcção não-major e Zod <4.6.6 com upgrade para Zod 4.6.7 que exige migração breaking.
- Deploy run `46420247078`: build e push do schema passaram; a publicação falhou no limite diário Vercel `api-deployments-free-per-day` (“try again in 24 hours”). Não houve novo deployment.

## OAuth — A01-002

- [x] Google só aceita `email_verified === true`.
- [x] Apple aceita claim explícito boolean `true` ou string `"true"`.
- [x] Claim ausente/inválido é rejeitado antes de consultar, associar ou criar utilizador.
- [x] Testes da rota/handler executados dentro da suite Vitest aprovada.
- [ ] Rever isolamento do mock global `fetch` no teste OAuth (adicionar limpeza de globals se a suite demonstrar fuga entre testes).
- [ ] A01-002 está corrigido no código; não confundir com conclusão de OAuth+MFA.

## MFA — findings confirmados por reabertura dos ficheiros

- Login password em `src/app/api/auth/login/route.ts` só exige segundo factor quando `tfa?.enabled`; um administrador sem MFA activo recebe sessão normal. A01-009 permanece aberto.
- OAuth em `src/lib/oauth-handler.ts` continua a emitir directamente JWT/cookie depois do callback. A01-001 permanece aberto.
- `src/app/api/auth/mfa/setup/route.ts` e `verify/route.ts` usam `getUserFromRequest`, que só aceita sessão normal; ainda não existe fluxo de configuração inicial sem sessão.
- `src/app/api/auth/2fa/route.ts` permite substituir o segredo em `action=setup` sem TOTP actual, e a activação de setup verifica TOTP mas não consome atomicamente o código.
- `verifyMFAOTPOnce` em `src/lib/mfa.ts` lê `lastUsedToken`, valida e faz update separado; não é atómico apesar do comentário actual.
- `verifyBackupCode` lê o array de hashes e actualiza-o em operações separadas; duas requisições concorrentes podem consumir o mesmo código.
- O login UI está em `src/app/page.tsx` e já tem estado para TOTP no login por password; precisa de estado adicional para setup obrigatório e desafio OAuth.
- `getUserFromRequest` valida JWT genérico; o desafio MFA tem de usar cookie separado e finalidade/claim explícita, rejeitada por `verifyToken`/sessões normais.

## Próxima sequência técnica

1. Desenhar e implementar token de desafio MFA com finalidade exclusiva, TTL curto, cookie HttpOnly próprio e validação/consumo único. Não criar JWT de sessão nem refresh token antes da conclusão MFA.
2. Integrar login por password e callbacks Google/Apple no mesmo serviço de decisão MFA.
3. Criar configuração inicial de MFA para administradores sem sessão privilegiada: desafio restrito a setup, segredo temporário, confirmação TOTP e só então sessão normal.
4. Corrigir reconfiguração/desactivação de MFA com reautenticação do factor actual.
5. Tornar TOTP e backup codes atómicos via compare-and-swap/condições de BD e acrescentar testes concorrentes.
6. Só depois avançar para refresh rotation, revogação de sessões e restante A01.

# Continuação — 30/11/2026

## Estado confirmado no GitHub

- HEAD da `main` consultado antes desta intervenção: `54b1b14a1d93cbea1bb79d2af37a112f72f73afb`.
- CI desse HEAD: TypeScript, Vitest, build Next.js, preparação da base SQLite e Playwright E2E passaram. O job `lint` falhou.
- Security Audit: falhou; manter as vulnerabilidades reportadas como pendentes até inspeccionar o relatório actual.
- A correcção do teste de auto-aprovação do levantamento está agora abrangida por uma CI em que o job `ci` terminou com sucesso. Não confundir esse resultado com a aprovação global do workflow, porque o lint falhou.

## Reconciliação multi-tenant — alteração desta ronda

- [x] Reinspeccionada a rota `GET /api/cofre/reconciliacao` e o teste de serviço existente; este último não exercitava a rota HTTP.
- [x] Adicionado `src/__tests__/integration/real-db/cofre-reconciliacao-route.test.ts`, com duas aldeias e dados isolados de vendedores, caixas, movimentos, cofres e depósitos pendentes.
- [x] O novo teste cobre resposta limitada à aldeia do administrador, rejeição HTTP 403 ao pedir outra aldeia e visão global do Super Admin.
- [x] Identificada uma falha funcional na visão global: a rota devolvia `totalDepositadoVault=0` e `saldoVault=0` quando o Super Admin consultava todas as aldeias, apesar de devolver o detalhe individual de cada cofre.
- [x] Corrigida a agregação global para somar depósitos confirmados e saldos dos cofres de todas as aldeias.
- [ ] Teste novo e alteração de produção aguardam execução da CI; não declarar isolamento/global aggregation validados até obter evidência.

## Pendências mantidas

- ESLint e Security Audit continuam bloqueados.
- A03 continua incompleta; não repetir leituras iniciais já inventariadas no TODO.
- Continuar com teste de concorrência da aprovação de levantamento depois da validação da reconciliação.
- Actualizar novamente este ficheiro e TODO.md com o SHA e resultado da CI após submissão.

---

# Estado actualizado — 30/11/2026

- HEAD de código mais recente: `1c9c51199970d2e3a64f209422ed75002575a1ab`.
- Correcção no teste `cofre-flow.test.ts`: o cenário de dois administradores passa a criar ambos na aldeia isolada do teste e usa o primeiro como autor/aprovador. A versão anterior usava o `adminId` da fixture global, associado a outra aldeia; por isso o serviço contava apenas um administrador no tenant alvo e permitia a auto-aprovação. A correcção é de setup do teste; não foi alterada a regra de produção.
- CI anterior, commit `0f3a291c7d08079032979209cdde7a789dda9331`: 560 testes passaram e 1 falhou precisamente nesse cenário; lint falhou com 132 erros e 1328 avisos; Security Audit falhou com 9 vulnerabilidades (5 moderadas, 4 altas); Deploy Vercel concluiu com sucesso.
- Testes unitários `cofre-reconciliation.test.ts`: 3 passaram no job CI.
- A correcção `1c9c511` aguarda nova CI. Não marcar os testes de levantamento como aprovados até a nova execução terminar.
- Próxima tarefa após validar a CI: acrescentar teste de isolamento multi-tenant para a rota `GET /api/cofre/reconciliacao`, inspeccionando primeiro o teste existente `cashbox-reconciliacao.test.ts` para evitar duplicação.

---

# PROGRESS — Aldeias Games

## Estado atual da branch

- Repositório: `smpsandro1239/Aldeias_Games`
- Branch: `main`
- Último commit desta atualização documental: `32e5e55`
- Correção do workflow E2E: `c366264`
- Commit de código validado parcialmente: `e0d5734600ebbcf5f4955c4b6cbec623a95afd5d`
- Data: 17/11/2026

## Validação CI do commit e0d5734

| Verificação | Resultado | Evidência |
|---|---|---|
| Prisma Client | Passou | Geração v6.19.3 |
| TypeScript | Passou | Job CI |
| Vitest | Passou | Suite completa |
| Build Next.js | Passou | Build Webpack; 142 páginas/rotas geradas |
| Playwright E2E | Falhou | 48 passaram, 15 falharam, 7 ignorados |
| ESLint | Falhou | Erros de lint existentes, incluindo `ban-ts-comment` |
| Security Audit | Falhou | 12 vulnerabilidades de produção: 4 moderadas, 8 altas |
| Deploy Vercel | Bloqueado por quota | Build concluído; deployment recusado por `api-deployments-free-per-day` |

### Causa confirmada da falha E2E

- O workflow executava o build e arrancava `next start`, mas não preparava a base de dados SQLite usada pelo Playwright.
- Os logs do servidor mostram Prisma P2021: as tabelas `main.aldeias`, `main.eventos`, `main.jogos` e `main.rate_limits` não existiam.
- O login devolvia HTTP 500 porque o rate limiter e as consultas de utilizador dependiam de tabelas ausentes.
- Não se trata de uma falha das credenciais dos testes nem de uma regressão no login: a base de dados do E2E não estava inicializada.

## Alteração aplicada nesta continuação

### Preparação da base de dados antes do Playwright

- [x] Atualizado `.github/workflows/ci.yml` no commit `c366264`.
- [x] Adicionado passo `prisma db push --accept-data-loss` com `DATABASE_URL=file:./dev.db` para criar o schema SQLite descartável de CI.
- [x] Adicionado passo `prisma db seed` para executar o seed completo configurado em `package.json`, criando os utilizadores e os dados determinísticos exigidos pelos testes E2E.
- [ ] Aguardar e inspecionar o novo CI após o commit `c366264`; só então confirmar se os testes E2E passam.

## Alterações de código já validadas no CI de e0d5734

### MB WAY — assinatura e callback

- [x] Restaurada a exportação `processWebhookCallback`, removida inadvertidamente numa refatoração anterior.
- [x] HMAC usa `createHmac` e `timingSafeEqual`, com validação de comprimento antes da comparação.
- [x] Testes cobrem assinatura válida, adulterada, truncada e segredo/assinatura vazios.
- [x] Typecheck e Vitest passaram no commit `e0d5734`.

### Gestão de membros e rotas Next.js

- [x] Segmento dinâmico normalizado para `[userId]`, evitando nomes dinâmicos incompatíveis no mesmo ramo.
- [x] Teste de integração atualizado para importar a nova rota e passar `userId`.
- [x] Build Next.js gerou as rotas `/api/aldeias/[id]/membros/[userId]` e `/role`; Typecheck e Vitest passaram.

### Privacidade da API de apostas

- [x] GET público reduzido aos dados mínimos para ocupação do tabuleiro, sem nome, telefone, email ou relações completas.
- [x] Filtros de ownership aplicados a utilizadores/vendedores e isolamento por aldeia para administradores.
- [x] POST normaliza e limita dados pessoais, valida email/telefone e números.
- [x] Typecheck e Vitest passaram.

### Hora oficial, recorrência e build

- [x] `syncTime()` valida resposta HTTP, `unixtime` finito e data válida; preserva offset/fallback sem propagar `Invalid Date`.
- [x] Testes para timestamp ausente e HTTP 503 passaram em Vitest.
- [x] Recorrência mensal centralizada entre criação, cron e pré-visualização; testes de overflow de dias 30/31 passaram.
- [x] `metadataBase` passou a tratar URL inválida com fallback defensivo; build Next.js passou.

## Bloqueios ativos

### ESLint

- O job continua a falhar.
- O log contém erros de `@typescript-eslint/ban-ts-comment`, nomeadamente `@ts-ignore`/`@ts-nocheck), além de avisos de `no-console`, `no-explicit-any` e variáveis/imports não usados.
- Corrigir por módulos e reexecutar; não desativar regras globalmente.

### Dependências

- `npm audit --omit=dev --audit-level=high` falha com 12 vulnerabilidades (4 moderadas, 8 altas) no commit `e0d5734`.
- O relatório inclui vulnerabilidades em `glob`, `minimatch`, `picomatch` e `zod`; o npm indica que a correção do Zod requer v4 (major).
- Não aplicar `npm audit fix --force` sem migração de compatibilidade e validação.

### Deploy Vercel

- O build foi concluído com sucesso no job de deployment.
- A publicação foi recusada pelo limite diário gratuito, com indicação de tentar novamente após 24 horas.
- É um bloqueio de quota/infraestrutura, não uma falha de compilação.

## Próximos passos

1. Consultar o CI do commit `c366264` e confirmar que os passos de schema/seed correm antes do Playwright.
2. Se E2E ainda falhar, analisar a primeira falha funcional depois da inicialização da BD; não ajustar expectativas para mascarar erros.
3. Corrigir o ESLint em grupos pequenos, começando pelos erros de regras e imports efetivamente não utilizados.
4. Remediar dependências sem alterações major sempre que possível; planear migração Zod 4 isoladamente.
5. Continuar auditoria endpoint a endpoint de RBAC, CSRF, rate limiting, multi-tenancy, dados pessoais e integridade financeira.
6. Não declarar o projeto pronto nem concluir o relatório das 10 áreas sem evidências por ficheiro/linha.

## Regras de validação

- Uma tarefa só é concluída quando os testes relevantes e o CI confirmam o comportamento.
- Falhas de quota, serviços externos ou configuração são registadas como bloqueios de infraestrutura.
- Atualizar sempre este ficheiro e `TODO.md` após cada conjunto de alterações.
- Trabalhar diretamente na `main`, com commits pequenos e mensagens em português de Portugal.


## Workflow de remediação de dependências — continuação

- [x] Atualizado `.github/workflows/dependency-remediation.yml` no commit `c5c9d9c`.
- [x] Adicionado trigger manual `workflow_dispatch` para permitir execução controlada futura.
- [x] Removido `|| true` de `npm audit fix`, para não esconder falhas inesperadas da ferramenta; a execução continua sem `--force`.
- [ ] Confirmar a execução do workflow, rever as alterações efetivas em `package.json`/`package-lock.json` e validar TypeScript, Vitest e build antes de aceitar qualquer atualização automática.


## Correções iniciais de ESLint — continuação

- [x] `src/components/bottom-nav.tsx`: `usePathname()` passa a ser chamado incondicionalmente; o valor `currentPath` é aplicado depois do hook.
- [x] `src/components/modals/poio-da-vaca-modal.tsx`: helper de leitura de estado renomeado de `useNumeroState` para `getNumeroState`, porque não é um hook React e é chamado dentro de callbacks; interfaces vazias convertidas em aliases de tipo.
- [ ] Confirmar redução dos erros ESLint e executar typecheck/testes no CI dos commits `648a255` e `a52243b`.


## Auditoria de dependências — resultado observado

- [x] Executado `npm audit fix --no-fund --no-progress` no workflow de remediação do commit `c5c9d9c`.
- [x] A ferramenta terminou sem atualizar dependências (`up to date`); os advisories restantes só indicam correções com breaking changes, nomeadamente Prisma 7, Vitest 3 e Zod 4. O job parou antes de typecheck/testes/build por o comando devolver exit code 1 devido às vulnerabilidades não resolvidas.
- [x] Atualizado `.github/workflows/dependency-remediation.yml` no commit `54c2a8c`: a tentativa de correção não-major passa a ser não bloqueante, mas o lockfile continua sujeito a `npm ci`, typecheck, Vitest e build antes de qualquer commit automático.
- [ ] Confirmar o novo workflow e planear as migrações major separadamente; não houve atualização de dependências nesta execução.
- [x] Evidência do audit completo: 29 vulnerabilidades (4 moderadas, 25 altas). O audit apenas de produção continua a indicar 12 (4 moderadas, 8 altas).


## Correção da falha E2E — segredo JWT inválido no CI (17/11/2026)

### Evidência do run `44160756845` (commit `e5c34d1`)

- Prisma Client, TypeScript, Vitest e build passaram.
- Os passos `Prepare SQLite database for E2E` e `Seed deterministic E2E fixtures` passaram; portanto, a falha anterior de schema não se reproduziu neste run.
- Playwright: 55 passaram, 7 ignorados e 8 falharam. As falhas comuns ocorreram em autenticação; os logs do servidor mostram `Erro no login` e os testes recebem HTTP 500.
- Inspeção de `src/lib/auth.ts`: `validateJwtSecret()` rejeita qualquer segredo que contenha `secret` como placeholder inseguro.
- O CI fornecia `JWT_SECRET=ci-test-secret-key-for-testing-only`, que contém a substring proibida. Após a validação da password, `generateToken()` lançava erro e o endpoint devolvia 500. Esta é a causa confirmada da falha de login.

### Alterações aplicadas diretamente na main

- [x] `.github/workflows/ci.yml`: segredo JWT de build e E2E substituído por um valor de teste válido, com entropia/diversidade suficientes e sem placeholders.
- [x] `.github/workflows/dependency-remediation.yml`: mesmo segredo corrigido para o build de validação.
- [x] `TODO.md` atualizado com causa, evidência e validação pendente.
- [ ] Aguardar CI dos commits `bf39331` / `89c3448`; confirmar Playwright e build.
- [ ] O ESLint mantém 214 erros e 1309 avisos no run observado; não foi alterado nem desativado.
- [ ] Auditoria de produção mantém 12 vulnerabilidades (4 moderadas, 8 altas) no run observado.
- [ ] Deploy Vercel continua bloqueado pela quota diária gratuita (mais de 100 deployments em 24h), apesar do build concluído.



## Reavaliação da CI após correção JWT — 18/11/2026

### Estado observado em GitHub Actions

- Branch analisada: main; último commit observado antes desta atualização: 90b3d94dc2021ca70aa3dcb4f3172a5ac3d7be65.
- Run CI: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/44186738714 — falhou nos jobs lint e ci.
- O job de lint mantém 214 erros e 1309 avisos. Erros confirmados incluem @typescript-eslint/ban-ts-comment em src/lib/rbac/checkPermission.ts, src/lib/rbac/resolvePermissions.ts, src/lib/sms.ts, src/lib/stripe.ts e src/scripts/check-test-users.ts; o script tem ainda @ts-nocheck. Não foram desativadas regras.
- Playwright: 64 passaram, 3 falharam e 3 foram ignorados. A melhoria face ao run anterior (55/8/7) confirma que o segredo JWT corrigido removeu a falha generalizada de autenticação, mas não estabilizou todos os fluxos.

### Falhas E2E restantes — diagnóstico inicial

1. e2e/cofre-cashbox-flow.spec.ts: falha no fluxo de depósito de cashbox e confirmação pelo administrador. É necessário determinar se o depósito foi criado, se existe saldo físico suficiente e se o seed oferece um registo pendente determinístico.
2. e2e/login-compra-raspadinha.spec.ts: o botão Saldo Aldeias está visível mas desativado. Não se deve contornar o estado disabled; investigar o saldo do utilizador seed, preço do jogo e estado da participação/carteira.
3. e2e/verificacao-publica.spec.ts: o teste encontra o badge Válida, mas falha na expectativa textual /verificada com sucesso/i. A página src/app/verificar/page.tsx apresenta a mensagem fornecida pela API em result.mensagem; falta comparar a mensagem real com o contrato do teste antes de alterar a asserção.

### Auditoria de dependências e deployment

- Run Security Audit: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/44186738753 — falhou com 12 vulnerabilidades (4 moderadas, 8 altas). O log identifica picomatch com ReDoS e zod <4.6.6 com risco de esgotamento de memória; também identifica glob e minimatch moderados. A recomendação automática para Zod é major (v4.6.7), pelo que exige análise de compatibilidade.
- Run Deploy: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/44186739242 — build Next.js/Vercel concluído; deploy recusado por limite api-deployments-free-per-day (mais de 100 deployments em 24h). Bloqueio externo de quota, não falha do build.

### Estado desta continuação

- [x] Releitura de ANALISE_CRITICA_PROMPT.md, AGENTS.md, TODO.md e PROGRESS.md antes de continuar.
- [x] Confirmadas permissões de escrita na repository e branch default main.
- [x] Consultados os runs de CI, Security Audit e Deploy e respetivos logs.
- [x] Atualizado TODO.md com as três falhas E2E, ESLint, advisories e bloqueio Vercel observados.
- [ ] Corrigir os fluxos E2E por causa raiz e executar nova suite Playwright.
- [ ] Reduzir os erros ESLint por grupos, preservando verificações de tipos.
- [ ] Remediar advisories com atualizações compatíveis e testes completos.
- [ ] Executar novamente todos os checks e atualizar este ficheiro com os resultados do novo commit.

Nota de rigor: nesta continuação foram feitas inspeções e atualização documental. Não foi alterada lógica da aplicação nem se declara qualquer das três falhas E2E resolvida. O último build de produção observado foi concluído, mas não foi publicado devido à quota Vercel.


## Correção de teste não determinístico — 18/11/2026

- Run analisado: CI `44254577712`, commit `71d4a79`.
- Vitest: 528 testes passaram e 1 falhou em `src/__tests__/integration/real-db/jogos-estatisticas.test.ts`, na expectativa de apenas um dia de vendas.
- Causa identificada: os timestamps de fixture eram criados subtraindo horas a partir da hora atual. A suite correu às 06:53 UTC; as participações abrangeram dois dias UTC, e a API agrupou corretamente por `createdAt.toISOString().slice(0, 10)`. A expectativa do teste era, por isso, dependente da hora de execução.
- Alteração no commit `3c8cc5ebe04802e8ad12baea544dc731dc515045`: ancorar a janela de timestamps às 12:00 UTC do dia atual, preservando as oito vendas no mesmo dia e mantendo as expectativas de negócio intactas.
- Não foi alterada a implementação da API de estatísticas.
- Validação pendente: o push iniciou novos workflows; só marcar como resolvido depois de o Vitest/CI confirmar o resultado.

### Estado dos workflows anteriores (commit 71d4a79)

| Verificação | Resultado observado |
|---|---|
| Vitest | 528 passaram; 1 falhou por fixture temporal não determinística |
| ESLint | 214 erros e 1309 avisos; `ban-ts-comment` continua a bloquear |
| Security Audit | 12 vulnerabilidades de produção: 4 moderadas, 8 altas |
| Build Vercel | Concluído com sucesso |
| Deploy Vercel | Bloqueado por quota diária `api-deployments-free-per-day` (>100 deployments/24h) |

A falha do deploy é de quota externa; o build não falhou. A falha do Vitest foi corrigida no teste, mas ainda não está validada por um novo run.


## Correção de hook de acessibilidade — 18/11/2026

- O log ESLint do run `44254577712` identificou duas violações `react-hooks/rules-of-hooks` em `src/hooks/useAccessibility.ts`: `useRef` e `useEffect` eram invocados dentro da callback `useFocusTrap` criada por `useCallback`.
- No commit `0a73470dc6afb2c799e9fa8653bc56b763bc579f`, `useFocusTrap` foi extraído para um hook autónomo de nível superior; o efeito depende agora de `enabled` e `onEscape` em vez do objeto `options` completo.
- Validação pendente no CI; o restante lint não foi suprimido nem desativado.


## Redução de erros ESLint — 18/11/2026

- Run `44255161634` (commit `6498b9e`): o job lint terminou com falha. O log mostrou ainda 214 erros e 1309 avisos no total; os dois erros de `react-hooks/rules-of-hooks` em `useAccessibility.ts` já não aparecem no conjunto de erros extraído.
- Os erros restantes incluem `@ts-nocheck` em testes E2E/seed, `@ts-ignore`, imports `require`, `prefer-const`, e regras Next.js de navegação/script.
- No commit `234c1ad0d271bc3274d934a9691416a224bb90a0`, convertidas para `const` quatro declarações que o lint assinalou como não reatribuídas: `nextDate`, `where`, `hash`, `publicKey` e `privateKey` (quatro ficheiros de rotas).
- A alteração foi feita sem modificar condições, filtros, cálculos ou validações de negócio. A validação CI do commit `234c1ad` ainda não foi observada.
- Security Audit `44255161505`: falhou com 12 vulnerabilidades de produção (4 moderadas, 8 altas), incluindo advisories transitivos de `picomatch` e `zod <4.6.6`; o fix de Zod indicado é major e não foi aplicado.
- Deploy `44255161539`: build Vercel terminou com sucesso; publicação recusada pela quota `api-deployments-free-per-day` (>100 deployments/24h), bloqueio externo.


## Revisão da verificação pública e controlos de segurança — 18/11/2026

- `next.config.js` já define `X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`, `Referrer-Policy`, HSTS e `Permissions-Policy`; CSP é aplicada em `src/proxy.ts` com nonce por pedido. Não foi necessário duplicar estes headers.
- `src/proxy.ts` já define limites específicos para login (5/15 min), registo (3/h), pagamentos e participações. A inspeção revelou que `/api/verificar-publico` não estava na lista de rotas públicas nem no mapa de rate limits, apesar de a página `/verificar` ser pública.
- No commit `f656a3ca23f6db77aa5d94364d43456a9fc34717`, `/api/verificar-publico` foi acrescentada à lista pública e recebeu limite de 20 pedidos/minuto por IP. A resposta continua a expor apenas os dados de verificação necessários (sem email/telefone/nome do jogador).
- Validação pendente no CI: confirmar acesso sem autenticação e resposta 429 sob excesso de pedidos.
- Nota de segurança adicional: `src/lib/rate-limit.ts` contém um identificador IP mais defensivo, mas o proxy usa diretamente `x-forwarded-for`; rever a confiança desse cabeçalho na infraestrutura Vercel antes de alterar o mecanismo.


## Segunda ronda de limpeza ESLint — 18/11/2026

- Run `44255820651` (commit `234c1ad`): ESLint passou de 214 para 207 erros; os erros `prefer-const` em `eventos/[id]`, `jogos`, `participacoes/[id]/prova` e `push/vapid-keys` desapareceram do relatório. O hook `useAccessibility` também deixou de apresentar violações React Hooks.
- No commit `963ccfc534cc687f341c4fe5c200dba7abef5fa1`, foram convertidas mais seis declarações `let` assinaladas pelo ESLint como não reatribuídas: `where` (admin entregas-saldo, comissões, RGPD e vendedor entrega-saldo), `html` (export relatório) e `updateData` (setup-status).
- Estas alterações são sintáticas e não alteram os valores nem a lógica das consultas/updates. A validação CI do commit `963ccfc` está pendente.


## Terceira ronda de ESLint e validação — 18/11/2026

### CI observado no commit `36d02a5`

- Run CI `44256083812`: job `lint` terminou com falha, mas a contagem baixou de 207 para **201 erros** (avisos mantiveram-se em 1309).
- Job `ci`: Prisma Client, TypeScript, Vitest, build Next.js, preparação da base SQLite e seed determinístico passaram. Playwright estava ainda em execução na última consulta.
- Run Security Audit `44256083954`: falhou com 12 vulnerabilidades de produção (4 moderadas, 8 altas). `glob`/`minimatch` e `picomatch` indicam correção não-major; Zod requer atualização breaking para 4.6.7 segundo o audit.

### Alteração aplicada

- Commit `61844dc86d9d04d9d9068e81685d477e2c871a9e`: em `src/lib/aldeia-progress.ts`, substituído o `require('@/lib/db')` executado dentro da função por import estático de `prisma` no topo do módulo; removido o `@ts-ignore` redundante sobre a importação Prisma.
- A lógica de progressão, cálculo de experiência, prémios e auditoria não foi alterada.
- Validação do commit `61844dc` pendente; não foram executados testes locais neste ambiente.

### Próximas ações

1. Aguardar o resultado do Playwright `44256083812` e registar as falhas funcionais concretas.
2. Verificar CI do commit `61844dc` antes de efectuar mais alterações de código.
3. Continuar a redução de erros ESLint por grupos, começando por imports `require` e declarações `prefer-const` com contexto suficiente; tratar `@ts-nocheck` e `@ts-ignore` caso a caso.
4. Planear a atualização de dependências vulneráveis, sem `npm audit fix --force` nem migração cega para Zod 4.


## Quarta ronda ESLint — correções prefer-const — 18/11/2026

- Aplicadas sete correções sintáticas `let` → `const` em `scripts/migrate-apostas-poio.ts`, `scripts/replace-design-tokens-extended.js`, `scripts/replace-design-tokens.js`, `src/__tests__/integration/game-lifecycle.test.ts`, `src/__tests__/integration/real-db/membros-gestao.test.ts`, `src/components/qr-code-generator.tsx` e `src/features/admin/hooks/use-admin-crud-handlers.tsx`.
- Commits sequenciais na `main`: `66a70ff`, `c434225`, `cf10f50`, `a278c84`, `3ec3f24`, `d62421a`, `039a6f9`.
- As alterações apenas tornam constantes bindings que o ESLint identificou como não reatribuídos.
- Validação pendente: os workflows iniciados pelos pushes ainda têm de confirmar a redução de erros; não foram executados testes locais neste ambiente.
- Restantes grupos identificados no relatório anterior: `@ts-nocheck`/`@ts-ignore`, imports `require()` em scripts/testes/rotas, duas regras Next.js e interface vazia em `src/hooks/use-eventos.ts`.


## Quinta ronda ESLint — regras de tipos e Next.js — 18/11/2026

- `src/hooks/use-eventos.ts`: interface vazia `UpdateEventoData extends Partial<CreateEventoData>` substituída por alias de tipo equivalente `type UpdateEventoData = Partial<CreateEventoData>`.
- `src/app/not-found.tsx`: link interno para a raiz substituído por `Link` de `next/link`.
- `src/app/docs/page.tsx`: elemento `<script>` síncrono de Swagger UI substituído por `Script` de `next/script`, com `strategy="afterInteractive"`; mantém-se o callback de inicialização após o carregamento.
- Commits: `11a0834`, `80855f8`, `e4033e6`.
- Validação CI pendente; estas alterações não foram testadas localmente.


## Sexta ronda ESLint — imports CommonJS nos módulos TypeScript — 18/11/2026

- Em quatro módulos TypeScript, `require('crypto')` foi substituído por imports estáticos de `node:crypto`.
- `src/app/api/auth/google/route.ts` usa agora `randomBytes` importado no topo para gerar o `state` OAuth com CSPRNG.
- `src/__tests__/integration/game-lifecycle.test.ts` e `src/__tests__/unit/raspadinha.test.ts` partilham o módulo de crypto importado; `src/__tests__/unit/game-logic.test.ts` observa `crypto.createHash` com `vi.spyOn`.
- Validação pendente por GitHub Actions. Não foram executados testes locais neste ambiente.


## Oitava ronda — controlo de concorrência do CI/CD — 18/11/2026

- Configurado `concurrency` no workflow CI para cancelar execuções obsoletas da mesma branch, evitando consumir runners com commits intermédios.
- Configurado `concurrency` no Security Audit para cancelar auditorias obsoletas da mesma branch.
- Deploy Vercel passa a serializar execuções por branch sem cancelar um deployment em curso (`cancel-in-progress: false`); pushes compostos apenas por Markdown e documentação deixam de provocar deploys.
- Objetivo: reduzir acumulação de workflows provocada por commits frequentes na `main`, mantendo a execução final representativa do estado mais recente.
- Validação dos workflows pendente após o push; os runs já enfileirados antes desta alteração não são automaticamente garantidos como cancelados.




## Continuação — correção de regressão TypeScript e CI — 18/11/2026

- [x] Reavaliado o commit `fdc9d6f7b9f401ee90e33bab10a6dc24177e37c0` e consultados os workflows CI, Security Audit e Deploy.
- [x] Identificada regressão em `src/lib/aldeia-progress.ts`: `Aldeia.moedaInterna` é `Float` no schema Prisma, mas o código usava `Prisma.Decimal` e `.toNumber()`. Remover a conversão incompatível e somar valores numéricos (`number`), preservando a regra de recompensa.
- [ ] Validar no CI o typecheck e os testes após a correção; não foram executados testes locais.
- [ ] O ESLint no run `44257802393` apresenta 180 erros e 1309 avisos (face a 201 erros na medição anterior). Permanecem `ban-ts-comment`, `@ts-nocheck` e outros erros; continuar por contexto.
- [ ] Security Audit `44257802349` continua a falhar; o audit completo reporta 29 vulnerabilidades (4 moderadas, 25 altas), sem remediação automática segura confirmada.
- [ ] Deploy `44257802457` falhou; consultar o log completo antes de classificar a causa. A quota Vercel anterior não deve ser assumida como causa deste run sem evidência.

### Evidência CI dos commits `60751bc` e `fdc9d6f`

- Run CI `44257802393`: falhou no job `ci` durante `npm run typecheck`; erro em `src/lib/aldeia-progress.ts:78` por incompatibilidade entre `Decimal` e `Float`, e chamada `.toNumber()` sobre `number`. O Vitest/build não ficaram validados neste run porque o job parou no typecheck.
- Run ESLint `44257802393`: 180 erros e 1309 avisos. Entre os erros observados: `@ts-ignore` em `src/lib/sms.ts` e `src/lib/stripe.ts`, `@ts-nocheck` em `src/scripts/check-test-users.ts`, além de ocorrências noutros módulos.
- Run CI `44257650903` reproduziu a mesma falha TypeScript; a alteração de imports em `aldeia-progress.ts` é a causa imediata e foi corrigida na ronda seguinte.
- Run Security Audit `44257802349`: falhou; instalação reportou 29 vulnerabilidades (4 moderadas, 25 altas). A auditoria de produção deve ser lida no log específico para identificar os advisories ainda activos.
- Run Deploy `44257802457`: terminou com falha. A causa será confirmada pelo log do job; não classificar automaticamente como quota Vercel.
- Não foram executados testes locais. A validação da correção depende de um novo CI.




## Continuação — teste de hash compatível com Node.js — 18/11/2026

- [x] O CI do commit `eee7131` confirmou que o typecheck passa após a correcção de `moedaInterna`.
- [x] Vitest: 528 passaram e 1 falhou em `src/__tests__/unit/game-logic.test.ts`; o teste tentava usar `vi.spyOn` sobre `node:crypto.createHash`, cuja propriedade não pode ser redefinida no runtime Node.js.
- [x] Substituído o teste intrusivo por uma verificação do contrato observável do identificador (`AG-` + 8 dígitos hexadecimais + timestamp base36), mantendo o comportamento de produção inalterado.
- [ ] Validar a suite Vitest completa no CI seguinte; não foram executados testes locais.
- [ ] Lint continua com 180 erros e 1309 avisos; não foram removidas supressões de tipos em massa.
- [ ] Security Audit mantém 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- [ ] Deploy Vercel recusado por quota diária `api-deployments-free-per-day`; o build de artefactos chegou à fase de publicação.

### Resultados CI do commit `eee7131`

- `npm run typecheck`: passou; a falha de tipo em `src/lib/aldeia-progress.ts:78` foi eliminada.
- Vitest: 528 testes passaram e 1 falhou. A causa foi `TypeError: Cannot redefine property: createHash` no spy de `src/__tests__/unit/game-logic.test.ts:259`; por isso, os passos seguintes de build/E2E do job CI foram ignorados.
- ESLint: 180 erros e 1309 avisos; principais grupos `ban-ts-comment` e `no-require-imports`.
- Security Audit: `npm audit --omit=dev --audit-level=high` reportou 12 vulnerabilidades (4 moderadas, 8 altas).
- Vercel: build dos artefactos concluído até à fase de publicação; publicação recusada pela quota diária `api-deployments-free-per-day` (>100 deployments/24h).


## CI concluído e diagnóstico das falhas E2E — 18/11/2026

- Run CI: `44264364771`, commit `75e2dd2d50d711968ad8a2071bd02c691cc21e2d`; terminou com falha no job CI devido a dois testes Playwright.
- Resultados confirmados: typecheck passou; Vitest passou com 529 testes; build passou; preparação SQLite e seed E2E passaram; Playwright: 65 passaram, 2 falharam, 3 ignorados.
- `e2e/cofre-cashbox-flow.spec.ts`: o log apontava timeout em `networkidle` após navegar para o dashboard do vendedor. A aplicação estava a usar o cookie errado nos testes: o servidor `next start` executa em produção e a constante `AUTH_COOKIE_NAME` usa `__Host-auth-token`, não `auth-token`.
- `e2e/login-compra-raspadinha.spec.ts`: o método Saldo Aldeias ficava disabled porque o browser não estava autenticado com o cookie que a API da carteira reconhece; o seed atribui 1000€ ao super administrador e o jogo custa 2€. Não se alterou o saldo nem a regra de pagamento.
- Alterações aplicadas nos dois testes: cookie de produção com atributos `Secure`, `Path=/`, sem Domain; utilizador retornado pelo login guardado no localStorage. No fluxo Cofre, esperas por separadores funcionais substituem esperas por `networkidle`.
- Removidos os dois `@ts-nocheck` dos testes E2E alterados.
- Ainda não há validação das alterações: os testes só serão considerados resolvidos após novo CI verde.
- ESLint permanece com 180 erros/1309 avisos; Security Audit com 12 vulnerabilidades de produção (4 moderadas, 8 altas); deploy Vercel continua condicionado à quota diária.


## Prompt mestre e correcção E2E — 18/11/2026

- Criado `PROMPT_CONCLUSAO_AUTONOMA.md` como referência central para levar o projecto a produção com critérios verificáveis.
- `AGENTS.md` exige agora a leitura do prompt mestre antes de cada sessão.
- CI run `44268750503`: TypeScript, Vitest, build, preparação SQLite e seed passaram; Playwright terminou com 65 aprovados, 2 falhados e 3 ignorados.
- Causa das duas falhas: os testes injectavam manualmente cookies com `browserContext.addCookies`, apesar de `/api/auth/login` já emitir o cookie através de `setAuthCookie()`. O fixture `request` não partilhava o armazenamento de cookies do browser.
- Os testes foram alterados para autenticar via `page.context().request`, que partilha o cookie jar do browser, e verificar o cookie `__Host-auth-token` e os seus atributos. Aguardam nova validação CI.
- O workflow de deployment ignora agora `e2e/**` e `playwright.config.ts`, para que alterações apenas de testes não consumam quota de deployment.
- ESLint: 178 erros e 1309 avisos.
- Security Audit: 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- Deploy: build de artefactos passou; publicação bloqueada pela quota diária Vercel `api-deployments-free-per-day`.
- Próximo passo: validar o novo CI, analisar Playwright e depois reduzir erros ESLint por grupos pequenos.


## Infraestrutura CI e compilação de produção — 18/11/2026

- CI `44297294757`: typecheck passou e Vitest passou com 529 testes. Playwright não arrancou porque o runner `ubuntu-latest` passou a Ubuntu 26.04, incompatível com Playwright 1.60.0.
- Runners de lint e CI fixados em `ubuntu-24.04` para usar uma imagem suportada pelo Playwright.
- Deploy `44297294863`: Next.js compilou, mas o typecheck de produção falhou em `playwright.config.ts` porque `@playwright/test` não está instalado no ambiente de produção. Este ficheiro é configuração de testes, não código de runtime; foi excluído do tsconfig da aplicação.
- Aguardam novo CI e build Vercel para validar estas alterações.
- ESLint: 159 erros e 1309 avisos após remoção de várias supressões. A maioria dos erros remanescentes está associada a regras React Compiler/hooks, que requerem correcções reais por componente.
- Security Audit: 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- Deployment anterior também continua sujeito à quota Vercel `api-deployments-free-per-day`.


## Validação de infraestrutura e primeiro grupo React Compiler — 18/11/2026

- CI `44298140640` passou no job principal: typecheck, 529 testes Vitest, instalação Chromium em Ubuntu 24.04, build Next.js, push SQLite, seed e Playwright (67 aprovados, 3 ignorados).
- A exclusão de `playwright.config.ts` do tsconfig da aplicação corrigiu o erro de produção relativo à dependência dev `@playwright/test`.
- Build de artefactos Vercel passou; deploy falhou apenas porque a quota diária `api-deployments-free-per-day` excedeu 100 deployments/24h.
- ESLint continua a falhar com 159 erros e 1309 avisos. Foram preparadas correcções de efeitos e paginação nas páginas de Entregas/Pedidos e valor derivado na página Euromilhões; validação pendente.
- Security Audit mantém 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- Próximo passo: verificar o novo lint e corrigir as falhas React Compiler por componentes, começando pelos restantes hooks de carregamento.


## Correcção da página Euromilhões — 18/11/2026

- O CI `44299258443` identificou erro TS1434 na linha 76 da página Euromilhões. Causa: marcador textual acidental no lugar do efeito de polling, introduzido durante a remoção do efeito de pré-selecção.
- Removido o marcador e preservado o polling de grelhas. O estado de montagem foi substituído por `useSyncExternalStore` para manter o comportamento client-only sem actualizar estado dentro de um effect.
- Lint desceu de 159 para 153 erros e de 1309 para 1305 avisos, apesar de o typecheck ter bloqueado o run.
- Aguarda novo CI para validar a correcção e os três fluxos administrativos.


## Ciclo ESLint — 18/11/2026

- CI `44299680572`: job principal concluído com sucesso. Typecheck, build, 529 testes Vitest e Playwright (67 aprovados, 3 ignorados) passaram.
- ESLint falhou com 153 erros e 1306 avisos. Os erros explícitos incluem quatro `@ts-nocheck` em seeds, `@ts-ignore` em imports RBAC/Sentry/SMS e imports CommonJS em três scripts.
- Alterações preparadas: remoção de `@ts-nocheck` nos quatro seeds; substituição dos `@ts-ignore` por `@ts-expect-error` localizadas; conversão dos scripts para imports ESM nativos.
- A validação destas alterações depende do novo CI; não há execução local npm disponível nesta sessão.
- Security Audit `44299682737`: 12 vulnerabilidades de produção (4 moderadas, 8 altas). Cadeias: `glob`/`minimatch` via Sentry, `picomatch` via Rollup CommonJS e `zod` via @vercel/blob → @vercel/oidc → @vercel/cli-config.
- Deploy `44299680519`: Prisma, schema e build Vercel passaram; publicação recusada por quota diária `api-deployments-free-per-day` (>100 deployments/24h), bloqueio externo.
- Próxima acção: validar novo lint/typecheck; depois investigar e actualizar dependências por cadeia, sem `npm audit fix --force`.


## Validação do primeiro ciclo ESLint — 18/11/2026

- Commit `b626322`: removidas quatro directivas `@ts-nocheck`, convertidos três scripts para ESM e substituídos imports `@ts-ignore` por `@ts-expect-error` localizadas.
- CI `44301485563`: lint reduziu de 153 para 138 erros e manteve 1306 avisos. Os erros remanescentes são maioritariamente regras React Compiler/hooks: setState síncrono dentro de effects, acesso a funções antes da declaração, funções impuras durante render e criação de componentes durante render.
- Typecheck falhou porque três `@ts-expect-error` eram supérfluas (TS2578); essas directivas foram removidas. O erro é de tipagem/supressão, não de comportamento da aplicação.
- Build Vercel `44301485582` falhou pelo mesmo TS2578, antes da fase de publicação. Não foi quota neste run.
- Security Audit `44301485542`: continuam 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- Próximo passo: revalidar typecheck/build com as directivas removidas e corrigir os erros React Compiler por componentes, em grupos pequenos.


## React Query — Entregas e Pedidos administrativos (18/11/2026)

- CI `44302130079`: job principal passou integralmente: typecheck, 529 testes Vitest, build, preparação SQLite, seed e Playwright (67 aprovados, 3 ignorados).
- ESLint continua a falhar com 138 erros e 1306 avisos; os erros são maioritariamente React Compiler/hooks.
- Deployment `44302130095`: build Vercel passou; publicação bloqueada pela quota diária `api-deployments-free-per-day`.
- Security Audit `44302130082`: continua a falhar com 12 vulnerabilidades de produção (4 moderadas, 8 altas).
- Preparada migração de `src/app/admindashboard/entregas/page.tsx` e `src/app/admindashboard/pedidos/page.tsx` para TanStack Query: os dados passam a ser derivados de `useQuery`, com `enabled` dependente da sessão e chaves de cache por utilizador/estado. Foram removidos os effects e setters de carregamento.
- A alteração aguarda CI próprio; não confundir a validação do commit anterior com a validação deste novo refactor.


## React Query — erros de leitura visíveis (18/11/2026)

- Inspecção do commit `1c0ebd6`: as funções `queryFn` das páginas Entregas e Pedidos lançavam erro para respostas HTTP não-OK, mas apanhavam imediatamente a excepção e devolviam `[]`. Isto convertia indisponibilidade da API, 401/403 ou falha de rede num estado vazio aparentemente válido.
- Corrigido em `src/app/admindashboard/entregas/page.tsx` (commit `c43ec9c`) e `src/app/admindashboard/pedidos/page.tsx` (commit `1148dd6`): as excepções propagam-se ao TanStack Query; a UI distingue falha de carregamento de ausência real de registos e oferece retry manual.
- Verificação posterior: ambos os ficheiros na `main` contêm o estado de erro acessível e já não contêm o `return []` no catch que ocultava a falha.
- O estado combinado dos commits mostra apenas checks de deployment Vercel em falha por `build-rate-limit`; não foi possível observar um check CI de código através do endpoint de status consultado. Não classificar isto como falha de TypeScript/testes.
- Não existe execução local do projecto neste ambiente; typecheck, ESLint, Vitest e build permanecem pendentes de workflow CI.
- Próxima revisão: os endpoints são paginados (`createPaginatedResponse`), mas as páginas fazem paginação local e não enviam parâmetros de página/limite; verificar o limite predefinido e corrigir a paginação para não omitir dados.


## Auditoria P0 — concorrência na confirmação de entregas (18/11/2026)

- Revisão de `src/app/api/admin/entregas-saldo/route.ts` identificou que o handler PATCH lê a entrega e valida `estado === 'solicitado'` antes da transacção; executa os dois updates de saldo e os dois registos de transacção dentro de `prisma.$transaction`, mas só depois actualiza `EntregaSaldo.estado` fora da transacção.
- Risco: pedidos concorrentes podem passar ambos na validação inicial e executar transferências duplicadas antes de a entrega mudar de estado. Trata-se de risco de integridade financeira P0, não de um problema de interface.
- Não foi alterado o fluxo financeiro nesta ronda: a correcção exige transição condicional/claim atómico e teste real-DB de concorrência para não introduzir inconsistências em dinheiro.
- A tarefa foi adicionada ao TODO como prioridade máxima, com critérios de aceitação de exactamente uma transferência e rollback integral.


## Correcção P0 — atomicidade de entregas de saldo (18/11/2026)

- A auditoria confirmou que o PATCH de `/api/admin/entregas-saldo` transferia saldo dentro de uma transacção, mas actualizava o estado da entrega fora dela. Isto permitia double-spend em confirmações concorrentes.
- Criado `src/lib/entrega-saldo.ts`: claim condicional da transição, débito com guarda `saldo >= valor`, crédito ao administrador e criação dos dois movimentos financeiros passam a ocorrer na mesma transacção.
- O estado só é considerado confirmado se a transferência e os lançamentos forem todos concluídos; falha de saldo provoca rollback integral.
- As transições confirmar/rejeitar/concluir são condicionais ao estado de origem. Repetição/conflito de estado devolve HTTP 409; saldo insuficiente devolve HTTP 400.
- `executeWithRetry` passou a reconhecer conflitos/deadlocks Prisma e bloqueios SQLite, com limite de três tentativas.
- Adicionado teste real-DB `src/__tests__/integration/real-db/entregas-saldo.test.ts`: duas confirmações simultâneas (exactamente uma deve vencer), rollback por saldo insuficiente e rejeição repetida sem movimentos financeiros.
- Commits de implementação: `b0d24d1`, `76c9292`, `0b66635`, `0fa2098`, `bc9b59a`, `3988145`, `5a591a7`, `b6e69a6`, `9e42fac`.
- Validação ainda pendente: não existe execução npm/Prisma local neste ambiente; o endpoint de estado consultado apenas expõe checks Vercel, que estão a falhar por quota de deployments. É necessário confirmar o workflow CI do último commit para avaliar typecheck, Vitest, ESLint e build.


## Continuação — auditoria de entregas de saldo e CI (18/11/2026)

### Estado real do CI do commit `66c5ade98ef3a0f8be604a8b6c098303b83b8619`

- O workflow `CI — Lint, Typecheck & Tests` terminou com falha global.
- O job `ci` passou: geração Prisma, TypeScript, Vitest, build Next.js, preparação/seed SQLite e Playwright E2E.
- O job `lint` falhou com 136 erros e 1312 avisos. As regras React Hooks/Compiler apontam sobretudo `setState` síncrono em efeitos, referências antes da declaração, funções impuras durante render e memoização não preservada. São problemas de código a corrigir gradualmente; não se deve desligar as regras.
- O workflow `Security Audit` falhou em `npm audit --omit=dev --audit-level=high`: 4 vulnerabilidades altas (Zod abaixo de 4.6.6, incluindo dependência transitiva via `@vercel/blob`/`@vercel/oidc`). As vulnerabilidades de `glob`/`minimatch` são moderadas e têm correção não-major indicada pelo npm. Não aplicar `--force` sem avaliar a migração Zod 4.
- Vercel continua a recusar deployments por `build-rate-limit`; esta falha é quota externa, não resultado de compilação.

### Alterações desta continuação

- A revisão do PATCH de entregas revelou ausência de auditoria persistente na operação financeira. A transição agora cria `AuditLog` dentro da mesma transação que altera o estado, debita/credita saldos e cria os movimentos financeiros.
- A auditoria regista actor, aldeia, ação, recurso, IP, User-Agent limitado a 500 caracteres e metadados de estado/valor. Se a operação falhar, o AuditLog também sofre rollback.
- PATCH passa a aceitar apenas administradores de aldeia e super administradores, valida `entregaId`, ação e observações, e lê apenas `id`/`aldeiaId` na verificação prévia do âmbito.
- Os testes reais da BD foram ampliados para verificar auditoria única na confirmação, rollback da auditoria em saldo insuficiente e registo da rejeição. Uma revisão estática após o primeiro commit detetou desalinhamentos nos resultados de Promise.all e um actor em falta num cenário; estes pontos foram corrigidos antes da validação final.

### Próximas ações

1. Confirmar CI pós-commit e corrigir eventuais erros dos novos testes.
2. Corrigir o ESLint em pequenos grupos, começando por hooks e componentes com maior impacto funcional.
3. Isolar a migração Zod 4 e avaliar as APIs utilizadas, sobretudo nas dependências de produção.
4. Continuar auditoria de criação de pedidos de entrega e reconciliação de carteira/caixa/cofre.


### Reserva concorrente de saldo na criação de entregas

- A API antiga só subtraía entregas concluídas ao calcular o saldo disponível, permitindo ignorar pedidos pendentes/confirmados.
- O cálculo e a criação eram operações separadas; pedidos simultâneos podiam reservar o mesmo montante.
- Criado `src/lib/solicitar-entrega-saldo.ts`: adquire bloqueio de escrita na linha do vendedor, calcula o total de carregamentos confirmados menos entregas em estado solicitado/confirmado/concluído e cria pedido + AuditLog na mesma transação.
- O endpoint passa a validar papel vendedor, valor numérico positivo com no máximo duas casas decimais, observações limitadas e âmbito da aldeia; aplica retry a conflitos transitórios.
- Acrescentados testes reais-DB para duas solicitações concorrentes e para a dedução de reservas pendentes, cada cenário com vendedor isolado para evitar interferência de dados. A execução está pendente no CI do commit seguinte.


## Cofre — concorrência e rastreabilidade de depósitos (18/11/2026)

### Problemas encontrados

- `POST /api/cofre/pedido-deposito` verificava o saldo da caixa antes da transação e não considerava outros pedidos pendentes. Dois pedidos simultâneos podiam reservar o mesmo dinheiro.
- `PUT /api/cofre/pedido-deposito/[id]` lia o saldo da caixa e fazia o débito com decremento sem condição SQL `saldo >= valor`. Confirmações de pedidos diferentes podiam concorrer e criar saldo negativo.
- O AuditLog destes fluxos era escrito fora da transação através de `logAudit`, helper que absorve falhas; uma operação financeira podia ficar confirmada sem o registo de auditoria correspondente.
- Falhas de notificação após commit eram devolvidas como HTTP 500, levando o cliente a poder repetir uma operação que já tinha sido concluída.

### Correções aplicadas

- Criado `src/lib/cofre-deposit.ts` para centralizar criação e processamento de pedidos.
- Na criação por vendedor, a linha da caixa é atualizada dentro da transação para serializar pedidos concorrentes; o montante disponível desconta todos os pedidos pendentes do vendedor.
- Na confirmação, o pedido é reclamado condicionalmente (`estado = pendente`) e o débito da caixa usa `updateMany` com `saldo >= valor`. Se o saldo não chegar, toda a transação reverte, incluindo estado do pedido, movimentos, crédito no cofre e auditoria.
- Criação, confirmação e rejeição escrevem AuditLog dentro da mesma transação financeira.
- Notificações são executadas depois do commit e falhas são registadas sem transformar uma operação já confirmada numa resposta HTTP de erro.
- Adicionados testes reais de BD para reservas concorrentes e confirmações concorrentes de dois pedidos diferentes.

### Validação

- Os testes foram adicionados, mas ainda não executados no CI deste commit. O CI anterior `5ba8154` passou TypeScript, Vitest, build e Playwright; ESLint e Security Audit continuam a falhar. Vercel completou o build mas bloqueou a publicação por quota diária.


## Correção de isolamento da suite do cofre (18/11/2026)

- O CI do commit `de56f40` passou TypeScript, mas Vitest falhou em quatro assertions de saldo: os dois novos testes de concorrência foram colocados antes dos testes legados e creditaram 80€ no cofre partilhado, alterando os valores esperados (40€/25€).
- Causa confirmada no log do job: os testes antigos esperavam 40€ após o primeiro depósito e 25€ após o levantamento, mas receberam 120€ e 105€.
- Correção: mover os dois novos testes de concorrência para o fim do bloco `describe`, depois de todos os cenários que dependem do saldo inicial. Mantêm os seus próprios vendedores; o segundo cenário só altera o cofre depois das assertions antigas.
- TypeScript passou no CI anterior; a nova execução de Vitest ainda é necessária para validar a correção. ESLint e Security Audit continuam a falhar por dívida técnica e vulnerabilidades em dependências.


## Alinhamento da rota de confirmação de depósitos (18/11/2026)

- A auditoria cruzada de `AGENTS.md` com o código revelou uma contradição: a documentação proibia reutilizar `PUT /api/cofre/pedido-deposito/[id]`, mas os painéis admin e superadmin ainda a chamavam.
- Criada a rota dedicada `PUT /api/cofre/confirmar-deposito/[id]`, usando o helper transacional `processarPedidoDepositoCofre` já introduzido para claim condicional, débito protegido, crédito do cofre, movimentos e auditoria.
- Os dois painéis passaram a chamar a rota dedicada. A rota antiga foi reposta exactamente como estava no commit anterior e fica fora do fluxo activo, sem remover compatibilidade de forma abrupta.
- Actualizado `AGENTS.md` para indicar o caminho completo e eliminar a ambiguidade.
- CI do commit `12a20d2`: TypeScript passou; Vitest passou (53 ficheiros, 536 testes); build Next.js passou; SQLite e seed E2E passaram; Playwright passou (67 testes, 3 ignorados). ESLint falhou com 131 erros de React Hooks/Compiler e avisos. Security Audit falhou com 4 vulnerabilidades altas e 5 moderadas. Build Vercel passou, mas deploy bloqueado por quota diária.
- A rota nova e a migração dos painéis ainda aguardam CI próprio.


## Levantamentos do cofre — reserva e auditoria atómicas (18/11/2026)

- Commits directos na `main`: `f9a5ddb` (helper transacional), `881f077` (POST), `9996e79` (PUT), `3c82637` (testes reais-DB), `101dc50` e `a0dc3ba` (tipagem das notificações).
- `criarPedidoLevantamentoCofre` actualiza condicionalmente a linha do cofre antes de somar as reservas pendentes; valida o saldo disponível em cêntimos e grava pedido e AuditLog na mesma transação.
- `processarLevantamentoCofre` valida o escopo, reclama o pedido apenas se continuar pendente, debita com `saldo >= valor` e cria AuditLog dentro da mesma transação. Rejeitar liberta a reserva ao mudar o estado.
- Notificações passaram para depois do commit e são tratadas como best-effort.
- Adicionados quatro testes reais-DB: duas reservas concorrentes sobre saldo insuficiente; duas confirmações concorrentes; reserva libertada após rejeição; rollback de estado/saldo/auditoria quando a transação aborta.
- Validação deste conjunto ainda pendente: os commits foram enviados directamente para `main`, mas ainda não existe resultado CI observado para estes novos ficheiros. O run anterior `44382179150` do commit `00ef913` terminou com typecheck, Vitest, build, preparação SQLite, seed e Playwright aprovados (67 E2E aprovados, 3 ignorados); lint falhou com 136 erros e 1312 avisos.

## ESLint — grupos iniciais React Compiler/hooks (18/11/2026)

- `poio-da-vaca-ticket.tsx`: removida geração aleatória do número vencedor nos valores predefinidos e do número do bilhete durante render; o bilhete aceita agora `data.ticketNumber`, com fallback estável.
- `ultimate-raffle-ticket.tsx`: barras do código de barras geradas deterministicamente a partir do número do bilhete, evitando `Math.random()` durante render.
- `qr-scanner-modal.tsx`: callbacks de câmara estabilizados com `useCallback` e declarados antes do efeito; a stream é parada também quando o elemento de vídeo já não existe.
- `aldeia-wizard-modal.tsx`: callback de carregamento estabilizado e declarado antes do efeito.
- Não foram desactivadas regras ESLint. A redução efectiva só será registada após o novo job lint.

## Próximas verificações

- Confirmar CI dos commits de levantamentos e do primeiro grupo ESLint; corrigir quaisquer regressões antes de iniciar outro grupo.
- Auditar chamadas Zod e a árvore de dependências antes de qualquer alteração major.
- Continuar revisão de pagamentos, carteiras, caixas, cofres e reconciliação com testes de invariantes financeiros.


## Auditoria inicial de pagamentos e carteiras (18/11/2026)

- Criado `docs/AUDITORIA-PAGAMENTOS-CARTEIRAS-RECONCILIACAO.md` com riscos P0/P1 e plano de implementação.
- Stripe: os hooks de compra enviam jogoId sem metadata.tipo, mas o webhook só executa o ramo de participação quando tipo=participacao; existe risco de sessão paga sem criação da participação. O preço do jogo também não é comparado com o valor pedido no servidor.
- MB WAY: os hooks iniciam o pagamento antes de criar a participação e não enviam participacaoId; a rota só grava referenciaPagamento quando esse ID é fornecido. O webhook pode não encontrar a participação e terminar o evento como concluído.
- GET de estado Stripe/MB WAY altera estadoPagamento sem executar o fluxo financeiro completo, podendo antecipar o webhook e omitir cashback.
- Webhooks: claimWebhookEvent trata qualquer P2002 como duplicado, mesmo quando o evento anterior ficou failed; carregamento MB WAY sem registo correspondente regressa silenciosamente e o webhook é marcado concluído.
- Carteira: a entrega de saldo do vendedor verifica saldo antes da transacção e debita sem guarda SQL; ajustes manuais notificam depois do commit sem best-effort; carregamentos com vendedor aceitam IDs do body sem validação suficiente de pertença à aldeia.
- Estas conclusões são auditoria estática de código. Nenhuma destas correcções financeiras foi aplicada nesta fase; implementar com serviços de domínio e testes real-DB antes de alterar os fluxos.
- Estado de validação dos commits recentes: o CI de `00ef913` foi confirmado verde no job principal (67 E2E aprovados, 3 ignorados), mas ainda não foi possível obter pelo conector a lista de runs push associada aos novos commits. Não declarar os novos testes/alterações ESLint validados até consultar o CI correspondente.


## Pagamentos Stripe/MB WAY — consultas sem efeitos financeiros (18/11/2026)

- Commits directos na `main`: `7fb2c12` e `706f8e7` removem mutações dos GET Stripe/MB WAY; `cb3c343` classifica o tipo Stripe no servidor; `ee59a5b` acrescenta testes; `a324505` corrige unidade do montante na página de sucesso; `242f82e`, `239b5e4` e `576b7b5` reforçam classificação e removem associação por ID arbitrário; `998581a` testa metadados forjados.
- GET Stripe agora é read-only e só divulga a sessão quando `session.metadata.userId` corresponde ao utilizador autenticado.
- GET MB WAY confirma ownership da participação/carregamento e devolve o estado do fornecedor sem actualizar `Participacao` ou saldos. A confirmação financeira permanece no webhook assinado.
- POST Stripe deriva `tipo` no servidor a partir do `jogoId` ou do tipo de carregamento; os metadados do cliente são filtrados e não são propagados dados pessoais/IDs arbitrários de participação.
- Página `/pagamento/sucesso` passa a apresentar o montante em euros sem divisão dupla.
- Novo teste `src/__tests__/unit/payment-status-readonly.test.ts`: cobre os dois GET, ownership Stripe, classificação e filtragem de metadados no POST Stripe. Execução ainda pendente; não assumir aprovação.
- Limitações ainda abertas: MB WAY continua a iniciar pagamento antes de criar participação em alguns hooks, pelo que falta ligar a participação à referência externa; o webhook Stripe ainda precisa de validar preço oficial/quantidade e estado pago. Não marcar os fluxos de pagamento como concluídos.


## Webhooks — retry recuperável e protecção por referência (18/11/2026)

- Commits directos na `main`: `685f01c` (retry condicional de eventos failed), `64c69a0` e `5a36951` (testes unitários e real-DB), `d2a8a51` (classificação MB WAY por registos internos), `cdc5359` (Stripe payment_status/moeda/montante e referência de sessão), `225964e` (documentação do helper), `23aa495` (AGENTS actualizado).
- `claimWebhookEvent` recupera apenas estado `failed` com compare-and-swap; duas tentativas concorrentes não conseguem reclamar o mesmo evento. `processing`/`completed` continuam a ser duplicados.
- MB WAY deixa de confiar no `tipo` do callback para decidir o destino financeiro: consulta registo de carregamento ou participação pela referência; ausência/ambiguidade falha e fica registada como `failed` em vez de sucesso silencioso.
- Stripe webhook rejeita sessões não pagas, moeda diferente de EUR e montante nulo/zero; cada participação criada recebe a `session.id` como `referenciaPagamento`, permitindo detectar replay por outra `event.id`.
- Testes unitários e real-DB adicionados para retry de eventos falhados. Ainda sem validação CI observada. Os checks de commit consultados expõem apenas os três contextos Vercel, todos bloqueados por `build-rate-limit`; não há resultado visível de TypeScript/Vitest.
- MB WAY continua com risco de associação incompleta: os hooks ainda não associam de forma fiável o `transactionId` à participação; o trabalho seguinte deve introduzir intenção persistida, ownership e cancelamento/libertação de stock.


## Revisão final do ciclo de webhooks (18/11/2026)

- Commits adicionais: `cdc5359` (Stripe exige sessão paga/EUR/montante positivo e deduplica participações por `session.id`), `d2a8a51` (MB WAY classifica por registos internos e falha em referências inexistentes/ambíguas), `225964e` (comentário do helper), `23aa495` (AGENTS com semântica de retry e rota activa), `aee9782` (mensagem de sucesso sem prometer crédito antecipado).
- A página de sucesso Stripe já não afirma que o saldo foi creditado apenas porque o fornecedor indica `paid`; a mensagem distingue confirmação externa de processamento interno.
- Estado do branch: `main`. Os status checks consultados para os commits de código expõem apenas os três deployments Vercel, todos falhados por `build-rate-limit`; a consulta disponível não devolveu jobs GitHub Actions de CI para estes commits. Não foi possível executar npm/Vitest/Playwright localmente através das ferramentas disponíveis.
- Estado das alterações financeiras deste ciclo: **corrigidas, por validar**. Não anunciar pagamentos prontos nem testes aprovados.


## Continuação — associação MB WAY estrita (18/11/2026)

### Alteração aplicada na main

- Commit: `3d71a310b2a18cc83be836f1df73a28b07911555`.
- `src/app/api/mbway/webhook/route.ts`: removida a procura alternativa de `transactionId` dentro de `dadosParticipacao`; a confirmação de uma participação exige agora correspondência exacta em `referenciaPagamento`.
- Motivo: impedir colisões e associação com conteúdo JSON controlado pelo cliente. A rota já valida previamente a existência de uma participação por referência dedicada e falha em referências inexistentes/ambíguas.
- O fluxo de criação de participação continua por corrigir: os hooks observados iniciam MB WAY antes de criar a participação e não enviam `participacaoId`. Não foi criada uma intenção de pagamento nem alterado o schema nesta alteração.
- Validação: não foi possível executar npm, TypeScript, Vitest ou Playwright através do ambiente disponível. A alteração fica **por validar** até CI fornecer evidência.
- Próxima tarefa P0: desenhar e implementar a associação transaccional intenção → transactionId → participação, considerando os vários tipos de jogo, preço/quantidade, stock e callbacks antecipados.


## Continuação — referência dedicada para carregamentos MB WAY (18/11/2026)

- Commit de código: `84f67d2e2ab1d972a5a9da517530b06c7d4ad665`.
- `src/app/api/mbway/webhook/route.ts`: `processCarregamento` deixou de pesquisar as últimas 50 transacções e comparar `dadosAdicionais.transactionId`. Agora exige `tipo = carregamento_saldo` e correspondência exacta em `referencia`.
- A validação do montante e o processamento usam agora a mesma chave interna de associação. Isto evita que um callback passe a validação por uma referência dedicada e seja depois associado por uma segunda via mais permissiva.
- Não foi introduzida alteração ao schema Prisma.
- Validação: sem execução local de npm/Vitest/TypeScript/Playwright neste ambiente. O commit fica por validar até existir CI executado.
- P0 permanece: persistir a intenção/participação antes da chamada ao fornecedor e tratar a janela entre a resposta do fornecedor, a gravação da referência e o webhook antecipado.


## MB WAY — referências ambíguas no endpoint de estado (18/11/2026)

- Commit `a373fdcfdfe920a7ffdb1f50afc9b8bb6f19c959`: o GET de estado deixou de aceitar uma referência que exista simultaneamente como participação e carregamento. Exige agora um único registo interno e ownership exacto.
- Commit `28288d4db1b262e8c6a1680258a226b6f19e76da`: dois testes unitários novos cobrem referências duplicadas entre modelos e referências associadas a proprietários diferentes. Em ambos os cenários, a rota deve responder 404 sem consultar o fornecedor.
- Documentação actualizada no commit `78fa2bb8c62da8199b8732652ef3a59a4fb24fbe`.
- Não foi possível executar Vitest, TypeScript ou Playwright neste ambiente. Os testes foram adicionados, mas o comportamento permanece **por validar** até CI fornecer evidência.
- O fluxo de criação tardia da participação e a janela de callback antecipado continuam como P0; esta alteração apenas fecha a divulgação do estado externo em referências ambíguas.


## MB WAY — fail-closed para cobranças sem associação (18/11/2026)

- Commit `8006d4af1316c41742ad46cffc830c5a06b16209`: `POST /api/pagamentos/mbway` passou a exigir `participacaoId` para pagamentos de jogo; apenas carregamentos de saldo podem ser iniciados sem participação e têm de declarar `tipo=carregamento_saldo`. Combinações ambíguas são rejeitadas antes da chamada ao fornecedor.
- Commit `336dbb1ada163e12bd9ad6572d6a1af6c84af578`: dois testes unitários cobrem ausência de associação e mistura de carregamento com participação. As asserções verificam que `initiatePayment` não é chamado.
- Impacto funcional deliberado: os callsites de jogos que ainda iniciam MB WAY sem `participacaoId` deixam de conseguir iniciar uma cobrança. Isto evita cobrar um utilizador sem registo interno que o webhook possa confirmar; é necessário migrar os fluxos de jogo de forma transaccional antes de reactivar MB WAY nesses ecrãs.
- Não foi alterado o schema Prisma. A janela de callback antecipado e o registo de carregamento criado após a resposta do fornecedor continuam por resolver.
- Validação: não foi possível executar npm/Vitest/TypeScript/Playwright neste ambiente. A alteração está **corrigida, por validar**.


## Cofre — isolamento de depósitos e segregação de funções em levantamentos (30/11/2026)

- [x] Commits `82e4f2a`, `88fc346` e `f14c76a` aplicaram contexto RBAC às rotas do cofre, validação do tenant no processamento de depósitos e resposta HTTP 403 para depósitos fora do âmbito.
- [x] Commit `17f26db` moveu a proibição de auto-aprovação de levantamentos para o serviço financeiro, bloqueando a confirmação pelo próprio criador mesmo se o helper for chamado fora da rota.
- [x] Commit `558265e` isolou os novos cenários de teste em aldeias próprias e acrescentou testes real-DB para libertação de reservas após rejeição e bloqueio de auto-aprovação.
- [ ] CI, lint, build, testes real-DB e Security Audit do HEAD `558265e` ainda sem resultado final observado. Não declarar esta fase validada.
- [ ] Próximo: validar reconciliação com duas aldeias, testar concorrência real de confirmação de levantamentos e rever consistência entre saldos e movimentos.


## Reconciliação do cofre — correcção dos totais (30/11/2026)

- [x] A auditoria identificou que a reconciliação do vendedor subtraía depósitos, mas não pagamentos de prémios em dinheiro (`PAGO_AO_JOGADOR`). O saldo esperado passa a considerar recebimentos menos depósitos, pagamentos ao jogador e movimentos `LEVANTAMENTO_COFRE`.
- [x] O total apresentado como depósitos do cofre passa a incluir apenas movimentos confirmados do tipo `deposito`; levantamentos confirmados deixam de ser somados como depósitos.
- [x] Criadas funções de cálculo isoladas e testes unitários para estes invariantes.
- [ ] Testes unitários e CI ainda não executados/confirmados neste ambiente; workflows do HEAD actual em curso.
- [ ] Falta teste de integração da rota de reconciliação com duas aldeias, incluindo prova de que uma conta local não recebe movimentos da outra aldeia.
- [ ] Conflito de política a resolver: `AGENTS.md` documenta auto-aprovação permitida quando só existe um administrador; o serviço actual bloqueia sempre a auto-aprovação. A política não deve ser alterada silenciosamente.


## Política de aprovação e validação real-DB dos levantamentos (30/11/2026)

- [x] Resolvida a divergência com `AGENTS.md`: o criador pode auto-aprovar apenas quando existe exactamente um administrador activo da aldeia; com mais de um administrador, a auto-aprovação é bloqueada no serviço.
- [x] Acrescentado teste real-DB para impedir auto-aprovação quando existem vários administradores.
- [x] A CI do HEAD anterior `2b73f4a` revelou duas falhas reais em `cofre-withdrawal.test.ts`: os testes de concorrência e rollback estavam a ser bloqueados pela regra absoluta de auto-aprovação. A correcção foi submetida em `94c250b`; aguardar nova CI para confirmar.
- [x] Confirmado na rota de reconciliação que as transacções da cashbox são carregadas sem `take`/limite de histórico; a apresentação corta apenas a lista devolvida a 20 itens. A hipótese anterior de truncagem da consulta à BD não se confirmou.
- [ ] Falta teste de integração da rota de reconciliação com duas aldeias e prova de isolamento por tenant.
- [ ] Aguardar resultados de CI, Security Audit e deploy automático do novo HEAD.

 
## Continuação e registo mestre de tarefas — 30/11/2026

- Criado no topo de `TODO.md` um registo mestre que separa auditorias concluídas, correcções implementadas, tarefas corrigidas por validar e trabalho ainda pendente. As secções antigas foram preservadas como histórico para evitar perda de rastreabilidade.
- Revalidados `AGENTS.md`, `ANALISE_CRITICA_PROMPT.md`, `PROMPT_CONCLUSAO_AUTONOMA.md`, `TODO.md`, `PROGRESS.md`, HEAD e workflows antes de alterar.
- CI do HEAD `c86eeba`: 559 testes passaram e 1 falhou; a falha era uma expectativa antiga que contradizia a regra documentada de auto-aprovação quando há apenas um administrador. Lint: 132 erros/1326 avisos. Security Audit: 9 vulnerabilidades (5 moderadas/4 altas).
- Corrigido o teste legado para criar dois administradores no cenário que espera bloqueio; acrescentado teste real-DB positivo para auto-aprovação com um único administrador. Alterações em `cofre-flow.test.ts` e `cofre-withdrawal.test.ts`, ainda por validar pela CI seguinte.
- Os três testes unitários de reconciliação passaram no run `46412961499`.
- Próxima tarefa após validação: teste real-DB de isolamento da rota de reconciliação entre duas aldeias; depois continuar inventário A03 sem repetir endpoints já analisados.


---

# Validação fechada — 30/11/2026

- HEAD de código validado: `b2e3e9b0d017955d25a7ae6ca7c28c690062e755`.
- CI job `ci`: **sucesso**. TypeScript passou; Vitest: **57 ficheiros / 564 testes passaram**; build Next.js passou; preparação SQLite e seed passaram.
- Playwright E2E: **67 passaram / 3 ignorados**.
- `cofre-reconciliacao-route.test.ts`: os três cenários passaram (isolamento por aldeia, rejeição de tenant diferente e agregação global Super Admin). Limitação explícita: `requirePermission` está mockado; não é prova de autorização real RBAC.
- `cofre-withdrawal.test.ts`: os testes real-DB de reservas concorrentes, auto-aprovação por cardinalidade de administradores e duas aprovações concorrentes passaram. Não foi criado teste duplicado.
- ESLint: **falhou — 132 erros / 1339 avisos**.
- Security Audit: **falhou — 9 vulnerabilidades de produção (5 moderadas, 4 altas)**. O relatório identifica `glob`/`minimatch` com correcção disponível via `npm audit fix` e Zod <4.6.6, cuja correcção proposta instala Zod 4.6.7 e é breaking.
- Deploy Vercel: **falhou por quota** `api-deployments-free-per-day`; sem novo deployment.
- Próxima sequência: corrigir lint por grupos sem desactivar regras; resolver dependências com testes e revisão de compatibilidade; continuar A03 e corrigir findings P0 de autenticação/pagamentos. Antes de declarar o teste de reconciliação como prova completa de RBAC, adicionar cobertura que use o serviço real de autorização.


## A01-MFA-ATOMIC-01 — 30/11/2026

- Baseline consultada antes da alteração: main `0b8ade4d6b0ad3a71b118c0f69daed3493e73d68`; a referência histórica no TODO/PROGRESS estava desactualizada.
- A rota consumia TOTP/backup code e activava MFA antes de chamar `consumeMfaChallenge`, sem transacção comum.
- Implementada `completeMfaChallenge` em `src/lib/mfa-challenge.ts`. Factor e registo `RateLimit` do desafio passam a ser alterados na mesma transacção Prisma.
- Se o desafio já tiver sido consumido, a transacção aborta e repõe o factor. Um factor inválido não consome o desafio nem altera o factor.
- Setup inicial: validação TOTP, activação e persistência dos hashes de backup codes são transaccionais. Os códigos em claro só são devolvidos após commit.
- A rota só chama `generateToken` e `generateRefreshToken` depois de a transacção terminar com sucesso.
- Adicionado job CI com PostgreSQL 16 e testes de integração para concorrência TOTP vs backup code, factor inválido, setup e rollback.
- Validação local não executada: o ambiente GitHub usado para edição não disponibiliza terminal. Resultados de CI ainda não observados; estado **implementado, por validar**.
- OAuth Google/Apple e revogação geral de sessões não foram alterados e continuam pendentes.


## POS-03 — preparação de testes PostgreSQL 16 (01/12/2026)

- Baseline de trabalho: `bb43896a5debc77959b1647dcb243c1a9c0a37d6`; comparação com `main` confirmou a mesma referência.
- Criada a branch isolada `test/pos-03-postgres-characterization`; a `main` não foi alterada.
- Criado `src/__tests__/integration/postgres/pos-characterization.test.ts` com fixtures reais Prisma e chamadas ao handler HTTP de `POST /api/participacoes`.
- Cenários: concorrência de vendas de números distintos; disputa pelo mesmo número; débito concorrente de carteira/cashback; repetição após resposta perdida; isolamento entre aldeias; pagamento MB WAY pendente sem crédito na caixa.
- O cenário de repetição demonstra intencionalmente a lacuna actual: a mesma chave no cabeçalho não é interpretada pela rota, pelo que a repetição de uma raspadinha cria uma segunda venda. Não é uma aprovação da idempotência.
- Actualizado `.github/workflows/ci.yml` para executar a suite no serviço PostgreSQL 16 já existente.
- Criado `docs/POS-03-POSTGRESQL-TEST-PLAN.md` com âmbito, cenários e limitações.
- Nenhum ficheiro de produção, schema Prisma ou migration foi alterado.
- Execução local não realizada: este ambiente de edição GitHub não disponibiliza terminal nem instância PostgreSQL. Resultado CI ainda pendente; estado **preparado, por validar**.
- A entidade `PosOperation`, idempotência server-side e recuperação de pagamentos externos não podem ser testadas como funcionalidade existente antes das fases de schema/API.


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


### Reutilização do plano Zod existente — verificação complementar (01/12/2026)

- [x] Encontrado e lido `docs/PLANO-MIGRACAO-ZOD4.md` (já existente na `main`, SHA `95077f31ae59f97aa6c88b1382da140c40bffb0d`). O documento já contém inventário inicial, riscos de `error.errors`/ `error.issues`, `error.flatten()`, `z.record`, enums, compatibilidade do resolver e sequência de migração.
- [x] Confirmada a cópia aninhada `@vercel/cli-config/node_modules/zod@4.1.11` no lockfile, além de `node_modules/zod@3.25.76`; ambas ficam abaixo da versão corrigida mínima 4.6.6.
- [x] Confirmada a cadeia no lockfile: `@vercel/blob@2.9.0 → @vercel/oidc@3.8.10 → @vercel/cli-config@0.3.1 → zod@4.1.11`. A versão declarada em package.json é range `^2.8.2`, resolvida actualmente para 2.9.0.
- [x] A pesquisa de código localizou imports de Zod nas rotas de aldeias/membros e em `src/lib/validations.ts`; o plano anterior é útil mas a pesquisa GitHub devolveu resultados parciais e não substitui inventário completo de todos os imports/consumidores.
- [ ] Actualizar o plano existente em vez de criar um segundo plano concorrente; validar se o upgrade de `@vercel/blob` remove a cópia aninhada e migrar a dependência directa da aplicação para Zod >=4.6.6 em lote controlado.
- [ ] A ferramenta GitHub não disponibiliza terminal/npm nesta sessão. Não é possível gerar lockfile de forma fiável nem executar testes locais; não serão inventadas versões corrigidas nem integridades npm.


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


## POS-03 — auditoria do schema Prisma e estratégia de migrations (01/12/2026)

Foi concluída a leitura estática do schema, das migrations e dos workflows de CI/deploy na branch `security/dependency-remediation`.

### Findings confirmados

- O repositório versiona apenas `prisma/schema.prisma`, com provider SQLite. O schema PostgreSQL é gerado em CI por `scripts/gen-postgres-schema.js`, que altera apenas o provider.
- A CI PostgreSQL gera o schema derivado, executa `prisma generate --schema=...` e `prisma db push --schema=...`; não testa a cadeia de migrations.
- O workflow de deploy executa `prisma generate` e `prisma db push` sem indicar `schema.postgres.prisma` e não executa `prisma migrate deploy`. O provider efectivo da BD de produção e o schema usado no deploy precisam de confirmação operacional; não se inferem a partir de segredos.
- `migration_lock.toml` declara PostgreSQL enquanto `schema.prisma` declara SQLite.
- As migrations `20260504172718_add_numero_vendido` e `20260528222901_add_tombola_fields` contêm ambas a criação de `UserRole` e `users`, sem guards para evitar duplicação. Aplicadas sequencialmente numa BD vazia, a segunda falharia por objectos já existentes.
- As migrations-base analisadas não criam `webhook_events`, apesar do modelo `WebhookEvent` existir no schema actual. O histórico versionado não representa integralmente o estado actual.
- `Participacao.userId` é opcional; a rota admite compras anónimas com dados de contacto. A futura operação idempotente terá de suportar actor sem conta e impedir replay não autorizado.
- `WebhookEvent` já tem unicidade `provider + eventId`, mas não resolve idempotência da venda nem callbacks antecipados sem referência persistida.

### Artefacto

Criado `docs/POS-03-SCHEMA-MIGRATIONS-AUDIT.md` com a evidência, implicações e sequência recomendada.

### Decisão técnica provisória

Não criar ainda `PosOperation` nem migration. Primeiro confirmar o provider/schema efectivo em produção, inventariar o estado de `_prisma_migrations` com acesso controlado e escolher uma estratégia única de evolução de BD: `db push` formalmente governado ou migrations reconciliadas com baseline. Não executar `migrate deploy` com o histórico actual.

### Limites

Auditoria estática via GitHub. Não houve ligação à BD real, leitura de segredos, execução Prisma CLI, SQL, build ou testes. Não foram alterados schema, migrations, endpoints ou código de produção. POS-03 continua aberta e POS-04 bloqueada.


## POS-03 — consulta read-only da Neon (01/12/2026)

Foi possível avançar da auditoria estática para a inspecção read-only do projecto Neon com nome `aldeias-games`.

- Projecto `cold-hill-52744899`; branch default `main` (`br-patient-pond-abyxtlgb`); base `neondb`.
- Servidor observado PostgreSQL 15.20, não 16. A CI PostgreSQL 16 não cobre exactamente a versão observada.
- `public._prisma_migrations` contém um único registo concluído: `20260528222901_add_tombola_fields`. A migration `20260504172718_add_numero_vendido` não consta do histórico aplicado observado.
- Catálogo: 52 tabelas e 548 colunas. Existem `webhook_events`, `participacoes` e `vendedor_cashbox_transactions`; `pos_operations` não existe.
- A duplicação entre ficheiros de migration continua a ser risco para uma instalação sequencial limpa, mas não significa que ambas tenham sido aplicadas na base observada. O estado real inclui objectos além do baseline registado; `db push` posterior é uma hipótese plausível, ainda não confirmada.
- O nome do projecto Neon coincide com o repositório, mas a associação à DATABASE_URL efectiva de produção ainda precisa de confirmação no deploy. Nenhum segredo foi consultado.

A documentação de auditoria foi complementada com estes dados e com a correcção explícita das conclusões que a inspecção real altera. Todas as consultas foram de catálogo/SELECT read-only. Não foram criadas branches Neon, executados DDL/DML, nem alterados dados ou schema.

### Próximos passos

1. Confirmar o alvo Neon no ambiente de deploy sem expor credenciais.
2. Comparar checksum da única migration aplicada com o ficheiro versionado.
3. Gerar diff entre schema Prisma esperado e catálogo real numa branch Neon descartável.
4. Incluir PostgreSQL 15 na validação ou decidir migração planeada para 16.
5. Só depois escolher e implementar uma estratégia de evolução; não executar `migrate deploy`/ `migrate resolve` com o estado actual.

POS-03 continua aberta; POS-04 bloqueada.


## POS-03 — checksum e comparação do schema Neon (01/12/2026)

### Checksum

Comparado SHA-256 do conteúdo UTF-8 de `20260528222901_add_tombola_fields/migration.sql` com o checksum guardado em `public._prisma_migrations`. Correspondência exacta: `c04bd88708bf699323c0c18fb765fc29b1d9c06c951602915c8e26c648c65a74`.

### Associação ao deploy

A ligação Vercel disponível não apresenta projectos Git ligados ao repositório nem deployments visíveis. Isto não permite concluir que não exista deploy; a aplicação pode estar noutra equipa/conta. A relação entre o projecto Neon `aldeias-games` e a DATABASE_URL efectiva continua por confirmar. Não foram lidos segredos nem valores de env.

### Drift confirmado

Comparação de tabelas: os 48 modelos Prisma têm tabela correspondente na Neon; as quatro tabelas extra são internas/junções Prisma. Comparação de colunas identificou quatro colunas esperadas pelo schema mas ausentes na Neon:

- `two_factor_auths.lastUsedToken`
- `two_factor_auths.backupCodes`
- `jogos.clientSeedCommit`
- `sorteios.clientSeedCommit`

As três tabelas foram descritas individualmente e as ausências confirmadas. Há colunas extra que correspondem a campos enum e que exigem parser/diff completo antes de qualquer conclusão adicional.

### Segurança e limites

Não executar `prisma db push` na branch default para corrigir este drift. Os campos 2FA ausentes são prioritários; os campos de seed podem afectar verificabilidade dos sorteios. Falta comparar tipos, defaults, índices, constraints, FKs e enums. Não foi criada branch Neon temporária porque não havia plano autorizado para a sua eliminação; todas as consultas foram read-only e a Neon ficou inalterada.

### Estado

- Checksum: confirmado.
- Relação Neon ↔ Vercel deploy: por confirmar.
- Drift de colunas: confirmado, quatro colunas em falta.
- Diff completo e ensaio isolado: pendentes.
- POS-03 aberta; POS-04 bloqueada.


## POS-03 — enum diff e pipeline de deploy (01/12/2026)

### Enum types

Comparados os 21 enums do schema Prisma com os 21 enums no catálogo PostgreSQL da Neon. Nomes e valores coincidem integralmente.

### Inventário do catálogo

Neon: 159 índices, 122 constraints, 73 foreign keys e 548 colunas. Estes totais ainda não constituem diff de equivalência com Prisma; comparação detalhada pendente.

### Risco P0 identificado no deploy

Leitura directa de `.github/workflows/deploy.yml` na main revelou que os comandos `prisma generate` e `prisma db push` não passam `--schema`. O schema default `prisma/schema.prisma` declara SQLite. A CI PostgreSQL gera `prisma/schema.postgres.prisma` e selecciona-o explicitamente, mas o deploy não o faz. Se a DATABASE_URL de produção for PostgreSQL, existe incompatibilidade de schema potencialmente bloqueante. O segredo não foi consultado e a associação Neon/deploy continua por confirmar.

Não foi executado o deploy nem alterado o workflow ou a Neon. Não corrigir apenas o argumento do schema e manter `db push` em produção enquanto o drift estiver por reconciliar. A evolução da BD deve ser separada do deploy da aplicação.

### Estado

- Enums: 21/21 correspondentes.
- Colunas em falta: quatro, conforme secção anterior.
- Índices/constraints/FKs: inventário disponível; diff semântico pendente.
- Workflow deploy: schema SQLite por omissão; tratar como bloqueio de deploy até resolução.
- POS-03 aberta; POS-04 bloqueada.
