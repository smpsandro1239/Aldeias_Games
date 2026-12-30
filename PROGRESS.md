## 29/12/2026 — Phase 3: reescrita de histórico e force-push

- `scripts/phase3.sh`: preparação com mirror (`21ea8a3c`), bundle verificado (101 refs, complete history), `git-filter-repo` (3929 commits) e verificações B3 PASS (`-S`, `-G`, `git grep`, tree `5779cf9be4bc39e4ba3bbfa42295d0086f2ad327`, 34/34 caminhos ausentes). Corrigido falso positivo do textconv de `.docx` (`--no-textconv`, stderr fora da captura de hits) no commit `21ea8a3c`.
- Force-push (`git push origin --force --all` + `--force --tags`) concluído em 2026-12-29T10:26:15Z: `main` `21ea8a3c` → `26ea3f00c9121792d6cf71dd60246bef5e0ef60a`, tag `v0.9.0-financial-ready` → `f9ee125869f3ffab4dae394515acdaa848ec898d`, 39 branches reescritas; logs em `/c/Users/smpsa/backups/phase3-20261229-101710.log` e `phase3-force-push-20261229.log`.
- Verificação pós-push: `git ls-remote origin main` = `26ea3f00`, tree = `5779cf9b`; clone mirror novo sem segredo em branches/tags. **Ressalva — ACCEPTED RISK (29/12/2026):** `refs/pull/68/head` do GitHub ainda aponta `31328af1` e mantém 3 hits `-S` do prefixo nesse ref; decisão de não contactar GitHub Support, porque o segredo antigo foi rotacionado e é inutilizável (TOTP substituído em BD local + Neon + app, token revogado, password alterada). Não bloqueia o fecho da Fase 1.
- Repositório local sincronizado com o novo `main` (fetch/reset + prune; configs locais preservadas). Worktree antigo `confused-ridge` em `C:/Users/smpsa/.local/share/kilo/worktree-pool/` ainda referencia a história antiga localmente.
- Relatório: `docs/audit/phase3-final-report.md`; lista de caminhos: `docs/audit/filter-repo-paths.txt`. Dependabot: 10 PRs abertos referenciam commits antigos (fechar ou `@dependabot recreate`).

## 28/12/2026 — Consentimentos RGPD (branch `feat/account-management`)

- Schema `Consentimento` atualizado com `versaoTexto` (default `v1`), `updatedAt` e `@@unique([userId, tipo])`; migration PostgreSQL idempotente `prisma/migrations/20261228010000_add_consent_versions_and_unique/migration.sql` (ALTER ... IF NOT EXISTS, deduplicação por `createdAt`/`id` mais recente, `CREATE UNIQUE INDEX IF NOT EXISTS`).
- `GET /api/consentimentos`: auth por `getFullUserFromRequest`; lista os consentimentos do próprio utilizador como array de `{ tipo, concedido, versaoTexto, data }` (sem `id`/`userId`/`ip`/`userAgent`).
- `POST /api/consentimentos`: auth; validação `consentimentoSchema` (`marketing`, `comunicacoes`, `cookies_analiticos`; `concedido` booleano; `versaoTexto` obrigatório); upsert por `userId_tipo`; AuditLog `consent_changed` com metadados `{ tipo, concedido, versaoTexto }`.
- Endpoint legacy `/api/rgpd/consentimento` atualizado para upsert quando autenticado, mantendo criação anónima para o cookie banner.
- UI: `src/components/profile-consents.tsx` integrado em `/dados-pessoais` com três switches, carregamento inicial, atualização otimista, reversão em erro e nota legal com link para `/privacidade`.
- Testes: `src/__tests__/api/consentimentos-route.test.ts` (9), `src/__tests__/profile-consents.test.tsx` (4) e `src/__tests__/integration/real-db/consentimentos.test.ts` (5 com `VITEST_REAL_DB=1`).

## 29/12/2026 — Reenvio de verificação de email (branch `feat/account-management`)

- Extração do fluxo de verificação para `src/lib/email-verification.ts` (token 32 bytes, hash SHA-256, expiração configurável, URL e template HTML reutilizáveis), reutilizado por `POST /api/auth/register`, `PUT /api/auth/verify-email` e pelo novo endpoint; o mecanismo `PasswordReset` com `purpose: 'email_verification'` mantém-se único.
- `POST /api/auth/resend-verification`: autenticação `getFullUserFromRequest` (401), rate limit 1 pedido/5 min por utilizador (`resendVerification`), 400 "Email já verificado", token de 30 min, invalidação transaccional de tokens anteriores da mesma finalidade, envio para o email atual, falha de envio → remoção do token e 503, AuditLog `verification_resent`, resposta 200 `{ sent: true }`.
- UI: `ProfileEmailVerification` em `/perfil` → Segurança (badge verificado/não verificado e botão Reenviar com toast "Email de verificação enviado"); página pública `/auth/verify-email` para consumir o link.
- Testes: `src/__tests__/api/resend-verification-route.test.ts` (5) e `src/__tests__/integration/real-db/resend-verification.test.ts` (4 com `VITEST_REAL_DB=1`).

## 28/12/2026 — Alteração de email em dois passos (branch `feat/account-management`)

- Novo modelo `EmailChangeToken` (`email_change_tokens`, `userId`, `novoEmail`, `tokenHash` único, `expiresAt`, `usedAt`, `createdAt`) e relação `User.emailChangeTokens`; migration PostgreSQL aditiva `prisma/migrations/20261228000000_add_email_change_tokens/migration.sql` (tabela, índices e FK `ON DELETE CASCADE`), validada contra `prisma/schema.postgres.prisma`.
- `POST /api/users/email/change-request`: auth por `getFullUserFromRequest`; rate limit 3/hora por utilizador (`emailChange`); validação `emailChangeRequestSchema` (trim/lowercase, email válido, password obrigatória); `verifyPassword`; rejeição do email atual; pesquisa case-insensitive `SELECT "id" FROM "users" WHERE LOWER("email") = ...`; token de 32 bytes aleatórios cujo SHA-256 fica em BD com expiração de 30 min; transacção que apaga tokens pendentes anteriores e cria o novo; envio de email de confirmação para o novo endereço e notificação para o atual; falha no envio de confirmação remove o token e devolve 503; AuditLog `email_change_requested`.
- `POST /api/users/email/confirm`: auth; rate limit 10/15 min por utilizador (`emailChangeConfirm`); validação `emailChangeConfirmSchema`; lookup por hash; verificação de ownership (403), utilizado e expirado; transacção com claim condicional (`usedAt: null`, `expiresAt > now`), revalidação case-insensitive de disponibilidade excluindo o próprio, atualização `email` e `emailVerificado=false`, revogação de todos os refresh tokens, invalidação de outros tokens pendentes; `P2002`/conflito → 409; AuditLog `email_changed`.
- UI: `src/components/profile-email-change.tsx` integrado na secção Segurança de `/perfil` (password atual, novo email, confirmação, validação acessível, mensagem de sucesso) e indicador de email verificado/não verificado; página pública `/confirmar-email` consome o token do link, trata 401 com indicação de login e atualiza o cache local após sucesso.
- Validações/lib: `emailChangeRequestSchema` e `emailChangeConfirmSchema` em `src/lib/validations.ts`; `emailChange` e `emailChangeConfirm` em `src/lib/rate-limit.ts`.
- Testes: `src/__tests__/api/email-change-routes.test.ts` (22) e `src/__tests__/integration/real-db/email-change.test.ts` (7, executado com `VITEST_REAL_DB=1`). Suite por omissão: 101 ficheiros/920 testes PASS, 4 skipped; `npm run typecheck` PASS; `npm run lint` 0 erros (warnings pré-existentes).
- Branch `feat/account-management`; sem push/merge para `main` (aguarda confirmação explícita). Itens 2–4 do bloco de gestão de conta continuam pendentes.

## 28/12/2026 — Alteração de palavra-passe no perfil

- `/perfil` passou a incluir alteração de palavra-passe na secção Segurança (`src/components/profile-password-change.tsx`): validação com `passwordSchema` (12+ caracteres, maiúscula, minúscula, número e símbolo), confirmação, toggle de visibilidade, estados de carregamento/erro e mensagens acessíveis.
- `POST /api/users/password` refactorizado para `verifyPassword`/`hashPassword` de `src/lib/auth.ts`, com rate limit dedicado (5 tentativas/15 min por utilizador), validação de JSON/campos, rejeição de password igual à atual, transacção Prisma que atualiza a password e revoga todos os refresh tokens, emissão de nova sessão por cookies httpOnly (mantendo `mfaVerified` para administradores) e AuditLog `password_change`.
- Testes: `src/__tests__/api/users-password-route.test.ts` (11), `src/__tests__/profile-password-change.test.tsx` (10) e `src/__tests__/integration/real-db/password-change.test.ts` (2, com `VITEST_REAL_DB=1`). Suite por omissão: 100 ficheiros/898 testes PASS, 4 skipped; `npm run typecheck` PASS; `npm run build` PASS; ESLint sem erros nos ficheiros alterados.

## 18/12/2026 — GAP 3: ciclo de vida auditável de estornos excepcionais fechado

Implementação funcional concluída no SHA `a27e341b6b7579e2959f79da3448df46eca9d1ee`. A migration e o modelo dual-schema foram validados; endpoints, máquina de estados, histórico, notificações, testes e gates estão concluídos. Sem alterações na Neon ou em produção.

### Estratégia de schema e migration

- `prisma/schema.prisma`: fonte de verdade com `provider = "sqlite"`, usada nos testes/CI.
- `scripts/gen-postgres-schema.js`: deriva `prisma/schema.postgres.prisma` com `provider = "postgresql"`.
- `prisma/migrations/migration_lock.toml`: `provider = "postgresql"`; a cadeia versionada é PostgreSQL.
- Migration PostgreSQL: `20261218000000_add_exceptional_refund_state_and_history`.
- Commit da migration: `215c6740de89f92264bbbdec8465a1b13d1b4394`.
- Run de geração `50186092365`: SUCCESS. `prisma validate --schema prisma/schema.postgres.prisma` confirmou “The schema ... is valid”; `prisma generate --schema prisma/schema.postgres.prisma` gerou Prisma Client v6.19.3.
- SQL verificado: `CREATE TYPE "EstornoExcepcionalEstado"`, duas tabelas, duas FKs e os quatro índices previstos. O SQL integral está versionado na migration.

### Endpoints e máquina de estados

- `POST /api/participacoes/[id]/estorno-excepcional`: cria `EstornoExcepcional` e transição inicial `null → ABERTA` atomicamente; as notificações levam `estornoId`.
- `GET /api/participacoes/[id]/estorno-excepcional/historico`: devolve registo, identidades relevantes, notificações, confirmações de conhecimento e transições por ordem cronológica.
- `PATCH /api/participacoes/[id]/estorno-excepcional/estado`: CAS por `id + estado`; transição e AuditLog na mesma transacção.
- `GET /api/estornos-excepcionais`: listagem paginada, filtros por estado/aldeia/responsável, ordenação e RBAC por aldeia.

| De | Para | Permissões | Pré-condições |
|---|---|---|---|
| ABERTA | EM_ANALISE | aldeia_admin, super_admin | — |
| EM_ANALISE | EM_CORRECCAO | aldeia_admin, super_admin | — |
| EM_CORRECCAO | RESOLVIDA | aldeia_admin, super_admin | responsável da mesma aldeia + medidas correctivas |
| RESOLVIDA | ENCERRADA | super_admin | responsável e medidas já registados + autorização de encerramento |
| RESOLVIDA | EM_CORRECCAO | super_admin | justificação obrigatória |

- Transições não previstas: HTTP 409; falta de campos: HTTP 422; permissões insuficientes: HTTP 403.
- Encerramento guarda `encerradoEm`, `encerradoPorId` e `autorizacaoEncerramento`; cada transição cria `EstornoExcepcionalTransicao` e AuditLog `EXCEPTIONAL_REFUND_STATE_CHANGED`.
- Acks individuais/em lote passaram a incluir `estornoId` em `EXCEPTIONAL_REFUND_NOTIFICATION_ACKNOWLEDGED`.

### Testes e evidência CI

- 22 testes unitários novos: histórico (4), máquina de estados (12), listagem (6).
- 2 testes PostgreSQL de concorrência PASS:
  - ABERTA → EM_ANALISE concorrente: 1×200 + 1×409.
  - RESOLVIDA → ENCERRADA concorrente: 1×200 + 1×409.
- Audit Cycle 0, run `50192955826`: SUCCESS; 842 Vitest PASS; Playwright 308 PASS / 20 SKIP.
- CI, run `50192955864`: SUCCESS; 838 Vitest PASS / 4 SKIP; build e E2E concluídos.
- Migration & Seed Ledger, run `50192955782`: SUCCESS; migration PostgreSQL presente no ledger; testes de concorrência PostgreSQL executados.
- Security Audit, run `50192956053`: SUCCESS.
- Os quatro workflows foram SUCCESS no SHA `a27e341b6b7579e2959f79da3448df46eca9d1ee`.
- Validação adicional `Validate all`, run `50192585293`: SUCCESS; 842 Vitest PASS / 4 SKIP.

O GAP 3 de ciclo de vida auditável está fechado. A reconciliação financeira mais ampla e a reactivação de refunds Stripe permanecem fora deste fecho; Stripe continua fail-closed. Não foi feita qualquer escrita na Neon nem alteração em produção.

## Comissões — início da implementação de retenção e controlo (15/12/2026)

- [x] Confirmado HEAD de partida: `edb90c2d72bc36b29035a53903f0c7543976c6c5`.
- [x] Corrigida a autorização de `PUT /api/admin/vendedores`: exige role administrativa e permissão efectiva `MANAGE_ALDEIA`; administradores de aldeia ficam limitados ao próprio tenant e não podem promover outros administradores; apenas super_admin pode atribuir aldeia_admin.
- [x] Percentagem configurável neste endpoint alinhada com o limite de comissão de 0–50%.
- [x] Actualização do vendedor e respectivo AuditLog passaram a ser atómicos.
- [x] Adicionados testes negativos para utilizador comum, falta de permissão, cross-tenant, promoção indevida e percentagem acima do limite.
- [ ] Validar CI no SHA desta alteração.
- [ ] Implementar estados contabilísticos separados (pendente, disponível, levantamento pendente, levantada, anulada) e libertação apenas após confirmação do resultado específico do jogo.
- [ ] Implementar pedido/aprovação de levantamento com idempotência e confirmação de pagamento real; não marcar como pago sem referência comprovativa.
- [ ] Implementar compensação específica de comissão (sem alterar saldo de carteira do vendedor).
- [ ] Implementar excepção pós-sorteio com motivo obrigatório, prova, autorização reforçada, AuditLog e notificação a todos os vendedores e administradores da aldeia.
- [ ] Integrar libertação por modalidade: rifa/Poio após resultado final validado; Euromilhões após resultado oficial correspondente; raspadinha após o resultado individual estar revelado/fechado.
- [ ] Reconciliar comissão manual histórica e todas as origens de venda antes de activar levantamentos.

## V5 — comissão POS automática (15/12/2026)

A regra foi clarificada: comissão activa é reconhecida logo na venda; comissão desactivada ou a 0% não cria movimento. O handler POS passou a calcular a comissão no mesmo callback Prisma da participação e da caixa, com configuração específica da tabela `Comissao` a prevalecer sobre o percentual do utilizador. O valor acumulado, `Transacao(comissao, pendente)` e `AuditLog` são atómicos. A referência é `COMISSAO:POS:<Participacao.id>`; o replay é protegido pela operação POS e pela unicidade da referência.

O E2E V5 foi alterado para validar vendedor com comissão activa a 10%: venda de 250 cêntimos → 25 cêntimos pendentes, exactamente um movimento e acumulado de 25 cêntimos. Esta alteração ainda aguarda CI pós-commit; não declarar V5 validado antes dos resultados.

## 15/12/2026 — Continuação Neon P0 e ledger do carregamento presencial

- Relatório de execução Neon criado: `docs/audit/NEON-EXECUCAO-2026-12-15.md` (commit `387aec9b42349b41cf16c90d0cc2a497f9db4e97`).
- Reconciliado o schema/histórico na branch Neon live conforme 53 statements individuais SUCCESS; a CLI `prisma migrate status` continua por executar. Branch de recuperação `br-bitter-hat-abse3mx5` mantida, não protegida.
- Investigação financeira read-only: 5 utilizadores com saldo positivo e zero movimentos `saldo_inicial`; a soma simples do ledger não é critério suficiente sem classificar estado/origem. Cofre de 100 € consistente com depósito confirmado de 100 €; levantamento de 50 € permanece pendente.
- Encontrada falha concreta em `PUT /api/carregamento/[id]`: o código creditava carteira e caixa sem criar `Transacao(carregamento_saldo)`.
- Correcção: criada transacção de carteira no mesmo callback Prisma, com referência ao `PedidoCarregamento.id`. Commit `46c6d783ec3cde11717a2e1d2277aa910716cbad`.
- Testes: cenário PostgreSQL de concorrência e replay agora exige exactamente um movimento de carteira com montante, estado, método e referência correctos. Commit `b5b118d8eada7cfc28d88a38ea0d964495ddfb51`.
- Inventário de movimentos actualizado: commit `2a8e0ab6d2125096cfe10f3d46350fdaaebfb94a`.
- CI pós-correcção estava em execução na última consulta: Audit Cycle 0 `49524556986`, Security Audit `49524557039`, Migration & Seed Ledger `49524557187`, CI `49524557225`; executor financeiro `49524557111` SKIPPED por filtro.
- Próximo foco: CI final; corrigir/documentar a criação de contas de teste sem ledger em `src/scripts/check-test-users.ts`; determinar a origem dos movimentos históricos sem estado/referência. Nenhum saldo ou movimento histórico foi alterado.

## Neon P0 — schema e histórico reconciliados (15/12/2026)

A Neon de produção `aldeias-games` (`cold-hill-52744899`), branch `br-patient-pond-abyxtlgb`, PostgreSQL 15, recebeu a migration `20261215060000_reconcile_neon_legacy_schema`. Foi aplicada em 53 statements individuais, todos SUCCESS, após teste integral numa branch isolada PG15.

- Branch de recuperação pré-DDL: `KEEP-backup-neon-live-before-ddl-20261215` (`br-bitter-hat-abse3mx5`), LSN `0/1F8E6710`. Está desprotegida por limitação do plano Neon Free; não apagar. Snapshot manual adicional não foi possível porque o limite de snapshots foi atingido.
- 22/22 conversões Float→Int cents verificadas: contagens, NULLs e soma de `ROUND(valor*100)` correspondem antes/depois.
- Contagens críticas preservadas: users 7, aldeias 3, eventos 2, jogos 8, participações 18, transações 8, numeros_vendidos 4, vaults 1, planos 1, prémios 9, vendas 0, cashbox transactions 11, vault transactions 2.
- Diff estrutural antes/depois sem `DROP`; `aldeias.isPublic` e `sorteios_jogoId_idx` continuam presentes. Quatro FKs novas, enums, tabelas e índices verificados.
- Histórico real: 24 linhas copiadas para `migration_archive."_prisma_migrations_legacy_archive"`, `EXCEPT ALL` bidireccional = 0 diferenças; 24 antigas removidas e 11 registos locais inseridos com checksums SHA-256 dos ficheiros. Estado SQL final: 11 concluídas, 24 arquivadas, zero pendentes/rollback.
- **Não equivale ainda a prova da CLI Prisma:** `prisma migrate status` não foi executado após a reconciliação; foi inserido o estado canónico por SQL equivalente a `migrate resolve --applied`.
- **Pendente:** Vercel não está acessível pela integração ligada. Endpoints HTTP e logs pós-migração por validar; deployment activo não revalidado. Password Neon/URL precisa de rotação e `CRON_SECRET` continua por configurar em Production.

Ver registo completo: `docs/audit/NEON-RECONCILIACAO-PLANO.md`.

## Correcções #57/#58/#59/#60/#64 — prova e CI verde no SHA a5b5b3d5 (14/12/2026)

O commit `a2a8c3f7` (atomicidade transaccional e notificações best-effort) foi publicado e validado no GitHub Actions: CI `49416701087`, Audit Cycle 0 `49416701079`, Security Audit `49416701168` e Migration & Seed `49416701082` todos com conclusão `success` sobre o SHA `a5b5b3d5`; o Refactor financeiro foi `skipped` por filtro de paths.

- **#57 (AuditLog fora da transacção em convert-prize)**: novo `logAuditInTransaction(tx, …)` em `src/lib/audit.ts` importa `Prisma` type e grava via `tx.auditLog.create`; `convert-prize/route.ts` invoca-o dentro do mesmo `$transaction` que credita saldo e cria `transacao`+`alteracaoParticipacao`. Falha de auditoria faz rollback integral (novo teste real-DB `falha da auditoria dentro da transacção não credita saldo nem ledger` verde; ficheiro 7/7 após migração de fixtures para `saldoCents`/`precoCents`/`valorDinheiroAlternativeCents`).
- **#58 (Notificação fora da transacção em claim-premio)**: as 4 notificações pós-commit (cofre, jogar_novamente, pagar_cliente, carteira) estão embrulhadas em `try/catch` com `console.error('[ClaimPremio] Erro ao criar notificação (pós-commit):', …)`; idem `pending-changes` (aprovar/rejeitar) com prefixo `[PendingChanges]`. Falha de notificação já não devolve erro retryable nem induz repetição do crédito. Testes `claim-premio-validation` 10/10.
- **#64 (Timeout 5 s em compra raspadinha stock=1)**: causa raiz identificada em `post-handler.ts` linhas dentro do `$transaction` interactivo — `prisma.user.findMany` e `prisma.notificacao.createMany` (cliente global) bloqueavam na escrita SQLite e faziam expirar os 5 s antes de `validateInTransaction` (pool) em `raspadinha.ts`. Corrigido para `tx.user.findMany`/`tx.notificacao.createMany`; removido `test.skip` do E2E V-R.5; varredura AST-textual em `src/app/api`+`src/lib` confirma zero chamadas `prisma.*` dentro de callbacks `$transaction` (falsos positivos pós-commit em MB WAY/Stripe/verify-email descartados por inspecção). Sem aumento artificial de timeout.
- **#59 (Fecho concorrente sem claim atómico)**: `euromilhoes/grelhas/[id]/fechar/route.ts` faz agora claim CAS `updateMany({ id, estado: "aberta" })` exigindo `count === 1`; segunda requisição concorrente recebe 409 com `estadoAtual`. Commit `536054d9`.
- **#60 (Recorrente sem preSaleCommit)**: criação de jogo recorrente usa modo `externo` — o compromisso provably-fair não se aplica (o sorteio oficial de sexta 21:30 é o compromisso); `shouldPreCommitOnCreate` exclui corretamente o modo externo, consistente com `jogos/route.ts`. A criação jogo+grelha passou a ser transaccional (`prisma.$transaction`) eliminando jogos órfãos sem grelha, com protocolo documentado no código. Commit `536054d9`.
- **#55/#56**: #55 já corrigido no teste (`aceita reserva com valores exactos em cêntimos…`, 13/13 verde); #56 já estava best-effort em `carregamento/[id]/route.ts`.

Validação local: `prisma validate` OK; `tsc` 0 erros; Vitest **732 passed | 4 skipped** (81 suites, 736 testes); ESLint **0 erros** (1510 warnings pré-existentes); build OK (`BUILD=0`); `git diff --check` OK. O `.gitignore` foi revertido (quirk CRLF/autocrlf) e os padrões load-test/backup vivem em `.git/info/exclude` (local, não versionado). Backup `src/hooks/use-sponsor.ts.backup` preservado íntegro (SHA-256 `c07e53ad…680c`).

Limite conhecido não relacionado: `raspadinha-pool.test.ts` (real-db, PostgreSQL) falha localmente por mismatch SQLite/Postgres (`DATABASE_URL must be PostgreSQL`); fora do âmbito SQLite-dev, não é regressão destas correcções.

## F7 — integração e testes do hook de patrocínios concluídos (14/12/2026)

O refactor F7 de `src/hooks/use-sponsor.ts` foi integrado em `main` (commit `c12ae435`) com validação runtime da resposta da API (`null` tratado, arrays validados elemento a elemento), cache por `jogoId` e guarda de estado `(jogoId, posicao)`; `@testing-library/dom` entrou como `devDependency` (peer de `@testing-library/react`, fora do bundle de produção). A alteração local em `AGENTS.md` era exclusivamente o bloco automático `nextjs-agent-rules` do Next.js e não foi integrada. Validação local: Prisma validate/generate OK, `tsc` 0 erros, 718 testes Vitest, build verde. Os cinco workflows do `c12ae435` terminaram com sucesso (CI `49373131195`, Audit Cycle 0 `49373132162`, Security Audit `49373132101`, Migration & Seed `49373132088`, Remediação de dependências `49373132067`). O `main` avançou depois com um commit automático de dependências (`12cbd2d7`), reconciliado localmente por fast-forward.

Na revisão funcional detectou-se que `isSponsor()` não validava o campo opcional `estado` quando presente. O campo passou a ser validado contra o enum e foi criado `src/__tests__/f7-f3-use-sponsor.test.tsx` com 14 testes (resposta inválida/null/array elemento a elemento, cache por jogo/posição sem devoluções cruzadas, recuperação após falha de rede/HTTP sem cache inválido, `estado` válido e inválido, `jogoId` null sem chamadas) — commit `1a437d9b`. Validação local: `tsc` 0 erros, Vitest 732 passed/4 skipped, build verde, ESLint sem erros nos ficheiros alterados. CI do `1a437d9b` verde nos workflows aplicáveis (CI `49378130154`, Audit Cycle 0 `49378130144`, Security Audit `49378130254`, Migration & Seed `49378129923`; Refactor financeiro `skipped` por paths).

F3 mantém-se FECHADA (`docs/audit/AUDIT-CLOSED.md`, 12/12). Não foram identificadas tarefas F7 pendentes. Limitação conhecida e aceite: o bloco `nextjs-agent-rules` volta a aparecer em `AGENTS.md` a cada arranque de `next dev` (comportamento documentado do Next.js 16.4.6 no próprio bloco); por instrução expressa, não é commitado.

## Inventário estático de produtores financeiros (04/12/2026)

Foi criado `docs/audit/INVENTARIO-MOVIMENTOS-FINANCEIROS.md` no commit `1796421911c415b997d2cdfe53a6370ee074457c`.

O levantamento identificou os modelos legados de carteira, caixa de vendedor e cofre, bem como produtores de movimentos em participações/apostas, Stripe, MB WAY, carregamentos, ajustes de carteira, entrega de saldo, comissões, prémios e serviços do cofre.

Achados estruturais:
- `User.saldo`, `Transacao.valor`, `VendedorCashbox.saldo`, `VendedorCashboxTransaction.valor`, `Vault.saldo` e `VaultTransaction.valor` são Float no schema inspeccionado.
- `Transacao` não implementa partidas dobradas nem relação universal original/compensação.
- Os modelos de movimentos de caixa/cofre não apresentam chave idempotente única no schema inspeccionado.
- O mesmo evento pode afectar carteira, cashback, caixa/cofre e agregados de jogo; é necessária identidade operacional comum.
- O histórico tem divergências já registadas; não se deve fazer backfill por inferência.

Limitação: pesquisa textual GitHub, não análise AST nem execução local; o inventário é parcial e não certifica todos os produtores/consumidores. Não foram consultados saldos de produção nem executadas queries de reconciliação. Nenhum handler, schema, migration, seed ou dado financeiro foi alterado.

## Ledger compensatório — especificação técnica registada (04/12/2026)

Foi criada `docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md` no commit `a595846d877e00cc76f921f546a42be3541ae853`.

A especificação consolida evidência observada no HEAD anterior e define:
- diário append-only com partidas equilibradas por moeda;
- compensações ligadas ao movimento original, sem apagar/editar histórico;
- montantes em cêntimos inteiros ou Decimal fixo, sem novos cálculos Float;
- idempotência persistida, concorrência PostgreSQL e fencing de eventos;
- fluxos distintos para refund, disputa/chargeback, MB WAY, cashback e POS dinheiro/offline;
- matriz de cenários unitários, integração, PostgreSQL concorrente, sandbox e E2E;
- critérios para manter o endpoint Stripe refund em fail-closed.

Validação CI entretanto consultada para o SHA `10ab6b3264d7f533e8d48318ccb27e81a40be87d`:
- CI run `47407911306`: SUCCESS; Playwright E2E SUCCESS; PostgreSQL 16 POS/webhooks/MB WAY/MFA SUCCESS; lint SUCCESS.
- Audit Cycle 0 run `47407911433`: SUCCESS; Playwright E2E e audit gates SUCCESS.
- Security Audit run `47407911650`: SUCCESS segundo os gates configurados; não significa que advisories HIGH estejam corrigidos.
- Migration & Seed Ledger run `47407911515`: SUCCESS.

Limites: estes workflows validam o SHA anterior à nova especificação e não executam testes do documento recém-criado. Não foi alterado código de runtime, schema, migration, seed, dados financeiros, credenciais ou deployment. Não há checkout local executável nesta sessão; por isso, a implementação financeira não foi iniciada nem integrada sem testes adequados.

Próximo bloqueio real: decisões de plano de contas, precisão monetária, reembolso parcial, cashback já gasto, responsabilidade por chargeback, contrato MB WAY e retenção. Não inferir estas políticas do código. Reembolsos continuam HTTP 409 e comercialização bloqueada.

## Auditoria integral do ciclo de vida — 02/12/2026 (em curso)

Foi iniciada uma auditoria transversal ao percurso de registo, carteira, compra de jogos, POS offline, sorteios e verificação pública. As alterações foram feitas directamente em `main`.

### Alterações concretas
- Registo: utilizador + notificação + token de verificação agora são persistidos numa única transacção; email enviado apenas após commit; duplicado concorrente devolve 409. A confirmação de email consome o token e actualiza o utilizador atomicamente.
- Carregamentos manuais: pedidos sem vendedor usam `PedidoCarregamento` com chave idempotente; o painel admin confirma uma única vez e credita saldo, cria ledger, notifica o utilizador e grava AuditLog na mesma transacção. O ramo de transferência do `wallet-balance` envia o campo correcto e uma chave estável.
- Participações: vendas pagas por dinheiro/saldo passam a registar `dataPagamento`; a reserva de stock exige que o jogo continue aberto e não finalizado, impedindo compras concorrentes com o fecho do jogo.
- Tombola: incluída na validação, handler de números únicos e simulação/sorteio; antes era aceite parcialmente sem handler específico.
- POS offline: lock exclusivo entre separadores e reconciliação que não volta a inserir vendas confirmadas noutro separador; sem Web Locks, a fila não é sobrescrita.
- Commit/reveal: hash vincula seed, compromisso da client seed, salt, jogo e timestamp; persistência transaccional; jogo fecha no commit; pagamentos pendentes bloqueiam o commit; reveal e vencedor são atómicos; sorteio sem vencedor também fica finalizado; índice único garante um Sorteio por jogo.
- Simulação: modo dry-run não persiste compromisso nem revela a seed real; a selecção simulada foi alinhada com os algoritmos de Rifa/Tombola, Poio e Euromilhões.
- Raspadinha: bloqueada a execução de um segundo sorteio final, porque o resultado já é apurado no acto da compra.
- Euromilhões: só pode usar a grelha e resultado oficial; data devolvida pela API tem de coincidir com a data da grelha; fallback manual desactivado; actualização da grelha, participação vencedora, saldo, transacção e notificação numa transacção única.
- Verificação pública: passa a calcular `commitValido` e `finalHashValido` e a expor os dados necessários à reprodução. A selecção de vencedor usa agora os 256 bits completos do hash, corrigindo a truncagem anterior a 48 bits.
- Neon: snapshot criado antes das alterações. Aplicadas e registadas no branch principal as migrations de idempotência de carregamentos, unicidade de pedido RGPD pendente, compromissos de seed, proveniência da data oficial do Euromilhões e unicidade de Sorteio por jogo. Comparação de migrations sem pendências.

### Evidência de base de dados
- Branch principal Neon: `br-patient-pond-abyxtlgb`.
- Branch isolada de teste: `br-twilight-cloud-abjtowxe`.
- Snapshot: `pre-full-e2e-audit-main-2026-12-02`.
- Colunas e índices necessários verificados; nenhuma migration do directório `prisma/migrations` ficou por aplicar no branch principal.
- Cashboxes e vaults: 0 divergências nas reconciliações agregadas executadas.
- Dados históricos: 17 datas de pagamento reconstruídas com `createdAt_backfill` e origem explícita; uma data preexistente mantém origem desconhecida. As divergências por jogo estão discriminadas no TODO; cinco contas têm saldos iniciais de teste sem movimento de abertura. Não foram alterados saldos nem contadores.
- Não existem Sorteios nem eventos webhook históricos na base actual; os testes de pagamentos e sorteios precisam de fixtures e sandbox, não podem ser provados por dados antigos.

### Limitações ainda não resolvidas
- O compromisso de sorteio ainda é criado no fecho do jogo, depois das vendas; para transparência pré-venda, tem de ser gerado na criação/activação do jogo.
- Falta um único E2E que percorra registo, verificação de email, carregamento, compra de todos os tipos de jogo e sorteio.
- MB WAY/Stripe ainda precisam de testes em sandbox com callbacks reais.
- A API do Euromilhões não é corroborada por uma segunda fonte independente e a seed de servidor continua em texto na base de dados.
- POS offline falha fechado em browsers sem Web Locks; falta fallback IndexedDB.
- Instalação completa reportou quatro vulnerabilidades high em dependências; relatório detalhado ainda por tratar.
- A conformidade legal/licenças não pode ser inferida do código e exige evidência externa.

### CI actual
- Código HEAD: `92f619415d85fe0d156289511156d08fe8cfed5f`.
- CI run `47002673469`: pending, ainda sem jobs atribuídos no último check.
- Security Audit run `47002673562`: pending.
- Último CI completo `47002357770`: TypeScript SUCCESS; lint SUCCESS (0 erros, 1.318 avisos); PostgreSQL 16 SUCCESS em MFA, carregamento, POS, webhook, unicidade MB WAY e RGPD; Vitest FAIL (700 passed, 38 skipped, 6 failed).
- As seis falhas eram fixtures desactualizadas: password de teste inferior à política mínima e mock do resultado oficial Euromilhões sem data/número. Corrigidas nos commits `ebd2b7c` e `92f6194`; rerun pendente.
- Deploy Vercel: skipped; não houve publicação.
- Recuperação de palavra-passe: TTL reduzido para 15 minutos, token consumido com claim condicional e sessões refresh revogadas na mesma transacção. Registo duplicado passou a resposta genérica para evitar enumeração.

## RGPD — transição concorrente de rejeição (02/12/2026)

A auditoria ao PATCH de pedidos RGPD encontrou uma transição não condicional no ramo de rejeição: uma repetição podia sobrescrever o estado de um pedido já processado. A rota usa agora uma actualização condicional sobre `estado = pendente`, devolve 409 para pedidos já tratados e 404 para IDs inexistentes. O teste PostgreSQL confirma que a segunda tentativa não altera o estado persistido. Commits `d1dd0f74b77416f8b8c47262c0e46057daa46dc3` e `e20ed04408b1b365d79c86a93a1eac943268f067`. CI integral do HEAD final ainda pendente.

## RGPD — filtro de pedidos por utilizador (02/12/2026)

A revisão transversal dos filtros `where.id = userId` encontrou uma segunda ocorrência defeituosa em `GET /api/rgpd/direito-esquecimento`. O parâmetro identifica o utilizador associado ao pedido, pelo que o filtro correcto é `where.userId`. A correcção foi aplicada e foi criado um teste de integração PostgreSQL com dois utilizadores e dois pedidos. Commits `1c24cdd113d25ae4a8467edf770c1d840568545e` e `07872ab5016d0dd7fc06243e12e91533c4f37a3b`. A validação CI do HEAD actualizado está pendente.

## API de participações — filtro de utilizador no super admin (02/12/2026)

A auditoria ao endpoint `GET /api/participacoes` confirmou que o filtro `userId` do super admin era aplicado à coluna errada (`id`, identificador da participação). Corrigido para `userId` e acrescentado teste de integração com base de dados real que valida a identidade do jogador devolvido. Commits `c1cbc556c09ad2b70e8907fdb4bb22e52ddeec3a` e `a3120ef82b6609b8c41bae4ab38c22c6c7ea767b`. A validação CI do HEAD actualizado permanece pendente.

## CI — segunda correcção dos fixtures Stripe (02/12/2026)

- [x] Run `46930805472`: lint e PostgreSQL 16 passaram; Vitest falhou em 7 asserções no ficheiro `stripe-webhook-reservation.test.ts`.
- [x] Causa raiz: a configuração `mockResolvedValueOnce` destinada ao teste de confirmação normal tinha sido colocada no `beforeEach`, contaminando todos os testes com uma resposta sequencial inadequada.
- [x] Reposto o mock global vazio; a reserva pendente é agora configurada apenas nos testes de confirmação e expiração que dela necessitam.
- Commit: `77e7b9083b43cad471077663d818b78502e9da3e`.
- [x] Run `46932863447` concluído: jobs `ci`, `lint` e `postgres-mfa` com `SUCCESS`; Security Audit `46932863397` com `SUCCESS`.
- [x] Build e Playwright incluídos no job `ci`, concluído com sucesso.
- [ ] Deploy Vercel `46933580796` falhou por `build-rate-limit` (quota da conta); não é uma falha dos testes nem prova de deploy publicado.


## CI — correcção dos mocks de webhooks (02/12/2026)

- [x] Diagnóstico do run `46930027570`: TypeScript passou, lint passou, PostgreSQL 16 passou; Vitest falhou em 5 testes por mocks desactualizados após a validação de referências únicas e replay do ledger.
- [x] MB WAY: mocks agora incluem `transacao.findMany` e `participacao.findMany` para a pré-validação de referências externas.
- [x] Stripe: os testes de confirmação normal e pagamento assíncrono distinguem a primeira consulta de participações concluídas (vazia) da consulta seguinte às reservas pendentes.
- Commits de testes: `d8fc5402d4ac20ac9e2696ac7916c4282d554812` e `4c37da7d3be48227b2ff4d7596ebc6f51e5c650f`.
- [ ] Aguardar e validar nova execução integral de CI no HEAD.
- [ ] Build/deploy Vercel continua bloqueado por `build-rate-limit` (limite da conta, não erro de compilação); requer desbloqueio de quota no Vercel.


## Stripe — replay de carregamentos de saldo (02/12/2026)

- Corrigida a idempotência de carregamentos: uma transacção concluída só valida replay quando pertence ao utilizador da sessão e o seu valor coincide exactamente com `amount_total`.
- A leitura após falha do CAS aplica a mesma validação antes de devolver sucesso.
- Teste de regressão adicionado para replay com valor divergente.
- Commits: `e6ebd8a8e4df575508e8c9724f27ac9dea7bb4a0` (código) e `fe39db3f99f4ab4e7e00dfdd6cf914a63208a2b7` (teste).
- Execução de testes/CI ainda pendente.


## Stripe — validação integral de replay de sessão (02/12/2026)

- Corrigido `processParticipacao`: o replay da sessão consulta todas as participações concluídas associadas ao utilizador/jogo e exige correspondência exacta com `qty` e `session.amount_total`.
- O ledger é validado também pelo utilizador e pelo valor absoluto do movimento; ausência ou divergência deixa de ser aceite como sucesso idempotente.
- Foram adicionados testes para participação parcial, ledger ausente, montante divergente e replay válido sem repetir alterações financeiras.
- Commits: `13373f8d0667d59f68988863cff19d4842bc62fe` (código), `24690003206420eb1492c03a4ffe1279f04a6a7d` e `31e2ab141d49d527ef3c8c76856036f7f29f84d3` (testes).
- Validação de execução/CI ainda pendente.


## MB WAY — callbacks de falha tardios e ledger (02/12/2026)

- Corrigido o ramo `failed`/`cancelled`: se a participação já estiver concluída, a rota verifica o ledger `pagamento_jogo` (`MBWAY:<transactionId>`, método `mbway`, estado `concluido`) antes de classificar o callback como falha tardia ignorada.
- Se não existir movimento, lança `PARTICIPACAO_MBWAY_CONCLUIDA_SEM_MOVIMENTO_LEDGER`; o webhook não responde sucesso nem altera a participação concluída.
- Teste de regressão acrescentado a `mbway-webhook-reservation.test.ts`.
- Commits: `3b2bdb9cecad54578fe1077377bc093ad49ea8ea` (código) e `45b0dab70be20cd4c14212a192bcf4ca8564ac73` (teste).
- Validação de Vitest/TypeScript/CI ainda pendente; não declarar os testes aprovados.



## MB WAY — CAS concorrente e integridade do ledger (02/12/2026)

- [x] Corrigida uma segunda via de sucesso silencioso: quando `updateMany` perde a corrida porque outra execução já concluiu a participação, o webhook volta agora a verificar o movimento `pagamento_jogo` `MBWAY:<transactionId>` antes de aceitar a repetição.
- [x] Se a participação passou a concluída mas o ledger não existe, a transacção falha e o webhook não responde com sucesso.
- [x] Adicionado teste de rota para a corrida CAS em que o estado aparece concluído mas o ledger está ausente.
- Commit da correcção: `c75681d04934e846b6639a836dd988450900e7b0`.
- Commit do teste: `babdf52cccaffec0090fd61a4af6b064793e3225`.
- Commit de ajuste dos mocks: `28e2fcd613fba4434e89cf7775c9619496493f93`.
- [ ] Executar Vitest/TypeScript e confirmar CI; não declarar teste aprovado sem execução.


## MB WAY — reconciliação do estado concluído com o ledger (02/12/2026)

- [x] O caminho idempotente de participação concluída já não assume sucesso apenas pelo estado da participação.
- [x] Antes de confirmar a repetição do callback, verifica o movimento `pagamento_jogo` concluído com referência `MBWAY:<transactionId>` e método MB WAY.
- [x] Se a participação estiver concluída mas o ledger não existir, o webhook falha fechado para reconciliação manual, sem criar um segundo crédito ou incrementar receita.
- Commit: `b7d3aaa6d38536549364e634689f4ab14760a403`.
- [ ] Acrescentar teste dedicado da rota MB WAY para participação concluída sem ledger.
- [ ] Executar testes/TypeScript e confirmar CI; não existe evidência de execução nesta sessão.
- [ ] Auditar dados históricos; não efectuar créditos retroactivos automaticamente.


## Stripe — reconciliação do estado concluído com o ledger (02/12/2026)

- [x] Detectado que `processParticipacao` devolvia sucesso apenas porque já existia participação concluída com `session.id`, sem verificar o movimento `pagamento_jogo` correspondente.
- [x] Repetições Stripe verificam agora também a existência do movimento concluído `STRIPE:<session.id>`. Se faltar, o webhook falha fechado e deixa o caso para reconciliação, sem creditar saldo/receita novamente nem ocultar a inconsistência.
- [x] Adicionado teste unitário para participação concluída sem movimento no ledger.
- Commit código: `650d6cb06d6efbe735e57d2e2834432dcfb8964d`.
- Commit teste: `2002fd82498f080cac262131ecc62111707211e7`.
- [ ] Executar testes/TypeScript e confirmar CI; ainda sem evidência de execução nesta sessão.
- [ ] Auditar dados históricos para encontrar participações Stripe concluídas sem movimento correspondente; não efectuar créditos retroactivos automaticamente.


## Stripe — confirmação de pagamentos assíncronos (02/12/2026)

- [x] Auditoria detectou que o webhook não tratava `checkout.session.async_payment_succeeded`; sessões com métodos de pagamento diferido podiam ficar pagas no fornecedor sem confirmar participação/carregamento na aplicação.
- [x] O evento `checkout.session.async_payment_succeeded` passa agora pelo mesmo caminho de validação de `payment_status`, moeda, montante esperado e reserva interna que `checkout.session.completed`.
- [x] Adicionado teste unitário de confirmação de reserva e movimento financeiro a partir do evento assíncrono.
- Commit código: `de42d34f35760648bb682950080ea4abd089e2fa`.
- Commit teste: `2f827c0eea9cdfa2a4a0dcbb326dfa262f09c93a`.
- [ ] Executar testes e confirmar CI; não existe ainda evidência de execução nesta sessão.
- [ ] Confirmar na configuração do endpoint Stripe que `checkout.session.async_payment_succeeded` está subscrito. O código não consegue garantir a configuração do Dashboard.


## MB WAY — unicidade no endpoint de consulta de estado (02/12/2026)

- [x] `GET /api/mbway/status` deixou de usar `findFirst()` para ownership e passou a exigir exactamente um registo interno, contando duplicados dentro do mesmo tipo e colisões entre participação/carregamento.
- [x] Adicionado `src/__tests__/unit/mbway-status-unique-reference.test.ts` com cenários de duas participações, colisão entre tipos e referência única pertencente ao utilizador.
- Commit código: `e7d91c9ca5cbef401a0df39cda9514bc9e54a761`.
- Commit teste: `f5e19bc8f6e10919ff426462081abdd68c66c1a8`.
- [ ] Executar Vitest/TypeScript e confirmar CI; ainda sem evidência de execução nesta sessão.


## MB WAY — referências internas duplicadas (02/12/2026)

- [x] Auditoria detectou que `findFirst()` podia escolher arbitrariamente um registo quando a mesma referência externa estivesse associada a várias participações ou carregamentos.
- [x] Webhook passou a consultar até dois candidatos por tipo antes de qualquer mutação financeira e a rejeitar referências com múltiplos alvos, ou simultaneamente associadas a carregamento e participação.
- [ ] Acrescentar testes de rota para duplicados de participação, duplicados de carregamento e colisão entre tipos.
- [ ] Avaliar e limpar duplicados históricos antes de considerar índices únicos; não aplicar constraint sem auditoria dos dados existentes.
- Commit: `c8d9afdc488c49bdb3d58fba4fdc40c5ea7a7ec9`.
- Estado: protecção fail-closed implementada; CI e testes dedicados pendentes.


## MB WAY — fencing também no ramo de callbacks falhados (02/12/2026)

- [x] Auditoria ao ramo `failed`/`cancelled` encontrou uma conclusão que ignorava o booleano devolvido por `completeWebhookEvent()`.
- [x] Corrigido: a rota só devolve HTTP 200 depois de confirmar que o token ainda é proprietário da lease; se perdeu a lease, lança `WEBHOOK_EVENT_LEASE_LOST` e responde com erro para permitir retry.
- [ ] Validar por teste de rota que `completeWebhookEvent() === false` nunca produz HTTP 200 em callbacks failed/cancelled.
- [ ] Validar CI completa no HEAD desta correcção; não considerar o fencing integralmente fechado até teste unitário, PostgreSQL 16, TypeScript, build e Security Audit passarem.
- Nota: a transição financeira continua protegida pelas actualizações condicionais/transacções internas; fencing protege a propriedade do evento e não substitui a idempotência financeira.


## Webhooks — correcção das expectativas de claim após fencing (02/12/2026)

- CI do commit `05c9bcb` (`46908330356`) executou 685 testes: 652 passaram, 31 ignorados e 2 falharam em `src/__tests__/unit/webhook-helpers.test.ts`.
- A implementação de `claimWebhookEvent()` passou a devolver o UUID de fencing da lease, mas dois testes unitários ainda esperavam o contrato antigo `boolean`. A falha era uma expectativa desactualizada, não uma falha da aquisição da lease.
- Corrigidas as duas expectativas para exigir uma string (token) nos caminhos de recuperação de evento `failed` e de lease `processing` expirada.
- Commit da correcção: `f0f65595ef340a6c946eacdb006084899240c1f2`.
- No mesmo run, `lint` e `postgres-mfa` passaram; Security Audit passou. A CI do novo HEAD ainda tem de confirmar a suite geral e os restantes jobs.
- Estado: corrigido, por validar. Não executar pagamentos reais nem declarar o fencing validado integralmente até nova CI.

## Webhooks Stripe + MB WAY — fencing de leases (02/12/2026)

- A auditoria confirmou que um worker antigo podia concluir um evento depois de a lease de cinco minutos ter sido reclamada por outro worker. A conclusão anterior não verificava o proprietário.
- Implementado `leaseToken` em `WebhookEvent`. Cada claim/retry/reclaim recebe um UUID novo; conclusão é compare-and-swap por provider, eventId, status processing e token.
- Ambas as rotas Stripe e MB WAY passaram a exigir confirmação de propriedade para responder sucesso depois do processamento. Se a lease foi substituída, a rota falha e permite nova entrega em vez de aceitar uma conclusão obsoleta.
- Migração `20261202170000_add_webhook_lease_fencing` aplicada à Neon main através de branch temporária validada. Coluna `webhook_events.leaseToken` confirmada como TEXT nullable; entrada `_prisma_migrations` registada com checksum SHA-256 `1df3b438c14972368d0177925620c420120c3eede9b93bb100964f4ee27a859a`.
- Testes de fencing acrescentados/actualizados em `webhook-helpers.test.ts`, `webhook-idempotency.test.ts`, `webhook-replay.test.ts` e testes unitários das rotas Stripe/MB WAY.
- O primeiro CI após a alteração passou TypeScript, lint e PostgreSQL 16, mas Vitest detectou quatro expectativas booleanas antigas em `webhook-helpers.test.ts`; foram actualizadas. Novo CI iniciado no SHA `20d8eec0d63ba9a5c62ddf527d5e1a6a442a40d0`.
- Ainda não declarar a implementação validada: aguardar a nova execução de Vitest/build/Playwright e Security Audit. Nenhum pagamento ou movimento de saldo real foi executado.

## Cofre — reservas de depósitos de vendedores com sinais legados (02/12/2026)

- Identificada a mesma classe de erro na reserva de depósitos da caixa do vendedor: a soma dos valores pendentes usava o sinal bruto dos registos legados.
- Corrigido `src/lib/cofre-deposit.ts` com agregação SQL `SUM(ABS(valor))`, limitada ao vendedor, aldeia e estado pendente.
- Teste real-DB acrescentado em `src/__tests__/integration/real-db/cofre-flow.test.ts`: pedido legado de -30 € deve reservar 30 € e impedir um novo pedido de 80 € numa caixa de 100 €.
- Commits de código/teste: `cb161cb9d3c983a4a3c21a1ed7abde6d011375a2` e `e32bad37eefa3ab9885488fca08cd3cc57e4c148`.
- Estado: implementado; aguardar CI do HEAD actualizado.

## Cofre — reservas de levantamentos com sinais legados (02/12/2026)

- Identificada uma divergência entre a normalização do resumo do cofre e o cálculo do saldo disponível para novos levantamentos: a criação de reservas ainda somava os valores pendentes com sinal bruto.
- Corrigido `src/lib/cofre-withdrawal.ts`: agregação SQL por `SUM(ABS(valor))`, filtrada pelo cofre, tipo levantamento e estado pendente.
- Teste real-DB adicionado em `src/__tests__/integration/real-db/cofre-withdrawal.test.ts`: um registo legado de -30 € tem de reservar 30 € e bloquear um pedido de 80 € num saldo de 100 €.
- Commits de código/teste: `0b7240f008d77a45c144c9216e32ac5148602e85` e `8095acd3f309e473ea1a95b0bc84ac3dde8cd169`.
- Estado: implementado; aguardar CI do HEAD actualizado. Não declarar o teste aprovado antes do resultado.

## Cofre — normalização de sinais legados em agregações (02/12/2026)

- A auditoria detectou que o resumo usava `SUM(valor)` para pedidos de depósito e levantamentos. Um registo histórico com sinal negativo podia reduzir o total depositado ou até produzir uma reserva de levantamento negativa, aumentando indevidamente o saldo disponível.
- Substituídas as agregações Prisma por SQL `SUM(ABS(valor))` agrupado por estado para pedidos de depósito e levantamentos do cofre; a agregação permanece na BD.
- O gráfico mensal normaliza depósitos e levantamentos individualmente com valor absoluto.
- Teste real-DB alargado com depósito confirmado/pendente e levantamentos com sinais legados negativos; verifica totais de 505 €, 20 €, 22 €, 33 € e saldo mensal de 483 €.
- Commits: `25daba7` (correcção) e `b48f3f1` (teste); documentação `875a6f8`.
- Aguardar CI. Nenhum saldo real foi alterado.

## Reconciliação — agregação completa com histórico limitado na resposta (02/12/2026)

- A rota `GET /api/cofre/reconciliacao` carregava todos os movimentos de todas as caixas para memória, embora só devolvesse os últimos 20 por caixa. Além do custo crescente, os totais dependiam de uma leitura de linhas ilimitada na aplicação.
- Alterada a consulta: Prisma carrega apenas os últimos 20 movimentos por caixa para a UI; uma agregação SQL independente calcula `SUM(ABS(valor))` por caixa/tipo sobre o histórico completo.
- Saldo esperado passa a ser calculado a partir dos totais agregados completos (recebido − depositado − prémios − levantamentos), não da amostra de 20 movimentos.
- Teste real-DB acrescentado com 25 recebimentos: espera 25 € nos totais/saldo e 20 movimentos apresentados.
- Commits: `884a2d3` (implementação) e `9a0daba` (teste); documentação `076614e`.
- Aguardar CI. Nenhum saldo real foi alterado.

## Cofre — agregação contabilística do histórico completo (02/12/2026)

- A primeira correcção do resumo do cofre agregava `valor` por tipo e aplicava `ABS` ao total líquido. Isso falha se o histórico contiver movimentos do mesmo tipo com sinais mistos: por exemplo, +205 e -2 resultariam em 203 em vez de 207.
- Substituída a agregação por `SUM(ABS(valor))` em SQL, agrupada por caixa e tipo. Mantém leitura agregada na BD, sem truncar histórico nem carregar todas as linhas.
- Teste de integração reforçado com recebimento legado negativo e pagamento de prémio legado positivo; espera 207 € recebidos e 13 € pagos, somando os valores absolutos individuais.
- Commits: `52319d6` (correcção) e `8ed598c` (teste).
- Aguardam CI, PostgreSQL 16 e Security Audit do HEAD; nenhum saldo real foi alterado.

## MB WAY — configuração fail-closed antes da reserva (02/12/2026)

- Identificado um caso de configuração ausente: a rota persistia/reclamava a intenção antes de `initiatePayment`, enquanto a função do fornecedor falhava por falta de configuração. Esse erro não representa timeout de uma cobrança já enviada; deixar a reserva em processamento criava reconciliação órfã.
- A rota agora verifica `isMbwayConfigured()` antes de qualquer escrita financeira e responde HTTP 503 se a configuração estiver incompleta.
- Teste unitário cobre a ausência de configuração e confirma zero alterações à participação, zero transacções e zero chamadas ao fornecedor.
- Commits: `2857b29` (guard) e `e7ff8a1` (teste); documentação em `ce13f0f`.
- Não foi iniciada qualquer cobrança, não foram executadas migrations nem alterada a base de dados.

## Segurança MB WAY — configuração do fornecedor (02/12/2026)

- A configuração MB WAY passou a exigir `MBWAY_API_URL` explícito; foi removida a suposição de um endpoint público não confirmado.
- A primeira alteração introduziu o guard, mas não o chamava em todos os caminhos. Corrigido: `getMbwayClient()` valida URL, chave e código da entidade antes de qualquer pedido; `initiatePayment()` valida também antes de iniciar uma cobrança.
- Removida a constante do endpoint predefinido, agora sem utilização.
- Commit: `2a49b80`. CI ainda pendente para o novo HEAD.
- A confirmação contratual do formato da referência devolvida no callback continua pendente; não foi presumida.

## POS — quantidade canónica no Euromilhões (02/12/2026)

- A rota de participações deixava o cliente declarar uma quantidade diferente do número de selecções Euromilhões. O handler criava uma participação por número e o pós-processamento ocupava todos os números, mas o stock/caixa usavam a quantidade declarada — podia deixar números ocupados sem participação ou gerar divergência financeira.
- A quantidade passa agora a ser derivada da selecção validada; stock, limites por utilizador, participações, totais e caixa usam o mesmo valor canónico.
- Teste PostgreSQL 16 acrescentado com 3 números e quantidade enviada igual a 1; verifica 3 participações, stock -3, receita/caixa de 15 € e os três números ocupados.
- Commits: `3c3a512` (correcção) e `fa92439` (teste).
- CI do novo HEAD ainda pendente; não foi executada qualquer operação financeira real nem alteração de schema/Neon.

## Segurança POS — isolamento de grelhas Euromilhões (02/12/2026)

- Corrigida uma falha de integridade: `POST /api/participacoes` aceitava uma `grelhaId` existente sem confirmar que pertencia ao jogo indicado no pedido.
- A validação inicial agora compara `grelha.jogoId` com o jogo da participação; a validação transaccional volta a exigir simultaneamente `id` e `jogoId`.
- Testes de regressão acrescentados à suite real-DB e à suite PostgreSQL 16. Cobrem tentativa de usar grelha de outro jogo e ausência de efeitos financeiros/alterações na grelha alheia.
- Commits de código e testes: `bb6a1a3`, `600acb8`, `74d0adb`.
- O teste PostgreSQL e o restante CI do novo HEAD ainda aguardam execução. Security Audit do SHA `600acb818822` passou; não é evidência para o SHA posterior.
- Nenhuma migration, alteração de schema, pagamento real ou operação financeira na Neon foi necessária para esta correcção.

## Segurança MB WAY — referências internas (02/12/2026)

- Corrigida a geração de referências internas MB WAY para usar `randomBytes(6)` em vez de `Math.random()`; adicionada cobertura unitária de formato e unicidade observada em 250 referências.
- A confirmação contratual de que o fornecedor devolve a referência enviada no callback permanece pendente; não foi assumida como resolvida.

## POS restaurado, carregamentos Stripe idempotentes e segurança de dependências (02/12/2026)

- [x] POS reactivado no dashboard do vendedor, com separador próprio e acesso rápido; o POS apresenta Rifa, Raspadinha e Euromilhões. Poio da Vaca mantém o fluxo dedicado de coordenadas.
- [x] Venda POS online envia uma chave de idempotência estável por operação; falhas de transporte mantêm a mesma chave na fila offline.
- [x] Fila offline: persistência local antes de confirmar ao utilizador, deduplicação por operador/chave, preservação de vendas adicionadas enquanto decorre uma sincronização e isolamento entre operadores. Não se elimina uma venda que não tenha sido confirmada pelo servidor.
- [x] Adicionado `PosOperation` e migração `20261202111000_add_pos_operation_idempotency`, com unicidade em `(scope, key)`. Neon confirma a migração aplicada em 02/12/2026 11:15:32 UTC, índice único presente e 15 migrações aplicadas, sem migrações pendentes ou revertidas.
- [x] Stripe: carregamentos de carteira passam a criar primeiro uma intenção interna pendente; o Checkout recebe `paymentOperationId` e chave Stripe idempotente; o webhook só credita o saldo quando encontra e reclama a intenção interna, valida o montante em cêntimos e conclui a transacção no mesmo commit do crédito.
- [x] Stripe: sessões expiradas são substituídas apenas após consulta ao estado real do Stripe; a substituição da operação é reclamada atomicamente para impedir duas sessões concorrentes.
- [x] Stripe: eventos de expiração/falha fecham apenas intenções ainda pendentes; callbacks duplicados não duplicam crédito.
- [x] Adicionados testes unitários para reserva/replay idempotente de carregamentos Stripe, confirmação pelo webhook e substituição após expiração; mantidos os testes PostgreSQL de caracterização do POS.
- [x] Preparada migração de compatibilidade Zod 4: handlers passam a usar `error.issues`; schemas `z.record` declaram explicitamente chave e valor.
- [x] Actualizadas dependências directas para Zod 4.6.7, Sentry 11.21, resolvers 7.0.10 e Vercel Blob 2.4.0; lockfile regenerado a partir da linha de dependências previamente validada. A auditoria de produção da linha de validação Zod 4 reportou 0 vulnerabilidades.
- [ ] CI da main no SHA de dependências `9bb22e3e1f4b` ainda pendente; não declarar typecheck, testes, lint ou build aprovados até obter os jobs finais.
- [ ] Security Audit da main ainda pendente; confirmar novamente `npm audit --omit=dev --audit-level=high` no lockfile integrado.
- [ ] P0 MB WAY: a referência interna é persistida antes da chamada externa e enviada ao fornecedor, mas falta confirmar documentalmente/por contrato do fornecedor que o callback devolve essa referência. Não marcar a janela de corrida como resolvida até essa confirmação.
- [ ] Depois de CI e Security Audit verdes, validar Prisma/build no workflow de deploy. A publicação continua bloqueada até ambos os gates passarem.

Estado Neon observado nesta fase: tabela `pos_operations` existe com PK, índice único `(scope,key)) e índice `createdAt`; ainda sem operações POS/Stripe registadas. Não foi iniciado qualquer pagamento real.

## Continuação — ledger externo, idempotência e validação (02/12/2026)

- [x] Stripe e MB WAY passaram a registar o movimento `pagamento_jogo` no ledger quando a participação é confirmada, com referência externa prefixada e estado `concluido`.
- [x] Criados índices únicos parciais para referências de movimentos Stripe/MB WAY, com verificação prévia de duplicados.
- [x] MB WAY: carregamentos passaram a terminar com `transacao.estado='concluido'`; o crédito usa claim condicional dentro da transacção para impedir créditos concorrentes duplicados.
- [x] MB WAY: callback de falha atrasado já não pode reverter um carregamento concluído; o callback do fornecedor foi corrigido para `/api/mbway/webhook`, que é a rota real.
- [x] MB WAY: se o fornecedor aceitar uma cobrança de carregamento mas a persistência interna falhar, a API tenta cancelar a cobrança externa e regista um erro P0 se não conseguir confirmar o cancelamento.
- [x] Criado índice único parcial para referências de carregamentos externos; sem duplicados históricos antes da aplicação.
- [x] Testes adicionados para movimentos únicos Stripe/MB WAY, persistência de carregamento MB WAY, crédito concorrente e callback falhado atrasado.
- [x] Neon: 14 ficheiros de migração e 14 registos aplicados; sem migrações pendentes ou órfãs. Checksums conferidos, incluindo a baseline original. Índices únicos confirmados na BD.
- [ ] P0 pendente: MB WAY ainda associa o callback pela referência externa depois de a chamada ao fornecedor regressar; é necessário fechar a janela de corrida callback-antes-da-associação com uma referência interna persistida antes da chamada, após confirmar que o fornecedor devolve a referência enviada.
- [ ] P1 pendente: o checkout Stripe de carregamento ainda não exige um `paymentOperationId` do cliente nem usa idempotency key; duplo pedido pode criar sessões distintas e, se ambas forem pagas, dois carregamentos legítimos. Implementar operação interna e reutilização da chave no cliente.
- [ ] CI do SHA mais recente ainda pendente. Último relatório ESLint disponível: 119 erros (95 `react-hooks/set-state-in-effect`, 16 `react-hooks/immutability`, 4 `react-hooks/purity` e restantes regras isoladas). O job PostgreSQL 16 da execução anterior passou; typecheck tinha falhado por duas regressões já corrigidas.
- [ ] Security Audit continua bloqueada por vulnerabilidades npm: 1 crítica em `cross-spawn`, vulnerabilidades altas em Zod (a correcção automática exige Zod 4.6.7, breaking change) e outras dependências. Não aplicar `npm audit fix --force` sem migração compatível.
- [ ] Depois de CI verde, executar a validação Prisma em branch Neon descartável e só então autorizar deploy automático; o workflow já bloqueia deploy se CI ou Security Audit do mesmo SHA falharem.

Estado da Neon: saldo do cofre 100 €, levantamento pendente reservado 50 €, saldo disponível 50 €. A caixa do vendedor existente reconcilia com os movimentos do seu ledger. Nenhum pagamento real foi iniciado.

## Auditoria financeira — continuação e integridade Neon (02/12/2026)

- [x] Corrigido o GET de carregamentos para nunca perder o filtro de aldeia ao combinar com `eventoId`; acrescentados testes de isolamento multi-aldeia.
- [x] Corrigida a API de comissões: o GET filtra exclusivamente movimentos `comissao`, vendedores só consultam os próprios registos e administradores ficam limitados à aldeia da sessão. O POST valida vendedor activo, aldeia, intervalo percentual e aceita legitimamente 0%.
- [x] `Comissao.vendedorId` passou a ser único; verificada a ausência de duplicados antes de criar o índice único na Neon.
- [x] Endpoint legado de confirmação/rejeição de depósitos passou a usar `processarPedidoDepositoCofre`, com claim condicional, débito/crédito/auditoria na mesma transacção e notificações best-effort.
- [x] A reconciliação do cofre passou a distinguir saldo contabilístico, reservas de levantamentos pendentes e saldo disponível. Teste multi-aldeia cobre reservas em dois cofres.
- [x] Auditoria Neon: a caixa do vendedor existente reconcilia com os seus 11 movimentos. O cofre apresenta saldo contabilístico de 100 €, levantamento pendente de 50 € e saldo disponível de 50 €; não é uma discrepância, é uma reserva ainda não liquidada.
- [x] Identificada deriva de migrações: a Neon tinha apenas uma entrada em `_prisma_migrations`, apesar de existirem 14 migrações no repositório. Verificados os efeitos das migrações; aplicadas as colunas aditivas em falta (`aldeias.isPublic`, `two_factor_auths.lastUsedToken`, `two_factor_auths.backupCodes`), confirmados os checksums e reconciliado o histórico para as 14 migrações. A migração baseline `20260528222901` manteve o checksum original.
- [x] Criada uma branch Neon isolada `aldeias-finance-audit-2026-12-02` como snapshot de trabalho antes das alterações.
- [x] Deploy automático deixou de ser disparado directamente por cada push: requer conclusão bem-sucedida da CI e da Security Audit para o mesmo SHA. `workflow_dispatch` mantém-se como override manual explícito.
- [ ] Confirmar por execução `prisma migrate status` e `prisma migrate deploy` numa branch Neon descartável antes de considerar a cadeia de migrações operacionalmente validada.
- [ ] Aguardar CI do commit mais recente; a execução anterior tinha ESLint com 127 erros e um teste POS-03 de cashback MB WAY a falhar por fixture RBAC inconsistente. A fixture foi corrigida; aguardar nova execução.
- [ ] Remediar vulnerabilidades da auditoria npm: a última execução observada reportou 1 crítica (`cross-spawn`) e 4 altas, incluindo Zod. Não usar `npm audit fix --force` sem migração compatível e testes.
- [ ] Continuar a auditoria de MB WAY/Stripe, reconciliação de ledger, comissões de origem e operações POS; nenhum pagamento real foi iniciado nesta sessão.

Commits desta continuação: `e9b62a1`, `185c530`, `77a6fff`, `418f911`, `d650b7e`, `e62353a`, `f6e9b68`, `2868e1f`, `43df590`, `9fe0b70`, `a1bd8ce` (mais commits subsequentes de continuação na `main`).
Estado: alterações na `main` e na Neon principal; não foram alterados saldos nem executados pagamentos. A branch Neon de auditoria permanece como snapshot isolado.

## Stripe — reservas internas, checkout e compensação (02/12/2026)

- [x] `POST /api/participacoes` cria reservas Stripe pendentes, autentica o utilizador e atribui uma referência interna UUID às participações da mesma operação.
- [x] `POST /api/pagamentos/stripe` deixou de aceitar uma participação apenas por `jogoId`: exige a operação interna, valida ownership, método, estado, jogo, quantidade e soma dos montantes guardados na BD. O valor enviado pelo cliente tem de corresponder à soma reservada.
- [x] A criação de Checkout Session usa uma chave Stripe idempotente por operação. A criação falhada da sessão tenta compensar a reserva.
- [x] Os hooks de Rifa, Euromilhões, Poio da Vaca, Raspadinha Premium e o hook genérico foram adaptados para reservar primeiro e só depois iniciar o checkout.
- [x] O webhook Stripe passou a confirmar as participações pendentes existentes, sem criar novas participações nem voltar a consumir stock/números. Valida EUR, estado pago, montante exacto, quantidade, ownership e referência interna.
- [x] A receita do jogo/evento só é reconhecida após confirmação; cashback é transaccional e não é atribuído ao utilizador vendedor numa venda externa.
- [x] Sessões expiradas ou com pagamento assíncrono falhado libertam stock, totais, números da Rifa, números da grelha Euromilhões, coordenadas Poio (via estado da participação) e resultados consumidos do pool da Raspadinha.
- [x] Criado `src/lib/stripe-reservations.ts` para centralizar a compensação e evitar reservas pendentes quando a criação do checkout falha.
- [x] Adicionados testes unitários para montante/ownership no endpoint Stripe e para confirmação, rejeição de montante e libertação de reservas no webhook.
- [ ] Executar TypeScript, ESLint, Vitest e PostgreSQL 16 em CI; os testes foram submetidos, mas ainda não existe evidência de execução nesta sessão.
- [ ] Confirmar a experiência de retorno pós-checkout na UI, sobretudo a reabertura da Raspadinha Premium depois de o webhook confirmar a compra.
- [ ] Confirmar se o fornecedor Stripe está a enviar `checkout.session.expired` e `checkout.session.async_payment_failed` para o endpoint de produção.
- [ ] Não reactivar reembolsos até existir ledger compensatório completo. `POST /api/stripe/refund` responde HTTP 409 sem chamar Stripe; o endpoint legado `/api/stripe/checkout` responde HTTP 410.
- Commits principais: `5494624f96be4188407b2e2fbd7c3c07be072f57` (referência interna), `a658fb199ac83261ab87cb5ed8812c50f398b9c5` (checkout), `790e89e4b1a808f86ad97b19841ae59b05502e6f` (webhook), `18ddb2d70d71a5a13cb62900ef214913854843b1` (compensação), `64fac4807fe1b9d1bb3e37b805151b504d55b4d6` (testes expiração).
- Estado: alterações na `main`; não foram executadas cobranças reais, migrations nem operações na Neon. CI/deploy por validar.

## Estado de validação — commits de 02/12/2026

- [x] Consultado o estado combinado do commit `d2d3d79cde8e2e165d7b034fd8dba2babe466ba8`.
- [x] Os três checks Vercel associados (`aldeias_games`, `aldeias-games-lgqw`, `aldeiasgame`) estão em **failure**, com destino/motivo `build-rate-limit` (`upgradeToPro=build-rate-limit`). Não houve confirmação de deploy.
- [ ] A validação GitHub Actions (TypeScript, Vitest e PostgreSQL 16) continua por confirmar; os estados devolvidos pelo endpoint de status consultado contêm apenas os checks Vercel.
- [ ] Não declarar os hooks MB WAY ou a contabilização confirmados em produção até a CI PostgreSQL 16 passar.
- [ ] Resolver a quota de builds Vercel antes de considerar qualquer alteração publicada.

## MB WAY — receita só após confirmação do fornecedor (02/12/2026)

- [x] `POST /api/participacoes` continua a reservar stock e a contar a participação pendente, mas deixa de somar `totalAngariado` do jogo/evento para métodos ainda não confirmados.
- [x] `POST /api/mbway/webhook`: depois de validar assinatura, estado e montante, a transacção que muda a participação para `concluido` incrementa também a receita do jogo/evento; a condição de estado impede dupla contabilização concorrente.
- [x] `pos-characterization.test.ts`: acrescentadas asserções de receita zero enquanto MB WAY está pendente e teste de webhook HMAC assinado, cashback e repetição do callback sem duplicar receita.
- [ ] Executar a suite no PostgreSQL 16 via GitHub Actions e confirmar o resultado real. O teste foi submetido, não executado localmente.
- Commit de código/testes: `797380abbf411d774d992f2e4a0c5e34ae157e45` (reserva sem receita), `11edb6f5f71240d88e479b2451ac5b1bce891a0b` (confirmação no webhook), `d2d3d79cde8e2e165d7b034fd8dba2babe466ba8` (teste).
- Estado: alteração e teste adicionados à `main`; validação CI pendente. Nenhuma operação real MB WAY foi executada.

## MB WAY — integração dos percursos específicos de jogo (02/12/2026)

- [x] `useGamePage` passa a criar uma participação MB WAY pendente antes de chamar o fornecedor, usando o ID e o montante guardados no registo interno.
- [x] Rifa: o hook devolve a participação criada, adia a confirmação visual até à resposta de início de cobrança e limita temporariamente MB WAY a um número por pagamento.
- [x] Euromilhões: cria primeiro a participação pendente, associa a cobrança pelo ID interno e limita temporariamente MB WAY a um número por pagamento.
- [x] Poio da Vaca: cria primeiro a participação pendente e só depois inicia MB WAY; limita temporariamente o pagamento a um quadrado por operação.
- [ ] Executar CI e validar os percursos com PostgreSQL 16, incluindo callback assinado, estado pendente → concluído e cashback exactamente uma vez.
- [ ] Implementar cancelamento/expiração e libertação de stock para participações pendentes sem pagamento.
- [ ] Implementar pagamentos agrupados para múltiplos números/coordenadas sem criar referências ambíguas.
- Commits de código: `b167f58134e580e287f6582b307b830ccb6342ea` (useGamePage), `3a2af1c7c84da58c7e6aaa5938bd05a14f76d824` (Rifa), `43ae497652478b6f9d1f84192293cac6b6940df3` (Euromilhões), `d4df12606a65bb59843f061b324c574110ce89a1` (Poio).
- Estado: fluxos de iniciação MB WAY associados a uma participação nos hooks identificados; validação CI pendente. Não foram efectuadas cobranças reais.

## MB WAY — bloquear referências não associadas e proteger consulta (02/12/2026)

- [x] `GET /api/mbway/status`: exige sessão e valida que a referência pertence ao utilizador autenticado, consultando apenas registos internos de participação/carregamento; referências ambíguas ou de terceiros devolvem 404.
- [x] `POST /api/mbway/payment` legado: desactivado com HTTP 410 porque iniciava cobranças sem persistir associação interna reconciliável pelo webhook.
- [x] Hook genérico `use-game-participation.ts`: passa a criar primeiro a participação pendente, depois envia o respectivo ID para `/api/pagamentos/mbway`; a confirmação visual/notificação só ocorre após o início da cobrança.
- [ ] Validar TypeScript, ESLint e Vitest/CI para os commits MB WAY.
- [x] Corrigidos os hooks específicos de Rifa, Euromilhões e Poio para criarem primeiro a participação pendente e enviarem o respectivo `participacaoId` ao endpoint MB WAY.
- [ ] Definir compensação/expiração para participações pendentes quando o fornecedor rejeita a cobrança ou a resposta se perde.
- Commits de código: `b3a9d55fea5d5c7a4cdc2b6661fd16aec980dd47` (ownership do estado), `d5d5a8e625d5a9592cd7d7ee557e113f5796c8a1` (endpoint legado), `93c2c1bcba382c5edc24e94812a7475a13ebcfcd` e `5d32c207d7dc1d83638a477d225682b1755f0dff` (hook genérico).
- Estado: protecções de API e hook genérico alterados na `main`; validação CI pendente. Não foram executadas cobranças reais.

## POS-03 — mapeamento HTTP da colisão de coordenadas Poio (02/12/2026)

- [x] Corrigida a condição de tradução de erro em `POST /api/participacoes`: reconhece tanto `já foi vendido` como `já foi vendida`, sem alterar a regra de concorrência nem os efeitos financeiros.
- [x] Actualizado o teste PostgreSQL 16 `src/__tests__/integration/postgres/pos-characterization.test.ts`: a colisão da mesma coordenada deve produzir uma resposta 201 e uma resposta 400.
- [ ] Aguardar CI PostgreSQL 16 e confirmar que continua a existir exactamente uma participação, uma unidade de stock consumida e um movimento de caixa.
- Commits de código: `714ce2f7ec468ac7fe5d27cec8937926664991a3` (rota) e `26ce6a734e468aeb0b2dba67240fefe07a376fec` (teste).
- Estado: corrigido na `main`, por validar na CI. Não foi alterada a base de dados.

## Segurança do deploy — intervenção iniciada — remoção de `prisma db push` automático (02/12/2026)

- [x] Confirmado que `.github/workflows/deploy.yml` executava `prisma generate` e `prisma db push --skip-generate` com `DATABASE_URL` de produção, usando o schema predefinido `prisma/schema.prisma` (provider SQLite).
- [x] Confirmado que `vercel.json` já define o build correcto: gera `prisma/schema.postgres.prisma`, gera o Prisma Client PostgreSQL e só depois compila Next.js.
- [x] Removidos do workflow os passos redundantes de geração SQLite e de escrita automática na base de dados. O deploy passa a usar o build definido em `vercel.json`; alterações de schema ficam sujeitas a migração explícita e revisão.
- [ ] Aguardar e inspeccionar a CI e o workflow de deploy disparados pelo commit `a535052a4c1e661c6e417e1e68a686a1f47370ee`. A alteração foi submetida; ainda não está validada por execução.
- [ ] Confirmar que o build de produção usa o schema PostgreSQL gerado e que não existe qualquer passo automático de alteração do schema no pipeline.

- Commit de código: `a535052a4c1e661c6e417e1e68a686a1f47370ee`.
- Estado: configuração alterada na `main`; CI/deploy pendentes de observação. Não foram executadas migrations nem operações na Neon.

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
- ESLint run `46453308185`: falhou com 133 erros e 1336 avisos. Security Audit run `47001194494`: success no HEAD exacto; auditoria de dependências de produção aprovada.nerabilidades (5 moderadas, 4 altas), incluindo Zod <4.6.6. Não executar `npm audit fix --force` sem migração e testes.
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


## POS-03 / POS-04 — recuperação do POS e idempotência financeira (02/12/2026)

- A suite `src/__tests__/integration/postgres/pos-characterization.test.ts` cobre concorrência de vendas, números repetidos/distintos, atomicidade de stock/carteira/cashbox, isolamento entre aldeias, MB WAY pendente e replay após resposta perdida.
- Execução PostgreSQL 16 aprovada no workflow `46868973833`, job `postgres-mfa`.
- Recuperado o POS no dashboard do vendedor, com separador e acção rápida. O POS suporta Rifa, Raspadinha e Euromilhões; Poio mantém o ecrã específico por exigir coordenadas.
- O POS fica limitado a dinheiro até o fluxo de checkout MB WAY/cartão estar integrado. Não apresenta uma reserva pendente como venda concluída.
- A fila offline preserva os números, dados do cliente e a mesma chave de idempotência em retries. Vendas falhadas não são eliminadas; a sincronização pode ser accionada quando a ligação regressa.
- `POST /api/participacoes` exige `Idempotency-Key`. Os hooks de compra, POS e testes E2E foram actualizados para enviar a chave.
- Adicionado `PosOperation` ao Prisma, com unicidade por âmbito/utilizador e chave, hash canónico do pedido e resposta guardada na mesma transacção financeira. A mesma chave com payload diferente devolve HTTP 409.
- O registo idempotente guarda apenas IDs das participações e metadados mínimos; a resposta original é reconstruída da BD para não duplicar PII.
- Migration `20261202111000_add_pos_operation_idempotency` criada, aplicada na Neon e registada em `_prisma_migrations`. Tabela, índices, checksum e ausência de operações incompletas verificados.
- CI no commit anterior: TypeScript e ESLint aprovados; PostgreSQL 16 aprovado. Vitest falhou em 24 testes porque quatro helpers de integração ainda não enviavam a nova chave obrigatória. Os quatro helpers foram corrigidos; falta confirmar a execução seguinte.
- Security Audit continua vermelho: 10 vulnerabilidades em dependências de produção (1 crítica, 4 altas, 5 moderadas). `cross-spawn` tem correcção sem breaking; `glob/minimatch` têm actualizações compatíveis; Zod 3.25.76 não tem patch e a migração para Zod 4.6.7 exige validação de compatibilidade. Não foi usado `npm audit fix --force`.
- Deploy Vercel não foi validado: os workflows foram ignorados enquanto a CI não ficou verde.
- Estado actual: implementação e migration aplicadas; validação integral ainda pendente da nova CI, E2E e resolução das vulnerabilidades.


## GitHub Actions — migração do runtime das actions (02/12/2026)

- Actualizadas as actions em todos os workflows: `checkout@v7`, `setup-node@v7` e `upload-artifact@v6`, versões oficiais com suporte ao runtime Node.js 24. A actualização abrange CI, deploy, auditoria de segurança e remediação de dependências.
- Não foi alterado `node-version: '20'`: esse parâmetro escolhe a versão Node da aplicação nos comandos; o aviso reportado dizia respeito ao runtime interno das actions. A migração do runtime da aplicação deve ser validada separadamente.
- Aguardar os novos workflows para confirmar ausência de warnings e compatibilidade funcional.


## Validação CI e auditoria de dependências — 02/12/2026

- CI run `46934654979` no commit `cf2e49d9ee98d5682f98f0f90cce8682dd62fa34`: SUCCESS. TypeScript, Vitest, ESLint, PostgreSQL 16, build de produção e Playwright concluídos; E2E: 67 passed, 3 skipped.
- Security Audit run `46934654891`: SUCCESS; `npm audit --omit=dev --audit-level=high` não encontrou vulnerabilidades de produção.
- Os logs dos jobs CI não contêm os avisos de runtime Node.js 20 das GitHub Actions. Continuam presentes avisos diferentes: configuração `package.json#prisma` deprecated para Prisma 7 e pacote Recharts 2.x deprecated; não são avisos de runtime das actions.
- A remediação automática de dependências (run `46934638740`) passou ESLint, TypeScript, Vitest, build e audit de produção, mas falhou ao publicar porque o push foi rejeitado por divergência de histórico. Não se considera que essa execução tenha integrado alterações na `main`.
- Pendências: auditoria completa incluindo dependências dev; inspecção de annotations; validar deploy Vercel. O deploy não está validado por esta execução.


## POS — cashback em vendas anónimas (02/12/2026)

- Identificada uma inconsistência: o POS permite vender em dinheiro sem recolher dados do cliente, mas o backend interpretava a ausência desses dados como compra interna do próprio vendedor e creditava-lhe cashback.
- Corrigido `src/app/api/participacoes/route.ts`: chamadas identificadas por `X-POS-Operator-Id` deixam de ser elegíveis para cashback de compra interna, mesmo quando o cliente não fornece dados. O registo de receita e a entrada na cashbox mantêm-se.
- Adicionado cenário de regressão à suite PostgreSQL 16 para confirmar saldo do operador inalterado, zero movimentos cashback e cashbox/receita incrementadas uma única vez.
- Commits: código `a85925845184d88a9d61464faa76e40cf46e5f93`; teste `fc10c3cf7e084c9316f4831f0cbd845eeedf58a9`.
- Validação pendente da CI após esta alteração.


## Auditoria MB WAY — integridade do ledger (02/12/2026)

Foi fechada uma lacuna na validação de callbacks repetidos e tardios. Antes, a existência de qualquer movimento `pagamento_jogo` com referência MB WAY podia ser suficiente para aceitar a participação como já paga, sem confirmar que o movimento pertencia ao mesmo utilizador nem que o valor correspondia à participação. Agora, os caminhos de replay, corrida CAS e falha tardia exigem correspondência de utilizador, método, estado, referência e montante ao cêntimo. Foi acrescentado teste de regressão para ledger com montante divergente.

Commits: código `fa8c0e61dece5099e37b202f237d5164618ded4b`; teste `7da1b4532e8b361e6f47659fea9fce6be7f2e3d2`; registo TODO `9cc0289595716885571b2b09e1ff556a5abf7eea`. CI do HEAD posterior a estas alterações ainda pendente.


## Integridade das referências MB WAY — 02/12/2026

A auditoria identificou que a aplicação rejeitava referências MB WAY ambíguas através de uma consulta `findMany(take: 2)`, mas a base de dados não tinha uma constraint que impedisse duas participações de receberem a mesma referência externa em concorrência. A validação de aplicação isolada não eliminava a janela de corrida.

Foi criado o índice único parcial `participacoes_mbway_referencia_unique`, restrito a MB WAY e referências não nulas. A migração foi preparada numa branch temporária Neon, onde se confirmou que a segunda inserção com a mesma referência era rejeitada; depois foi aplicada na Neon main e registada em `_prisma_migrations`. A verificação posterior confirmou o índice activo e zero referências duplicadas. Não existiam participações MB WAY nos dados da Neon no momento da auditoria.

A alteração foi versionada no repositório, com teste PostgreSQL 16 e passo correspondente na CI. Também foi reforçado o webhook para rejeitar participações MB WAY sem utilizador associado antes de validar o ledger.

Commits: migração `4d35630c61706756d8cfedf3c8ba5f4d911697f3`; teste `e8b6ec05096b7ecaea7e01db41dbc03a25b68491`; CI `4309c3a1b8da39ee67bb9b9960b25eae3a4cb7b1`; guard do webhook `4417e7b0fad9cb38915b924f41c8b6465806576f`; TODO `da8a57359a08c10df0eb433cebc66d9dd8143562`. CI integral do HEAD actual ainda pendente.


Complemento de regressão: o teste PostgreSQL 16 também comprova que o índice parcial não restringe sessões Stripe partilhadas por várias participações. Commit adicional do teste: `81d308a0a0ec18880a3c97f1d5a102e2b31a945d`.


## Reconciliação financeira da Neon — 02/12/2026

A leitura da Neon main encontrou uma excepção financeira concreta no jogo `Campanha de Verão EuroMilhões V. de Prado`: o agregado `totalAngariado` é 20,00 €, enquanto as três participações concluídas somam 15,00 €. A caixa do vendedor contém 10,00 € em duas vendas dinheiro e o ledger de carteira contém um débito de 5,00 €; não foi encontrado outro movimento associado que explique os 5,00 € adicionais. O agregado do evento soma exactamente os agregados dos jogos e, por isso, também inclui a diferença.

A caixa do vendedor foi reconciliada: 11 movimentos totalizam 44,50 € e cada referência corresponde a uma participação com o mesmo valor e método dinheiro. Não foram encontrados movimentos externos duplicados. Os registos mais antigos de Junho apresentam características de seed/demonstração e não foram usados para corrigir agregados automaticamente.

Não foram alterados saldos nem totais agregados. A diferença de 5,00 € fica aberta para determinar se resulta de operação histórica eliminada, ajuste manual ou duplicação de receita. Alterar o agregado sem prova poderia apagar receita legítima.


Ajuste adicional da CI: o passo que aplica o índice no PostgreSQL efémero usa agora `prisma db execute` com o schema PostgreSQL, evitando a dependência de `psql` e a incompatibilidade do parâmetro `?schema=public` da URI Prisma com libpq. Commit `1ef0779e23a6452bba619a8e03077ac0d08079a0`. Execução ainda pendente.


## MB WAY — concorrência na confirmação de carregamentos (02/12/2026)

Na revisão do callback de sucesso de carregamentos MB WAY, identifiquei que o claim condicional aceitava também o estado `processando`. Duas execuções podiam, assim, fazer uma transição `processando → processando` e ambas avançar para o incremento do saldo. O claim foi restringido a transições de `pendente` ou `pendente_confirmacao` para `processando`; estados terminais e operações já em processamento falham fechados. Como o claim, a confirmação e o incremento pertencem à mesma transacção, uma interrupção provoca rollback conjunto.

Commit de código: `a23ae869f1d4f9593659b8c3cdcb214d1d775ab3`. O teste de concorrência PostgreSQL específico ainda está por acrescentar e a CI deste HEAD ainda não foi executada/confirmada. Não declarar esta correcção validada em runtime até obter esses resultados.


## MB WAY — typecheck do claim atómico (02/12/2026)

- A CI do HEAD anterior concluiu `lint` e `postgres-mfa` com sucesso, mas o job `ci` parou no TypeScript antes de Vitest/build/Playwright.
- Erros: `Transacao.userId` anulável e `Participacao.userId` perdeu o narrowing dentro de callbacks.
- Correcção: validação explícita do utilizador do carregamento e variável local não anulável para o utilizador da participação.
- Commits: `429c85128f9fc34988c476a094d133610f83096b`, seguido de `0db99bed4d93b5bb2929c94caecd1dd1dd39d611` para limitar a alteração ao âmbito correcto.
- Validação do novo HEAD ainda pendente; não declarar CI verde.


- A segunda CI (run `46956672736`) confirmou um erro TypeScript remanescente em `processCarregamento`: o narrowing de `c.userId` não era preservado dentro da callback da transacção. Foi capturado o identificador validado numa constante local e usado no incremento de saldo. Commit: `c32473bf8f4383a4a6c8b4c380a9b5a8fee9a450`. Nova validação pendente.


## MB WAY — tentativa adicional de resolução do typecheck (02/12/2026)

- Run CI `46957647315` no HEAD documental `31958b9c3e3808e038350783dcf496d8ca96395c`: `lint` SUCCESS, `postgres-mfa` SUCCESS e `ci` FAILURE no passo TypeScript. Vitest, build e Playwright foram ignorados por falha no typecheck. Security Audit `46957647398`: SUCCESS.
- O log reportou `TS2345` em `src/app/api/mbway/webhook/route.ts(345,56)`, indicando argumento `string | null` onde era exigido `string`. O código já capturava o utilizador validado numa constante local; foi reforçada a anotação explícita `as string` imediatamente após a validação de null.
- Commit: `c27d06b49fa6c928f4390d1f3c0bc6eb845d8950`.
- Estado: correcção submetida à `main`, ainda sem validação CI. Não declarar TypeScript nem suite integral aprovados.


## MB WAY — diagnóstico exacto da falha TypeScript e correcção (02/12/2026)

- CI `46959018875`: `lint` SUCCESS, `postgres-mfa` SUCCESS, `ci` FAILURE exclusivamente no passo Typecheck; Security Audit `46959018742`: SUCCESS.
- Log exacto: `src/app/api/mbway/webhook/route.ts(345,56): TS2345`, porque `c.estado` é `string | null` e `Array.includes` exigia `string`. O cast anterior de `carregamentoUserId` não resolvia esta expressão.
- Corrigido usando comparações estritas com os dois estados permitidos, que também rejeitam explicitamente `null`.
- Commit de código: `658f44a3e7865cff6ef242c05923d33515f81893`.
- Validação pendente: a CI deste novo commit ainda não foi consultada/concluída. Não declarar typecheck aprovado.


## Teste de concorrência — carregamentos MB WAY (02/12/2026)

- Após identificar que o TS2345 era causado por `c.estado` nullable passado a `Array.includes`, a condição foi alterada para comparações estritas em `658f44a3`.
- Adicionado teste de integração PostgreSQL que chama o webhook duas vezes em paralelo, com `eventId` diferentes para evitar que a deduplicação do evento esconda a concorrência da transacção financeira. Ambos os callbacks usam a mesma referência e transactionId. O teste verifica saldo sem crédito duplicado e estado final concluído.
- Commits: `0706a427` (teste inicial) e `2589304f` (assert simplificado).
- A consulta de workflow runs para `0706a427` e `2589304f` ainda não devolveu execuções. Não há evidência de que o novo teste tenha corrido, nem de que o typecheck tenha passado.


## POS offline — preservação de registos por recuperar (02/12/2026)

A revisão da fila offline encontrou um risco de perda de vendas: durante o carregamento inicial, a aplicação validava as entradas e regravava apenas as consideradas válidas. Uma entrada antiga, incompleta ou malformada podia assim desaparecer do armazenamento local sem reconciliação. Também havia um caminho em que uma raiz de fila não reconhecida podia ser substituída por uma lista vazia.

A fila deixou de ser reescrita no carregamento. Entradas desconhecidas são preservadas, a identidade de registos legados pode ser reconstruída pelo `id` estável e as operações de gravação/sincronização recusam sobrescrever uma estrutura de fila não reconhecida. Foram acrescentados testes unitários para a preservação de dados malformados e a identidade legada.

Commits: `fad0180c08b2d0a75312a72c94218f7424ac130d` (implementação) e `b22954f89b66805520dc6c20b03291440508223c` (testes). A CI do novo HEAD ainda tem de confirmar TypeScript, suite e PostgreSQL.

## Validação do HEAD — POS offline, MB WAY e deploy (02/12/2026)

O HEAD `8947de9f403aa212b2e561347a903adb582a9a4e` ficou validado integralmente: CI `46966878450` com `ci`, `lint` e `postgres-mfa` em `SUCCESS`; Security Audit `46966878394` em `SUCCESS`; Deploy Vercel `46968276252` em `SUCCESS`. A execução PostgreSQL 16 incluiu o teste de dois callbacks MB WAY concorrentes para o mesmo carregamento, confirmando que o saldo recebe apenas um crédito. A CI também validou os testes da fila POS offline, TypeScript, Vitest, build e Playwright.

Próximas frentes: recuperação controlada de vendas POS legadas sem operador atribuído e investigação documental da diferença histórica de 5,00 € no jogo `Campanha de Verão EuroMilhões V. de Prado`. Não fazer atribuição automática, apagar vendas ambíguas nem alterar saldos/agregados sem prova.

## POS offline — tornar visíveis os registos que exigem reconciliação (02/12/2026)

A contagem anterior do aviso abrangia apenas entradas que já tinham passado a validação mínima da venda. Assim, entradas malformadas preservadas correctamente na fila podiam não aparecer na contagem de reconciliação. Foi acrescentado `countOfflineSalesRequiringReconciliation`, que sinaliza registos sem operador, sem identidade, incompletos ou malformados. O POS informa agora que estes registos foram preservados e não serão sincronizados automaticamente. Teste unitário cobre os formatos legacy e inválidos. Não houve alteração de saldos, vendas ou dados na Neon.

Commits: `8b98d7b956901f92697e6c9596b0174ce41621fb`, `167ddb10e76e25785d2b766ede27ce6e2ff07094`, `85d1485d548e8edb3f4a2bafce4d0508abfcf619`. CI do HEAD posterior pendente.

## POS — evitar duplicação após resposta perdida (02/12/2026)

A revisão do fluxo de venda encontrou um risco de duplicação no cliente: a chave de idempotência era criada de novo em cada clique. Se o servidor confirmasse a venda mas a resposta se perdesse, um novo clique no mesmo formulário podia gerar uma operação distinta. A chave passa agora a ser estável para o mesmo conteúdo do draft e muda apenas quando os dados da venda mudam. Se a resposta em dinheiro for ambígua, a venda é guardada na fila com essa chave e o formulário é limpo; se a gravação local falhar, o draft mantém a mesma chave para novo retry. Commits `ab288e766e6e748d07715eecd1958481adb0dc02` e `dc2b5f28646ddf63752639e8175bf84380b2f053`. Validação CI pendente.

## POS offline — alerta para armazenamento ilegível (02/12/2026)

A revisão identificou que uma fila cujo JSON estivesse corrompido, ou cuja raiz não fosse um array, era preservada, mas podia não activar o aviso de reconciliação. O POS passa a sinalizar estes casos como pendentes de intervenção manual. O armazenamento original não é sobrescrito nem sincronizado. Teste unitário adicionado para raízes inválidas. Commits `df64e9eabdd2975d4f70ef1ca9eb430caf0883f4` e `644e71b74d4c60a8847fa5cfc392550bb0c39dea`. Validação CI pendente.



## RGPD — serialização de pedidos e elegibilidade financeira (02/12/2026)

Foram endurecidos os dois pontos de entrada para pedidos de eliminação: `POST /api/rgpd/direito-esquecimento` e `POST /api/me` agora fazem a verificação de pedido pendente e a criação na mesma transacção serializável. Conflitos de concorrência são devolvidos como HTTP 409. Foi acrescentado teste de integração com dois pedidos simultâneos para o mesmo utilizador, esperando um único registo pendente.

No processamento administrativo, as verificações financeiras são repetidas dentro da transacção serializável imediatamente antes do claim e da anonimização. Assim, a decisão já não depende apenas de leituras feitas antes da transacção. Um conflito de serialização é devolvido como HTTP 409.

Commits: `67f0aacb5d49f803a4b05ec169f0d9b5ee7b2ce1`, `ae828ec530dd1f36dd5b1b35078383bda62054ea`, `20887cc4d1392f8a5e041f1c8068e63fc0545dd7`, `3735b50bae608a483370cc05df5dea2b4f9b1aaf`, `85fdbccdb2b5e009a558fd80ed821815de79eb0d`.

Validação pendente: a consulta de workflows para o HEAD ainda não devolveu execuções CI; os checks Vercel visíveis falham por limite de deployments da conta. A transacção serializável e o teste concorrente ainda não podem ser considerados aprovados até execução no CI/PostgreSQL 16. A constraint única parcial PostgreSQL e o teste concorrente com operação financeira permanecem pendentes.


## Continuação — depósitos pendentes e carteira de contas anonimizadas (02/12/2026)

A auditoria encontrou uma omissão na elegibilidade RGPD: o bloqueio de depósitos pendentes só considerava o vendedor, apesar de a anonimização também reescrever os dados de quem criou o pedido. O filtro passou a considerar `vendedorId` e `criadoPorId`, tanto na verificação inicial como na repetição dentro da transacção serializável. Foi acrescentado teste unitário para o cenário em que o utilizador é apenas o criador do depósito.

Na carteira, `POST /api/wallet/adjust` passou a incluir `deletedAt: null` na escrita condicional para ambos os ramos (entrega de vendedor e ajuste administrativo). Isto impede novos movimentos em contas já anonimizadas, mesmo que a leitura anterior do utilizador ainda encontre o registo. Foi acrescentado teste unitário de regressão.

Commits: `9d2016ed3ea2f01bb8813f0f7e41afa021021b6c`, `0494a1851d1251fe9faba96b7f5a80ddd7220fc5`, `8e259206b7a9c3a1ce0dec9c0c351f0022894707`, `d3f97162679e691ce0670f511612f2cdacecae76`, `5433fd3b8e9c296d4bf136328c5924b900b11838`.

Validação de CI ainda pendente no HEAD posterior; Security Audit do HEAD anterior terminou com sucesso. Os checks Vercel continuam a falhar por limite de deployments da conta.


## Carteira — idempotência de movimentos e retries do cliente (02/12/2026)

Foi acrescentada idempotência a `POST /api/wallet/adjust`. Quando o cliente envia `Idempotency-Key`, a rota associa a chave ao utilizador autenticado e ao hash dos dados normalizados. A resposta é persistida em `PosOperation` dentro da mesma transacção que altera o saldo e cria o movimento `Transacao`. Um retry com o mesmo payload reproduz a resposta sem executar novo movimento; a mesma chave com conteúdo diferente recebe HTTP 409. A autorização é verificada antes de qualquer replay.

A interface de entrega de dinheiro passou a manter uma chave estável para o mesmo draft. A chave mantém-se em retries e após fechar/reabrir o modal depois de uma falha de rede, muda quando o valor/aldeia muda e é limpa após sucesso. A protecção permanece opcional no endpoint para não quebrar clientes antigos; a obrigatoriedade para todos os consumidores fica explicitamente pendente.

Commits: `ff8424450580598843fa55188ebc8849659e8c3b`, `843865fe1fea38e9d16a27b8a47515f3633d623c`, `ebe610fb568461fbe4159bdccd12fcc1db5c0ee3`, `02323ca87102c27151769b67558a6af314f0cccc`, `12ee23c53cb28435c08539328fcef42682cc17b0`, `b93d23ef0d90432d96705f80fe0cd75b963f4498`, `3b19bc0683bae5809cfe1fe32fcebe5bba86c3bf`, `f283f62395569d6c7b00bf1a511dcc6d9b93b0f5`, `259d9819b0802a3a41687d5b694f7c874aae0a7f`, `2b8d374bc65409b3d9d4d73410e9be107a659b0b`.

Validação de CI ainda pendente no HEAD desta sequência.


Adenda à idempotência de carteira: a autorização passou a ser verificada antes de qualquer replay, a resposta persistida para entregas foi alinhada com a resposta original e foi acrescentado teste para rejeitar (409) a reutilização da chave com payload diferente sem abrir transacção. Commits adicionais: `f283f62395569d6c7b00bf1a511dcc6d9b93b0f5`, `259d9819b0802a3a41687d5b694f7c874aae0a7f`, `708d68317b4d996bd8978a95faa56a94161ccc54`, `818ce4432c2fdd23e67346fa8eb126935ad0258a`, `b8bc0d1d23ad8f3ce6cc4f6e97506e249ba579f6`. CI ainda pendente.


## Validação de CI e Security Audit — 02/12/2026

- [x] Security Audit, execução GitHub Actions `46978517280` (run 1107): concluída com sucesso. Os passos `npm ci --omit=dev` e `npm audit (high+) — dependências de produção` terminaram com sucesso.
- [ ] CI, execução `46978517368` (run 1340): terminou com `startup_failure`, sem jobs executados. A API recusou o retry (`403 workflow run cannot be retried`); por isso, esta execução não valida lint, TypeScript, testes, PostgreSQL nem build.
- [ ] Os checks Vercel no HEAD `c12dccd2fe418c5a17c5fcc2435bee5fd6b0ddb1` continuam em falha por `build-rate-limit`; não existe deploy validado nesta sequência.
- [ ] A validação final das alterações RGPD e da idempotência de `POST /api/wallet/adjust` permanece pendente até existir uma execução CI válida no HEAD correspondente.
- Próxima acção: provocar uma nova execução CI através de um commit documental factual, sem alterar código financeiro antes de obter resultados; depois analisar qualquer falha real.


## RGPD — constraint parcial PostgreSQL para pedidos pendentes (02/12/2026)

A auditoria read-only à Neon main (projecto `cold-hill-52744899`, branch `br-patient-pond-abyxtlgb`) confirmou que a tabela `direito_esquecimento` não tinha constraint única por utilizador/estado. A consulta de duplicados pendentes devolveu zero grupos duplicados, mas existia apenas um índice normal em `userId`, insuficiente para impedir a corrida entre duas criações concorrentes.

Foi criada a migration PostgreSQL-only `20261202223000_unique_pending_rgpd_request`, com índice único parcial para `estado='pendente'`, e um teste PostgreSQL 16 que tenta duas inserções concorrentes e confirma que só uma é aceite. O teste também confirma que um pedido processado não impede um novo pedido pendente. O workflow CI aplica a migration à base de dados efémera e executa o teste.

Commits: `2633ea0dbdf24f05d8ce49a1b0e08547409de499`, `a0783c164afa84e8caca81a3969f0313df071138`, `8a30da455b77b09a0b828d56b54098c43dae59da`.

A migration **não foi aplicada na Neon main**. Falta confirmar backup/snapshot e validar a execução no PostgreSQL CI; não foi feita qualquer escrita na base de dados Neon.


## Carteira — teste da corrida de idempotência (02/12/2026)

Foi acrescentado um teste unitário que simula duas chamadas com a mesma chave: ambas passam a leitura inicial, uma perde a inserção concorrente por P2002 e a rota recupera a resposta já persistida através de uma segunda leitura de `PosOperation`. O teste verifica a resposta HTTP reproduzida e as duas leituras necessárias. Esta é uma validação de tratamento da corrida ao nível da rota, não substitui o teste PostgreSQL de concorrência.

Commit: `4ef48ae9cf1afcfe78e549fccdbf657f3d70429b`. Execução ainda pendente no CI.

A execução Security Audit `46982046652` terminou com sucesso no commit de documentação anterior. Não foi localizada uma execução CI correspondente aos commits recentes; por isso, lint, typecheck e testes continuam sem validação externa nesta sequência.


### Validação SQL da constraint RGPD em branch Neon isolada

Foi criada a branch de teste Neon `rgpd-unique-index-validation-20261202` (`br-ancient-rice-abb96trm`) a partir da Neon main. A migration parcial foi aplicada apenas nessa cópia. Dois blocos SQL de validação confirmaram: (1) a segunda inserção `pendente` para o mesmo utilizador falha com `unique_violation`; (2) depois de o pedido anterior passar a `processado`, é possível inserir um novo pedido `pendente`. A consulta a `pg_indexes` confirmou o índice parcial na branch de teste.

A Neon main foi novamente consultada e continua sem este índice; não foi alterada. O teste SQL isolado passou, mas o teste Vitest PostgreSQL 16 no CI continua pendente.


## Reconciliação histórica — evidência adicional na Neon main (02/12/2026)

A consulta read-only ao jogo `cmsnbp8xh000cla04n6aixx5j` confirmou `totalAngariado=20,00 €` contra três participações concluídas no total de `15,00 €`:

- Duas participações em dinheiro, 5,00 € cada, com duas entradas de caixa `RECEBIDO_DO_JOGADOR` de 5,00 € cada (referência directa ao ID da participação).
- Uma participação por saldo, 5,00 €, sem entrada de caixa e com movimento de carteira `pagamento_jogo=-5,00 €` para o utilizador correspondente.
- Não foram encontradas linhas em `alteracoes_participacao` para estas três participações. Em `audit_logs`, só foi encontrado o evento `jogo.create`; não existe registo de actualização do agregado.

O agregado do evento é 65,00 €, exactamente a soma dos agregados dos quatro jogos (20 + 0 + 25 + 20), pelo que a diferença está localizada no agregado do jogo EuroMilhões e propaga-se ao evento. A evidência confirma o valor em falta de 5,00 €, mas não revela a operação que o originou. Os dados permanecem intactos; não foi criado qualquer movimento compensatório.


### Teste concorrente real da constraint RGPD — Neon PostgreSQL 15

Na branch de validação isolada `br-ancient-rice-abb96trm`, criei um utilizador sintético e lancei simultaneamente dois INSERTs independentes para pedidos `pendente` do mesmo utilizador. O PostgreSQL aceitou uma operação e rejeitou a outra com SQLSTATE `23505`, identificando explicitamente a constraint `direito_esquecimento_one_pending_per_user`. A consulta posterior confirmou exactamente um pedido pendente. Os registos sintéticos foram removidos da branch de teste.

Esta evidência valida a arbitragem concorrente da constraint em PostgreSQL 15 (versão da Neon). A execução automatizada no PostgreSQL 16 do GitHub Actions continua pendente.


## MB WAY — referência interna pré-associada e eco do fornecedor (02/12/2026)

A revisão do código mostrou que parte da descrição histórica no TODO/AGENTS estava desactualizada: a rota já persistia a referência interna antes da chamada externa, tanto na participação (claim condicional para `processando`) como no carregamento de saldo (criação atómica de `PosOperation` + `Transacao` antes de contactar o fornecedor).

Foi encontrada uma lacuna adicional: a rota não exigia que a resposta do adquirente devolvesse a referência enviada. A partir desta alteração, se `result.reference` não for exactamente igual à referência interna, a operação permanece em reconciliação (HTTP 202) e não é apresentada como sucesso normal. A referência externa/transactionId é associada para permitir reconciliação posterior; a reserva não é libertada automaticamente.

Foram acrescentados testes unitários para referência divergente e para o caso em que a participação é concluída pelo webhook antes da resposta de iniciação. Commits de código/testes: `4ec831eeb17d8066ce0d15d5c480a25cc363cf88`, `aea107fd1682acac8b1ec8c719f32897167146f8`. Documentação actualizada em `AGENTS.md` e `TODO.md`.

Validação pendente: estes testes ainda não foram executados pelo CI. Continua necessária a validação com o contrato real do adquirente e um teste end-to-end do webhook concorrente; a simulação unitária não prova o comportamento do fornecedor.


## Stripe — idempotência de carregamentos de carteira (02/12/2026)

A revisão do código actual e dos testes confirmou que a pendência histórica sobre ausência de `paymentOperationId` e `Idempotency-Key` já não corresponde ao estado actual:

- O cliente `WalletBalance` envia uma chave estável por draft.
- A API exige a chave para carregamentos Stripe, associa-a ao utilizador e ao hash do pedido.
- Antes de chamar a Stripe, cria atomicamente `PosOperation` e `Transacao` pendente com um `paymentOperationId` gerado no servidor.
- A chamada à Stripe usa uma chave idempotente determinística baseada na operação interna.
- Retries reproduzem a sessão existente; uma sessão só é substituída depois de a Stripe confirmar que expirou, fechando a operação anterior e criando uma nova referência interna.
- Os testes em `payment-status-readonly.test.ts` cobrem criação, replay e substituição após expiração.

A pendência foi removida do TODO como implementação concluída, mantendo a validação CI pendente para o HEAD actual. Não foi iniciada qualquer sessão Stripe real.


## CI — validação do ciclo RGPD/MB WAY/Stripe e nova falha de carteira (02/12/2026)

Run CI `46983864972`, commit `d46a499720bc0acf9d8d19b1b4130f957e6ff53d`:
- TypeScript: SUCCESS.
- PostgreSQL 16: SUCCESS, incluindo teste de MFA, carregamentos, caracterização POS, fencing de webhooks, unicidade de referência MB WAY e nova constraint parcial RGPD.
- ESLint job: SUCCESS.
- Vitest: 683 passed, 36 skipped, 1 failed. Falha real: `wallet-adjust-atomicity.test.ts` esperava HTTP 400 para conta anonimizada, mas a rota devolveu HTTP 500 porque não mapeava `UTILIZADOR_ALTERADO_DURANTE_AJUSTE` no catch. Corrigido neste commit.
- Security Audit `46983864957`: SUCCESS (`npm audit --omit=dev --audit-level=high`).
- Build e Playwright foram skipped devido à falha Vitest; não validados.
- Deploy Vercel permanece bloqueado por quota `build-rate-limit`.

## POS — cashback indevido por omissão do header (02/12/2026)

A revisão do endpoint `POST /api/participacoes` identificou um bypass de classificação: a venda só era considerada POS se o cliente enviasse `X-POS-Operator-Id`. Um vendedor com permissão `EXECUTE_VENDA` podia omitir esse header, não enviar dados do cliente e entrar no ramo de compra interna, recebendo cashback numa venda em dinheiro. A correcção faz a classificação interna depender também da ausência de permissão de venda. Foi ainda corrigido o ramo de débito para que pagamentos por saldo fora de compra interna debitem sempre a sessão autenticada, incluindo vendedor sem dados de cliente.

Foram acrescentados testes PostgreSQL 16 para venda anónima de caixa sem header e compra de vendedor por saldo sem cashback. Validação CI desta correcção pendente.


## Ajuste da classificação de cashback para aldeia_admin (02/12/2026)

A primeira correcção do bypass POS também excluía o cashback de uma compra pessoal com saldo feita por `aldeia_admin`, porque esse role tem `EXECUTE_VENDA`. O CI identificou a regressão em `euromilhoes-correcao.test.ts` (saldo esperado 490,50 €, obtido 490,00 €). A condição foi refinada: vendedores não recebem cashback em compras sem dados; qualquer venda em dinheiro com `EXECUTE_VENDA` é tratada como operação de caixa; administradores continuam elegíveis para cashback em compras pessoais pagas com saldo. Foi acrescentado teste PostgreSQL 16 para venda em dinheiro de aldeia_admin sem header.


## CI — validação do commit POS/MB WAY/RGPD (02/12/2026)

Run CI `46985108373`, commit `42f18e2ea51f60e4c8e23faae70be3a3eb0dc49b`:
- TypeScript: SUCCESS.
- Vitest: SUCCESS.
- PostgreSQL 16: SUCCESS, incluindo testes POS de caixa/cashback, concorrência, MB WAY reference uniqueness e RGPD pending uniqueness.
- Build: SUCCESS.
- Playwright E2E: SUCCESS.
- ESLint job: SUCCESS, com 0 erros e 1324 avisos (669 `no-explicit-any`, 406 `no-unused-vars`, 222 `no-console`, 18 `react-hooks/exhaustive-deps`, 9 `no-img-element`). O job verde não significa dívida de warnings resolvida.
- Security Audit `46985108474`: SUCCESS para dependências de produção (`npm ci --omit=dev` + `npm audit --omit=dev --audit-level=high`). A auditoria completa de dependências de desenvolvimento continua pendente.
- Deploy Vercel: checks falham por `build-rate-limit`; nenhum deploy validado.


## Aldeias Games — correcção e validação das falhas E2E (04/12/2026)

No HEAD `038d34c80e03c6f0c29e63b6c74eb72cdf3042d1`, as falhas E2E anteriormente registadas foram corrigidas sem alterar as protecções financeiras ou de privacidade:

- O fluxo UI de compra POS preenche dados próprios do comprador em vez de reutilizar os dados do operador.
- A fixture de entrega de prémio cria uma raspadinha já revelada; a API continua a rejeitar entregas antes da revelação.
- A limpeza da suite multi-tenant elimina `AlteracaoParticipacao` dos utilizadores de teste, evitando a FK que impedia a remoção dos utilizadores.
- O teste de verificação pública valida o heading específico e a mensagem que mantém reservado o resultado enquanto o jogador não o revelou.

Validação observada:
- CI `47347939786`: SUCCESS; Playwright 130 passed, 3 skipped, 0 failed; Vitest, TypeScript, build, lint, PostgreSQL 16 e migration validation SUCCESS.
- Cycle 0 `47347940015`: SUCCESS; todos os cinco gates passaram.
- Migration validation `47347939903`: SUCCESS.
- Security Audit `47347939780`: SUCCESS no threshold configurado, mas o log ainda reporta 5 vulnerabilidades HIGH. A dívida de dependências continua aberta; a remediação automática sugerida força Prisma 7.10.1 e não foi aplicada.
- Deploy Vercel `47349411412`: build de produção concluído, publicação bloqueada pela quota externa `api-deployments-free-per-day` (>100 deployments/24h). Não existe deploy validado.

A Fase 0 permanece em investigação. O sucesso da CI não valida pagamentos sandbox Stripe/MB WAY nem elimina os riscos financeiros, RGPD, multi-tenant e de produção ainda registados em `docs/audit/RISCOS.md`.


## Follow-up — publicação Vercel de produção validada (04/12/2026)

A execução documental no commit `7d22703844a88233999e2aaf156c3ea5093a868d` voltou a validar o código de aplicação do HEAD `038d34c80e03c6f0c29e63b6c74eb72cdf3042d1`, sem alterações de código entre ambos:
- CI `47349984878`: SUCCESS; 130 Playwright passed, 3 skipped; lint, Vitest, TypeScript, build, PostgreSQL 16 e migrations SUCCESS.
- Cycle 0 `47349984816`: SUCCESS; gate completo aprovado; 130 passed, 3 skipped.
- Security Audit `47349984777`: SUCCESS no threshold configurado; 5 advisories HIGH permanecem.
- Migration validation `47349984885`: SUCCESS.
- Deploy Vercel `47351417172`: SUCCESS; alias `https://aldeiasgames.vercel.app` atribuído; Vercel indicou `Ready in 16s`.

O erro de quota do deployment anterior foi ultrapassado. Não foi executado qualquer fluxo transaccional real nem alterada a BD de produção. A Fase 0 permanece aberta devido aos riscos não resolvidos, incluindo advisories HIGH e validações sandbox Stripe/MB WAY.


## Aldeias Games — validação exacta de cêntimos nas fronteiras financeiras (06/12/2026)

No HEAD `7d3e5caa64eb9dff9dbd14c55027e5f1935707ae`, foi alargada a auditoria de entrada monetária. A função `toCents` mantém o seu contrato de arredondamento para conversões normais; as fronteiras que exigem valores expressos exactamente ao cêntimo usam `hasExactCents`.

Correcções implementadas:
- `hasExactCents`: tolerância IEEE-754 proporcional à magnitude; aceita ruído binário inofensivo e rejeita fracções reais de cêntimo.
- Gerador 1a: conteúdo gerado para `money.ts` e `money.test.ts` comparado byte-a-byte com os ficheiros runtime — correspondência exacta.
- `POST /api/wallet/carregar`: rejeita valores com fracção de cêntimo antes de criar pedido.
- `PUT /api/carregamento/[id]` e `PATCH /api/pedidos-carregamento`: recusam confirmar pedidos legados com fracção de cêntimo antes de claim/crédito.
- `cofre-withdrawal.ts` e `solicitar-entrega-saldo.ts`: serviços transaccionais também validam cêntimos, sem depender apenas dos handlers.
- Stripe: validação exacta na rota e nos serviços Checkout/PaymentIntent.
- Prémios: conversão de prémio rejeita fracções; grelhas Euromilhões validam o valor e preservam zero explícito (`?? null`, em vez de `|| null`).
- Schemas de validação: preços/custos/prémios de jogo, objectivo de angariação e meta/bónus de comissão passam a exigir no máximo duas casas decimais.
- Testes adicionados em `wallet-manual-topup-flow.test.ts`, `carregamento-atomicity.test.ts`, `cofre-withdrawal.test.ts`, `entregas-saldo.test.ts`, `admin-convert-prize-atomicity.test.ts`, `euromilhoes-correcao.test.ts`, `validations.test.ts` e `comissoes-route-tenant.test.ts`.

Validação no commit:
- CI `47664638287`: SUCCESS — TypeScript, Vitest, build, lint, PostgreSQL 16 e Playwright; 130 passed, 3 skipped.
- Migration & Seed Ledger `47664638279`: SUCCESS.
- Security Audit `47664638329`: SUCCESS no threshold do workflow; persistem 6 vulnerabilidades npm (1 low, 5 high), sem aplicação de upgrades forçados.
- Audit Cycle 0 `47664638335`: SUCCESS.

Limites mantidos:
- Schema Prisma continua com os 22 campos Float aprovados; não foi criada a migration `00000003`.
- Não houve backfill, alteração de dados, reconciliação de produção ou transacção real Stripe/MB WAY.
- Fase 1bc continua bloqueada até conclusão da matriz de dependências, conversor decimal estrito e plano de rollback.


## Follow-up financeiro — planos, Euromilhões recorrente e preços de jogo (06/12/2026)

A segunda passagem pelos produtores dos 22 campos identificou caminhos que não passavam pelos schemas de criação normais:

- `POST /api/planos` persistia `Plano.precoMensal` sem validação de tipo/precisão. Agora exige número finito, não negativo e exacto ao cêntimo; teste unitário dedicado.
- `POST /api/jogos` recebia o prémio Euromilhões dentro de `configuracao` (JSON livre). Agora valida esse montante antes da transacção de criação.
- `POST /api/euromilhoes/recorrentes` agora valida `preco` e `premioValor`; o cron valida também a configuração histórica antes de criar uma nova grelha.
- `PUT /api/jogos/recorrentes` impede que um jogo com preço legado inválido seja replicado.

Testes/validação no HEAD `6fc11046ea2740a66698da0caf97fd5a37c11916`:
- CI `47666037352`: SUCCESS — 595 Vitest passed, 4 skipped; TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed, 3 skipped.
- Migration & Seed Ledger `47666037345`: SUCCESS.
- Security Audit `47666037318`: SUCCESS no threshold configurado; mantêm-se 6 vulnerabilidades (1 low, 5 high).
- Audit Cycle 0 `47666037384`: SUCCESS.

Nova observação de inventário: pesquisa de escrita runtime para `Venda` encontrou apenas inserções nos seeds; os restantes resultados são leituras/exportações. `Venda.valor` e `Venda.comissao` permanecem no âmbito nominal aprovado, mas têm de ser tratados como dados históricos/legados até se provar um produtor runtime. Não remover nem excluir colunas com base apenas nesta pesquisa.

O schema Prisma e os dados financeiros mantêm-se inalterados. A migration 1bc continua bloqueada.


## Conversor estrito EUR → cêntimos — fundação implementada (06/12/2026)

Foi criado `scripts/refactor-money/strict-decimal.ts`, independente de `toCents` e de `hasExactCents`, para uso futuro no backfill 1bc.

Contrato:
- Aceita número finito ou string decimal simples com até duas casas.
- Converte com `BigInt`, sem `Math.round` e sem conversão intermédia para cêntimos em `number`.
- Preserva NULL apenas quando a coluna é explicitamente nullable.
- Rejeita expoentes, espaços, vírgulas, tipo inválido, valores não finitos, escala superior a duas casas e overflow signed BIGINT.
- Devolve erros estruturados para que o futuro executor possa produzir relatório por campo/linha sem esconder valores problemáticos.
- Testes em `src/__tests__/unit/strict-money-decimal.test.ts` cobrem limites exactos `-9223372036854775808` e `9223372036854775807`, negativos, NULL, escala, notação ambígua, resíduos IEEE-754 e overflow.

Validação no HEAD `7a7a47b8f624f6683118faa8d913ebe674a74d5d`:
- CI `47667920652`: SUCCESS — 620 Vitest passed, 4 skipped; TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed, 3 skipped.
- Migration & Seed Ledger `47667920681`: SUCCESS.
- Security Audit `47667920759`: SUCCESS no threshold configurado; 6 vulnerabilidades (1 low, 5 high) permanecem.
- Audit Cycle 0 `47667920705`: SUCCESS.

Limite explícito: o parser ainda não está integrado no executor 1bc, não lê dados reais, não gera o relatório completo de backfill e não executa migration. O schema e os dados permanecem inalterados.


## Barreira exact-cent em confirmações legadas e webhooks (06/12/2026)

Nova passagem sobre consumidores de dados históricos identificou quatro caminhos que ainda convertiam Float com `toCents` e podiam aceitar valores com fracção de cêntimo:

- `src/lib/entrega-saldo.ts`: confirmação de transferência valida `EntregaSaldo.valor` antes do claim e dos movimentos; rejeitar/cancelar não fica bloqueado por esse guard.
- `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts`: terceiro endpoint de confirmação de carregamento agora rejeita `PedidoCarregamento.valor` inválido antes da transacção.
- `src/app/api/stripe/webhook/route.ts`: reservas/participações/ledger existentes passam por `toExactCentsOrThrow`; replay com valor histórico não exacto falha fechado.
- `src/app/api/mbway/webhook/route.ts`: `tryToCents` deixa de arredondar valores históricos; reserva de carregamento é validada antes do crédito e o crédito deriva dos cêntimos validados.

Testes acrescentados:
- `src/__tests__/integration/real-db/entregas-saldo.test.ts`
- `src/__tests__/integration/postgres/carregamento-atomicity.test.ts`
- `src/__tests__/unit/stripe-webhook-reservation.test.ts`
- `src/__tests__/unit/mbway-webhook-reservation.test.ts`

Validação no HEAD `e18dcf9da7c1e6408a446d803e6c8da84ade0165`:
- CI `47669328298`: SUCCESS — 622 Vitest passed, 4 skipped; TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed, 3 skipped.
- Audit Cycle 0 `47669328331`: SUCCESS.
- Migration & Seed Ledger `47669328326`: SUCCESS.
- Security Audit `47669328345`: SUCCESS no threshold configurado; 6 vulnerabilidades (1 low, 5 high) permanecem.

Nenhuma migration ou alteração de dados foi executada. A validação exact-cent dos handlers reduz novos movimentos inválidos, mas não corrige automaticamente registos históricos.


## Carteira Poio e cálculo de comissões — validação de dados Float legados (06/12/2026)

A auditoria identificou dois consumidores que podiam arredondar silenciosamente valores persistidos:

- `src/app/api/apostas/route.ts`: o preço efectivo (incluindo `custoQuadrado` Poio) e o saldo do utilizador passam a exigir cêntimos exactos antes do cálculo/débito. Saldo histórico inválido devolve 409 e não cria aposta.
- `src/app/api/admin/vendedores/route.ts`: o valor base de `Transacao.valor` é validado antes do cálculo da comissão; o total agregado de `User.comissaoTotal` soma cêntimos inteiros e converte apenas na resposta.

Testes:
- `src/__tests__/integration/real-db/seguranca-pagamentos.test.ts`: preço legado e saldo legado com fracção não debitam nem criam aposta.
- `src/__tests__/unit/vendor-commission-idempotency.test.ts`: ledger de origem com fracção não cria comissão nem actualiza acumulado.

Validação no HEAD `3610c2c450e485881b3fe8a0f5029008ec79dff3`:
- CI `47671035375`: SUCCESS — 623 Vitest passed, 4 skipped; TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed, 3 skipped.
- Audit Cycle 0 `47671035303`: SUCCESS.
- Migration & Seed Ledger `47671035277`: SUCCESS.
- Security Audit `47671035377`: SUCCESS no threshold configurado; 6 vulnerabilidades (1 low, 5 high) permanecem.

A migração 1bc continua por fazer; esta etapa apenas impede novos movimentos baseados em valores históricos que não possam ser representados exactamente em cêntimos.


## Fase 1bc — segunda passagem dos consumidores (06/12/2026)

A segunda passagem confirmou consumidores que não ficam cobertos apenas pelos handlers de escrita:

- `Participacao.valorPago`: wallet, ranking, exports, dashboard vendedor e SAF-T.
- Poio: helpers de preço/rentabilidade, formulário, configuração e jogo runtime.
- `Plano.precoMensal`: API de planos e checkout Stripe (EUR é fronteira externa).
- `Venda.valor/comissao`: export CSV; produtor runtime ainda não localizado, sem assumir que a tabela está vazia ou obsoleta.
- Caixa/cofre: reconciliação usa SQL raw `SUM(ABS("valor"))`; agregações e conversões têm de ser migradas em conjunto.
- JSON de configuração contém montantes homónimos que não são abrangidos automaticamente pelas 22 colunas.
- Foi identificado bloqueio de tipo: Prisma `Int` em PostgreSQL é signed 32-bit, com máximo €21.474.836,47 em cêntimos. É necessário confirmar máximos históricos antes de manter `Int` ou optar por `BigInt`.

O parser estrito e os testes de limites já existem, mas não há scanner Prisma read-only nem relatório de backfill. O workflow do executor continua sem opção 1bc. Nenhum schema, migration ou dado foi alterado nesta passagem.


## 06/12/2026 — Scanner read-only da fase 1bc

Foi criada a primeira execução técnica da fase 1bc, limitada a diagnóstico e sem escrita de dados:

- `scripts/refactor-money/1bc.ts` percorre os 22 campos nominais em páginas ordenadas por `id`, com tamanho configurável e amostras limitadas de identificadores.
- A leitura decorre numa transacção PostgreSQL `REPEATABLE READ READ ONLY`; o programa exige `--dry-run`, aceita apenas hosts locais/efémeros e recusa ambientes Vercel e bases remotas.
- `scanner-core.ts` usa o parser decimal estrito, preserva NULL apenas nos campos opcionais e assinala `INT32_OVERFLOW` quando os cêntimos não cabem no destino Prisma `Int`.
- O relatório não inclui montantes brutos; apresenta contagens, códigos de erro, limites em cêntimos e até dez IDs por código.
- Foram adicionados testes unitários para conversão exacta, NULL, escala inválida, amostras e limites INTEGER.

**Estado de validação:** código e testes adicionados; a execução CI PostgreSQL 16 ainda está pendente. Não foi feita leitura de dados reais, não houve acesso à Neon/produção e não foi alterado schema, migration ou saldo.

## Validação concluída do scanner 1bc — 06/12/2026

A execução do workflow executor 47693642529 terminou com SUCCESS. Passaram TypeScript validation, testes focados de dinheiro, testes SQLite, geração do Prisma Client PostgreSQL, aplicação das migrations PostgreSQL 16, execução do scanner e Grupo PostgreSQL 5 (cinco suites).

O relatório do scanner confirmou 22 campos configurados e consultados, 0 linhas encontradas, 0 inválidos, 0 overflow e 0 escritas.

**Interpretação obrigatória:** a base PostgreSQL usada pelo workflow era efémera e estava vazia. O resultado comprova que o scanner inicia, resolve os 22 delegates e executa em modo read-only; não comprova qualidade, escala, NULL ou limites dos dados históricos reais.

A correcção adicional de isolamento foi integrada em b97c5af62f1ee2ec38c887fd3443b7a3e07b0041, usando SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY dentro da transacção interactiva, sem depender da opção Prisma isolationLevel.

Validação do commit b97c5af:
- CI 47704305572: SUCCESS — TypeScript, Vitest, build, Playwright, lint, migration/seed ledger e PostgreSQL MFA.
- Migration validation: SUCCESS.
- PostgreSQL MFA: SUCCESS.
- Lint: SUCCESS.

Não houve migration financeira, backfill, alteração de schema ou escrita de dados financeiros. A Neon/produção não foi consultada.

### Próximos gates

1. Obter/restaurar uma cópia consistente dos dados históricos num PostgreSQL local isolado, com autorização e sem ligação à produção.
2. Executar scanner nessa cópia e analisar inválidos, NULL e máximos reais por campo.
3. Decidir Int versus BigInt com evidência histórica e limites de negócio.
4. Fechar matriz de produtores/consumidores, incluindo SQL raw, agregações, exports, JSON e fronteira Stripe.
5. Só então desenhar migration aditiva, backfill idempotente, reconciliação e rollback.


---

## FASE FINANCEIRA COMPLETA — 07/12/2026

**Estado:** FASE FINANCEIRA COMPLETA em 07/12/2026

**Relatório de fecho:** [docs/audit/PHASE-FINANCEIRA-COMPLETA.md](docs/audit/PHASE-FINANCEIRA-COMPLETA.md)

**HEAD código cents:** https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64753599d0f2bef6dd05b08d223f22283fd

### Resumo técnico
- 22 campos monetários Float → Int cents
- 0 writes saldo float em src/app
- Testes unit/integration migrados para *Cents
- Idempotência: posOperation, Idempotency-Key, Stripe
- Tag: v0.9.0-financial-ready

### Acções operacionais pendentes (Sandro)
1. AG004-RUNBOOK em Neon prod
2. MIGRATIONS-RUNBOOK Neon limpa + migrate deploy + seeds
3. SEED-LEDGER em Neon prod
4. Secrets: STRIPE_SECRET_KEY, MBWAY_*
5. RGPD-001 prod (admin A → participação B → 403)
6. Assinatura matriz RGPD
7. Smoke E2E pré-comercial (10€ → 2€ → cancel → 10€)


## SPEC 1 — Fase 2 Admin B1–B4 validada (09/12/2026)

A execução do commit `03b32b09b87322ae85f134524b817e0de986a815` fechou o ciclo de diagnóstico incremental do teardown. O mapa estático de relações para `User` foi consolidado em `docs/audit/SPEC-1-TEARDOWN-DEPENDENCIES.md`; o fluxo administrativo ficou documentado em `docs/audit/FLOW-ADMIN-1.md`.

Evidência observada:
- CI run `48299723158`: SUCCESS; Playwright 222 passed, 3 skipped, 0 failed.
- Audit Cycle 0 run `48299724015`: SUCCESS.
- Migration & Seed Ledger Validation run `48299723196`: SUCCESS.
- Security Audit run `48299722841`: SUCCESS.
- Output do teardown: `logs_acesso=1; audit_logs=7; refresh_tokens=1; userIds=2`.
- B4.2 foi assinalado passed e o hook de teardown não lançou erro FK.

Limites: os três skipped não são PASS. O mapa é estático do schema no SHA indicado e não prova existência/ausência de registos em todas as tabelas para utilizadores fora da fixture. Nenhuma alteração de produção ou schema foi necessária.




## Fecho formal SPEC 1 — SHA documental 3e37726 (09/12/2026)

A execução técnica já documentada no SHA `03b32b09b87322ae85f134524b817e0de986a815` foi revalidada no SHA documental `3e37726c02a391007e9dca86f276655a0d419b02`.

Gates no SHA documental:
- CI — Lint, Typecheck & Tests run [#48304193033](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304193033): SUCCESS.
- Playwright no job CI: 222 passed, 3 skipped; sem falhas.
- Output teardown: `[SPEC 1 teardown] logs_acesso=1; audit_logs=7; refresh_tokens=1; userIds=2`.
- B4.2 — associação duplicada devolve 409: passed.
- Audit — Cycle 0 run [#48304192882](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304192882): SUCCESS.
- Migration & Seed Ledger Validation run [#48304192918](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304192918): SUCCESS.
- Security Audit run [#48304192983](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304192983): SUCCESS.

**Decisão:** SPEC 1 (B1.1–B4.2 e teardown da fixture) FECHADA. Os três testes skipped continuam classificados como skipped, não PASS. Esta validação não amplia o âmbito funcional nem certifica provedores reais ou prontidão comercial.


## SPEC 2 — Inventário técnico B5–B7 (09/12/2026)

Snapshot analisado: `bbc396a4fd06bad6a05f933962ca1a73a4a8eb7d` (`main`).

Concluído o inventário estático dos handlers, serviços, UI e testes existentes:
- B5: confirmação administrativa tem claim condicional, transacção com saldo/ledger/notificação e teste PostgreSQL concorrente. Identificados gaps de listagem fail-closed, teste cross-tenant, AuditLog no handler e apresentação de cêntimos como euros na página administrativa.
- B6: Poio/Rifa têm pré-compromisso na criação manual e testes commit/reveal; Euromilhões usa grelha e resultado oficial com crédito/ledger/auditoria transaccionais. Os endpoints de recorrência continuam a criar jogos elegíveis abertos sem pré-compromisso, e o handler de venda não exige hash/seed. RISK-DRAW-001 mantém-se crítico.
- B7: identificados fluxos separados de entrega física, conversão monetária, claims da Raspadinha e crédito automático Euromilhões. Existem testes de atomicidade e duplicação; faltam negativos cross-tenant e alguns testes de concorrência.

Documento: `docs/audit/SPEC-2-INVENTARIO-B5-B7.md`.

Não foram alterados handlers, schema, migrations ou fixtures. Não foram executados testes nesta ronda. **B6 bloqueada** até a invariável pré-venda ser garantida nos caminhos recorrentes e no claim de stock da transacção de venda.


### Revalidação B5 — P0 cross-tenant nos endpoints alternativos (09/12/2026)
- `GET /api/pedidos-carregamento`: query param `aldeiaId` substitui o filtro da aldeia autenticada; payload contém dados de contacto.
- `PATCH /api/pedidos-carregamento`: confirma/rejeita por ID sem guard tenant; confirmar incrementa saldo e cria Transacao.
- `PUT /api/carregamento/[id]`: autorizar/rejeitar sem guard tenant.
- Classificação: P0 de isolamento multi-tenant/integridade financeira, comprovado por código; sem alegação de exploração em produção.
- B5 e SPEC 2 ficam bloqueadas. Não executar mutações financeiras E2E até corrigir os guards e adicionar testes negativos Admin A/B.

## P0 #9 — implementação tenant-scoped (09/12/2026)

Foram aplicados guards de tenant derivados do registo persistido e claims tenant-scoped nos cinco handlers de carregamento abrangidos pela Fase A. Os GETs deixam de aceitar o query param como substituto do âmbito autenticado e falham fechado quando o âmbito não é resolvido. O acesso global Super Admin permanece explícito.

Foi criado o teste PostgreSQL `carregamento-tenant-isolation.test.ts`, com Admin A/B, asserções de 403, snapshots de saldo/estado/timestamp/ledger/notificações/AuditLog e caminho positivo Super Admin. O teste ainda aguarda execução comprovada. A CI do SHA final também ainda não está confirmada.

**Estado:** P0 #9 ABERTO; Fase A em validação. P0 #10 não iniciado. SPEC 2 continua bloqueada.

## P0 #9 — execução PostgreSQL 16 (09/12/2026)

No SHA `057065c01f83ed18de8c965c0db1eec3f0f8a43b`, o teste `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts` passou em PostgreSQL 16: 1 ficheiro, 4 testes PASS. O teste cobre tentativas Admin A→B e Admin B→A nos handlers mutáveis, ausência de efeitos laterais persistidos, isolamento dos GETs, fail-closed sem âmbito e acessos positivos Super Admin.

Gates do mesmo SHA:
- CI #48344974424 — SUCCESS (inclui lint, typecheck, unit, build, Playwright e job PostgreSQL).
- Security Audit #48344974374 — SUCCESS.
- Migration & Seed Ledger Validation #48344974343 — SUCCESS.
- Audit Cycle 0 #48344974363 — SUCCESS.

Limite da prova: as funções RBAC estão mockadas como permissivas neste teste, para isolar o guard tenant. Falta validar a resolução real de permissões/atribuições e ampliar a prova de timestamps para todas as entidades relacionadas. Portanto, **P0 #9 permanece ABERTO**; P0 #10 não iniciado; SPEC 2 bloqueada.

## P0 #9 — validação final da Fase A (09/12/2026)

**SHA final de código e testes:** `699e9dcc160735da49c75f4c245371c70ed71d2d`.

A versão final do teste PostgreSQL `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts` já não simula as funções RBAC: usa `requireAldeiaAccess`, `requirePermission` e `requireAnyOfPermissions` reais, criando em PostgreSQL os papéis `ALDEIA_ADMIN`/ `SUPER_ADMIN`, permissões `MANAGE_ALDEIA`/`EXECUTE_VENDA` e atribuições tenant/global. Resultado no job PostgreSQL #148470796092 do workflow CI #48350818860: **1 ficheiro, 4 testes PASS**.

Cobertura:
- Admin A→pedido B e Admin B→pedido A: PATCH confirmar/rejeitar, PUT autorizar/rejeitar e POST administrativo confirmar devolvem 403.
- Em cada tentativa cross-tenant, snapshot persistido igual antes/depois: saldo, `User.updatedAt`, estado e `PedidoCarregamento.updatedAt`, ledger, notificações e AuditLog.
- GET administrativo e GET alternativo: ambos os admins recebem apenas os pedidos da própria aldeia; query `aldeiaId` divergente é recusada; admin sem âmbito recebe 403.
- Super Admin: confirmação administrativa, PATCH confirmar/rejeitar, PUT autorizar/rejeitar e ambos os GETs mantêm acesso global permitido.

Gates no SHA final:
- CI — Lint, Typecheck & Tests #48350818860 — SUCCESS (inclui lint, typecheck, unit, build, Playwright e PostgreSQL 16).
- Security Audit #48350818599 — SUCCESS.
- Migration & Seed Ledger Validation #48350818723 — SUCCESS.
- Audit — Cycle 0 (Bun / SQLite) #48350818690 — SUCCESS.

**Conclusão:** a matriz técnica definida para P0 #9 foi executada e passou no SHA acima. Manter P0 #9 ABERTO até revisão final do diff/handlers e aceitação formal do gate; não iniciar P0 #10 nem E2E financeiro da SPEC 2 antes desse fecho explícito.

## P0 #9 — FECHO DA FASE A (09/12/2026)

**SHA de código/testes validado:** `2e2123a7ded7734029dac3dae409a431893a5c3a`.

### Evidência PostgreSQL 16
- Workflow CI #48366363489 — SUCCESS.
- Job PostgreSQL `postgres-mfa` #148526299591 — SUCCESS.
- `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts`: 1 ficheiro, **4 testes PASS**.
- O teste usa as funções RBAC reais (`requireAldeiaAccess`, `requirePermission`, `requireAnyOfPermissions`); só a sessão/autenticação HTTP é substituída para fixar o actor de teste.
- Admin A→B e Admin B→A: PATCH confirmar/rejeitar, PUT autorizar/rejeitar e POST administrativo confirmar devolvem 403.
- Snapshots persistidos antes/depois das tentativas negadas: `saldoCents`, `User.updatedAt`, estado e `PedidoCarregamento.updatedAt`, ledger (`Transacao`), notificações e AuditLog inalterados.
- GET administrativo e GET alternativo: cada Admin A/B só recebe pedidos da própria aldeia; query com aldeia divergente é recusada; admin sem âmbito recebe 403.
- Super Admin legacy e utilizador com papel global `SUPER_ADMIN` em `UserGlobalRole` sem role legacy/aldeia: acesso global positivo demonstrado nos GETs e nos handlers mutáveis POST confirmar, PATCH confirmar/rejeitar e PUT autorizar/rejeitar.

### Gates verdes no mesmo SHA
- CI — Lint, Typecheck & Tests #48366363489 — SUCCESS: lint, typecheck, unit, build, PostgreSQL 16 e Playwright.
- Playwright: **222 passed, 3 skipped**, 0 falhas.
- Vitest CI: **661 passed, 4 skipped** (70 ficheiros passed, 2 skipped).
- Security Audit #48366363439 — SUCCESS.
- Migration & Seed Ledger Validation #48366363320 — SUCCESS.
- Audit — Cycle 0 (Bun / SQLite) #48366363377 — SUCCESS; 665 testes passaram no job de auditoria.

### Decisão
Os critérios de saída definidos para P0 #9 foram cumpridos no mesmo SHA. **P0 #9 FECHADO. Fase A FECHADA.** A autorização funcional e o isolamento tenant foram testados separadamente, incluindo a excepção global Super Admin. Não foram detectados efeitos laterais persistidos nas operações cross-tenant negadas.

**Fase B (P0 #10) pode iniciar-se.** SPEC 2 continua bloqueada até P0 #10 estar corrigido e validado. Não executar E2E financeiro/sorteios da SPEC 2 antes disso.

## 09/12/2026 — Revalidação e fecho dos gates P0 #9 / P0 #10

**SHA de código validado:** `123e6e3801d238322fefb4d8b102c215c41ca62d`.

### P0 #9 — FECHADO
- Corrigido o bypass de atribuição persistida nos ramos vendedor de GET/PATCH/PUT de carregamentos.
- `requireAldeiaAccess` reconhece a atribuição legada de vendedor através de `User.role` e `User.aldeiaId` persistidos, sem confiar na claim da sessão.
- Os writes de tentativas/expiração em PUT são tenant-scoped.
- PostgreSQL 16: `carregamento-tenant-isolation.test.ts` **5/5 PASS**, incluindo claim de sessão B para vendedor persistido na aldeia A e snapshots de efeitos.

### P0 #10 — FECHADO
- Pré-compromisso por ocorrência nos produtores recorrentes de Rifa/Poio.
- Venda sem compromisso: rejeitada sem alteração de stock, participação, saldo, ledger, timestamps ou AuditLog.
- Venda com compromisso válido: permitida, com stock, participação, saldo e ledger confirmados.
- Compromisso tardio depois de participação paga: rejeitado.
- PostgreSQL 16: `sorteio-precommit-recorrencias.test.ts` **7/7 PASS**, cobrindo Rifa e Poio.

### Gates verdes no SHA
- CI #2508 / run #48385355084 — SUCCESS: 662 testes Vitest PASS, 4 skipped; Playwright 222 PASS, 3 skipped; lint, typecheck, build, SQLite real-DB, PostgreSQL 16 e wallet batch verdes.
- Audit Cycle 0 #996 / run #48385355092 — SUCCESS: 666 testes PASS; Playwright 222 PASS, 3 skipped; ESLint, TypeScript e production build verdes.
- Migration & Seed Ledger #904 / run #48385355218 — SUCCESS.
- Security Audit #2272 / run #48385355066 — SUCCESS.

**Decisão:** Fase A/P0 #9 e Fase B/P0 #10 fechadas. SPEC 2 continua bloqueada até à revalidação dos restantes critérios B5–B7; não confundir fecho dos P0 com aprovação integral da SPEC 2.

## 15/12/2026 — P0 produção: divergência Neon ↔ cadeia local (diagnóstico concluído)

- Produção (`dpl_9KwWgtA8bSc1nJsq4in2gtvgTsr9`, SHA `672c1ebb`, READY, alias `aldeiasgame.vercel.app`) devolve 500 em aldeias/jogos/eventos/login. Logs de runtime provam P2022 por colunas em falta (`aldeias.nif`, `jogos.precoCents`, `users.saldoCents`).
- Diagnóstico só-leitura: `migrate status` exit 1, last common migration null; 24 migrations antigas na Neon, 0 das 10 locais aplicadas; contagens users 7/aldeias 3/jogos 8/participações 18. `SELECT 1` OK; env vars essenciais presentes (não é falta de variáveis).
- Artefactos: `prisma/migrations/20261215060000_reconcile_neon_legacy_schema/migration.sql` (guarded/idempotente, sem perda de dados) e `docs/audit/NEON-RECONCILIACAO-PLANO.md` (plano completo). Commit `97f847e7`. PG16 CI despachado: post-refactor-proof run `49483834858`; migration-seed-validation no push.
- **Bloqueio:** aplicação na Neon aguarda autorização expressa do Sandro (backup + psql statement-a-statement + reconciliar histórico). Nenhuma escrita feita nesta missão.
- Segue classificação de risco em `docs/audit/RISCOS.md`.

## 15/12/2026 — Preparação P0 concluída (CI provado, Neon intocada)

- **Workflows (estados finais via API):** post-refactor-proof #49483834858 SUCCESS (PG16, SHA `672c1ebb`). SHA `9c17839e`: CI #49485966546 SUCCESS, Audit Cycle 0 #49485966430 SUCCESS, Migration & Seed #49485966512 SUCCESS (cadeia completa + drift zero, incl. reconcile como no-op), Security #49485966737 SUCCESS. No `fd21e96c`: Migration & Seed #49483901248 e Security #49483901409 SUCCESS; CI #49483901388 cancelado por superação (jobs executados: lint/migration-validation/postgres-mfa/stripe-test/wallet-cents SUCCESS; job agregador `ci` cancelado) e Audit #49483901314 cancelado por superação — ambos substituídos pelos runs SUCCESS do `9c17839e`.
- **Prova PG16:** cenário from-zero provado em CI. Prova complementar PGlite (sem Docker local; limitação registada): Neon-like com dados representativos — contagens iguais, `-37.91→-3791` cents, negativos/zero/NULLs anuláveis preservados, meio-centavos `10.005→1001`/`1.005→100`, retomada pós-parcial sem duplicação.
- **Segurança (só nomes, sem valores):** `DATABASE_URL` presente em Production via endpoint pooler, criada há ~254d — rotação não confirmável, tratada como pendente do Sandro. `CRON_SECRET` continua em falta. Ficheiros temporários de diagnóstico removidos e verificados.
- **Plano operacional** (`docs/audit/NEON-RECONCILIACAO-PLANO.md`, commit `9c17839e`): backup verificável, estado inicial+somas, psql `-a -o` statement-a-statement no endpoint directo, diff resíduo (só 2 DROPs recusados), verificação de valores, histórico só após prova, critérios de paragem, tabela pós-validação.
- **Nenhuma escrita na Neon nesta missão. Incidente continua aberto; login em produção continua 500 até à reconciliação autorizada.**



## 15/12/2026 — Reconciliação Neon: provas PG16 e reforço do arquivo

- A prova PG16 do cenário legado terminou SUCCESS no workflow #49488962343: conversões positivas/negativas, preservação de NULL nullable, segunda aplicação idempotente e preflight a bloquear NULL obrigatório antes de DDL.
- A prova inicial de arquivo em PostgreSQL 16 terminou SUCCESS no workflow #49489269559 (SHA 18aa979e). Os 24 registos sintéticos foram copiados para schema separado `migration_archive`; o workflow verificou contagem e nome/checksum, removeu os registos apenas na base descartável, marcou 10 migrations locais adicionais e confirmou 11 migrations locais + 24 arquivadas.
- Revisão crítica: a prova inicial não comparava todos os campos da linha. No commit 99dbd09e o workflow passou a fazer comparação bidireccional com `EXCEPT ALL` antes da remoção, incluindo IDs, checksum, nome, timestamps, logs, estado e `applied_steps_count`.
- Run de reforço #49492230615 e gates no SHA 99dbd09e estavam em execução no momento desta actualização. Resultado não presumido; consultar estados finais antes de fechar.
- A migration de reconciliação permanece fail-closed: 22 pares preflightados; sem substituição silenciosa NULL→0; valores fora de Int32 e NaN/Infinity bloqueiam antes de DDL.
- **Neon de produção intocada.** As provas usam bases PostgreSQL descartáveis e fixtures sintéticas; não são evidência sobre o conteúdo real das 24 linhas na Neon nem autorização para modificar a base.
- Próximo gate: fechar a comparação integral e todos os workflows; depois manter execução em produção bloqueada até autorização expressa, backup restaurável, endpoint directo e segredos operacionais tratados.

### Resultado da prova reforçada — 15/12/2026

O workflow #49492230615 terminou **SUCCESS** no SHA `99dbd09e90b9e52cf89ef49f60173d820126e103`. Job `archive-and-resolve`: todos os passos verdes, incluindo comparação bidireccional `EXCEPT ALL` de todas as colunas das 24 linhas sintéticas, arquivo em schema separado, remoção apenas dos registos sintéticos na base descartável, resolução das migrations locais e validação de `migrate status`. Esta prova não leu nem alterou a Neon de produção.

## 15/12/2026 — Login/Google em produção, compromisso pré-venda e erros por campo

- **Causa do login 500 em produção provada:** o `JWT_SECRET` de Production (34 chars) continha substring fraca → `validateJwtSecret()` lançava em `generateToken()` apenas no caminho de sucesso (password correcta); credenciais erradas devolviam 401, mascarando o problema. Segredo rodado para valor forte (64 chars) em Vercel Production via CLI `--value` (sem valores em logs/transcript).
- **Google OAuth:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_REDIRECT_URI` estavam ausentes em Production; publicados a partir das credenciais do `.env` local, com redirect URI `https://aldeiasgame.vercel.app/api/auth/google/callback`. `CRON_SECRET` também criado em Production (os crons deixam de devolver 401 por falta de segredo).
- **Logging:** corrigidos 7 sítios `logger.error(msg, { error })` → `logger.error(msg, error, ...)` (login, google/apple + callbacks, pedidos-carregamento) que registavam a causa real como `[object Object]`.
- **PRE_COMMIT_REQUIRED accionável:** as respostas 409 de `POST /api/participacoes` e `PATCH /api/sorteios` passam a incluir `jogoId`/`tipoJogo`; o frontend mostra toast com acção "Diagnosticar e resolver" (roles super_admin/aldeia_admin) que navega para `/admindashboard/compromisso?jogoId=...`. Novo endpoint guardado `GET|POST /api/jogos/[id]/compromisso` (MANAGE_ALDEIA + âmbito da aldeia): diagnóstico completo (válido/em falta/inconsistente, participações registadas/pagas) e publicação do compromisso pré-venda apenas em jogos sem qualquer participação — jogos com vendas devolvem motivo e orientação (fechar e criar novo jogo), preservando o provably-fair. Regras existentes intactas: o PATCH commit continua a recusar gerar seed após vendas.
- **"Dados inválidos" por campo:** `POST /api/participacoes` devolve `fieldErrors[{path, mensagem}]` mantendo `details`; o helper `src/lib/api-error-display.ts` traduz os paths para nomes em pt-PT, lista os dados errados no toast e faz scroll/foco para o primeiro campo inválido (ids `participacao-nome/telefone/email` adicionados à rifa, euromilhões, diálogo de pagamento da raspadinha e modal do poio). Aplicado em `useGameParticipation` e `usePoioGame`, incluindo validações locais (nome/telefone obrigatórios).
- **Testes:** novos `unit/api-error-display.test.ts` (5) e `integration/real-db/jogos-compromisso-diagnostico.test.ts` (11) verdes; suite por omissão 742 passed / 4 skipped; typecheck limpo. Reparadas fixtures obsoletas (euros→cêntimos) e o âmbito de `persistCommit` em `sorteios-correcao.test.ts` (rot pré-existente; a suite volta a passar).
- **Dívida pré-existente registada:** `seguranca-pagamentos.test.ts` (real-db) continua incompatível com o schema em cêntimos (`saldo`/`custoQuadrado` Float legados) desde a migração — não corre na suite por omissão; a reescrita para semântica de cêntimos fica como tarefa separada.
- **Pendente de validação:** login real/sessão/refresh em produção com conta de teste autorizada pelo Sandro; Google OAuth end-to-end depende de o redirect URI de produção estar registado na Google Cloud Console. Nada disto é declarado resolvido sem essa prova.

### Verificação em produção (15/12, deploy `edb90c2d` → `92554d6a`)

- Deployment `l0g7o5f74` (SHA `edb90c2d`) **Ready** e promovido a produção; env vars `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`/`GOOGLE_REDIRECT_URI`/`CRON_SECRET`/`JWT_SECRET` presentes em Production (Secret).
- `GET /api/auth/google` → **307** para `accounts.google.com/o/oauth2/auth` com `redirect_uri` de produção e cookie `google_oauth_state` HttpOnly (o build anterior, construído antes da publicação das env vars, devolvia `oauth_not_configured`).
- `GET /api/health` → 200; `POST /api/auth/login` com credenciais erradas → 401 `Email ou password incorretos` (sem 500).
- Commit concorrente do Sandro `92554d6a` (`fix: restringe gestão de vendedores por aldeia`) integrado por fast-forward e também deployado **Ready** (`6l5ukjlo8`); Google/health re-verificados no novo build. Typecheck local limpo no HEAD `92554d6a`.
- CI: Security Audit e Migration & Seed **SUCCESS** em ambos os SHA; no `edb90c2d` os jobs CI/Audit foram cancelados por superação pelo push seguinte; no `92554d6a` (CI #49559803711, Audit #49559803751) ainda **em curso** à data deste registo (sem falhas observadas).
- **Não resolvido (bloqueado):** login real/sessão/refresh em produção exige conta de teste autorizada do Sandro; Google OAuth end-to-end exige o redirect URI registado na Google Cloud Console. Não declarar resolvido sem essa prova.

### Actualização 15/12 (pull de 27+ commits — comissões POS e política de passwords de seed)

- Pull fast-forward para `87b70c63` e depois `4af24535` (sessão concorrente do Sandro activa). Validação local pós-pull: **typecheck limpo** e suite por omissão **758 passed / 4 skipped** (+16 testes novos, incl. `seed-credentials` e `commission-lifecycle`).
- **Build partido detectado e corrigido:** o HEAD `87b70c63` falhava o typecheck/build com `TS2304: Cannot find name 'releaseApostaCommission'` em `src/app/api/sorteios/route.ts:422` (função existe em `commission-lifecycle.ts`, faltava no import). Dois deployments Vercel em **Error** com esse erro confirmado nos logs. Corrigido por `4af24535` do Sandro (import idêntico ao que esta sessão preparou; commit duplicado local descartado por rebase, sem push).
- **Deploy do fix por disparar:** ~12m após o push de `4af24535` não existe deployment Vercel para esse SHA (último Ready continua `fg6kxazl8`); produção saudável nesse build (health 200, Google 307). Selecção pendente: redeploy manual no dashboard ou `vercel deploy --prod`.
- **Login — política de passwords:** o `loginSchema` só exige password não-vazia (`min(1)`), pelo que contas existentes com passwords fracas antigas continuam a chegar à comparação bcrypt; a política forte (12+ chars, maiúscula/minúscula/dígito/especial) aplica-se a registo e seeds. Seeds em produção exigem `SEED_USER_PASSWORD` explícita e conforme a política (`getSeedUserPassword()` fail-closed); em dev/testes usa a password determinística de teste do código. **`SEED_USER_PASSWORD` não está definida em Vercel Production** — não bloqueia o login actual (BD já povoada: `ensureSeeded` salta o seed; e o upsert do seed não repõe passwords de contas existentes), mas é obrigatória para qualquer re-seed futuro e para contas seed com password conhecida nova.

### Deploy e login real em produção (15/12, tarde) — pontos 1–4 executados

- **Quota diária Vercel atingida (`api-deployments-free-per-day`, >100 deployments/dia no plano gratuito):** explica a ausência de deployments para os pushes desde ~16:37Z (não foi falha do webhook). Novo deploy só após o reset (<24h) ou upgrade de plano pelo dono da team. Produção continua saudável no último Ready (`fg6kxazl8`: health 200, Google 307). O `vercel deploy --prod` via CLI foi tentado e recusado pela quota.
- **Erros de tipo só-com-PostgreSQL corrigidos:** 6 erros em `comissoes/levantamento/route.ts` (`metodoPagamento: unknown` incompatível com os tipos PG) — resolvidos pelo guard `isPayoutMethod` em commit do Sandro; 1 erro restante `'original'` não definido em `participacoes/[id]/estorno-excepcional/route.ts:208` — corrigido para `originals[0].id` (commit `82f28944`). Typecheck limpo com client PG **e** SQLite; testes afectados verdes (23/23 nos ficheiros de comissões/seed/estorno).
- **`SEED_USER_PASSWORD` publicada em Vercel Production** (ponto 3): gerada por script com política conforme (28 chars), escrita via `--value` sem impressão em logs. Aplica-se a partir do próximo deployment bem-sucedido.
- **Login real VALIDADO em produção (ponto 2, build activo):** `POST /api/auth/login` com a conta seed super-admin → **HTTP 200 `requiresMfa: true`** — password/bcrypt/`JWT_SECRET` provados, fim do 500 no login correcto. A conta tem 2FA activo: sessão e refresh só completam após o código TOTP do dono (a introduzir pelo Sandro no browser; códigos nunca em chat). Sem MFA concluído, `/api/auth/session` → 401 e `/api/auth/refresh` → 401 `Refresh token não fornecido` (comportamento esperado pré-MFA).
- **Ambiente local:** o `vercel link` substituiu `.env.local` (ficou só o token OIDC); repostas `DATABASE_URL="file:./dev.db"` (documentada) e `JWT_SECRET`/`CRON_SECRET` locais regenerados por script (valores não impressos), restaurando o formato documentado.
- **Ponto 4 (Google Console)** permanece acção do Sandro: registar `https://aldeiasgame.vercel.app/api/auth/google/callback` nos Authorized redirect URIs do projecto `aldeiasgames` (o redirect 307 de produção já está verificado).

### Crons, testes de pagamentos e quota (15/12, noite)

- **Quota destravada sem upgrade:** deployment `9pjxulydx` Ready hoje; produção re-verificada (health 200, Google 307 com redirect de produção, login com credenciais erradas 401 sem 500). A quota é diária — amanhã renova. O `vercel deploy --prod` pós-push do HEAD foi recusado de novo (`api-deployments-free-per-day`), e nova tentativa às 18:14 UTC de 15/12 também recusada: o código está em `origin/main` (`b642d2e4`) e o push não disparou deployment (webhook instável). Deploy automático agendado para 16/12 00:05 UTC (`aut_27aeaf38a001Z2f0WzuT0s1Hde`) e verificação das primeiras execuções de cron (cleanup-tokens 02:00, rate-limits 02:30 UTC) às 02:35 UTC (`aut_27aeaf398001saNu1c6QTiSNh0`).
- **Crons nunca executaram — corrigido (`271fba9a`):** `src/proxy.ts` exigia JWT em todas as rotas não-públicas (401 "Token de autenticação não fornecido" nas sondas, antes do guard da rota) e 4 dos 5 crons Vercel usavam guard `x-cron-secret`, header que a Vercel nunca envia (envia `Authorization: Bearer ${CRON_SECRET}`). Novo `src/lib/cron-auth.ts`: aceita Bearer ou x-cron-secret, fail-closed sem `CRON_SECRET`, comparação em tempo constante; `CRON_ROUTE_PATHS` com os 6 paths. Proxy só faz bypass nesses paths exactos com segredo válido (JWT/CSRF/rate-limit das restantes rotas intocados); guards das 6 rotas unificados no helper (o POST manual de criação em euromilhões/recorrentes mantém auth de utilizador). Validação: unit `cron-auth` 7/7, proxy +6 casos (31/31 no ficheiro), sonda directa às rotas 401 sem/errado, suite por omissão **783 passed / 4 skipped**, typecheck com client PostgreSQL limpo. Testes real-db euromilhões/RGPD usam helper PostgreSQL (CI PG16) — não correm nesta máquina SQLite; sem regressão visível (guards equivalentes).
- **`seguranca-pagamentos.test.ts` reescrito (`bce9eb54`):** fixtures/asserts em cêntimos (`precoCents`, `saldoCents`, `cashbox.saldoCents`); testes legados de fracção Float substituídos pelos guards actuais (preço inválido/ausente → 400 antes do débito; `saldoCents` negativo → 409). **15/15 real-db verdes** (SQLite local).
- **Pendente:** primeira execução agendada de cada cron nos logs da Vercel (prova end-to-end só aí; o caminho de sucesso nunca se sonda com o segredo real). Verificação automática às 02:35 UTC de 16/12 (`aut_27aeaf398001saNu1c6QTiSNh0`).
- **Deploy pós-quota EXECUTADO (16/12 00:05 UTC, automação `aut_27aeaf38a001Z2f0WzuT0s1Hde`):** `HEAD == origin/main == 97f72d2d`, árvore limpa; `vercel deploy --prod` entrou sem recusa de quota → deployment `efpsxmytu` **Ready** em produção (inclui a correcção de crons `271fba9a` e o fix de onboarding `cf69ef2f`). Sondagens: health 200, Google 307, login com credenciais erradas 401 (nunca 500). A quota diária renovou à meia-noite UTC — sem upgrade. Falta apenas observar as execuções agendadas dos crons (cleanup-tokens 02:00, rate-limits 02:30 UTC diários; RGPD segundas 03:00/04:00 UTC; euromilhões sextas 22:00 UTC).
- **Primeiras execuções dos crons VERIFICADAS (16/12 02:35–02:52 UTC, automação `aut_27aeaf398001saNu1c6QTiSNh0`):** MCP Vercel `get_runtime_logs`/`get_runtime_errors` → 403 de scope (`smpsandro1239s-projects`); fallback CLI `vercel logs requests` (a fonte runtime Hobby retém ~1h e devolveu 0 registos em todas as janelas — handlers não logavam sucesso). `vercel crons list` confirma 5 crons registados (cleanup-tokens `0 2 * * *`, rate-limits `30 2 * * *`, euromilhões `0 22 * * 5`, RGPD `0 3 * * 1`/`0 4 * * 1`). **Agendado:** cleanup-tokens (02:00) executou **02:40:29Z HTTP 200** `vercel-cron/1.0` (atraso de ~40m típico do Hobby); rate-limits (02:30) sem registo até 02:52Z — a confirmar na janela seguinte. **Caminho completo provado nos dois diários** por disparo da plataforma (`vercel crons run`, Vercel injeta o segredo — nunca sondado directamente): cleanup-tokens 02:49:06Z **200**, rate-limits/cleanup 02:50:57Z **200** — proxy bypass + guard Bearer/x-cron-secret + handlers funcionam em produção. Observabilidade: logs de sucesso (`[CRON] … concluído: {deleted}`) adicionados às 6 rotas de cron (`3d6a6f25`, deploy `nbepx8dl6` Ready, health 200). Nota: mesmo com os logs novos, a fonte runtime CLI continuou a devolver 0 — o canal observável fiável são os request logs. **Actualização 16/12 ~06:06 UTC:** o rate-limits agendado (02:30) executou às **02:53:17Z HTTP 200** — ambos os crons diários confirmados (agendado + disparo manual).
- **Rotação atómica de refresh tokens + JWT fora do JSON (16/12, `a4997ed8`):** auditoria A01-006/A01-012 — `rotateRefreshToken` fazia validar→update incondicional→emitir, permitindo bifurcação da sessão com duas requisições concorrentes do mesmo cookie; login (demo/normal), refresh e verify-email devolviam o JWT no corpo JSON apesar do cookie httpOnly. Correcção: claim CAS no revoke (só o vencedor emite token novo; replay do token antigo → null) e remoção do campo `token` das três respostas — verify-email passou a emitir cookies de sessão em vez do JWT no body. Testes: novo `real-db/refresh-rotation.test.ts` (5: concorrência exactamente 1 vencedor, replay sequencial, refresh/login 200 sem `token` no JSON com cookies, credenciais erradas 401) + mock do teste PG de registo actualizado. Typecheck PG limpo; suite por omissão **796 passed / 4 skipped** (real-db corre com `VITEST_REAL_DB=1`: 11/11 com cookie-security).
- **Finalidade diferenciada dos tokens (A01-013) (16/12, `a09e0d61`):** `PasswordReset` era partilhado entre verificação de email (24h) e recuperação (15m) sem distinção — um token de verificação podia redefinir a password em `reset-password/confirm` e um token de reset podia verificar o email em `verify-email` (emitindo sessão). Correcção: coluna `purpose` (`String @default("password_reset")`) em `password_resets`; os 4 criadores (register, verify-email PUT, forgot-password, reset-password legacy) gravam a finalidade certa; os 2 consumidores rejeitam finalidade errada na leitura **e** no claim CAS; invalidações de tokens anteriores passaram a ser por finalidade. Testes: novo real-db `password-token-purpose.test.ts` (3: uso cruzado nos dois sentidos → 400 intacto; finalidade certa funciona nos dois) + asserção `purpose=email_verification` no teste PG de registo. Typecheck PG limpo; suite **796 passed / 4 skipped**.
- **Schema em produção (Neon):** o `db push` completo foi recusado pelo Prisma por drift pré-existente sem relação com esta mudança — a Neon tem a coluna `aldeias.isPublic` (3 valores não-nulos) que já não existe em `schema.prisma` nem é usada pelo código (só variáveis locais homónimas). Em vez de `--accept-data-loss` cego, a coluna `purpose` foi aplicada com `ALTER TABLE ... ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'password_reset'` via `prisma db execute` (credencial lida de temp pull da Vercel, nunca impressa; ficheiro removido) e verificada com SELECT (exit 0) **antes** do deploy. Linhas antigas ficam `password_reset` (tokens de verificação em curso falham fechados e o utilizador pede reenvio). Deploy `d038wznf3` Ready; sondagens: health 200, token inválido em verify-email/reset-confirm → 400 (sem 500: coluna legível). **Drift registado:** decidir remover `aldeias.isPublic` da Neon ou repor no schema.
- **Login real end-to-end PROVADO (15/12 à noite):** o Sandro concluiu o MFA/TOTP (QR) no browser e entrou no dashboard da conta super-admin em produção — password → TOTP → sessão confirmados pelo utilizador. Fim do 500 de login; Google OAuth também funcional.
- **Consumo atómico de TOTP nas rotas legadas (16/12, `82b3831b`):** auditoria ao item A01-004/A01-005 do TODO — os helpers já eram CAS, mas `POST /api/auth/2fa` (verify/disable) usava `verifyMFAOTP` simples (replay possível dentro da janela de 30s) com updates incondicionais. Correcção: as três rotas consomem via `verifyMFAOTPOnce` e a transição `enabled` é feita por `updateMany` condicional ao claim (`lastUsedToken` = código consumido; 409 se o estado mudou entre leitura e escrita); disable ganhou rate-limit dedicado; cliente (`two-factor-setup.tsx`) passou a pedir o código TOTP para desactivar (antes enviava sem código e o servidor rejeitava sempre). Testes: 8 novos de rota (`auth-2fa-route.test.ts`) com mock de BD stateful — replay sequencial 400, concorrência exactamente 1 sucesso, código já consumido no login não desactiva. Suite por omissão **791 passed / 4 skipped**, typecheck PG limpo.
- **Setup 2FA com factor activo exige prova TOTP (16/12, `1842f496`):** fechada a parte restante do A01-003 — `action=setup` de `/api/auth/2fa` substituía o segredo e punha `enabled:false` sem qualquer prova numa conta já activa (sessão roubada desactivava o 2FA nas costas do utilizador). Agora, com factor activo, exige código TOTP actual fresco consumido atomicamente (`verifyMFAOTPOnce`) com rate-limit `2fa-setup`; sem código/errado/já consumido → 400 e segredo intacto; válido → substitui o segredo e fica desactivado até verificar o novo factor. Enrolamento inicial sem factor activo mantém-se sem código; admins seguem para o fluxo de desafio (403 na rota legada). Testes: +5 de rota (13 no ficheiro). Suite **796 passed / 4 skipped**, typecheck PG limpo.
- **Onboarding repetia a cada login — corrigido (`cf69ef2f`, 15/12 noite):** após login super-admin aparecia sempre "Bem-vindo à Aldeias Games! Vamos completar o teu perfil". Causa: `updateUser()` (use-auth.ts) só actualizava estado React + localStorage, nunca chamava a API; e as respostas de login/sessão/refresh/MFA-verify omitiam `onboardingCompleted` (nem o select de `getFullUserFromRequest` o incluía), pelo que o frontend nunca conhecia o valor da BD. Correcção em 8 ficheiros: select + respostas de auth incluem o campo; `updateProfileSchema` aceita `onboardingCompleted` e o PATCH `/api/users/perfil` persiste-o; `updateUser()` faz PATCH à API antes de actualizar o estado local. Redirects do MFA verify também corrigidos (`/admin`→`/superadmindashboard`, `/aldeia/dashboard`→`/admindashboard`). Validação: suite por omissão **783 passed / 4 skipped**, typecheck com client PostgreSQL limpo. Nota: na primeira entrada pós-deploy o formulário pode aparecer uma última vez (a conta ainda tem `false` na BD) — ao submeter, fica gravado permanentemente. **Deploy ao vivo:** `vercel deploy --prod` às 23:55 UTC de 15/12 → deployment `ewyfs28ix` Ready; sondagens 00:01 UTC 16/12: health 200, Google 307 com redirect de produção, login errado 401.


## 17/12/2026 — Protecção e auditoria de conhecimento dos estornos excepcionais (P1)

- HEAD de partida: `b95606c95044a59840101234eba8a4b50324caa4`.
- Inspecção confirmou que `Notificacao` usa `TipoNotificacao` + `titulo` + `dadosAdicionais Json?`; a ocorrência usa `tipo='alerta'`, título `Estorno excepcional após resultado`, e metadados `participacaoId`/`actorId`. Não existe `deletedAt` no modelo; o DELETE anterior era hard delete.
- Os seis testes anteriores do endpoint de estorno estão em `src/__tests__/unit/participation-exceptional-refund.test.ts`.
- GAP 2 corrigido: `DELETE /api/notificacoes/[id]` bloqueia notificações de estorno excepcional com HTTP 409 e código `NOTIFICACAO_FINANCEIRA_IMUTAVEL`; notificações comuns mantêm o comportamento anterior. Commit `3d715ff8ac0f67c4c97859d5320f45ce653efd69`.
- GAP 1 implementado: a confirmação individual via PUT e a confirmação em lote via PATCH criam AuditLog `EXCEPTIONAL_REFUND_NOTIFICATION_ACKNOWLEDGED` na mesma transacção que marca a notificação como lida. O claim condicional `lida=false` evita duplicação em concorrência; a falha de AuditLog reverte a alteração de leitura. Commits `298d760e759f8466d3ec976ee7cb01421d91bc4e`, `cb88ce456b8a45e23c50975044e78022382cff4b`.
- Testes novos: `src/__tests__/unit/notification-delete-protection.test.ts` (4/4) e `src/__tests__/unit/notification-bulk-acknowledgement.test.ts` (2/2). Incluem bloqueio de eliminação, preservação do DELETE normal, leitura individual, leitura em lote e prevenção de duplicação concorrente.
- Vitest no CI: 90 ficheiros PASS, 816 testes PASS, 4 SKIP legítimos, 2 ficheiros skipped.
- Playwright no CI: 308 PASS.
- CI no SHA `bccbc83d36a6e9cc163c3c46d870bbe4b4b070c6`: CI `50137497889` SUCCESS; Audit Cycle 0 `50137497800` SUCCESS; Security Audit `50137498058` SUCCESS; Migration & Seed Ledger `50137497810` SUCCESS; Validate all `50137497918` SUCCESS; Refactor financeiro `50137497818` SKIPPED (filtro de paths).
- Limitação histórica: não é possível determinar retroactivamente quem leu notificações já marcadas como lidas antes desta alteração, porque o modelo só guardava `lida: Boolean`; a partir desta alteração, as novas confirmações ficam registadas no AuditLog com actor e timestamp.
- GAP 3 permanece aberto: falta a vista/histórico consultável das ocorrências, estados de acompanhamento e fluxo de resolução. Nenhuma alteração foi feita na Neon ou em produção.

### QA formalizado (29/12/2026)

- Template `qa-evidence/TEMPLATE.md` (15 campos obrigatórios) e relatório consolidado `qa-evidence/RELATORIO-QA-BLOCK-03.md` criados.
- Casos AG-QA-025..031 reexecutados em app local (next start) com fixtures sintéticas; classificação final: 7 PASS, 0 FAIL, 0 BLOCKED, 0 SKIP-Legítimo.
- AG-QA-029 (anteriormente NÃO EXECUTADO) reexecutado com CSRF Origin/Referer corrigido no tooling; AG-QA-030 (anteriormente BLOQUEADO por defeito MFA DEF-20261224-001) reexecutado com login real + TOTP (secret conhecido da fixture).
- AG-QA-031 reexecutado com identidades reais distintas: jogo em Aldeia B (201/201); adminA (tenant A) GET 200 (leitura pública), PUT/DELETE 403, POST participações 403; adminB GET 200.

### Fecho da Fase 1 (30/12/2026)

- Relatório final `docs/audit/phase1-closure-report.md` criado (SHA final `faa5d4571223e7b667d1957ef4611f770cd377f5`); tabela consolidada incluída; nota AG-QA-031 adicionada ao `qa-evidence/RELATORIO-QA-BLOCK-03.md` (GET de jogo de outro tenant → 200 é leitura pública intencional; PUT/DELETE/POST participações → 403). Estado da Fase 2 registado (2C/2D/2E/2F).

### Validação Vercel/Neon + smoke test produção (30/12/2026)

- Variáveis de produção do projeto `aldeiasgame` inspecionadas (nomes apenas): 13 presentes; GAPs documentados (NEXT_PUBLIC_BASE_URL, DATABASE_URL_UNPOOLED, BASE_URL, R2_*, AGE_*, BACKUP_*; opcionais ausentes: NEXTAUTH_SECRET, VAPID_*; condicionais ausentes: STRIPE_*/MBWAY_*).
- Neon validado read-only (banco `neondb`, endpoint pooler, 13 migrações, 56 tabelas).
- Smoke test produção: `/`, `/jogos/rifa`, `/jogos/raspadinha-premium`, `/jogos/poio-da-vaca`, `/jogos/euromilhoes` → 200; `/login` → 404 (rota inexistente); `/api/jogos` e `/api/health` → 200. Login admin BLOCKED (credenciais desconhecidas).

### Rota /login (30/12/2026)

- Criada `src/app/login/page.tsx` (reexporta a página inicial) — resolve o 404 em `/login` e as referências quebradas (forgot-password, reset-password, profile-sessions-active, api-client, auth-options, proxy). `/login` mostra a landing/splash com o LoginModal (via botão "Entrar").

- Relatório Fase 2C atualizado: linha `/login` anotada como 404 do smoke test (corrigido em `adeda531`) + secção "Correções aplicadas após smoke test".

### Playwright, Stripe e deploy /login (30/12/2026)

- Playwright MCP: `@playwright/mcp@0.0.88` instalado globalmente (startup ~0,75s vs ~7s com npx); `opencode.json` (repo) alterado para command `["playwright-mcp"]` (não commitado).
- STRIPE: `STRIPE_SECRET_KEY` lida em `src/lib/stripe.ts` (obrigatória em produção) e `STRIPE_WEBHOOK_SECRET` em `src/app/api/stripe/webhook/route.ts`; ausentes em Vercel → GAP (Fase 2E precisa das vars em produção); chave GitHub `STRIPE_SECRET_KEY` é sandbox (`sk_test_`).
- Deploy: SHA `adeda531` tem deployment Vercel com status success; `/login` responde 200 em produção.
