# Estado do projecto — 21/12/2026

> **PAUSA TÉCNICA DECLARADA — ciclo de fecho concluído.**
>
> Os marcos Full Journey (fases 1–10), F7 Patrocínios, Issue #63 e dívidas explicitamente fechadas neste ciclo estão concluídos. As duas notas opcionais finais deixam de estar em aberto sem classificação: #5 é **ACCEPT** (limitação de cobertura de teste; transacção estruturalmente presente) e #6 é **DEFER** (refactor de teste sem ganho funcional que justifique mexer na F8 fechada).
>
> **Âmbito e ressalva:** esta pausa fecha o ciclo de entrega identificado, não certifica globalmente segurança, reconciliação financeira, conformidade legal/fiscal ou prontidão comercial. O backlog histórico abaixo mantém os temas transversais ainda não concluídos; não deve ser interpretado como apagado nem como PASS. Não iniciar trabalho técnico adicional nem reabrir áreas fechadas sem decisão explícita do utilizador.

## Phase 3 — reescrita de histórico (29/12/2026)

- [x] Force-push da história reescrita (`main` `21ea8a3c` → `26ea3f00`; 39 branches + tag; tree `5779cf9b` idêntico antes/depois; 34/34 ficheiros sensíveis ausentes).
- [x] Verificações B3 PASS em branches/tags (`-S`, `-G`, `git grep`, tree, 34 caminhos) e pós-push (`26ea3f00`, tree `5779cf9b`).
- [x] Relatório em `docs/audit/phase3-final-report.md` e lista em `docs/audit/filter-repo-paths.txt`.
- [x] Repositório local sincronizado com o novo `main`; configs locais (`.env`, `.env.local`, `prisma/dev.db`, `.vercel`) preservadas.
- [x] Ressalva residual `refs/pull/68/head` — **ACCEPTED RISK (29/12/2026)**: decisão de não contactar GitHub Support; segredo antigo rotacionado e inutilizável (TOTP substituído, token revogado, password alterada). Não bloqueia o fecho da Fase 1.
- [ ] 10 PRs Dependabot desatualizados após reescrita — fechar ou `@dependabot recreate`.

## Alteração de email em dois passos (28/12/2026)

- [x] Schema `EmailChangeToken` (`userId`, `novoEmail`, `tokenHash` único, `expiresAt`, `usedAt`, `createdAt`) com relação em `User` e migration PostgreSQL aditiva `20261228000000_add_email_change_tokens`.
- [x] `POST /api/users/email/change-request`: autenticação via `getFullUserFromRequest`, rate limit 3/hora por utilizador, validação Zod, verificação da password atual, disponibilidade case-insensitive (`LOWER(email)`), token aleatório de 32 bytes guardado apenas como SHA-256, expiração 30 min, invalidação de pedidos anteriores, email de confirmação ao novo endereço e notificação ao atual; AuditLog `email_change_requested`. Se o email de confirmação falhar, o token é removido e devolve 503.
- [x] `POST /api/users/email/confirm`: autenticação, rate limit, validação do token (existência, ownership, não utilizado, não expirado), claim condicional atómico, revalidação de disponibilidade, atualização `email` + `emailVerificado=false`, revogação de todos os refresh tokens, invalidação de outros tokens pendentes; AuditLog `email_changed`. Colisões de email (incluindo `P2002`) devolvem 409 com rollback.
- [x] Interface: `ProfileEmailChange` na secção Segurança de `/perfil` (com password atual, novo email, confirmação e estado de verificação) e página `/confirmar-email` para o link do email.
- [x] Testes: `src/__tests__/api/email-change-routes.test.ts` (22: sucesso, validação, autorização, ownership, expiração, replay, conflitos e rate limit) e `src/__tests__/integration/real-db/email-change.test.ts` (7 com `VITEST_REAL_DB=1`). Suite por omissão: 101 ficheiros/920 testes PASS, 4 skipped; `npm run typecheck` e `npm run lint` sem erros.
- [ ] Item 4 do bloco de gestão de conta (sessões ativas) — a implementar em seguida na branch `feat/account-management`.
- [ ] Push/PR para `main` aguarda confirmação explícita do utilizador.

## Consentimentos RGPD (28/12/2026)

- [x] Schema `Consentimento`: `versaoTexto` (default `v1`), `updatedAt` e índice único `(userId, tipo)`; migration PostgreSQL idempotente `20261228010000_add_consent_versions_and_unique` com deduplicação prévia dos registos antigos.
- [x] `GET /api/consentimentos`: autenticação via `getFullUserFromRequest` (401), devolve array `[{ tipo, concedido, versaoTexto, data }]` apenas do utilizador.
- [x] `POST /api/consentimentos`: validação Zod (`tipo` em `marketing`/`comunicacoes`/`cookies_analiticos`, `concedido` booleano, `versaoTexto` 1–50), upsert pelo composto `userId + tipo`, AuditLog `consent_changed` com `{ tipo, concedido, versaoTexto }`.
- [x] Endpoint legacy `/api/rgpd/consentimento` passou a fazer upsert para utilizadores autenticados (evita colisão com o novo índice único no cookie banner).
- [x] UI: secção "Consentimentos" em `/dados-pessoais` (`src/components/profile-consents.tsx`) com switches "Comunicações de marketing", "Comunicações do serviço" e "Cookies analíticos", atualização otimista com reversão em erro e nota legal com link para a Política de Privacidade.
- [x] Testes: `src/__tests__/api/consentimentos-route.test.ts` (9), `src/__tests__/profile-consents.test.tsx` (4) e `src/__tests__/integration/real-db/consentimentos.test.ts` (5, `VITEST_REAL_DB=1`).

## Sessões ativas (29/12/2026)

- [x] `RefreshToken` model: `device String?`, `ip String?`, `lastUsedAt DateTime?` com migration idempotente `20261228020000_add_refresh_token_session_metadata`.
- [x] `GET /api/auth/sessions`: lista tokens sem expor o token, devolve `{ id, device, ip, createdAt, lastUsedAt, current }`; `current=true` para sessão atual via cookie.
- [x] `DELETE /api/auth/sessions/[id]`: revoga sessão verificada por ownership; sessão atual → 400; AuditLog `session_revoked`.
- [x] `DELETE /api/auth/sessions`: revoga todas exceto a atual; `id` filter só quando existe sessão atual; AuditLog `all_sessions_revoked`.
- [x] `generateRefreshToken`: aceita metadata opcional `{ device, ip, lastUsedAt }`; rotação (`/api/auth/refresh`) propaga metadata e regista `lastUsedAt`.
- [x] UI: em `/perfil` → Segurança → "Sessões ativas" card: device (user-agent), IP, "Último uso há X", badge "Esta sessão" na atual; botões "Terminar" (escondido na atual) e "Terminar todas as outras"; confirmação antes; termina atual → redireciona /login.
- [x] Testes: GET lista, GET não expõe token, DELETE própria (204), DELETE other user (403/404), DELETE atual (400), DELETE all (termina outras, mantém atual), não autenticado (401).

## Reenvio de verificação de email

- [x] Schema `PasswordReset`: `purpose: 'email_verification'`; token 32 bytes SHA-256, TTL 30 min; `generateEmailVerificationToken`/`sendEmailVerificationEmail` reutilizados.
- [x] `POST /api/auth/verify-email` (PUT): reenvia token, invalidando tokens anteriores; `AuditLog` `verification_resent`; rate limit `resendVerification` 1/5min; falha-closed 503 se email falhar.
- [x] `GET /auth/verify-email` page criada para o link não 404.
- [x] Integração no registo reutiliza o mesmo fluxo (não duplica).

## Reenvio de verificação de email (28/12/2026)

- [x] Helper partilhado `src/lib/email-verification.ts` (token 32 bytes, SHA-256, URL `/auth/verify-email`, template HTML) reutilizado por registo, `PUT /api/auth/verify-email` e novo endpoint; nenhuma duplicação do fluxo de tokens `PasswordReset` (`purpose: 'email_verification'`).
- [x] `POST /api/auth/resend-verification`: autenticação via `getFullUserFromRequest` (401), rate limit 1/5 min por utilizador (429), 400 "Email já verificado", token 30 min, invalidação transaccional de tokens `email_verification` anteriores, envio para o email atual, falha de envio → 503 com remoção do token, AuditLog `verification_resent`, resposta `{ sent: true }`.
- [x] Interface: `ProfileEmailVerification` na secção Segurança de `/perfil` (estado verificado/não verificado, botão Reenviar com toast "Email de verificação enviado") e página `/auth/verify-email` para consumir o link do email.
- [x] Testes: `src/__tests__/api/resend-verification-route.test.ts` (5) e `src/__tests__/integration/real-db/resend-verification.test.ts` (4, `VITEST_REAL_DB=1`).

## Alteração de palavra-passe no perfil (28/12/2026)

- [x] Formulário de alteração de palavra-passe em `/perfil` (secção Segurança), com validação pelo `passwordSchema`, confirmação, toggle de visibilidade e mensagens acessíveis (`src/components/profile-password-change.tsx`).
- [x] `POST /api/users/password` com `verifyPassword`/`hashPassword`, rate limit 5/15min por utilizador, transacção password + revogação de refresh tokens, nova sessão por cookies httpOnly (com prova MFA para administradores) e AuditLog `password_change`.
- [x] Testes de rota (11), componente (10) e real DB (2) verdes; suite por omissão 898 PASS / 4 SKIP; typecheck e build limpos; ESLint sem erros nos ficheiros alterados.
- [ ] Confirmar CI e deploy pós-push (fora do âmbito local).

## Fecho formal das notas opcionais

- [x] Dívida opcional #5 — rollback por injecção de falha no estorno excepcional
  - **Classificação: ACCEPT — limitação de cobertura de teste, não bug demonstrado.**
  - Fundamento: `src/app/api/participacoes/[id]/estorno-excepcional/route.ts` executa claim, movimentos compensatórios, registo do estorno, transição, AuditLog e notificações no mesmo `prisma.$transaction`. A atomicidade decorre da transacção PostgreSQL. Os testes existentes cobrem concorrência e duplicação, mas não simulam uma falha injectada a meio; não se afirma que o façam.
  - Reavaliar apenas se o utilizador priorizar uma prova explícita de rollback por falha injectada.

- [x] Dívida opcional #6 — intercept cleanup no `full-journey.test.ts`
  - **Classificação: DEFER — refactor opcional, risco desproporcional ao ganho imediato.**
  - Fundamento: F8 está fechada; o `vi.spyOn(globalThis, 'fetch')` intercepta apenas o endpoint do fornecedor Euromilhões, delega os restantes pedidos ao fetch original e é restaurado em `finally`. O provider injectable de Issue #63 torna a substituição viável, mas o ganho é sobretudo legibilidade/isolamento e não foi demonstrado benefício funcional que justifique alterar a suite fechada.
  - Reavaliar apenas se o utilizador priorizar expressamente a legibilidade/isolamento do teste.

## Estado final e referências

- Full Journey (fases 1–10): **FECHADA — 16/16 PASS** no fecho consolidado.
- F7 Patrocínios: **FECHADA** — Blob real 7/7 PASS; run `50672544178`, job `156359675741`.
- Issue #63 — provider Euromilhões: **FECHADA** — run `50676034604`, job `156370701538`.
- Dívidas #2, #3, #4, #5 (response-replay), #7, #9 e PATCH logo-only: **FECHADAS**. A dívida #3 inclui `cfg.letras` configurável e Unicode; SHA documental `5391d24a4b4b507d25f6664d92cf789f71235a6c`.
- Último SHA funcional de referência: `5391d24a4b4b507d25f6664d92cf789f71235a6c`; CI run `50856611460` SUCCESS; PostgreSQL job `156967298600` SUCCESS. Ver `docs/PROJECT_STATUS_2026-12.md` para a matriz de workflows, suites e ressalva Vercel.
- Trabalho futuro user-side: revisão jurídica/fiscal; consent tracking e privacidade F7; observabilidade/operação; preparação comercial. Nenhum destes trabalhos é iniciado por esta declaração.
- A migration vazia `20261221121906` permanece como limpeza opcional, não bug; confirmar o estado no repositório antes de qualquer remoção.

**Documento de dashboard:** `docs/PROJECT_STATUS_2026-12.md`.  
**Regra:** não reabrir áreas fechadas nem iniciar nova tarefa sem decisão explícita do utilizador.

---

## 0. Gate imediato — CI e cadeia de migrations (P0)

- [x] Identificar a falha de migration: faltava a migration versionada que adiciona `password_resets.purpose`.
- [x] Criar migration PostgreSQL aditiva e idempotente `20261216070000_add_password_reset_purpose` (commit `a28de9d400313e49ffefa09f06eb72e4cc3ee4c5`).
- [x] `migration-validation` PASS no run `49754704593`, job `153274525041`.
- [x] Migration & Seed PASS no run `49754703831`, job `153274520508`.
- [x] Proof do histórico PG16 PASS no run `49754703794`, job `153274523641`; a lista canónica e a contagem foram actualizadas para 12.
- [x] Audit Cycle 0 PASS no run `49754704605`, job `153274524064`.
- [x] CI completo PASS no run `49754704593`: lint, postgres-mfa, Wallet cents batch, Stripe test-mode, migration-validation e job `ci`.
- [ ] Revalidar os quatro gates no HEAD actual após os commits subsequentes `b8041fc5` e `954b7aae`; os quatro PASS acima pertencem ao SHA `845edc2f36241257e518626cb0f570bee812d648`.
- [ ] Rever drift `aldeias.isPublic` e qualquer acerto na Neon apenas numa fase autorizada; não executar escritas na Neon nesta ronda.

## 1. F3 — Hook e componentes de patrocínios

- [x] Confirmar `@testing-library/dom@^10.4.2` em `devDependencies`; lockfile inclui a dependência.
- [x] Confirmar que `use-sponsor.ts` não chama `setSponsor(null)` dentro de `useEffect`; o estado é associado a `jogoId + posicao` e respostas obsoletas são ignoradas.
- [x] Confirmar validação runtime da resposta, posições `TOPO/LATERAL/RODAPE/ALL`, estado opcional válido e remoção da cache em falha.
- [x] Testes do hook F3: 14/14 PASS em `src/__tests__/f7-f3-use-sponsor.test.tsx`, no CI run `49754704593`.
- [x] Testes dos componentes F3: 5/5 PASS em `src/__tests__/f7-f3-components.test.tsx`, no CI run `49754704593`.
- [x] Suite Vitest no CI: 87 ficheiros PASS, 792 testes PASS e 4 SKIP; ESLint, TypeScript e Build PASS no job `153274524896`.
- [x] Playwright no CI: 308 PASS, 20 SKIP no job `153274524896`; Audit Cycle 0: 796 testes Vitest PASS e 308 Playwright PASS.
- [ ] Fechar formalmente F3 após revalidar os gates no HEAD actual; evidência acima pertence ao SHA `845edc2f36241257e518626cb0f570bee812d648`.
- Nota de proveniência: os componentes foram integrados em `f5d4aa08307e4ca613cd0ec5219bc5b06485910a`; a dependência e refactor do hook em `c12ae435197475ee2cb8544ea43879d25c43e09f`; os testes do hook em `1a437d9ba491cfad188b5ea3b2e089921d6ff3d6`. Não foi criado um commit artificial sem alteração funcional.

## 2. F7 — Patrocínios (sub-fase 3 — revisão)

- [x] Sub-fase 2 concluída no SHA `5cd1db1549d7ffa1ea2ebccc936619abb948fae5`: 19 testes HTTP novos/22 cenários; PostgreSQL F7 30/30 PASS.
- [x] Gap 1 — PASS: handlers POST/PATCH/DELETE e toggle testados com JWT, cookie, MFA/RBAC e PostgreSQL reais; upload externo Blob substituído por fixture.
- [x] Gap 2 — PASS: máximo de uma aldeia piloto activa imposto transaccionalmente e validado por teste PostgreSQL/HTTP.
- [x] Gap 3 — PASS: ALL exclusivo no POST/PATCH, conflito HTTP 409 e filtragem pública defensiva.
- [x] Gap 4 — CLOSED by design: SQLite usa `prisma db push`; PostgreSQL usa `prisma migrate`; não criar migrações dual-compatible.
- [x] UI polish — PASS no commit `355690cde902d98ca20e4b0daa24b7abd0a81493`: botão bloqueado quando feature flag está OFF, feedback acessível de loading/erro, mensagens de validação, logótipo obrigatório e cleanup de URL de preview.
- [x] Fee review — PASS: configuração global 15%/1000 cêntimos; fórmula e snapshots revistos. 10 testes unitários cobrem percentagem, mínimo, arredondamento, zero, validações e cap ao valor pago; testes PostgreSQL/HTTP existentes verificam persistência de snapshots.
- [x] Vercel Blob real — GAP RESOLVIDO com suite real, sem mocks do SDK/adaptador: commit `ed851a7f71d9536cad266389485b84ca37ed9c11`, CI run `50672544178`, job `postgres-mfa` `156359675741` — SUCCESS; 7/7 PASS, 0 SKIP, 0 FAIL.
- [x] F7 — FECHADA formalmente em 20/12/2026 pelo utilizador, com base na evidência acima.
- [ ] Consent tracking e política de privacidade dos patrocinadores — DEFERRED, legal/user-side; não bloqueia o fecho técnico.
- [ ] Revisão jurídica/fiscal das categorias e do modelo (ICSP, Banco de Portugal, IVA); não activar comercialmente antes da revisão.

## 3. Estornos excepcionais depois do sorteio — transparência e controlo (P1)

### GAP 3 — ciclo de vida auditável (FECHADO)

- [x] Dual schema confirmado: `prisma/schema.prisma` continua a fonte de verdade SQLite para testes; `scripts/gen-postgres-schema.js` deriva `prisma/schema.postgres.prisma` para PostgreSQL. `prisma/migrations/migration_lock.toml` mantém `provider = "postgresql"`.
- [x] Adicionado `EstornoExcepcionalEstado` com os cinco estados: `ABERTA`, `EM_ANALISE`, `EM_CORRECCAO`, `RESOLVIDA`, `ENCERRADA`.
- [x] Adicionados `EstornoExcepcional`, `EstornoExcepcionalTransicao` e relação inversa em `Participacao`.
- [x] Migration PostgreSQL gerada, validada e commitada: `prisma/migrations/20261218000000_add_exceptional_refund_state_and_history/migration.sql`, commit `215c6740de89f92264bbbdec8465a1b13d1b4394`.
- [x] POST de estorno excepcional cria o registo de ciclo de vida e a transição inicial `null → ABERTA` na mesma transacção; notificações transportam `estornoId`.
- [x] Confirmações individuais e em lote de notificações incluem `estornoId` no AuditLog, permitindo correlacionar os acks com o histórico.
- [x] GET histórico por participação devolve registo, criador, responsável, encerramento, notificações, acks e transições cronológicas.
- [x] PATCH de estado aplica CAS por `id + estado`; transição, histórico e AuditLog são atómicos.
- [x] GET de listagem paginada implementa filtros por estado, aldeia e responsável, ordenação e RBAC por tenant.
- [x] Guards de resolução e encerramento exigem responsável, medidas correctivas e autorização; encerramento e reabertura ficam reservados a `super_admin`.
- [x] Testes adicionados: 22 testes unitários de histórico, máquina de estados e listagem; 2 testes de concorrência PostgreSQL.
- [x] Validação PostgreSQL: duas transições concorrentes para `EM_ANALISE` → 1×200 + 1×409; duas transições concorrentes para `ENCERRADA` → 1×200 + 1×409.
- [x] Quatro gates no SHA funcional `a27e341b6b7579e2959f79da3448df46eca9d1ee`: CI, Audit Cycle 0, Migration & Seed Ledger e Security Audit — todos SUCCESS.
- [x] Audit Cycle 0: 842 testes Vitest PASS; Playwright 308 PASS / 20 SKIP. CI: 838 testes Vitest PASS / 4 SKIP.
- [x] GAP 3 fechado no código no SHA `a27e341b6b7579e2959f79da3448df46eca9d1ee`; registo documental neste commit.

### Controlos financeiros fora do fecho do GAP 3

- [ ] Completar a reconciliação de todos os fluxos de cancelamento, estorno, compensação e ledger por modalidade; confirmar todos os efeitos já liquidados.
- [ ] Validar movimentos compensatórios para carteira, caixa, cofre, receita, stock e comissão, sem saldo negativo nem duplicação.
- [ ] Preservar snapshots do estado original e posterior à compensação.
- [ ] Testar integralmente falhas parciais, rollback e todos os efeitos financeiros em cada modalidade.
- [ ] Manter refunds Stripe fail-closed (HTTP 409) até os movimentos compensatórios estarem completos e provados; não reactivar por conveniência.

Nota de âmbito: confirmações de leitura anteriores à activação desta auditoria não são reconstruíveis a partir do booleano `Notificacao.lida`; apenas as novas confirmações ficam identificadas por utilizador e timestamp no AuditLog. Nenhuma alteração foi feita na Neon nem em produção.
 
## 4. Comissões, levantamentos e reconciliação financeira

- [ ] Validar cálculo e origem das comissões em vendas online, POS, dinheiro, Stripe e MB WAY.
- [ ] Implementar estados contabilísticos separados: pendente, disponível, levantamento pendente, levantada e anulada.
- [ ] Libertar comissão apenas após resultado final aplicável à modalidade.
- [ ] Implementar pedido de levantamento com idempotência e aprovação conforme separação de funções.
- [ ] Registar prova/referência do pagamento externo; nunca marcar como pago sem evidência.
- [ ] Implementar compensação específica de comissão, sem alterar indevidamente o saldo de carteira.
- [ ] Reconciliar comissões históricas e todas as origens de venda antes de activar levantamentos.
- [ ] Validar reconciliação de cashbox, vault, carteira, ledger e agregados; classificar diferenças como GAP, não as ajustar silenciosamente.
- [ ] Executar testes PostgreSQL de concorrência e reconciliação multi-aldeia.

## 5. Segurança — autenticação, sessões, RBAC e endpoints

- [ ] A01: concluir desafio MFA temporário unificado para password/OAuth e exigir MFA a todos os administradores, incluindo configuração inicial.
- [ ] A01: cifrar segredo TOTP em repouso com gestão segura de chave e plano de rotação.
- [ ] A01: implementar invalidação efectiva do JWT de acesso após logout/reset (ex.: tokenVersion verificado por pedido), com testes de regressão.
- [ ] A01: decidir e implementar estratégia de refresh para sessões OAuth.
- [ ] A01: executar testes de integração/concorrência para login, refresh, reset, logout, TOTP e backup codes; reconciliar findings.
- [ ] A02: validar individualmente endpoints de RBAC após as correcções, incluindo vendedor, aldeia_admin e super_admin.
- [ ] A02: corrigir qualquer promoção de função/permissão fora da hierarquia e do tenant.
- [ ] A02: executar testes negativos cross-tenant e de campos sensíveis.
- [ ] A03: reconciliar inventário exacto dos 137 endpoints inicialmente identificados; distinguir analisado, corrigido, testado e não testado.
- [ ] A03: concluir revisão dos endpoints ainda não inspeccionados sem repetir findings já correlacionados.
- [ ] Validar rate-limit, CSRF, cookies httpOnly, rotação de refresh e revogação em todos os caminhos relevantes.
- [ ] Manter issues de segurança/dependências com severidade, mitigação, decisão e evidência; não confundir workflow verde com ausência de vulnerabilidades.

## 6. Integrações e dependências externas

- [ ] Stripe: manter checkout/webhook de teste validados; decidir operacionalmente se chargebacks (#62) são manuais no Dashboard ou entram no MVP.
- [ ] Stripe: manter refunds (#61) desactivados até prova de compensação financeira atómica/idempotente.
- [ ] MB WAY: obter/configurar secrets de sandbox (#32) sem os expor em logs; executar E2E iniciação, callback antecipado, assinatura e concorrência.
- [x] Euromilhões (#63): provider injectable implementado em `src/lib/euromilhoes-api.ts`; teste de injecção/reset PASS no CI run `50676034604`, job `ci` `156370701538`. Issue #63 FECHADA em 21/12/2026; comentário de fecho ID `7903035675`; intercept HTTP da Full Journey mantido como cleanup opcional.
- [ ] Rever integração Google OAuth em produção após as alterações de sessão/MFA; provar callback e sessão sem expor tokens no JSON.
- [ ] Rever dependências com findings HIGH e decidir upgrades por pacote, sem upgrade major Prisma não planeado.

## 7. Dados, produção e prontidão operacional

- [ ] Confirmar HEAD, deploy Ready, commit associado e smoke tests de produção depois de cada publicação autorizada.
- [ ] Confirmar os cinco crons registados e observar execuções agendadas em janelas futuras, com request logs como evidência.
- [ ] Rever o drift Neon `aldeias.isPublic`; não remover nem repor a coluna sem comparação de schema, uso e decisão.
- [ ] Completar reconciliação de migrations e histórico Neon com backup verificável e procedimento statement-a-statement.
- [ ] Executar reconciliação histórica de saldos/ledger apenas após aprovação expressa, com relatório antes/depois e paragem em qualquer discrepância.
- [ ] Validar backup externo e restore real em ambiente isolado.
- [ ] Confirmar RGPD: retenção, anonimização, purga, direitos dos titulares e evidência de execução.
- [ ] Manter a plataforma em pré-comercial até fechar os gates técnicos, financeiros, operacionais e legais.

## 8. Critérios globais de fecho

- [ ] Cada tarefa tem evidência: SHA, workflow/run ID, job, logs/artefactos e testes relevantes.
- [ ] Classificar cada cenário como PASS, FAIL, GAP, BLOCKED, NOT TESTED ou SKIP-Legítimo.
- [ ] Não transformar BLOCKED-EXTERNAL em PASS nem esconder testes ignorados.
- [ ] Não alterar produção, dados financeiros, saldos ou schema Neon durante auditorias sem autorização expressa.
- [ ] Não marcar F3/F7, segurança, financeiro ou prontidão comercial como concluídos por inferência.

---

## Pós-F7 sprint: A01 security (congelado até F7 Fase C)

A01-011 — invalidação JWT via `tokenVersion` (SCHEDULED, depende de mudança de schema)
A01-010 — cifragem TOTP em repouso (SCHEDULED, P2, defesa em profundidade)
A01-014 — refresh OAuth para role=user (SCHEDULED, P1 funcional, validação pós-F7)
A01-001/009 — MFA unificado password/OAuth (SCHEDULED, P1 parcial, admin login já exige MFA, OAuth challenge já enviado)
Onboarding primeira entrada — aceite (por design; primeira renderização pós-deploy antes de ler BD)

---

## aldeias.isPublic — drift conhecido

Decisão: DROP da Neon (após F7/Fase C fechadas, com backup).
Justificação: modelo de isolamento estrito ("bolha por aldeia") tornou `isPublic` obsoleto. Foi introduzido na seed original mas nunca foi usado no código (confirmado em C.1 audit anterior).
- Documentar em RISCOS.md como drift conhecido (ver abaixo).
- NÃO executar DROP nem escrita na Neon sem autorização do Sandro.

---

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

## V5 — comissão POS reconhecida atomicamente (15/12/2026)

- [x] Decisão: comissão activa é calculada e reconhecida na própria venda POS; comissão desactivada ou 0% não gera movimento.
- [x] Aplicar configuração `Comissao.percentual` (quando existe) com fallback para `User.comissaoPercentual`.
- [x] Validar percentual 0–50 e aldeia da configuração; falhar fechado em configuração inválida/cross-tenant.
- [x] Incrementar `comissaoTotalCents`, criar `Transacao(comissao, pendente)` e `AuditLog` na mesma transacção da venda e da caixa.
- [x] Referência `COMISSAO:POS:<Participacao.id>`; replay POS não volta a reconhecer a comissão.
- [x] Substituir a asserção E2E que esperava comissão zero por prova de 10% sobre 250 cêntimos (=25 cêntimos).
- [ ] Validar CI, PostgreSQL 16 e Audit Cycle 0 no commit desta correcção.
- [ ] Rever a possibilidade de vender com comissão activa mas percentagem inválida; o handler actual falha fechado e reverte a venda.

## Continuação Neon P0 — ledger de carregamento presencial (15/12/2026)

- [x] Registada a execução completa da Neon e a investigação read-only em [NEON-EXECUCAO-2026-12-15.md](docs/audit/NEON-EXECUCAO-2026-12-15.md).
- [x] Confirmada a lacuna em `PUT /api/carregamento/[id]`: carteira e caixa eram creditadas sem `Transacao(carregamento_saldo)`.
- [x] Corrigido o handler para criar o movimento da carteira na mesma transacção, com `referencia=pedido.id`, `estado=concluido` e `metodoPagamento=dinheiro`. Commit de código `46c6d783ec3cde11717a2e1d2277aa910716cbad`.
- [x] Teste PostgreSQL reforçado para exigir exactamente um movimento da carteira na confirmação concorrente e na repetição. Commit `b5b118d8eada7cfc28d88a38ea0d964495ddfb51`.
- [x] Inventário de movimentos actualizado no commit `2a8e0ab6d2125096cfe10f3d46350fdaaebfb94a`.
- [ ] CI pós-correcção: runs `49524556986` (Audit Cycle 0), `49524557039` (Security Audit), `49524557187` (Migration & Seed Ledger Validation) e `49524557225` (CI) estavam em execução na última consulta; executor financeiro `49524557111` foi SKIPPED pelo filtro de paths.
- [ ] Rever `src/scripts/check-test-users.ts`, que cria/actualiza quatro contas com saldo positivo sem criar ledger inicial; confirmar também a quinta conta positiva fora da allowlist.
- [ ] Investigar a transacção histórica `carregamento_saldo` de 5.000 cêntimos com `estado=NULL` e `referencia=NULL`, sem a classificar como liquidada.
- [ ] Não executar backfill, ajustar saldos ou criar movimentos históricos sem reconciliação por origem/tipo/estado e autorização específica.
- [ ] Permanecem pendentes: `prisma migrate status` real na Neon, deployment/endpoints Vercel, rotação de password Neon e configuração de `CRON_SECRET`.

## Neon P0 — schema e histórico reconciliados (15/12/2026)

- [x] Confirmado alvo: Neon `aldeias-games`, branch default `br-patient-pond-abyxtlgb`, PostgreSQL 15.
- [x] Criada branch de recuperação pré-DDL `KEEP-backup-neon-live-before-ddl-20261215` (`br-bitter-hat-abse3mx5`), LSN `0/1F8E6710`. A branch está **desprotegida**: o plano Neon Free não permite protecção de branches; não apagar. O limite de snapshots impediu snapshot manual.
- [x] Migration `20261215060000_reconcile_neon_legacy_schema` testada numa branch isolada PG15 e aplicada na branch de produção em 53 statements individuais, todos SUCCESS.
- [x] Conversões financeiras: 22/22 campos com contagem de linhas, NULLs e soma de cêntimos correspondentes antes/depois; contagens das tabelas críticas inalteradas.
- [x] Histórico: 24 registos reais arquivados em `migration_archive."_prisma_migrations_legacy_archive"`; comparação bidireccional `EXCEPT ALL` antes da remoção: 0 diferenças. Removidas exactamente 24 linhas legadas e inseridos 11 registos locais com checksums SHA-256 dos ficheiros de migration.
- [x] Verificação SQL final: 11/11 migrations locais concluídas, 24/24 antigas arquivadas, zero pendentes/rollback; duplicados dos dois índices únicos: zero.
- [ ] Executar `prisma migrate status --schema=prisma/schema.postgres.prisma` contra a Neon após reconciliação. Os registos foram inseridos por SQL equivalente a `migrate resolve --applied`; a CLI ainda não foi executada.
- [ ] Validar HTTP `/api/health`, `/api/aldeias`, `/api/jogos?ativos=true`, `/api/eventos?publico=true`, login/session/refresh e logs Vercel. A integração Vercel não tem acesso ao projecto `aldeiasgame` nesta sessão.
- [ ] Confirmar deployment Vercel que está a servir tráfego; o deployment conhecido anteriormente é SHA `672c1ebb`, não revalidado após a reconciliação.
- [ ] Rodar password Neon previamente exposta e actualizar `DATABASE_URL` na Vercel; configurar `CRON_SECRET` em Production. Não partilhar segredos no chat.

Detalhe operacional e evidência: `docs/audit/NEON-RECONCILIACAO-PLANO.md`.

## Correcções #57/#58/#59/#60/#64 + validação SHA a5b5b3d5 (14/12/2026)

- [x] CI do `a5b5b3d5` verde nos 4 workflows obrigatórios: CI `49416701087` success; Audit Cycle 0 `49416701079` success; Security Audit `49416701168` success; Migration & Seed `49416701082` success; Refactor financeiro `skipped` (filtro de paths).
- [x] #57 — AuditLog dentro da transacção: `logAuditInTransaction(tx, …)` em `src/lib/audit.ts` (novo) usado por `convert-prize/route.ts` dentro do `$transaction`; falha de auditoria faz rollback do crédito+ledger. Teste real-DB `falha da auditoria dentro da transacção não credita saldo nem ledger` verde (7/7 no ficheiro). Commit `a2a8c3f7`.
- [x] #58 — Notificações pós-commit best-effort em `claim-premio/route.ts` (4 sites: cofre-claim, jogar_novamente, pagar_cliente, carteira) e em `pending-changes/[changeId]/route.ts` (aprovar/rejeitar): `try/catch` + `console.error` observável; falha de notificação nunca devolve erro retryable após commit financeiro. Testes `claim-premio-validation` 10/10. Commit `a2a8c3f7`.
- [x] #64 — Timeout 5s em compra raspadinha stock=1: causa raiz era `prisma.*` (cliente global) dentro do callback interactivo em `post-handler.ts` (bloqueio na escrita SQLite fazia expirar o timeout antes de `validateInTransaction`). Corrigido para `tx.user.findMany`/`tx.notificacao.createMany`; E2E V-R.5 sem skip; varredura completa em `src/app/api` + `src/lib` confirma zero `prisma.*` dentro de `$transaction`. Commit `a2a8c3f7`.
- [x] #59 — Fecho concorrente sem claim atómico: `euromilhoes/grelhas/[id]/fechar/route.ts` usa agora claim compare-and-swap `updateMany({ id, estado: "aberta" })` exigindo `count === 1`; perdedor recebe 409 com estado actual. Commit `536054d9`.
- [x] #60 — Recorrente sem preSaleCommit: modo de sorteio é `externo` (o compromisso é o sorteio oficial de sexta 21:30, não seed do servidor); `shouldPreCommitOnCreate` exclui corretamente externo. Criação jogo+grelha passou a ser transaccional (sem jogos órfãos) com protocolo documentado em `recorrentes/route.ts`. Commit `536054d9`.
- [x] #55 — Expectativa obsoleta de reserva em cêntimos: teste `aceita reserva com valores exactos em cêntimos e confirma as participações` já corrigido; `stripe-webhook-reservation.test.ts` 13/13 verde. Sem alteração de produção necessária.
- [x] #56 — Notificação de carregamento best-effort: `carregamento/[id]/route.ts` já embrulha `notificacao.create` em `try/catch` pós-commit com comentário explícito. Verificado por inspecção.
- [x] Validação local do `a5b5b3d5`/commit `536054d9`: `prisma validate` OK; `tsc` 0 erros; Vitest 732 passed/4 skipped (81 suites); ESLint 0 erros (1510 warnings pré-existentes); build OK; `git diff --check` OK.
- [x] Backup preservado: `src/hooks/use-sponsor.ts.backup` SHA-256 `c07e53ad…680c`, excluído via `.git/info/exclude`, nunca publicado.
- Estado: integração concluída, `HEAD` == `origin/main` após push `536054d9`. Único não-versionado: backup acima.

## F7 — integração local → GitHub concluída (14/12/2026)

- [x] Refactor F7 de `src/hooks/use-sponsor.ts` integrado em `main` no commit `c12ae435`: validação runtime da resposta da API (`null`, arrays validados elemento a elemento), cache por `jogoId` com guarda `(jogoId, posicao)` no estado, campo opcional `estado`.
- [x] `@testing-library/dom@^10.4.2` em `devDependencies` (peer dependency de `@testing-library/react`); apenas desenvolvimento, fora do bundle de produção.
- [x] `AGENTS.md` NÃO integrado: a única alteração local era o bloco `nextjs-agent-rules` injectado automaticamente pelo `next dev` (confirmado por diff; regenera a cada arranque do dev server).
- [x] Validação local pré-commit do `c12ae435`: Prisma validate/generate OK; `tsc` 0 erros; Vitest 718 passed/4 skipped; build OK; `git diff --check` OK.
- [x] CI do `c12ae435` no GitHub Actions, todos com sucesso: CI `49373131195`; Audit Cycle 0 `49373132162`; Security Audit `49373132101`; Migration & Seed `49373132088`; Remediação de dependências `49373132067`.
- [x] `origin/main` avançou depois com commit automático de dependências (`12cbd2d7`, github-actions[bot]); repositório local reconciliado por fast-forward, divergência 0/0.
- [x] Novo `src/__tests__/f7-f3-use-sponsor.test.tsx` (14 testes) cobrindo os critérios de revisão do hook: resposta inválida não aceite, `null` tratado, array validado elemento a elemento, cache sem cross-`jogoId`/`posicao`, falha sem cache inválido (recuperação), compatibilidade do `estado` opcional.
- [x] `isSponsor()` valida agora o campo `estado` quando presente (enum `ACTIVO|PENDENTE|SUSPENSO|REMOVIDO`) — commit `1a437d9b`.
- [x] Validação local do `1a437d9b`: `tsc` 0 erros (incl. pós-build); Vitest 732 passed/4 skipped; build OK; ESLint sem erros nos ficheiros alterados.
- [x] CI do `1a437d9b` verde: CI `49378130154` success; Audit Cycle 0 `49378130144` success; Security Audit `49378130254` success; Migration & Seed `49378129923` success; Refactor financeiro `skipped` (filtro de paths).
- [x] F3 permanece FECHADA (`docs/audit/AUDIT-CLOSED.md`, 12/12 passos). Sem tarefas F7 pendentes identificadas: implementação, componentes, APIs e testes (`f7-f1`, `f7-f2`, `f7-f3-components`, `f7-f3-use-sponsor`) completos e verdes.
- Estado: integração concluída, HEAD == `origin/main`. Único ficheiro não versionado: `src/hooks/use-sponsor.ts.backup` (cópia local, intencionalmente não publicada).

## Inventário de produtores financeiros — levantamento estático (04/12/2026)

- [x] Identificar modelos User.saldo, Transacao, VendedorCashbox, VendedorCashboxTransaction, Vault e VaultTransaction.
- [x] Mapear produtores de Transacao em participações, apostas, Stripe, MB WAY, carregamentos, ajustes de carteira, entrega de saldo, comissões e prémios.
- [x] Mapear produtores de caixa/cofre em participações, carregamentos, claim de prémio e serviços cofre.
- [x] Registar os riscos Float, ausência de partidas dobradas e ausência de idempotência única nos modelos de caixa/cofre.
- [x] Documentar mapa e limitações em docs/audit/INVENTARIO-MOVIMENTOS-FINANCEIROS.md.
- [ ] Completar revisão ramo-a-ramo e AST dos produtores e consumidores; pesquisa textual não é prova de exaustividade.
- [ ] Definir matriz contabilística por evento, moeda, conta e agregado com responsável financeiro.
- [ ] Definir regra de reconciliação por tipo e origem; preservar divergências históricas sem backfill inferido.
- Estado: inventário estático parcial concluído; implementação do ledger ainda não iniciada; reembolsos continuam suspensos.

## Ledger compensatório — especificação concluída, implementação bloqueada (04/12/2026)

- [x] Inspecionar o modelo `Transacao`, `Participacao`, webhook Stripe, endpoint de reembolso e cancelamento de reservas.
- [x] Confirmar que cancelamento de reserva pendente não equivale a reembolso de fundos capturados.
- [x] Definir invariantes append-only, idempotência, precisão monetária, partidas equilibradas, inbox/outbox, estados e fluxos Stripe/MB WAY/cashback/POS.
- [x] Documentar matriz de testes PostgreSQL e critérios de aceitação em [LEDGER-COMPENSATORIO-ESPECIFICACAO.md](docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md).
- [ ] Decidir plano de contas, semântica de reembolso parcial, política de cashback gasto, responsabilidade de chargeback, contrato MB WAY, precisão monetária e retenção.
- [ ] Inventariar todos os produtores/consumidores de movimentos, caixa, cofre, receita, cashback e stock antes do schema.
- [ ] Implementar schema append-only e migrations após decisões aprovadas.
- [ ] Implementar lançamentos compensatórios transaccionais e idempotentes.
- [ ] Implementar reconciliação/outbox e testes concorrentes PostgreSQL 16.
- [ ] Validar Stripe e MB WAY sandbox antes de reactivar reembolsos.
- Estado: especificação documental concluída; nenhuma alteração financeira de runtime; endpoint Stripe refund permanece HTTP 409; comercialização bloqueada.

## Auditoria integral de ciclo de vida, jogos e transparência (02/12/2026) — EM CURSO

### Correcções implementadas nesta sequência
- [x] POS offline: serialização de escritas entre separadores com Web Locks; falha em modo seguro sem suporte; reconciliação não reintroduz vendas já confirmadas por outro separador.
- [x] Registo: criação do utilizador, notificação e token de verificação numa única transacção; email só depois do commit; conflito de email concorrente devolve 409.
- [x] Participações pagas por dinheiro/saldo passam a guardar `dataPagamento` e `dataPagamentoOrigem='confirmacao'`; MB WAY/Stripe guardam a origem do webhook.
- [x] Tombola: adicionada ao schema de validação, registry de handlers (usa a validação de números únicos da rifa), validação de intervalo e simulação.
- [x] Sorteios: commit SHA-256 agora vincula seed do servidor, clientSeedCommit (ou marcador no-client-seed), salt, jogo e timestamp persistido; criação do commit e reveal são transaccionais.
- [x] Sorteios: fecho do jogo no commit, bloqueio quando existem pagamentos pendentes, uma única linha Sorteio por jogo, finalização atómica do jogo/vencedor/notificações e finalização explícita quando não há vencedor.
- [x] Raspadinha: bloqueado um segundo sorteio final; o resultado é atribuído no momento da compra.
- [x] Euromilhões: fluxo genérico de sorteio bloqueado; API oficial tem de devolver número inteiro e data coincidente com a grelha; fallback manual desactivado; crédito do prémio, ledger, vencedor e estado da grelha numa única transacção.
- [x] Verificação pública de sorteios devolve seed, clientSeedCommit, finalHash e indicadores `commitValido`/`finalHashValido`.
- [x] Selecção determinística corrigida para usar os 256 bits completos do SHA-256, com validação do hash e do limite; o algoritmo anterior desperdiçava entropia ao usar apenas 48 bits.
- [x] Schema/migrations Neon: colunas de idempotência de pedidos de vendedor, unicidade de pedido RGPD pendente, clientSeedCommit, dataResultadoOficial, proveniência de dataPagamento e unicidade de Sorteio por jogo.
- [x] Snapshot Neon de referência: `snap-odd-credit-abkf6694` (`pre-full-e2e-audit-main-2026-12-02`); o limite de snapshots impediu criar outro snapshot antes do backfill. Branch de teste isolada: `full-e2e-security-audit-20261202`.
- [x] Comparação das migrations do repositório com `_prisma_migrations`: nenhuma migration em falta no branch principal Neon após aplicação e registo.

### Testes acrescentados/actualizados
- [x] Registo atómico, verificação de email e replay do token com base de dados real.
- [x] Pedido de carregamento manual com Idempotency-Key, replay/409 e confirmação administrativa atómica com saldo, ledger, notificação e AuditLog em base de dados real.
- [x] Web Locks e reconciliação da fila POS em múltiplos separadores.
- [x] Commit/reveal: recomputação do compromisso, endpoint público, clientSeedCommit, ausência de vencedor, bloqueio de pagamentos pendentes e repetição.
- [x] Tombola: handler, validação, simulação e sorteio.
- [x] Raspadinha: rejeição de sorteio final adicional.
- [x] Euromilhões: data oficial coincidente, crédito único e rejeição de resultados antigos/sem data.
- [ ] Executar e validar todos estes testes no CI do HEAD actual; não considerar aprovados antes do resultado.

### Lacunas P1/P0 ainda abertas
- [ ] **Compromisso antes da primeira venda:** o fluxo actual gera o compromisso quando o jogo é fechado, depois das vendas. Prova que a seed não foi alterada depois do commit, mas não prova que a seed foi escolhida antes de se conhecerem os participantes. Implementar compromisso automático na criação/activação do jogo e publicar o hash antes da primeira venda.
- [ ] **Teste E2E único:** existem testes de base real para registo/verificação, recuperação de palavra-passe, carregamento/confirmação, compras e sorteios por módulo; falta encadear registo → verificação → carregamento → todos os jogos → todos os sorteios → prémio/ledger numa única execução.
- [x] Carregamentos manuais: substituída a deduplicação temporal por `Idempotency-Key` estável; pedidos sem vendedor usam `PedidoCarregamento` e ficam visíveis no painel administrativo; confirmação credita saldo, cria ledger, notificação e AuditLog numa única transacção.
- [ ] **Provedores reais:** executar MB WAY e Stripe em ambientes sandbox com credenciais e callbacks reais. Os testes automatizados simulam os provedores; não provam configuração de endpoints no Dashboard nem liquidação real.
- [ ] **Euromilhões — independência da fonte:** a data é validada, mas a API escolhida não é corroborada por uma segunda fonte oficial independente nem é persistido o URL/hash bruto da resposta.
- [ ] **Seed em repouso:** as seeds de servidor continuam armazenadas em texto na base de dados; avaliar cifragem com chave externa/KMS e rotação antes de comercialização.
- [ ] **Reconciliação histórica:** não corrigir automaticamente contadores/saldos. Investigar a origem dos registos legados e documentar ajustes aprovados.
- [ ] **Compatibilidade POS offline:** Web Locks falha em modo seguro em browsers sem suporte; implementar alternativa IndexedDB transaccional ou documentar matriz de browsers suportados.
- [ ] **Auditoria npm completa:** instalação completa reportou 4 vulnerabilidades high (inclui dependências de desenvolvimento); Security Audit anterior analisou dependências de produção. Obter relatório detalhado e corrigir ou justificar cada advisory.
- [ ] **Conformidade legal:** verificar licenças/autorização aplicáveis a rifas/tombolas, regras de prémios, fiscalidade, RGPD e termos de pagamento com evidência documental; o código não prova conformidade legal.

### Dados observados na Neon — sem correcção automática
- [x] Backfill das 17 participações concluídas em dinheiro/saldo: `dataPagamento=createdAt` e `dataPagamentoOrigem='createdAt_backfill'`. Não foi inventado um instante mais preciso; a origem fica explicitamente marcada. Uma data já existente continua com origem histórica desconhecida.
- [ ] Cinco contas de teste apresentam saldo de abertura de 1.000€ sem movimento de abertura correspondente no ledger (diferença absoluta agregada 4.950€). Confirmar origem dos fixtures e criar movimentos de abertura identificados como dados de teste, se aplicável.
- [x] Reconciliação agregada actual: cashboxes e vaults sem divergências nos cálculos executados.
- [ ] A base de dados actual não contém registos históricos de Sorteio nem eventos de webhook; os fluxos correspondentes têm de ser validados com fixtures/sandbox.
- [ ] Não alterar saldos nem contadores históricos sem reconciliação demonstrável. Casos concretos:
  - `O Poio da Vaca 2026`: 1 participação concluída de 30€ em dinheiro; contadores do jogo 0/0, sem vendedor associado e sem movimento de caixa correspondente — provável registo manual/seed.
  - `Rifa Cabaz Natal`: 1 participação concluída de 4€ por saldo; contadores 0/0 e sem débito `pagamento_jogo` no ledger — provável registo manual/seed.
  - `Raspadinha Aldeia Viva`: 4 participações concluídas (6€); contador 3 participações/4,50€. Três vendas em dinheiro têm movimentos de caixa de 4,50€; a participação de 1,50€ por saldo não tem débito de carteira.
  - `Campanha de Verão EuroMilhões V. de Prado`: 3 participações (15€); 10€ em caixa + 5€ de débito de carteira reconciliam, mas o contador do jogo é 20€ (5€ sem origem identificada).
  - `Rifa Campanha de Verão` (20€) e `Raspadinha Campanha de Verão` (25€): contadores e participações reconciliam.
  - Cinco contas de teste têm saldos iniciais de 1.000€ sem movimento de abertura no ledger (diferença absoluta agregada 4.950€).

### CI / deploy
- HEAD de código actual: `92f619415d85fe0d156289511156d08fe8cfed5f`.
- CI run `47002673469`: pending, ainda sem jobs atribuídos no último check.
- Security Audit run `47002673562`: pending.
- Último CI completo `47002357770`: TypeScript SUCCESS; lint SUCCESS (0 erros, 1.318 avisos); PostgreSQL 16 SUCCESS (MFA, carregamento atómico, POS financeiro, webhook lease, unicidade MB WAY e RGPD); Vitest FAIL (700 passaram, 38 skipped, 6 falharam).
- As seis falhas foram identificadas como fixtures desactualizadas: password de teste abaixo do mínimo actual e mock Euromilhões a devolver indisponibilidade em vez de resultado oficial datado. Correcções aplicadas nos commits `ebd2b7c` e `92f6194`; aguardar rerun.
- Deploy Vercel: skipped; nenhuma publicação foi feita.

## RGPD — transição concorrente de rejeição (02/12/2026)

- [x] A rejeição de um pedido já não actualiza incondicionalmente o estado: usa `updateMany` com condição `estado = pendente`, impedindo que um pedido processado volte a ser rejeitado por uma chamada repetida ou concorrente.
- [x] A rota devolve HTTP 409 quando o pedido existe mas já não está pendente, e HTTP 404 quando não existe.
- [x] Adicionado teste PostgreSQL de repetição: primeira rejeição aprovada, segunda rejeição recusada, estado persistido continua `rejeitado`.
- Commits: código `d1dd0f74b77416f8b8c47262c0e46057daa46dc3`; teste `e20ed04408b1b365d79c86a93a1eac943268f067`.
- [ ] Validar CI integral no HEAD final após estas alterações.

## RGPD — filtro de pedidos por utilizador (02/12/2026)

- [x] Corrigido `GET /api/rgpd/direito-esquecimento`: o parâmetro `userId` era aplicado ao identificador do pedido (`id)) em vez de ao utilizador associado (`userId)).
- [x] Adicionado teste de integração com base de dados real, com pedidos de dois utilizadores, para impedir regressões no isolamento do filtro.
- Commits: código `1c24cdd113d25ae4a8467edf770c1d840568545e`; teste `07872ab5016d0dd7fc06243e12e91533c4f37a3b`.
- [ ] Validar teste de integração, TypeScript, build, E2E e Security Audit no HEAD actualizado.

## API de participações — filtro de utilizador no super admin (02/12/2026)

- [x] Corrigido o filtro opcional `userId` em `GET /api/participacoes`: utilizava indevidamente `where.id` (ID da participação) em vez de `where.userId` (ID do jogador).
- [x] Adicionado teste de integração com PostgreSQL/BD real que confirma que o super admin recebe apenas as participações do utilizador solicitado.
- Commits: implementação `c1cbc556c09ad2b70e8907fdb4bb22e52ddeec3a`; teste `a3120ef82b6609b8c41bae4ab38c22c6c7ea767b`.
- [ ] Validar teste de integração, TypeScript, build, E2E e Security Audit no HEAD desta alteração.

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

- [x] Replay de carregamento concluído agora exige o mesmo utilizador e montante exacto em cêntimos.
- [x] A resolução da corrida CAS também valida o montante antes de aceitar o estado concluído.
- [x] Teste de regressão para sessão de carregamento já concluída com valor divergente.
- Commits: código `e6ebd8a8e4df575508e8c9724f27ac9dea7bb4a0`; teste `fe39db3f99f4ab4e7e00dfdd6cf914a63208a2b7`.
- [ ] Executar testes Vitest, TypeScript e CI no HEAD.


## Stripe — validação integral de replay de sessão (02/12/2026)

- [x] O replay já não é aceite com base numa única participação concluída: valida a quantidade total esperada, o montante agregado reservado e o utilizador/jogo da sessão.
- [x] O movimento `pagamento_jogo` é validado por utilizador, método, estado e montante absoluto contra as participações concluídas.
- [x] Testes de regressão para conjunto parcial, ledger ausente, montante divergente e replay válido idempotente.
- Commits: código `13373f8d0667d59f68988863cff19d4842bc62fe`; testes `24690003206420eb1492c03a4ffe1279f04a6a7d`, `31e2ab141d49d527ef3c8c76856036f7f29f84d3`.
- [ ] Executar testes Vitest, TypeScript e CI no HEAD.
- [ ] Reconciliar dados históricos sem corrigir saldos automaticamente.


## MB WAY — callbacks de falha tardios e ledger (02/12/2026)

- [x] Um callback `failed`/`cancelled` recebido depois de uma participação concluída já não é ignorado apenas pelo estado da participação: exige o movimento `pagamento_jogo` concluído com referência `MBWAY:<transactionId>`.
- [x] Se o ledger estiver ausente, o webhook falha fechado para reconciliação em vez de responder HTTP 200.
- [x] Teste de regressão da rota cobre participação concluída sem movimento contabilístico.
- Commits: código `3b2bdb9cecad54578fe1077377bc093ad49ea8ea`; teste `45b0dab70be20cd4c14212a192bcf4ca8564ac73`.
- [ ] Executar Vitest, TypeScript e CI do HEAD; ainda não há resultado de execução para estes commits.
- [ ] Auditar callbacks históricos e participações concluídas sem ledger antes de qualquer reconciliação manual.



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

- [x] Adicionado `WebhookEvent.leaseToken` para identificar inequivocamente o worker proprietário de cada aquisição.
- [x] `claimWebhookEvent()` passa a devolver um token aleatório novo em cada claim/reclaim; eventos concluídos devolvem `null`.
- [x] `completeWebhookEvent()` só altera o evento se provider, eventId, estado processing e leaseToken corresponderem ao proprietário actual.
- [x] Stripe e MB WAY rejeitam a conclusão HTTP 200 quando perderam a lease; um worker antigo já não consegue marcar como concluído/falhado o trabalho do novo proprietário.
- [x] Testes unitários e real-DB actualizados, incluindo takeover após lease expirada e rejeição de conclusão pelo token antigo.
- [x] Migração `20261202170000_add_webhook_lease_fencing` aplicada à Neon main; coluna `leaseToken TEXT NULL` confirmada e registo correspondente inserido em `_prisma_migrations`.
- [ ] CI do HEAD `20d8eec0d63ba9a5c62ddf527d5e1a6a442a40d0` em execução; a execução anterior identificou quatro expectativas antigas em `webhook-helpers.test.ts`, agora actualizadas.
- [ ] Validar Vitest completo, PostgreSQL 16, build, Playwright, ESLint e Security Audit no mesmo SHA.
- [ ] Cobrir concorrência com dois workers a executar simultaneamente a mesma operação financeira em PostgreSQL, incluindo callbacks distintos para a mesma referência.
- [ ] Avaliar heartbeat/renovação da lease para processamento demorado; a protecção de ledger por transição condicional continua obrigatória mesmo com fencing.
- [ ] Não executar pagamentos reais. Deploy só depois de CI e Security Audit aprovados para o mesmo SHA.

## Cofre — reservas de depósitos de vendedores com sinais legados (02/12/2026)

- [x] A reserva de depósitos pendentes na caixa do vendedor passou a somar `ABS(valor)` por pedido, filtrada por vendedor, aldeia e estado.
- [x] Evita que pedidos legados negativos aumentem artificialmente o saldo disponível para novos depósitos no cofre.
- [x] Teste real-DB acrescentado: pedido pendente de -30 € reserva 30 € e bloqueia novo pedido de 80 € numa caixa de 100 €.
- [ ] Aguardar TypeScript, Vitest, PostgreSQL 16 e CI do novo HEAD; alteração implementada, ainda sem validação de execução.

## Cofre — reservas de levantamentos com sinais legados (02/12/2026)

- [x] A reserva de levantamentos pendentes passou a somar `ABS(valor)` por movimento na base de dados, em vez de somar os sinais brutos.
- [x] Evita que um pedido legado com valor negativo aumente artificialmente o saldo disponível para novos levantamentos.
- [x] Adicionado teste real-DB que confirma que um levantamento pendente de -30 € reserva 30 € e impede um novo pedido de 80 € num cofre com 100 €.
- [ ] Aguardar TypeScript, Vitest, PostgreSQL 16 e CI do novo HEAD; a alteração está implementada, mas ainda não validada por execução.

## Cofre — normalização de sinais legados em agregações (02/12/2026)

- [x] Resumo do cofre passa a somar valores absolutos por movimento para depósitos confirmados/pendentes e levantamentos confirmados/pendentes.
- [x] Gráfico mensal normaliza também levantamentos negativos legados; o saldo mensal deixa de aumentar artificialmente por movimentos de levantamento com sinal invertido.
- [x] Teste de integração inclui depósitos e levantamentos com sinais legados negativos e verifica totais, reservas e saldo mensal.
- [ ] Aguardar CI e Security Audit do HEAD.

## Reconciliação — agregação completa com histórico limitado na resposta (02/12/2026)

- [x] A reconciliação deixou de carregar todas as transacções de cada caixa para calcular totais; a BD agrega `SUM(ABS(valor))` por caixa e tipo.
- [x] A resposta mantém apenas os últimos 20 movimentos por caixa para apresentação. O saldo esperado e as discrepâncias são calculados sobre o histórico completo.
- [x] Teste de integração acrescentado com 25 movimentos: confirma total/saldo de 25 € e apenas 20 linhas devolvidas na lista.
- [ ] Aguardar CI, TypeScript, PostgreSQL/SQLite e Security Audit do novo HEAD.

## Cofre — agregação contabilística do histórico completo (02/12/2026)

- [x] Corrigida a agregação dos movimentos de caixa: a normalização por valor absoluto passa a ocorrer por movimento, antes da soma. Aplicar `ABS` apenas ao total líquido podia ocultar movimentos históricos com sinais inconsistentes.
- [x] Mantida a agregação SQL por caixa e tipo, sem limitar o histórico nem carregar todos os movimentos para memória.
- [x] Teste de integração acrescentado com movimentos do mesmo tipo em sinais opostos; os totais têm de somar os valores absolutos individuais.
- [ ] Aguardar CI, PostgreSQL 16 e Security Audit do novo HEAD.
- [ ] Validar em dados de staging que a migração histórica de sinais não exige reconciliação manual.

## MB WAY — configuração fail-closed antes da reserva (02/12/2026)

- [x] A rota valida `isMbwayConfigured()` antes de reclamar a participação ou criar intenção de carregamento.
- [x] Configuração ausente/incompleta devolve HTTP 503; não deixa participação em `processando`, referência interna órfã nem carregamento pendente sem tentativa de cobrança.
- [x] Teste unitário confirma que, sem configuração, não há update de participação, criação de transacção nem chamada ao fornecedor.
- [ ] Aguardar CI e Security Audit do novo HEAD.
- [ ] Manter pagamentos live desactivados até existir configuração e contrato/API do fornecedor efectivamente verificados.

## Segurança MB WAY — configuração do fornecedor (02/12/2026)

- [x] A configuração do endpoint deixou de assumir um URL de fornecedor não confirmado e passou a exigir `MBWAY_API_URL` explícito.
- [x] Corrigida a aplicação incompleta dessa protecção: o guard de configuração passa a ser executado por todos os pedidos ao cliente Axios (iniciação, consulta, cancelamento e reembolso), e a iniciação também valida antes de enviar.
- [x] Removida a constante de endpoint predefinido que deixou de ser utilizada.
- [ ] Aguardar CI do commit `2a49b80`; confirmar TypeScript, lint e testes.
- [ ] Continua pendente a confirmação contratual de que o fornecedor contratado devolve no callback a referência enviada no pedido.

## POS — quantidade canónica no Euromilhões (02/12/2026)

- [x] Corrigida a divergência entre números seleccionados e quantidade declarada pelo cliente: no Euromilhões, o servidor deriva a quantidade do comprimento da selecção validada.
- [x] Stock, total de participações, limites por utilizador e movimentos de caixa passam a usar a quantidade efectiva calculada no servidor; a descrição do débito também usa esse valor.
- [x] Teste PostgreSQL 16 acrescentado: pedido com 3 números e quantidade adulterada de 1 deve criar 3 participações, ocupar os 3 números, consumir 3 unidades de stock e registar 15 € na caixa.
- [ ] Aguardar CI do commit `fa92439`; ainda não declarar teste, typecheck, lint ou build aprovados.
- [ ] Rever os restantes tipos de jogo para confirmar que a quantidade efectiva também é derivada de forma segura dos dados específicos de cada modalidade.

## Segurança POS — isolamento de grelhas Euromilhões (02/12/2026)

- [x] Corrigida a validação de `grelhaId` em `euromilhoesHandler`: a grelha explícita tem de pertencer ao mesmo jogo da participação.
- [x] Repetida a validação dentro da transacção, consultando a grelha por `id` e `jogoId`; a validação do cliente não é a única barreira.
- [x] Adicionados testes de regressão na suite real-DB e na caracterização PostgreSQL 16. O cenário tenta vender no jogo A usando uma grelha do jogo B e verifica HTTP 400, stock/totais/participações/caixa inalterados e grelha alheia intacta.
- [ ] Aguardar CI do commit `74d0adb` (TypeScript, Vitest, PostgreSQL 16, E2E e lint); não declarar o teste aprovado antes do resultado.
- [x] Security Audit do SHA `600acb818822` terminou com sucesso. O SHA seguinte tem de ser novamente auditado.
- [ ] Deploy continua bloqueado até CI e Security Audit passarem para o mesmo SHA.

## Segurança MB WAY — referências internas (02/12/2026)

- [x] Corrigida a geração de referências internas MB WAY: removido `Math.random()` e usada a CSPRNG `randomBytes(6)`; a referência mantém o prefixo `AG` e acrescenta 48 bits aleatórios em hexadecimal.
- [x] Adicionado teste unitário para formato e unicidade observada de 250 referências geradas.
- [ ] Validar no CI do SHA actual o novo teste e confirmar que o fornecedor MB WAY devolve no callback a referência enviada no pedido; esta confirmação contratual continua necessária para fechar a janela callback-antes-da-associação.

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
- [x] A participação MB WAY é reclamada e recebe uma referência interna antes de contactar o fornecedor; o carregamento de saldo cria `PosOperation` e `Transacao` na mesma transacção antes da chamada externa.
- [x] A rota MB WAY exige que a resposta do fornecedor devolva exactamente a referência interna enviada; se divergir ou faltar, mantém a operação pendente para reconciliação em vez de responder como sucesso normal.
- [x] Testes unitários acrescentados para referência divergente e para o caso em que o webhook conclui a participação antes de a chamada de iniciação devolver resposta.
- [ ] P0 pendente: validar o eco da referência e o comportamento de retry com o contrato real do adquirente; acrescentar teste end-to-end do webhook concorrente real, não apenas simulação unitária.
- [x] Stripe — carregamento de saldo: `Idempotency-Key` obrigatória e scoped por utilizador; a API cria `PosOperation` + `Transacao` pendente atomicamente antes do checkout, gera `paymentOperationId` no servidor, usa idempotency key estável na Stripe e reproduz a sessão existente em retries. Sessões expiradas só são substituídas após confirmação da Stripe, fechando a intenção anterior e criando uma nova referência interna. Testes unitários cobrem criação, replay e substituição após expiração. [Validar CI no HEAD actual.]
- [ ] CI do SHA mais recente ainda pendente. Último relatório ESLint disponível: 119 erros (95 `react-hooks/set-state-in-effect`, 16 `react-hooks/immutability`, 4 `react-hooks/purity` e restantes regras isoladas). O job PostgreSQL 16 da execução anterior passou; typecheck tinha falhado por duas regressões já corrigidas.
- [x] Security Audit de dependências de produção passou no run `46982046652` (`npm ci --omit=dev` + `npm audit --omit=dev --audit-level=high`), no commit `cae252fcc718c6cecc3af6e581f6474d08c5243e`. Isto não valida dependências de desenvolvimento nem o HEAD posterior.
- [ ] Executar auditoria completa de dependências de desenvolvimento e produção e reavaliar alertas históricos (`cross-spawn`, Zod e transitivas). Não aplicar `npm audit fix --force` sem migração compatível.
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

## Segurança do deploy — remoção de `prisma db push` automático (02/12/2026)

- [x] Confirmado que `.github/workflows/deploy.yml` executava `prisma generate` e `prisma db push --skip-generate` com `DATABASE_URL` de produção, usando o schema predefinido `prisma/schema.prisma` (provider SQLite).
- [x] Confirmado que `vercel.json` já define o build correcto: gera `prisma/schema.postgres.prisma`, gera o Prisma Client PostgreSQL e só depois compila Next.js.
- [x] Removidos do workflow os passos redundantes de geração SQLite e de escrita automática na base de dados. O deploy passa a usar o build definido em `vercel.json`; alterações de schema ficam sujeitas a migração explícita e revisão.
- [ ] Aguardar e inspeccionar a CI e o workflow de deploy disparados pelo commit `a535052a4c1e661c6e417e1e68a686a1f47370ee`. A alteração foi submetida; ainda não está validada por execução.
- [ ] Confirmar que o build de produção usa o schema PostgreSQL gerado e que não existe qualquer passo automático de alteração do schema no pipeline.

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
- Gates ainda falhados: ESLint run `46453308185` — 133 erros e 1336 avisos; Security Audit run `47001194494`: success no HEAD exacto; auditoria de dependências de produção aprovada.nerabilidades de produção (5 moderadas, 4 altas). Zod <4.6.6 exige actualização breaking para 4.6.7; não executar `npm audit fix --force` sem migração e testes.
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
- [x] A01-003: impedir substituição/desactivação de MFA sem prova do factor actual; proteger configuração inicial com fluxo de desafio — concluído (16/12): disable exige código fresco consumido atomicamente (`82b3831b`) e `action=setup` de `/api/auth/2fa` com factor já activo exige prova TOTP actual consumida via `verifyMFAOTPOnce` (sem código/errado/já consumido → 400, segredo intacto; com código fresco → substitui e fica `enabled:false` até verificar o novo factor) — `1842f496`. Rate-limit `2fa-setup` dedicado. Enrolamento inicial (sem factor activo) mantém-se sem código; administradores continuam barrados na rota legada (403) e usam o fluxo de desafio MFA. Testes de rota: 13 (incl. 5 de setup). Suite 796 passed / 4 skipped.
- [x] A01-004/A01-005: consumo atómico TOTP e backup codes — concluído (`82b3831b`, 16/12): os helpers `verifyMFAOTPOnce`/`verifyBackupCode` já faziam CAS em `lastUsedToken`/`backupCodes`; o buraco estava nas rotas legadas `/api/auth/2fa` (verify/disable usavam `verifyMFAOTP` simples + update incondicional). Agora as três rotas (2fa verify, 2fa disable, mfa/verify) consomem via `verifyMFAOTPOnce` e ligam a transição de `enabled` ao claim (`updateMany` com `lastUsedToken` = código; 409 se o estado mudou). Disable ganhou rate-limit `2fa-disable` e o cliente passou a pedir o código (antes o botão enviava sem código e falhava sempre). Testes de rota novos (8): replay sequencial, concorrência (1 sucesso), replay no disable, código já consumido no login não desactiva. Suite 791 passed / 4 skipped.
- [ ] A01-006/A01-007/A01-008/A01-011: rotação concorrente, revogação de sessões, reset de palavra-passe e invalidação efectiva de JWT. (16/12: rotação concorrente corrigida `a4997ed8`; reset já consumia token com claim atómico e revogava refresh tokens na mesma transacção, logout revoga refresh. **Resta apenas** a invalidação do JWT de acesso já emitido (logout/reset): janela residual ≤15m (`JWT_EXPIRATION` default `15m`); fechar exige `tokenVersion` no User + verificação por pedido — fatia própria.)
- [ ] A01-010/A01-012/A01-013/A01-014: cifragem do segredo, remoção de JWT do JSON, finalidade dos tokens de recuperação e estratégia de refresh OAuth. (16/12: JWT fora do JSON `a4997ed8`; **finalidade dos tokens concluída** — coluna `purpose` em `password_resets` (`email_verification`/`password_reset`), enforced na leitura e no claim CAS dos dois endpoints, invalidações por finalidade; aplicada à Neon (ver PROGRESS) — `a09e0d61`. Resta: cifragem do segredo TOTP e refresh OAuth.)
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
- [x] MB WAY: os hooks identificados criam primeiro a participação pendente e associam a referência externa antes do callback. Continua pendente a expiração/compensação de reservas MB WAY quando a cobrança falha ou expira.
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

- [x] Suite de integração PostgreSQL 16 para o circuito de participações, stock, carteira, cashbox, isolamento por aldeia e pagamentos pendentes.
- [x] Cenários concorrentes para números repetidos/distintos, débitos de carteira e resposta perdida após commit.
- [x] Execução PostgreSQL 16 confirmada com sucesso no workflow CI `46868973833` (job `postgres-mfa`).
- [x] O cenário de resposta perdida foi convertido de caracterização da falha para teste de replay idempotente, incluindo concorrência e reutilização da chave com payload diferente.

## POS-04 — recuperação do POS e idempotência financeira (02/12/2026)

- [x] Recuperar o POS no dashboard do vendedor, com separador e acção rápida próprios.
- [x] Limitar o POS a dinheiro enquanto o checkout MB WAY/cartão não estiver integrado no próprio fluxo; evitar declarar reservas pendentes como vendas pagas.
- [x] Preservar payload completo e chave de idempotência na fila offline; manter vendas falhadas pendentes e permitir sincronização manual quando a ligação regressa.
- [x] Exigir `Idempotency-Key` em `POST /api/participacoes`; actualizar os hooks de compra e os testes E2E que chamam a rota.
- [x] Criar `PosOperation` com unicidade por âmbito/utilizador e chave, hash canónico do pedido e resposta transaccional; payload diferente com a mesma chave devolve HTTP 409.
- [x] A resposta idempotente guarda apenas IDs das participações e dados de operação; a resposta completa é reconstruída da BD para evitar duplicar PII.
- [x] Criar migration `20261202111000_add_pos_operation_idempotency`; aplicada e registada em `_prisma_migrations` na Neon. Tabela, índices e checksum verificados.
- [x] TypeScript, ESLint e suite PostgreSQL 16 passaram numa execução CI anterior à última alteração dos helpers de teste.
- [x] Validar Vitest geral e E2E no HEAD `cf2e49d9`: CI run `46934654979` SUCCESS; TypeScript, Vitest, ESLint, PostgreSQL 16, build e Playwright aprovados (67 E2E passaram, 3 skipped).
- [x] Auditoria de dependências de produção: `npm audit --omit=dev --audit-level=high` terminou com 0 vulnerabilidades no run Security Audit `46934654891` (HEAD `cf2e49d9`). A versão Zod `4.6.7` já está presente no `package.json` e lockfile. [ ] Executar auditoria completa incluindo dependências de desenvolvimento e resolver advisories remanescentes; o resultado de produção não permite concluir que a árvore dev está limpa.
- [ ] Rever retenção/limpeza dos registos `pos_operations` e implementar suporte de coordenadas Poio no POS (actualmente Poio continua no ecrã próprio).
- [ ] Deploy Vercel só depois de CI completa; os workflows de deploy mais recentes foram ignorados enquanto a CI não estava verde.


## Manutenção GitHub Actions — Node.js 24 (02/12/2026)

- [x] Actualizadas todas as referências `actions/checkout@v4` para `@v7`, `actions/setup-node@v4` para `@v7` e `actions/upload-artifact@v4` para `@v6` nos quatro workflows (`ci`, `deploy`, `security-audit` e `dependency-remediation`).
- [x] Mantida a versão Node.js 20 instalada para os comandos da aplicação; a alteração é ao runtime das GitHub Actions e não altera, por si só, a versão Node usada para executar o projecto.
- [x] CI `46934654979` e Security Audit `46934654891` concluídos com SUCCESS após a migração; os logs não apresentam avisos de runtime Node.js 20 nas actions. [ ] Consultar annotations de todos os jobs e validar deploy real; os runs de deploy mais recentes ficaram skipped/failure, pelo que a publicação não está validada.


## POS — cashback em vendas anónimas (02/12/2026)

- [x] Corrigida a atribuição indevida de cashback ao operador quando o POS registava uma venda em dinheiro sem dados do cliente. O cabeçalho autenticado `X-POS-Operator-Id` identifica explicitamente o contexto POS; nesse contexto a venda é externa, ainda que anónima.
- [x] Adicionado teste PostgreSQL 16 em `src/__tests__/integration/postgres/pos-characterization.test.ts`: confirma que o operador não recebe cashback, enquanto a caixa recebe exactamente o valor da venda e a receita é contabilizada.
- [ ] Aguardar CI completa e execução PostgreSQL 16 no novo HEAD.


## Remediação de dependências e POS — 02/12/2026

- [x] Workflow de remediação executou com sucesso no run [46940470467](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/46940470467): instalação, Prisma Client, ESLint, Typecheck, Vitest e build de produção concluídos com sucesso segundo a conclusão global do run.
- [x] O workflow publicou a actualização verificada de dependências no commit `d353aecd065ee4a030eb433e4e6642324ab53c68` (Zod 4.6.7 e lockfile correspondente).
- [x] A auditoria de dependências de produção no run de Security Audit `46940470569` terminou com sucesso para o commit anterior `c5c4aab8f570cc83250b14118ae7983d4313d7db`.
- [x] O job PostgreSQL 16 no run CI `46940470491` passou nos testes MFA, atomicidade de carregamentos, caracterização financeira POS e webhook lease fencing; a execução global foi cancelada durante Vitest devido a commits subsequentes.
- [x] No run CI `46940863796` (commit `49d6a5c6e49e0e2210fbffeb738306b01552b1d9`), ESLint, Vitest e PostgreSQL 16 concluíram com sucesso; Typecheck/E2E ainda estavam em execução na última consulta. Este SHA antecede a actualização automática de dependências.
- [ ] Executar CI e Security Audit completos sobre o HEAD posterior à actualização automática de dependências (`d353aecd065ee4a030eb433e4e6642324ab53c68`). Não considerar o estado do run anterior como validação do HEAD actual.
- [ ] Corrigir o parser de `npm-audit-full.json` no workflow de remediação para tratar explicitamente a ausência de artefacto JSON, embora a execução actual tenha reportado sucesso.
- [ ] Continuar a auditoria do fluxo POS offline e dos webhooks de pagamento; manter o POS e a sincronização offline activos.


## MB WAY — reconciliação do ledger em callbacks repetidos (02/12/2026)

- [x] Reforçada a validação de uma participação MB WAY já concluída: o movimento `pagamento_jogo` tem de pertencer ao mesmo utilizador, usar a referência externa `MBWAY:<transactionId>`, método MB WAY, estado concluído e montante absoluto igual ao valor da participação, ao cêntimo.
- [x] Aplicada a mesma validação nos três caminhos que anteriormente aceitavam apenas a existência do movimento: replay concluído, corrida CAS de confirmação e callback tardio de falha.
- [x] Teste de regressão acrescentado para rejeitar um ledger com montante divergente: `src/__tests__/unit/mbway-webhook-reservation.test.ts`.
- Commits: código `fa8c0e61dece5099e37b202f237d5164618ded4b`; teste `7da1b4532e8b361e6f47659fea9fce6be7f2e3d2`.
- [ ] Aguardar CI completa no HEAD com estas alterações; não considerar os runs anteriores como validação deste patch.


## MB WAY — unicidade da referência externa na base de dados (02/12/2026)

- [x] Auditoria read-only à Neon main: nenhuma referência MB WAY duplicada; no momento da verificação, as participações existentes eram apenas dinheiro/saldo.
- [x] Criado índice único parcial `participacoes_mbway_referencia_unique` sobre `Participacao.referenciaPagamento`, limitado a `metodoPagamento = 'mbway'` e referências não nulas. O índice não interfere com Stripe, que pode usar a mesma sessão em várias participações.
- [x] Migração preparada e testada numa branch temporária Neon; a tentativa de inserir duas participações MB WAY com a mesma referência foi rejeitada pela constraint. A branch temporária foi eliminada após a aplicação.
- [x] Migração aplicada na Neon main e registada em `_prisma_migrations`: `20261202185000_unique_mbway_participation_reference`. Verificação posterior confirmou o índice e zero grupos duplicados.
- [x] Migração versionada em `prisma/migrations/20261202185000_unique_mbway_participation_reference/migration.sql` (commit `4d35630c61706756d8cfedf3c8ba5f4d911697f3`).
- [x] Teste de integração PostgreSQL 16 acrescentado para confirmar que a segunda referência igual falha com P2002 (commits `e8b6ec05096b7ecaea7e01db41dbc03a25b68491` e `81d308a0a0ec18880a3c97f1d5a102e2b31a945d`; o segundo teste confirma que uma sessão Stripe pode continuar associada a várias participações); workflow CI actualizado para aplicar a migração no DB efémero e executar o teste (commits `4309c3a1b8da39ee67bb9b9960b25eae3a4cb7b1` e `1ef0779e23a6452bba619a8e03077ac0d08079a0`; a aplicação usa Prisma `db execute`, evitando dependência de `psql` e parâmetros URI exclusivos do Prisma).
- [x] Callback MB WAY passou também a falhar fechado quando a participação não tem proprietário associado, evitando consultas de ledger com userId nulo (commit `4417e7b0fad9cb38915b924f41c8b6465806576f`).
- [ ] Aguardar execução CI no HEAD que contém a migração, o teste e a validação de ledger MB WAY; a última CI verde disponível antecede estas alterações.


## Reconciliação financeira Neon — excepção de receita a investigar (02/12/2026)

- [x] Auditoria read-only dos 8 jogos, 2 eventos, 18 participações, 8 movimentos de transacção e caixa de vendedor.
- [x] Os 11 movimentos `RECEBIDO_DO_JOGADOR` da caixa somam 44,50 € e cada referência corresponde a uma participação existente, com o mesmo montante e método dinheiro.
- [x] Não foram encontradas referências externas duplicadas em `pagamento_jogo`; não existem participações MB WAY na Neon main no momento da consulta.
- [ ] P1 de reconciliação: `Campanha de Verão EuroMilhões V. de Prado` apresenta `jogos.totalAngariado = 20,00 €`, mas as três participações concluídas somam 15,00 € (duas vendas dinheiro de 5,00 € e uma venda saldo de 5,00 €). A caixa confirma apenas 10,00 € e o ledger de carteira contém apenas 5,00 €. Existe uma diferença positiva de 5,00 € sem movimento associado visível.
- A soma dos totais agregados dos jogos coincide com o total do evento (65,00 €), pelo que a diferença propaga-se ao agregado do evento. Não alterei valores: falta determinar se os 5,00 € correspondem a uma operação histórica eliminada, ajuste manual ou duplicação de receita. Corrigir sem trilho de auditoria poderia apagar receita legítima.
- Existem também registos mais antigos de seed/demonstração (Junho) em que participações não estão reflectidas nos contadores agregados; não os usei para inferir valores a corrigir automaticamente.


## MB WAY — claim concorrente de carregamentos (02/12/2026)

- [x] O callback de sucesso deixou de poder reclamar carregamentos em estado terminal; apenas `pendente` e `pendente_confirmacao` são elegíveis para o claim.
- [x] O CAS deixou de aceitar `processando` como estado de origem. Duas execuções concorrentes podiam ambas actualizar `processando → processando` e avançar para o incremento do saldo; agora apenas uma pode transitar de um estado pendente para `processando`.
- [x] Operações interrompidas dentro da transacção fazem rollback do claim juntamente com a confirmação e o incremento de saldo.
- Commit final: `a23ae869f1d4f9593659b8c3cdcb214d1d775ab3` (inclui a correcção intermédia de estado terminal; a consulta redundante entretanto removida não permanece no código).
- [ ] Acrescentar teste de integração PostgreSQL que simule callbacks simultâneos para o mesmo carregamento e confirme exactamente um incremento de saldo.
- [ ] Executar Vitest, TypeScript e CI integral no HEAD; ainda sem evidência de execução.


## MB WAY — correcção do typecheck após claim atómico (02/12/2026)

- [x] A CI do commit `0dfeb57fb19fe48399fa4eb29e0b241d9ae2c9d3` revelou dois erros TypeScript no webhook MB WAY: `Transacao.userId` anulável e narrowing perdido de `Participacao.userId` dentro de callbacks/transacções.
- [x] Acrescentada validação explícita de `carregamento.userId` e captura de `participacao.userId` após validação de ownership.
- Commits: `429c85128f9fc34988c476a094d133610f83096b` e `0db99bed4d93b5bb2929c94caecd1dd1dd39d611`.
- [ ] Confirmar typecheck, Vitest e CI integral no novo HEAD.


- [x] Segunda execução CI (run `46956672736`) confirmou que a primeira correcção ainda deixava um narrowing anulável em `processCarregamento`; capturado `carregamentoUserId` após validação e usado no update do utilizador. Commit: `c32473bf8f4383a4a6c8b4c380a9b5a8fee9a450`.
- [ ] Revalidar TypeScript, Vitest e CI no novo HEAD.


## MB WAY — narrowing explícito do utilizador no carregamento (02/12/2026)

- [x] A CI do commit documental anterior confirmou TypeScript ainda vermelho em `src/app/api/mbway/webhook/route.ts`, apesar de `lint`, PostgreSQL 16 e Security Audit passarem.
- [x] Tornado explícito o tipo não anulável de `carregamentoUserId` após a validação de presença do utilizador; a validação em runtime mantém-se antes do cast.
- Commit: `c27d06b49fa6c928f4390d1f3c0bc6eb845d8950`.
- [ ] Confirmar nova execução de TypeScript, Vitest, build e Playwright no novo HEAD. Não considerar a correcção validada até existir resultado CI.
- [ ] Acrescentar teste concorrente PostgreSQL do callback de carregamento MB WAY que confirme exactamente um incremento de saldo e um único movimento contabilístico.


## MB WAY — correcção do estado nullable no claim (02/12/2026)

- [x] A execução CI `46959018875` confirmou que a falha TypeScript persistia em `route.ts(345,56)`: `c.estado` é nullable e não pode ser passado directamente a `Array.includes(string)`.
- [x] Substituída a verificação por comparações estritas: `c.estado !== "pendente" && c.estado !== "pendente_confirmacao"`, preservando o bloqueio de estados nulos, falhados, cancelados e `processando`.
- Commit de código: `658f44a3e7865cff6ef242c05923d33515f81893`.
- [ ] Aguardar e validar a CI do novo HEAD; TypeScript, Vitest e build permanecem por confirmar.


## Teste concorrente de carregamento MB WAY

- [x] Adicionado teste PostgreSQL em `src/__tests__/integration/postgres/pos-characterization.test.ts`: dois callbacks assinados, com IDs de evento distintos e a mesma cobrança, são enviados em paralelo.
- [x] O teste verifica ambas as respostas HTTP 200, saldo final igual ao saldo inicial mais um único carregamento e transacção interna concluída com a referência do fornecedor substituída pelo transactionId.
- Commit de teste: `2589304f83a012c1a2d43d316bf9fca04a0626e4` (inclui o teste introduzido em `0706a427`).
- [ ] Aguardar execução PostgreSQL/CI; o teste ainda não está validado por execução real.


## POS offline — preservação fail-safe da fila (02/12/2026)

- [x] A CI `46964746402`, no commit `a96004d2`, terminou com sucesso em todos os jobs: lint, TypeScript, Vitest/build/Playwright e PostgreSQL 16. Security Audit `46964746370`: SUCCESS.
- [x] Corrigida perda silenciosa potencial: o carregamento da fila já não reescreve o armazenamento descartando entradas inválidas/desconhecidas.
- [x] A sincronização preserva entradas sem identidade reconhecida e identifica registos legados pela combinação operador + `id` quando ainda não têm `idempotencyKey`.
- [x] A gravação/sincronização falha fechada se a raiz da fila deixar de ser um array, em vez de a substituir por uma fila vazia.
- [x] Testes unitários acrescentados para entradas malformadas e chaves legadas.
- Commits: código `fad0180c08b2d0a75312a72c94218f7424ac130d`; testes `b22954f89b66805520dc6c20b03291440508223c`.
- [ ] Validar os novos testes e o typecheck na CI do novo HEAD.

## Validação integral — POS offline e callbacks MB WAY (02/12/2026)

- [x] HEAD `8947de9f403aa212b2e561347a903adb582a9a4e`: CI `46966878450` — `ci`, `lint` e `postgres-mfa` concluídos com `SUCCESS`.
- [x] Security Audit `46966878394`: `SUCCESS`.
- [x] Deploy Vercel `46968276252`: `SUCCESS` (ao contrário dos runs anteriores marcados como `skipped`).
- [x] A suite PostgreSQL 16 executou o teste de callbacks MB WAY concorrentes; a CI integral também validou os testes de preservação da fila offline, TypeScript, Vitest, build e Playwright.
- [ ] Próxima auditoria: recuperar e reconciliar entradas POS legadas sem operador atribuído; não as sincronizar automaticamente nem as eliminar.
- [ ] Investigar a diferença histórica de 5,00 € em `Campanha de Verão EuroMilhões V. de Prado`; não ajustar agregados/saldos sem evidência documental.

## POS offline — visibilidade de registos sem identidade fiável (02/12/2026)

- [x] A contagem de reconciliação passa a incluir entradas legacy sem operador, registos incompletos e valores malformados, em vez de contar apenas objectos que já passaram a validação da venda.
- [x] A interface POS apresenta o aviso para todos os registos preservados que não podem ser atribuídos com segurança; a fila original continua intacta e não há sincronização automática destes registos.
- [x] Teste unitário cobre registo atribuído válido, legacy sem operador, quantidade inválida, `null` e entrada textual.
- Commits: implementação `8b98d7b956901f92697e6c9596b0174ce41621fb`; teste `167ddb10e76e25785d2b766ede27ce6e2ff07094`; texto UI `85d1485d548e8edb3f4a2bafce4d0508abfcf619`.
- [ ] Validar CI, PostgreSQL, Security Audit e deploy no HEAD posterior.

## POS — idempotência no retry do mesmo formulário (02/12/2026)

- [x] A chave de idempotência passa a ser mantida por conteúdo do draft: um retry com o mesmo payload reutiliza a chave; uma alteração ao payload gera uma chave nova.
- [x] Quando uma resposta de venda em dinheiro é ambígua e a venda fica guardada na fila offline, o formulário é limpo. Evita que o operador volte a submeter o mesmo acto comercial como uma venda nova com outra chave.
- [x] Se a gravação offline falhar, o draft e a chave permanecem no formulário para que a tentativa seguinte não crie uma nova operação inadvertidamente.
- Commits: `ab288e766e6e748d07715eecd1958481adb0dc02`; `dc2b5f28646ddf63752639e8175bf84380b2f053`.
- [ ] Validar typecheck, testes, PostgreSQL, Security Audit e deploy no HEAD.

## POS offline — fila com raiz inválida (02/12/2026)

- [x] Raiz de armazenamento que não seja array e conteúdo JSON ilegível passam a activar o alerta de reconciliação no POS.
- [x] O conteúdo original continua preservado; não é substituído por uma fila vazia nem sincronizado automaticamente.
- [x] Teste unitário cobre raízes objecto e texto inválido.
- Commits: `df64e9eabdd2975d4f70ef1ca9eb430caf0883f4`; `644e71b74d4c60a8847fa5cfc392550bb0c39dea`.
- [ ] Aguardar CI e Security Audit do HEAD final.



## RGPD — concorrência na criação e processamento (02/12/2026)

- [x] Os endpoints `POST /api/rgpd/direito-esquecimento` e `POST /api/me` passaram a verificar e criar o pedido dentro da mesma transacção serializável.
- [x] Conflitos de unicidade/serialização são tratados como HTTP 409, em vez de erro interno.
- [x] O processamento do pedido repete as verificações de saldo, caixa, participações, prémios, carregamentos, depósitos e movimentos pendentes dentro da transacção serializável, imediatamente antes do claim e da anonimização.
- [x] Conflitos de serialização no processamento são devolvidos como HTTP 409 para nova consulta do estado.
- [x] Adicionado teste de integração de concorrência para dois POST simultâneos do mesmo utilizador, esperando exactamente um pedido pendente.
- [ ] Validar no CI a compatibilidade da opção Serializable com SQLite de testes e PostgreSQL 16.
- [ ] Avaliar constraint única parcial PostgreSQL em `direito_esquecimento(userId) WHERE estado='pendente'`; não aplicada porque o repositório mantém schema SQLite e a migração PostgreSQL derivada não está versionada como schema autónomo. A constraint de BD continua a ser a defesa adicional recomendada.
- [ ] Adicionar teste PostgreSQL real de concorrência entre processamento RGPD e operação financeira, incluindo rollback e confirmação de que a operação concorrente não fica parcialmente aplicada.


## RGPD e carteira — operações pendentes e contas anonimizadas (02/12/2026)

- [x] O bloqueio de eliminação RGPD inclui depósitos pendentes em que o utilizador é vendedor **ou criador**; antes só era considerado o vendedor. A verificação existe antes e dentro da transacção serializável.
- [x] Teste unitário verifica que a anonimização é recusada quando o utilizador é o criador de um depósito pendente.
- [x] `POST /api/wallet/adjust` passou a exigir `deletedAt: null` na actualização condicional, tanto para entregas de vendedores como para ajustes administrativos. Uma conta anonimizada não pode voltar a receber movimentos de carteira.
- [x] Teste unitário cobre a rejeição de crédito numa conta já anonimizada.
- [ ] Validar CI TypeScript/Vitest e PostgreSQL 16 no HEAD actual; Vercel continua bloqueado por build-rate-limit.
- [ ] Idempotência obrigatória por chave para `POST /api/wallet/adjust` — avaliar todos os consumidores antes de tornar o cabeçalho obrigatório.
- [ ] Resolver a exclusividade de pedidos RGPD ao nível da base de dados, compatível com SQLite e PostgreSQL, sem quebrar a migração de dados existentes.


## Carteira — idempotência dos movimentos administrativos e entregas (02/12/2026)

- [x] `POST /api/wallet/adjust` aceita `Idempotency-Key`, com scope por utilizador e hash do payload normalizado.
- [x] A resposta idempotente é gravada na mesma transacção do débito/crédito e do registo `Transacao`; replay devolve a resposta persistida sem repetir o movimento.
- [x] Reutilização da mesma chave com payload diferente devolve HTTP 409.
- [x] A autenticação e a autorização são verificadas antes de consultar/reproduzir uma operação idempotente.
- [x] A interface de entrega de dinheiro mantém a chave para retries do mesmo draft, inclusive se o modal for fechado após uma resposta de rede ambígua; altera a chave quando o conteúdo muda e limpa-a após sucesso.
- [x] Testes unitários cobrem persistência atómica da chave, replay sem novo movimento e contas anonimizadas.
- [ ] Validar typecheck, lint e Vitest no CI; o deploy Vercel permanece limitado por build-rate-limit.
- [ ] Avaliar idempotência obrigatória para outros consumidores/API clients de `/api/wallet/adjust`; actualmente é opcional para compatibilidade retroactiva.


### Idempotência de carteira — cobertura adicional

- [x] Rejeitar chave reutilizada com payload diferente (HTTP 409), sem executar transacção nem criar movimento.
- [x] Corrigir replay para verificar autorização antes de consultar a operação guardada.
- [x] A resposta guardada para entregas corresponde à resposta original do endpoint.
- [ ] Executar CI e confirmar TypeScript/Vitest; não marcar esta frente como validada até conclusão.


## RGPD — unicidade de pedidos pendentes na base de dados (02/12/2026)

- [x] Criada migration PostgreSQL-only com índice único parcial `direito_esquecimento_one_pending_per_user` sobre `userId WHERE estado='pendente'`. Os pedidos processados/rejeitados permanecem históricos e não bloqueiam pedidos futuros.
- [x] Criado teste de integração PostgreSQL que verifica o índice, duas inserções concorrentes (uma única vencedora/P2002) e a possibilidade de novo pedido depois de o anterior ser processado.
- [x] Workflow PostgreSQL 16 actualizado para aplicar a migration na base de dados efémera e executar o teste.
- [ ] Executar e aprovar o teste no GitHub Actions; a execução anterior da CI terminou em `startup_failure` e os commits via integração ainda não apresentaram nova execução consultável.
- [ ] Inspeccionar e aplicar a migration na Neon main apenas após backup/snapshot confirmado, revalidação de duplicados e confirmação do alvo; a migration ainda não foi aplicada na Neon.


## Carteira — colisão concorrente de chave idempotente (02/12/2026)

- [x] Adicionado teste unitário para a corrida em que duas chamadas passam a leitura inicial e uma delas perde a inserção pela constraint única `scope_key` (P2002); a rota deve recuperar a resposta persistida e não repetir a operação.
- [ ] Executar o teste no CI. A última execução Security Audit (`46982046652`) terminou com sucesso, mas não houve execução CI consultável para os commits mais recentes.


### Validação isolada da migration RGPD (02/12/2026)

- [x] Migration aplicada numa branch de teste Neon clonada da main: `br-ancient-rice-abb96trm` (`rgpd-unique-index-validation-20261202`).
- [x] Teste SQL confirmou que a segunda linha `pendente` para o mesmo `userId` é rejeitada por `unique_violation`.
- [x] Teste SQL confirmou que, após mudar o pedido anterior para `processado`, um novo pedido `pendente` é aceite.
- [x] Confirmada a existência do índice parcial na branch de teste e a sua ausência na Neon main; a branch principal permaneceu inalterada.
- [ ] Executar o teste Vitest no PostgreSQL 16 do GitHub Actions e, depois, planear a aplicação controlada na Neon main com snapshot prévio.


## Reconciliação histórica — Campanha de Verão EuroMilhões V. de Prado (02/12/2026)

- [x] Reconfirmado na Neon main: o jogo tem `totalAngariado=20,00 €`, mas as três participações concluídas somam `15,00 €` (duas em dinheiro: 10,00 €; uma por saldo: 5,00 €).
- [x] As duas participações em dinheiro têm duas entradas de caixa de 5,00 € cada (10,00 € no total), ligadas por `referencia=participacao.id`.
- [x] A participação paga por saldo tem um movimento de carteira de -5,00 € para o mesmo utilizador; não tem movimento de caixa, como esperado.
- [x] Não foram encontradas alterações de participações nem entradas de audit log de actualização do jogo; o único audit log localizado para o jogo é a criação.
- [ ] Origem dos 5,00 € adicionais em `totalAngariado` continua por provar. Não alterar o agregado nem criar movimentos compensatórios sem evidência.
- [ ] Continuar investigação de logs externos, histórico de deploy/versões e eventual mutação do agregado fora do audit log.


### Corrida real de inserções RGPD — PostgreSQL Neon 15 (02/12/2026)

- [x] Na branch Neon isolada `br-ancient-rice-abb96trm`, foram lançados dois INSERTs concorrentes para o mesmo utilizador e estado pendente.
- [x] PostgreSQL aceitou exactamente um INSERT; o segundo foi rejeitado com SQLSTATE `23505` pela constraint `direito_esquecimento_one_pending_per_user`.
- [x] Contagem posterior confirmou exactamente um pedido pendente; os registos de teste foram removidos da branch isolada.
- [ ] Repetir a validação automatizada no PostgreSQL 16 do GitHub Actions.


## P0 — POS: impedir cashback indevido por omissão do cabeçalho (02/12/2026)

- [x] A auditoria encontrou que `isVendaInterna` dependia apenas da ausência de `dadosCliente` e de `X-POS-Operator-Id`; um vendedor podia omitir o cabeçalho e receber cashback numa venda em dinheiro.
- [x] A classificação interna exclui vendedores e qualquer venda em dinheiro executada por uma sessão com `EXECUTE_VENDA`; um `aldeia_admin` continua elegível para cashback numa compra pessoal paga com saldo.
- [x] Débitos de saldo fora de uma compra interna passaram a aplicar-se a qualquer utilizador autenticado, incluindo vendedor sem dados de cliente, evitando uma compra sem débito.
- [x] Testes PostgreSQL 16 cobrem venda anónima de vendedor sem header, ausência de cashback em vendas de caixa e débito de saldo do vendedor sem cashback. O teste de cashback pessoal usa agora role `user`, não `vendedor`.
- [ ] Validar CI no commit desta correcção.

- [x] Regressão detectada no CI: a primeira versão excluía também compras pessoais de `aldeia_admin`; a condição foi refinada e foi acrescentado teste que distingue compra pessoal com saldo de venda em dinheiro na caixa.


## P1 — POS offline: validar conteúdo antes de sincronizar (02/12/2026)

- [x] A fila offline só considera sincronizáveis vendas em dinheiro; registos MB WAY/cartão, quantidade não positiva, timestamp não finito, operador ausente ou estrutura inválida ficam sinalizados para reconciliação e não são enviados.
- [x] A gravação offline valida o draft antes de persistir e mantém o conteúdo original da fila quando encontra raiz desconhecida/corrompida.
- [x] A sincronização volta a validar cada entrada antes de chamar a API e actualiza o contador de reconciliação após a drenagem.
- [x] O POS deixou de tratar respostas `undefined`/vazias como sucesso; exige `success === true`. O dashboard exige também uma participação no payload HTTP 2xx.
- [x] Corrigida a dependência React de `operatorId` no callback de venda para não reter um cabeçalho de operador antigo.
- [ ] Investigar e resolver a atomicidade multi-separador da escrita localStorage; avaliar Web Locks/IndexedDB e testes de corrida. A idempotência server-side protege contra duplicação, mas não prova ausência de perda local de writes concorrentes.
- [ ] Validar CI no commit desta alteração.


## Auditoria Aldeias Games — reconciliação E2E e CI (04/12/2026)

- [x] Corrigida a compra E2E de raspadinha POS para usar dados do comprador distintos dos dados do operador.
- [x] Corrigida a fixture de entrega de prémio para representar uma raspadinha já revelada, sem remover a validação de produção.
- [x] Corrigida a limpeza E2E: removem-se os registos `AlteracaoParticipacao` dos utilizadores descartáveis antes da eliminação dos utilizadores.
- [x] Alinhada a verificação pública com a política de privacidade: o hash pode ser válido enquanto o resultado permanece reservado até à revelação pelo jogador.
- [x] CI run `47347939786`: Vitest, TypeScript, build, ESLint, PostgreSQL 16, migration validation e Playwright aprovados; Playwright 130 passed / 3 skipped.
- [x] Cycle 0 run `47347940015`: gate integral aprovado.
- [x] Migration & Seed Ledger Validation `47347939903` e Security Audit `47347939780` concluídos com sucesso no gate configurado.
- [ ] Resolver os 5 advisories HIGH identificados pelo npm audit sem forçar Prisma 7 nem introduzir breaking changes não validadas.
- [x] Deployment Vercel validado no run `47351417172` sobre o commit documental `7d22703844a88233999e2aaf156c3ea5093a868d`; alias de produção `https://aldeiasgames.vercel.app` atribuído. O bloqueio de quota observado no run anterior foi ultrapassado.
- [ ] Continuar a reconciliação integral de `docs/audit/RISCOS.md`; a Fase 0 não está encerrada.


## Auditoria monetária — validação rigorosa de cêntimos nas fronteiras (06/12/2026)

- [x] Reduzida a tolerância de `hasExactCents` para erro de representação IEEE-754 proporcional à magnitude, preservando `0.1 + 0.2` e rejeitando fracções reais de cêntimo como `1.00000000001`.
- [x] Confirmado que o gerador `scripts/refactor-money/1a.ts` produz byte-a-byte os mesmos `src/lib/money.ts` e `src/lib/__tests__/money.test.ts` actualmente publicados.
- [x] Aplicada validação exacta a carregamento manual, confirmações de carregamento, levantamento do cofre, pedido de entrega de saldo, Stripe Checkout/PaymentIntent, conversão de prémios, criação de grelhas Euromilhões, preços/custos de jogos, objectivos de evento, prémios e configuração de comissão.
- [x] Acrescentados testes para rejeição de fracções de cêntimo antes de qualquer crédito/reserva e para preservação de `premioValor = 0` explícito em grelhas Euromilhões.
- [x] CI run `47664638287`: TypeScript, Vitest, build, lint, PostgreSQL 16 e Playwright SUCCESS; Playwright 130 passed / 3 skipped.
- [x] Migration & Seed Ledger Validation run `47664638279`: SUCCESS.
- [x] Security Audit run `47664638329`: SUCCESS no threshold configurado; o relatório continua a identificar 6 vulnerabilidades (1 low, 5 high). Não foi executado `npm audit fix --force`.
- [x] Audit Cycle 0 run `47664638335`: SUCCESS.
- [ ] Completar a matriz de produtores/consumidores dos 22 campos da fase 1bc e a reconciliação dos caminhos indirectos.
- [ ] Implementar e testar conversor decimal estrito de backfill, relatório de inválidos, limites BIGINT, preservação de NULL e rollback.
- [ ] Criar/aplicar migration `00000003` apenas depois dos gates anteriores. Nenhuma coluna ou dado financeiro foi alterado nesta sequência.


## Follow-up — preços de planos e recorrências (06/12/2026)

- [x] `POST /api/planos` exige preço mensal não negativo e exacto ao cêntimo; teste unitário cobre rejeição de 29,991 € e aceitação de 29,99 €.
- [x] `POST /api/jogos` valida o prémio monetário da configuração Euromilhões antes de criar jogo/grelha.
- [x] `POST /api/euromilhoes/recorrentes` valida preço e prémio exactos ao cêntimo.
- [x] Cron Euromilhões falha fechado perante configuração legada com fracção de cêntimo, sem criar grelha; teste PostgreSQL 16 acrescentado.
- [x] Cron de jogos recorrentes não replica jogos cujo preço legado não seja válido ao cêntimo.
- [x] CI run `47666037352`: SUCCESS; 595 testes Vitest passed / 4 skipped, TypeScript, build, ESLint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- [x] Migration & Seed Ledger `47666037345`, Security Audit `47666037318` e Audit Cycle 0 `47666037384`: SUCCESS.
- [ ] A matriz dos 22 campos continua a exigir reconciliação de todos os consumidores, incluindo campos históricos sem produtor runtime identificado (`Venda.valor` e `Venda.comissao`).
- [ ] Conversor estrito e migration 1bc permanecem por implementar; não foi alterado schema nem backfill.


## Conversor estrito de backfill — fundação independente (06/12/2026)

- [x] Criado `scripts/refactor-money/strict-decimal.ts`: conversão EUR → cêntimos com `BigInt`, sem arredondamento.
- [x] Preservação de `NULL` apenas quando `nullable: true`; códigos de erro estruturados para tipo inválido, não finito, vazio, escala, decimal ambíguo e overflow.
- [x] Rejeição explícita de notação exponencial, espaços, separador decimal local e mais de duas casas decimais.
- [x] Testes para limites signed BIGINT, valores negativos, NULL, escala inválida, resíduos binários e overflow.
- [x] CI run `47667920652`: SUCCESS; 620 Vitest passed / 4 skipped, TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- [x] Migration & Seed Ledger `47667920681`, Security Audit `47667920759` e Audit Cycle 0 `47667920705`: SUCCESS.
- [ ] Integrar o parser no executor/backfill 1bc com relatório por campo/linha, modo dry-run, política de abortar perante inválidos e reconciliação de contagens.
- [ ] Criar/aplicar migration `00000003` apenas depois da matriz completa, relatório sem inválidos não resolvidos e plano de rollback.
- [ ] Nenhuma coluna ou linha financeira foi alterada; o parser é uma fundação isolada, ainda não executa SQL nem lê a base de dados.


## Webhooks e confirmações legadas — barreira exact-cent (06/12/2026)

- [x] `POST /api/admin/pedidos-carregamento/[id]/confirmar` rejeita pedidos legados com fracção de cêntimo antes de claim/crédito.
- [x] `processarTransicaoEntregaSaldo` valida o montante exacto antes da confirmação financeira; rejeição/cancelamento continua disponível para pedidos legados inválidos.
- [x] Stripe webhook valida com `hasExactCents` reservas, participações e ledger histórico antes de confirmar ou reconhecer replay.
- [x] MB WAY webhook rejeita montantes persistidos com fracção de cêntimo, valida a reserva antes do crédito e credita a partir dos cêntimos validados.
- [x] Testes adicionados para transferência de entrega, confirmação administrativa e callbacks Stripe/MB WAY com valores legados inválidos.
- [x] CI `47669328298`: SUCCESS; 622 Vitest passed / 4 skipped, TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- [x] Audit Cycle 0 `47669328331`, Migration & Seed Ledger `47669328326`, Security Audit `47669328345`: SUCCESS.
- [ ] Continuar a auditoria de todas as rotas que lêem dados históricos Float; os handlers protegidos nesta etapa não substituem o backfill.


## Carteira Poio e comissões — últimos consumidores Float (06/12/2026)

- [x] `POST /api/apostas` rejeita preço efectivo do jogo com fracção de cêntimo e saldo persistido inválido antes de debitar/criar aposta.
- [x] `PATCH /api/admin/vendedores` rejeita ledger de origem com fracção de cêntimo antes de calcular comissão; agregado `comissaoTotalGeral` passa a somar cêntimos exactos.
- [x] Testes de integração cobrem preço e saldo legados em `/api/apostas`; teste unitário cobre comissão baseada em `Transacao.valor` inválida.
- [x] CI `47671035375`: SUCCESS; 623 Vitest passed / 4 skipped, TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- [x] Audit Cycle 0 `47671035303`, Migration & Seed Ledger `47671035277`, Security Audit `47671035377`: SUCCESS.
- [ ] Continuar a matriz de leitura/escrita de `User.saldo`, `Transacao.valor`, `Participacao.valorPago` e restantes 22 campos antes de iniciar migration.


## Fase financeira 1bc — segunda passagem de consumidores (06/12/2026)

- [x] Confirmar consumidores de `Participacao.valorPago` em wallet, ranking, exports e dashboard vendedor.
- [x] Confirmar consumidores de `Plano.precoMensal` no checkout Stripe e seeds.
- [x] Confirmar consumidores Poio de `Jogo.preco`, `custoQuadrado`, `valorPremioVaca`, `custoPremioDinheiro` e `valorCompraVaca`.
- [x] Confirmar exportação de `Venda.valor`/`Venda.comissao`; produtor runtime não localizado na pesquisa actual.
- [x] Identificar SQL raw de reconciliação de caixa em `src/app/api/cofre/reconciliacao/route.ts` e agregações JS/Prisma de participações.
- [ ] Auditar todos os consumidores e produtores por AST/padrões Prisma, SQL raw, JSON, exports e contratos HTTP para as 22 colunas.
- [ ] Resolver a decisão de tipo: Prisma `Int` em PostgreSQL é signed 32-bit (máximo €21.474.836,47); confirmar máximos e limites ou escolher `BigInt` antes da migration.
- [ ] Implementar scanner 1bc read-only, paginado, sobre as 22 colunas, com parser estrito e relatório por campo/registo.
- [ ] Testar scanner com PostgreSQL 16, NULL, negativos, fracções, escala inválida, overflow e garantia de zero writes.
- [ ] Adaptar SQL raw, agregações, exports, JSON e fronteiras Stripe para cêntimos internos/EUR externo.
- [ ] Só depois desenhar migration aditiva e plano de rollback/restauro; preservar Float original até reconciliação integral.
- Estado: inventário alargado; nenhuma migration/backfill executada; comercialização bloqueada.


## Fase 1bc — scanner read-only (06/12/2026)

- [x] Implementado `scripts/refactor-money/scanner-core.ts`: classificação sem arredondamento, NULL explícito, amostras limitadas de IDs e detecção do limite signed INTEGER de 32 bits.
- [x] Implementado `scripts/refactor-money/1bc.ts`: percorre os 22 campos aprovados por paginação keyset, em snapshot PostgreSQL `REPEATABLE READ READ ONLY`; exige `--dry-run` e recusa ambientes Vercel/hosts remotos.
- [x] Adicionados testes unitários para valores válidos, NULL opcional/obrigatório, fracções de cêntimo, limite INTEGER e amostras limitadas.
- [x] Executor 1bc run `47693642529`: SUCCESS — TypeScript, testes focados, testes SQLite, geração Prisma PostgreSQL, migrations PostgreSQL 16, scanner e Grupo PostgreSQL 5 concluídos.
- [ ] Executar o scanner sobre uma cópia/restauro controlado dos dados reais, após autorização e confirmação do alvo; nunca usar Neon/produção directamente nesta fase. O CI usou base efémera vazia: 22 campos, 0 linhas.
- [ ] Resolver todos os inválidos e confirmar se o tipo de destino Int é suficiente antes de desenhar a migration. O relatório CI não permite concluir sobre limites históricos porque não havia registos.
- [ ] Adaptar consumidores, preparar migration aditiva, backfill, reconciliação e rollback. Nenhuma escrita financeira foi introduzida nesta entrega.
- [x] Correcção de isolamento transaccional em `b97c5af`: `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`, evitando incompatibilidade do tipo de isolamento no Prisma Client SQLite.
- [x] CI geral run `47704305572`: SUCCESS — TypeScript, Vitest, build, Playwright, lint, migration/seed ledger e PostgreSQL MFA.
- [ ] A migration continua bloqueada até análise sobre cópia histórica com dados e conclusão da matriz de consumidores.

## Terceira passagem de consumidores 1bc — 06/12/2026

- [x] Extrair a lista nominal dos 22 campos para `scripts/refactor-money/money-fields.ts`, evitando divergência entre scanner e inventário.
- [x] Acrescentar teste que exige exactamente 22 pares modelo/campo únicos e fixa a lista aprovada.
- [x] Identificar consumidores adicionais: wallet prémios, estatísticas públicas, financeiro, dashboard stats, verificar-publico, perfil, export PDF/HTML e agregação de comissões.
- [ ] Validar CI do teste de inventário no HEAD actual; Vercel está rate-limited e não é gate de código nesta fase.
- [ ] Rever os consumidores adicionais para garantir exact-cent fail-closed antes de conversão e manter contratos HTTP/export em EUR.
- [ ] Concluir pesquisa de produtores/consumidores para os restantes campos e SQL raw antes da migration.

## Quarta passagem — consumidores dos restantes campos monetários

- [x] Mapear rotas de preço dos jogos, recorrências e cópia de templates (`Jogo.preco`, `Jogo.custoQuadrado`).
- [x] Mapear prémios Poio e prémios Euromilhões, incluindo criação, recorrência e sorteio.
- [x] Mapear planos e fronteira Stripe (`Plano.precoMensal`).
- [x] Mapear totais de `EntregaSaldo`, `PedidoCarregamento` e reconciliação de `PedidoDepositoCofre`.
- [ ] Corrigir `SUM(ABS(valor))` e agregações Float em reconciliação de caixa/cofre, após decidir representação e contrato.
- [ ] Fazer leitura integral dos produtores/consumidores listados em 16.5/16.6 e criar testes de regressão por campo.
- [ ] Inventariar propriedades monetárias dentro de `Jogo.configuracao`, JSON de prémios e outras colunas JSON; separar claramente de colunas Prisma.
- [ ] Validar os workflows do HEAD actual antes de considerar concluída esta passagem.


---

## Pós-FASE FINANCEIRA (07/12/2026)

### Concluído pelo agente
- [x] Migration 00000003 float → cents
- [x] Batch 1–7 código produção
- [x] Fase 2 ledger writes
- [x] Fase 4 testes *Cents
- [x] Invariant tests participacao cents
- [x] Relatório PHASE-FINANCEIRA-COMPLETA.md

### Operacional — Sandro
- [ ] AG004-RUNBOOK Neon prod
- [ ] MIGRATIONS-RUNBOOK Neon limpa + deploy + seeds
- [ ] SEED-LEDGER Neon prod
- [ ] GitHub Secrets: STRIPE_SECRET_KEY (test), MBWAY_*
- [ ] RGPD-001 validação prod
- [ ] Assinar matriz conformidade RGPD
- [ ] Smoke E2E prod pré-comercial (10€→2€→cancel→10€)
- [ ] Issues #31 / #32 quando secrets disponíveis


## SPEC 1 — Fase 2 Admin B1–B4 (09/12/2026) — VALIDADA

- [x] Mapear as relações Prisma declaradas que referenciam `users.id`; mapa completo registado em `docs/audit/SPEC-1-TEARDOWN-DEPENDENCIES.md`.
- [x] Corrigir teardown da fixture para remover logs de acesso, audit logs, refresh tokens e rate limits MFA associados, sempre por IDs/chaves da fixture.
- [x] Validar B4.2: associação duplicada devolve HTTP 409.
- [x] Validar teardown sem erro FK: run CI `48299723158`, output `logs_acesso=1; audit_logs=7; refresh_tokens=1; userIds=2`.
- [x] Playwright: 222 passed, 3 skipped, 0 failed.
- [x] CI, Audit Cycle 0, Migration & Seed Ledger Validation e Security Audit: SUCCESS no SHA `03b32b09b87322ae85f134524b817e0de986a815`.
- [x] Criar `docs/audit/FLOW-ADMIN-1.md`.
- Estado: SPEC 1 fechada para o âmbito B1–B4 e teardown desta fixture. Skips mantidos como skips; não inferir cobertura de provedores reais ou prontidão comercial.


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


## SPEC 2 — Inventário B5–B7 (09/12/2026)

- [x] Inventário estático B5 — listagem, confirmação, cêntimos, ledger, notificação, concorrência, isolamento e endpoints alternativos.
- [x] Inventário estático B6 — commit/reveal Poio/Rifa, grelha/resultado oficial Euromilhões, testes e recorrências.
- [x] Inventário estático B7 — entrega física, conversão monetária, claims Raspadinha, prémio automático Euromilhões e reconciliação.
- [x] Identificados testes existentes e lacunas de cross-tenant/concorrência.
- [x] Identificado risco crítico de pré-compromisso nos caminhos recorrentes (RISK-DRAW-001).
- [x] Criada SPEC 2 consolidada em `docs/audit/SPEC-2-INVENTARIO-B5-B7.md`.
- [ ] Resolver a invariável de pré-compromisso nos caminhos recorrentes e na transacção de venda antes de executar B6.
- [ ] Executar matriz E2E/API B5–B7 e gates no mesmo SHA após desbloqueio.
- [ ] Corrigir gaps B5: fail-closed tenant na listagem, auditoria persistente e contrato de valor em cêntimos na UI.
- [ ] Cobrir cross-tenant e concorrência em B6/B7 conforme a matriz consolidada.

Estado: **inventário concluído; execução SPEC 2 bloqueada pelo risco crítico de integridade do sorteio**.


### SPEC 2 — bloqueio P0 B5 (09/12/2026)
- [ ] Corrigir isolamento tenant em `GET/PATCH /api/pedidos-carregamento` e `PUT /api/carregamento/[id]` (ramos admin autorizar/rejeitar).
- [ ] Fazer o GET administrativo falhar fechado quando `aldeia_admin` não tem `aldeiaId`.
- [ ] Incluir tenant no claim transaccional do POST administrativo de confirmação.
- [ ] Adicionar testes Admin A/B para leitura, autorização, rejeição e confirmação; provar saldo/ledger/estado inalterados em cross-tenant.
- Estado: B5 bloqueada por P0 de isolamento e integridade financeira.

## P0 #9 — correcção tenant-scoped (09/12/2026)

- [x] Aplicar guard tenant antes da autorização funcional nos cinco handlers de carregamento.
- [x] Repetir `aldeiaId` nos claims/updates condicionais dos handlers mutáveis.
- [x] Adicionar teste PostgreSQL de isolamento Admin A/B, snapshots de efeitos laterais e controlo positivo Super Admin.
- [ ] Executar o teste PostgreSQL e confirmar todos os cenários negativos/positivos.
- [ ] Corrigir quaisquer falhas reveladas pela execução, sem enfraquecer os asserts.
- [ ] Obter CI verde no SHA exacto final e actualizar RISCOS/SPEC 2 com IDs e evidência.

Estado: **implementação aplicada; validação pendente; P0 #9 permanece ABERTO. P0 #10 não iniciado.**

## P0 #9 — validação PostgreSQL (09/12/2026)

- [x] Teste PostgreSQL 16 executado: `carregamento-tenant-isolation.test.ts`, 4/4 PASS.
- [x] Admin A→B e Admin B→A: PATCH, PUT e POST de confirmação devolvem 403; snapshots sem alterações em saldo, estado, updatedAt do pedido, ledger, notificações e AuditLog.
- [x] GETs tenant-scoped, âmbito ausente fail-closed e controlo positivo Super Admin.
- [x] CI #48344974424, Security Audit #48344974374, Migration & Seed Ledger #48344974343 e Audit Cycle 0 #48344974363 verdes no SHA `057065c01f83ed18de8c965c0db1eec3f0f8a43b`.
- [ ] Acrescentar testes de integração com resolução RBAC real (sem mocks permissivos).
- [ ] Alargar snapshot de timestamps às entidades relacionadas, se aplicável.
- [ ] Só depois fechar formalmente P0 #9 e iniciar P0 #10.

Estado: **P0 #9 ABERTO — prova tenant-scoped passou; cobertura complementar de RBAC real/timestamps pendente. P0 #10 não iniciado.**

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

## Revalidação formal da auditoria — 09/12/2026

- [x] P0 #9 — isolamento multi-tenant nos cinco handlers B5: correcção dos ramos vendedor e claims tenant-scoped; PostgreSQL 16 **5/5 PASS**.
- [x] P0 #10 — pré-compromisso obrigatório em Rifa/Poio: produtores recorrentes, venda positiva/negativa e rejeição de compromisso tardio; PostgreSQL 16 **7/7 PASS**.
- [x] CI #2508 — SUCCESS no SHA `123e6e3801d238322fefb4d8b102c215c41ca62d`.
- [x] Audit Cycle 0 #996 — SUCCESS no mesmo SHA.
- [x] Migration & Seed Ledger #904 — SUCCESS no mesmo SHA.
- [x] Security Audit #2272 — SUCCESS no mesmo SHA.
- [ ] SPEC 2 — revalidar separadamente os restantes gates B5–B7; manter bloqueada até à conclusão dessa revisão.

**Estado formal actual:**
```
SPEC 1       FECHADA
RBAC-001     FORMALIZADA
FASE A       FECHADA
P0 #9        FECHADO
FASE B       FECHADA
P0 #10       FECHADO
SPEC 2       BLOQUEADA — revalidação B5–B7 pendente
```

## 15/12/2026 — P0 PRODUÇÃO: reconciliação Neon (causa provada, aguarda autorização)

- **Sintoma:** `GET /api/aldeias`, `/api/jogos?ativos=true`, `/api/eventos?publico=true` e `POST /api/auth/login` devolvem HTTP 500 em produção (deployment `dpl_9KwWgtA8bSc1nJsq4in2gtvgTsr9`, SHA `672c1ebb`).
- **Causa provada (logs runtime):** divergência de schema Neon vs código — P2022 `aldeias.nif`, `jogos.precoCents`, `users.saldoCents` em falta. `migrate status`: históricos disjuntos ("last common migration: null"); Neon tem 24 migrations antigas (20260528…20261203), nenhuma das locais aplicadas. `SELECT 1` e env vars `DATABASE_URL`/`JWT_SECRET` OK — NÃO é falta de variáveis.
- **Preparado:** migration guardada/idempotente `20261215060000_reconcile_neon_legacy_schema` (renames Float→Cents com `ROUND(x*100)`, sem DROPs; no-op from-zero) validada em PG local (dados preservados, idempotente) + plano completo em `docs/audit/NEON-RECONCILIACAO-PLANO.md`. Validação PG16 CI: run `49483834858` (post-refactor-proof) e migration-seed-validation do SHA `97f847e7`.
- **[BLOQUEADO — AGUARDA AUTORIZAÇÃO DO SANDRO]** Aplicar reconcile na Neon + reconciliar `_prisma_migrations` (backup/snapshot primeiro; psql statement-a-statement no endpoint directo). `migrate deploy` directo falha no baseline (CREATE TABLE sobre tabelas existentes).
- **Depois da autorização:** validar health/aldeias/jogos/eventos/login/sessão/refresh com conta de teste. NÃO declarar resolvido sem prova.
- **Acções do Sandro:** (1) rodar a password Neon (valor exposto no transcript de diagnóstico); (2) criar `CRON_SECRET` na Vercel Production (em falta — crons devolvem 401).

**Actualização 15/12 (missão de preparação, sem escrita na Neon):**
- Workflows com estado final comprovado: post-refactor-proof #49483834858 **SUCCESS**; no SHA `9c17839e` — CI #49485966546, Audit Cycle 0 #49485966430, Migration & Seed #49485966512 e Security #49485966737, todos **SUCCESS** (incl. drift-check e cenários PG16). No `fd21e96c`, CI #49483901388 e Audit #49483901314 foram cancelados por superação de push (jobs executados com sucesso); substituídos pelos runs do `9c17839e`.
- Prova PG16 cenário from-zero: SUCCESS via CI. Cenários Neon-like/dados/parcial: validados em PGlite (limitação declarada, sem Docker local) — contagens e valores preservados, negativos e NULLs anuláveis preservados, retomada pós-parcial sem duplicação.
- Plano reforçado (commit `9c17839e`): estado inicial+somas pré/pós, logro statement-a-statement, critérios de paragem, endpoint directo (env actual é pooler — PARAR se host tiver `-pooler`).
- Verificado por nomes: `DATABASE_URL` presente (sem evidência de rotação recente — tratar como pendente); `CRON_SECRET` continua em falta em Production.
- **Estado: PREPARAÇÃO CONCLUÍDA — aguarda autorização expressa do Sandro para executar a reconciliação. Nenhuma escrita na Neon efectuada.**


## 15/12/2026 — Reconciliação Neon: provas PG16 e reforço do arquivo

- [x] Prova PG16 do cenário legado: workflow #49488962343 SUCCESS — conversões, NULL nullable, idempotência e preflight fail-closed para NULL obrigatório.
- [x] Prova PG16 do arquivo em schema separado: workflow #49489269559 SUCCESS no SHA 18aa979e — 24 registos sintéticos arquivados em `migration_archive`, 11 migrations locais resolvidas e `migrate status` consistente.
- [x] Migration fail-closed: preflight dos 22 pares antes de DDL; sem backfill NULL→0; rejeita NULL obrigatório, NaN/Infinity e overflow Int32.
- [ ] Reforço de preservação integral: commit 99dbd09e adicionou comparação bidireccional `EXCEPT ALL` de todas as colunas da linha antes da remoção dos registos sintéticos; workflow #49492230615 ainda pendente no momento do registo.
- [ ] Actualizar este registo com o resultado final da prova reforçada e dos gates do SHA documental final.
- **Produção continua bloqueada:** nenhuma escrita na Neon; não executar reconcile, migrate resolve, DELETE/INSERT/ALTER em `_prisma_migrations` sem autorização expressa. Backup verificável, endpoint directo (não pooler), diff e reconciliação do histórico continuam pré-condições.
- **Acções operacionais ainda pendentes:** rotação da password Neon e actualização segura de `DATABASE_URL`; criação de `CRON_SECRET` em Vercel Production. Não alegar que foram executadas.

### Resultado da prova reforçada do arquivo — 15/12/2026
- [x] Workflow PG16 #49492230615 SUCCESS no SHA 99dbd09e: comparação bidireccional `EXCEPT ALL` de todas as colunas, arquivo integral, marcação das migrations locais e `migrate status` final.
- Limite inalterado: base sintética descartável; não prova nem modifica as linhas reais da Neon. Produção continua bloqueada até autorização expressa.

## 15/12/2026 — Login/Google, compromisso accionável e erros por campo

- [x] Rodar `JWT_SECRET` em Vercel Production para valor forte (o anterior continha substring fraca e fazia `generateToken()` lançar no login correcto).
- [x] Publicar `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`/`GOOGLE_REDIRECT_URI` (produção) e `CRON_SECRET` em Vercel Production.
- [x] Corrigir 7 sítios de `logger.error` que mascaravam a causa dos erros como `[object Object]`.
- [x] 409 `PRE_COMMIT_REQUIRED` com `jogoId`/`tipoJogo` + toast clicável "Diagnosticar e resolver" para super_admin/aldeia_admin.
- [x] Endpoint guardado de diagnóstico/remediação `GET|POST /api/jogos/[id]/compromisso` (MANAGE_ALDEIA + âmbito da aldeia; só publica compromisso em jogos sem participações) + página `/admindashboard/compromisso`.
- [x] Erros de validação por campo (`fieldErrors`) com lista dos dados errados e foco/scroll no primeiro campo inválido (rifa, euromilhões, raspadinha, poio).
- [x] Testes: unit do helper (5), real-db do compromisso (11), suite por omissão 742 passed / 4 skipped, typecheck limpo; fixtures de `sorteios-correcao.test.ts` reparadas (cêntimos + âmbito).
- [x] **Validar em produção com conta de teste do Sandro:** login com credenciais correctas → MFA/TOTP → sessão; fluxo Google completo (redirect URI `https://aldeiasgame.vercel.app/api/auth/google/callback` confirmado na Google Cloud Console pelo Sandro).
  - Verificado 15/12: `GET /api/auth/google` → 307 para accounts.google.com (redirect de produção + cookie state) nos builds `edb90c2d` e `92554d6a`; health 200; login com credenciais erradas → 401 sem 500. Falta apenas o login real com conta autorizada e a confirmação do redirect URI na Console.
  - Actualização 15/12 (pós-pull `4af24535`): build do HEAD esteve partido (`releaseApostaCommission` não importado em `sorteios/route.ts`) — corrigido em `4af24535`, mas o deployment desse SHA ainda não disparou na Vercel (~12m); produção segue no último Ready. `SEED_USER_PASSWORD` ausente em Production (só bloqueia re-seeds futuros, não o login actual). Para validar o login real: autorizar 1 conta de teste de produção (email + password correctos) OU pedir reset da password dessa conta para uma password forte conhecida.
  - **15/12 tarde — login real executado:** `POST /api/auth/login` (conta seed super-admin) → **200 `requiresMfa: true`** em produção: password/bcrypt/JWT provados (500 resolvido).
  - **15/12 à noite — CONCLUÍDO pelo Sandro:** MFA/TOTP (QR) concluído no browser e sessão activa no dashboard da conta super-admin (`admin@aldeias.pt`) — login real end-to-end provado (password → TOTP → sessão). Google OAuth também confirmado funcional pelo utilizador ("perfeito funcionou").
- [ ] **Deploy do HEAD actual na Vercel Production** (≥`82f28944`): bloqueado pela quota diária do plano gratuito (`api-deployments-free-per-day`, >100/dia) — tentar após o reset (<24h) via push/`vercel deploy --prod`, ou após upgrade de plano. Até lá, produção serve o último Ready (`fg6kxazl8`). `SEED_USER_PASSWORD` já publicada em Production (aplica-se no próximo deployment OK); erros de tipo PG do levantamento/estorno corrigidos e typecheck limpo nos dois clients.
- [x] **Reescrever `seguranca-pagamentos.test.ts` (real-db) para o schema em cêntimos** — feito (`bce9eb54`): 15/15 verdes; testes legados de fracção (Float) substituídos por preço inválido→400 antes do débito e saldoCents negativo→409.
- [x] **Crons em produção — causa do 401 encontrada e corrigida** (`271fba9a`): o proxy exigia JWT sem bypass de `CRON_SECRET` e 4/5 crons usavam `x-cron-secret` (a Vercel envia Bearer). Helper `src/lib/cron-auth.ts` + bypass exacto por path no proxy + guards unificados nas 6 rotas; testes unit/proxy verdes, suite 783 passed / 4 skipped, typecheck PG limpo.
- [ ] **Observação das primeiras execuções agendadas dos crons:** verificado 16/12 ~02:35–02:52 UTC (automação `aut_27aeaf398001saNu1c6QTiSNh0`) via `vercel logs requests` (a fonte runtime do plano Hobby só retém ~1h e devolveu 0 registos; o MCP Vercel devolveu 403 de scope da team). `vercel crons list` confirma os 5 crons registados com schedules correctos. Evidência: **cleanup-tokens agendado (02:00) executou às 02:40:29Z com HTTP 200** e `userAgent vercel-cron/1.0` (atraso típico do plano Hobby, best-effort). **rate-limits agendado (02:30) executou às 02:53:17Z HTTP 200** (confirmado 16/12 ~06:06 UTC — atraso ~23m). Ambos os crons diários têm execução agendada + disparo manual provados a 200. Prova do caminho completo nos dois crons diários: disparos manuais via `vercel crons run` (a Vercel injeta o `CRON_SECRET`; nunca sondado em directo) → cleanup-tokens 02:49:06Z **200**, rate-limits/cleanup 02:50:57Z **200**. Logs de sucesso adicionados às 6 rotas de cron (`3d6a6f25`, deploy `nbepx8dl6`) para observabilidade futura. RGPD (segundas 03:00/04:00) e euromilhões (sextas 22:00) têm a mesma prova de caminho por construção (mesmo helper/proxy), mas a primeira execução agendada observada fica pendente.
- [x] **Onboarding repetia a cada login (superadmin)** — corrigido (`cf69ef2f`): `updateUser()` só actualizava estado/localStorage, nunca a BD; respostas de login/sessão/refresh/MFA omitiam `onboardingCompleted` e o PATCH de perfil não o aceitava. Agora: campo no select de `getFullUserFromRequest`, em todas as respostas de auth, no `updateProfileSchema` + PATCH `/api/users/perfil`, e `updateUser()` persiste via API. Redirects do MFA verify corrigidos para `/superadmindashboard` / `/admindashboard`. Suite 783 passed / 4 skipped, typecheck PG limpo. **Deploy feito 15/12 23:55 UTC** (janela de quota antes da meia-noite): deployment `ewyfs28ix` Ready em produção; sondagens às 00:01 UTC de 16/12 — health 200, Google 307 (redirect de produção), login credenciais erradas 401. Na primeira entrada pós-deploy o formulário pode aparecer mais uma vez (a conta ainda tem `false` na BD); ao submeter/“Pular” fica gravado permanentemente.
- [x] **Quota de deployments:** resolvida sem upgrade — a quota diária renovou à meia-noite UTC e o deploy automático das 00:05 UTC de 16/12 entrou à primeira (`efpsxmytu` Ready, SHA `97f72d2d`). Sondagens pós-deploy: health 200, Google 307, login errado 401. (Histórico: `9pjxulydx` tinha entrado Ready a 15/12 no limite da quota; tentativas seguintes recusadas até à renovação.)


## 7. G2 — compatibilidade opcional @hookform/resolvers / effect
- O peer dependency `effect: ^4.0.0` declarado por `@hookform/resolvers@7.0.10` é opcional (`peerDependenciesMeta.effect.optional=true`).
- O adaptador Effect é um subpath isolado (`@hookform/resolvers/effect-ts`); o pacote principal e os resolvers Zod usados pela aplicação não precisam de importar Effect em runtime.
- A aplicação não deve importar `@hookform/resolvers/effect-ts` enquanto estiver em `effect@3.22.1`; não actualizar Effect para 4.x devido à dependência de `@prisma/config`.
- Tech debt aceite: manter o peer opcional sem instalar Effect 4, monitorizar imports desse subpath e rever quando o resolver Effect for efectivamente necessário.


## Tech Debt — @hookform/resolvers peer dep effect

- `@hookform/resolvers@7.0.10` declara peer dependency opcional `effect ^4.0.0`.
- Override instalado: `effect@3.22.1` (para resolver GHSA-7589-6fvf-x4pw sem upgrade major do Prisma).
- Auditoria confirmou: `effectResolverImports = 0` (o pacote não importa effect em runtime).
- Impacto: nenhum em runtime; `npm ls` assinala `invalid` por causa do peer dep.
- Decisão: manter override; não fazer upgrade para `effect 4.x` (quebraria `@prisma/config 6.19.3`).
- Revisitar quando `@prisma/config` suportar `effect 4.x`.


## Neon — divergência de histórico em password_resets.purpose (17/12/2026)

- [x] Na branch Neon default `main` (`br-patient-pond-abyxtlgb`), a coluna `password_resets.purpose` existia como `TEXT NOT NULL DEFAULT 'password_reset'`, mas a migration não tinha registo em `_prisma_migrations`.
- [x] Confirmada a divergência: DDL pré-existente (compatível com db push/operação manual), com 11 migrations no histórico e a migration local `20261216070000_add_password_reset_purpose` ausente.
- [x] Development: `prisma migrate resolve --applied 20261216070000_add_password_reset_purpose` executado com sucesso; depois `prisma migrate deploy` aplicado sem erros.
- [x] Preview e Production: já encontraram a linha reconciliada; `prisma migrate deploy` confirmou `No pending migrations to apply`.
- [x] A migration `20261217090000_add_client_seed_reveal_provenance` foi aplicada por `prisma migrate deploy` em Development → Preview → Production.
- [x] Os três ambientes Vercel usam o mesmo host Neon `ep-patient-haze-abnxdpma-pooler.eu-west-2.aws.neon.tech`; não são bases isoladas entre si.
- [x] Verificação final: 13 migrations locais = 13 aplicadas; zero migrations locais em falta e zero migrations remotas sem ficheiro local.
- [x] Schema verificado: `password_resets.purpose` TEXT NOT NULL DEFAULT 'password_reset'; `sorteios.clientSeed` TEXT NULL; `sorteios.algorithmVersion` TEXT NOT NULL DEFAULT 'sha256-v1'.


## Pendências abertas (fora do âmbito raspadinha)

- Item K — Vercel → Neon mapping
  - Bloqueio: VERCEL_TOKEN atual (5 meses) retorna 404 not_found para prj_2JgERDz5uHUMFdIBwORhEDn1ONAX
  - Ações manuais necessárias:
    * Criar novo VERCEL_TOKEN com scope ao team dono do projeto aldeiasgame
    * Substituir secret VERCEL_TOKEN no GitHub Actions
    * Adicionar secrets VERCEL_PROJECT_ID e VERCEL_ORG_ID
    * Confirmar Project ID atual na Vercel Dashboard (pode ser diferente do prj_... antigo)
  - Env vars Vercel (system): ativar checkbox "Enable access to System Environment Variables" no projeto
  - Após desbloqueio: mapear Vercel→Neon, confirmar migration 20261216070000_add_password_reset_purpose + 20261217090000_add_client_seed_reveal_provenance + 20261218000000_add_exceptional_refund_state_and_history na Neon prod, aplicar se faltar

- Aplicação da migration 20261218000000_add_exceptional_refund_state_and_history na Neon (produção)
  - Commitada no repo (215c6740). Não aplicada na Neon. Aguarda Item K desbloqueado + autorização de aplicação.

- Stripe refunds — bloqueados por decisão (evitar simular reembolsos externos via crédito interno)

- Melhoria 400→409 no endpoint reveal Poio (semântica de already-finalized) — deferida

- @hookform/resolvers peer dep effect — tech debt documentada (commit 46a1a404)


## 9. Auditoria End-to-End — Raspadinha (18-12-2026)

- [x] Inventário e análise dos 12 estágios documentados em `docs/RASPADINHA_AUDIT.md`.
- [x] Correção da imutabilidade dos limites económicos após a primeira venda: `f9d2512d37130137fbef38341731f5921107cd37`; teste de regressão `6a91791a848e305bd36f54108e3a7eb98be5782a`.
- [x] Corrigida declaração fora do scope de `limitesMudaram` que falhou TypeScript: commit `fca8ef41dcb0c53917985461fbafeb665d44b274`.
- [x] Teste PostgreSQL adicionado para dois reveals concorrentes, devolvendo o mesmo grid e verificando estado persistido: commit `4f16f2cd865dbf1b81f11307c84570ac5dba783c`. Aguarda resultado da execução CI desse HEAD.
- [x] GAP 2.1 — DEFERIDO (MÉDIO): criação de jogo é operação administrativa de baixa frequência e já valida permissão, valida input, cria jogo + prémios + compromisso numa transação e grava AuditLog. Idempotência persistente exige definir semântica/retenção da chave e armazenamento único por utilizador/endpoint (alteração de schema/migration); rate limit isolado sem resolver retry pode bloquear pedidos legítimos. Não há evidência de abuso. Reabrir com implementação de idempotency store + rate limit integrado.
- [x] GAP 2.6 — DEFERIDO (MÉDIO): proteção de auto-compra/auto-comissão e replay POS já corrigida; fechar recibo universal e identidade completa (NIF/PDF/email) implica requisitos fiscais/privacidade e integração de entrega. Não é seguro inventar campos fiscais nem emitir recibo legal sem validação do modelo contabilístico. Reabrir após especificação fiscal e de consentimento.
- [x] GAP 2.8–2.9 — DEFERIDO (MÉDIO): crédito de prémio é transacional/idempotente; falha antes do commit reverte o crédito, pelo que não existe um crédito pendente externo a reprocessar. Notificação/recibo de prémio é camada de comunicação/UX; adicionar retry sem outbox persistente pode duplicar notificações. Reabrir com outbox transacional, política de retry e modelo de recibo.
- [x] GAP 2.11 — CONCORRÊNCIA VALIDADA: os cinco cenários PostgreSQL passaram no run CI `50305529513`, job `postgres-mfa` (`155170358319`): último bilhete, claim concorrente, reveal simultâneo, estorno simultâneo e reveal+estorno. A cobertura foi executada em PostgreSQL 16; não permanece deferimento de concorrência da raspadinha.
- [x] GAP 2.12 — DEFERIDO (MÉDIO): MFA, CSRF/CORS e logging são controlos transversais; prova robusta exige matriz por endpoint/role e testes de origem/cookies/PII, não apenas uma asserção local. XSS de nome de prémio é mitigado pela renderização React normal (sem HTML raw no fluxo verificado), mas falta teste de payloads em UI. Não há evidência de exploit no fluxo raspadinha revisto. Reabrir como auditoria transversal com testes dedicados.
- [x] GAP 2.4 — CORRIGIDO: pool/prémios/stock e limites económicos `maxGanhadores`, `maxPremioTotal`, `maxPremioTotalCents` congelados após a primeira venda sob lock do jogo; commits `f9d2512d37130137fbef38341731f5921107cd37`, `6a91791a848e305bd36f54108e3a7eb98be5782a`.
- [ ] Fecho formal da auditoria: aguarda 4/4 workflows SUCCESS no HEAD de fecho e confirmação do teste PostgreSQL novo. Não aplicar migrations nem alterar Neon/produção nesta auditoria.

## Gaps deferidos — auditoria raspadinha

Data: 2026-12-18
SHA de referência: `93797c920af77e7ecf736fd198d7bb6b8f9bd598`

| Gap | Estágio | Decisão | Razão | Prioridade | Revisitar quando |
|---|---:|---|---|---|---|
| Idempotência criação | 2.1 | DEFERIDO | Contrato de idempotência para criação exige definição de retenção/replay; não improvisar | MÉDIA | Quando se definir política global |
| Recibos POS | 2.6 | DEFERIDO | Requisitos fiscais/legais por definir; auto-compra/auto-comissão já corrigidas | MÉDIA | Após definição legal |
| Notificações prémio | 2.8 | DEFERIDO | Não compromete atomicidade do crédito; canais a definir | BAIXA | Após política de notificações |
| Retry automático de prémios | 2.8 | DEFERIDO — MÉDIA | Crédito atómico via `$transaction`; `premioEntregue:false` + `updateMany` condicional previne duplo crédito; rollback completo em falha. Observabilidade de falhas de claim corrigida com `AuditLog.action=CLAIM_PREMIO_FALHADO` (código `7b0374e8`, teste real-DB 11/11 PASS no CI `50315533907`). Retry automático exige distinguir crédito revertido, cofre pendente, pagamento em dinheiro e falha de notificação; não é bug financeiro nem gap ALTA. | MÉDIA | Quando existir outbox/estado de entrega por modalidade |
| Recibo de prémio | 2.9 | DEFERIDO | Formato/fiscalidade por definir | BAIXA | Após definição legal |
| MFA endpoints admin | 2.12 | DEFERIDO | TOTP_ENCRYPTION_KEY configurada, mas auditoria transversal de autorização necessária; configuração não equivale a prova de enforcement em todos os endpoints | MÉDIA | Auditoria de autorização dedicada |
| CSRF/CORS | 2.12 | DEFERIDO | Política global de cookies/origens a rever | MÉDIA | Auditoria de segurança global |
| PII em logs | 2.12 | DEFERIDO | Política de redacção a definir | MÉDIA | Auditoria de logging |
| XSS | 2.12 | DEFERIDO COM RESSALVA | React escapa por omissão; confirmar pontos de HTML não escapado, incluindo usos de dangerouslySetInnerHTML | BAIXA | Revisão de componentes com dangerouslySetInnerHTML |

Nota: estes estados representam deferimento explícito de cobertura/validação, não uma certificação de que os controlos de segurança estão implementados ou são suficientes. O retry automático de prémios está DEFERIDO — MÉDIA; a severidade ALTA foi fechada como não-bug após confirmação da atomicidade do claim e implementação de AuditLog persistente para falhas.


## Decisão arquitetural — Euromilhões (Opção A)

Data: 2026-12-18  
Decisão: o Euromilhões atual é INTENCIONAL — jogo de grelhas com sorteio de 1 número (1-50) via API externa.

As seguintes lacunas da auditoria inicial são NÃO APLICÁVEIS e ficam fechadas como tal:
- Combinação 5+2 (não implementado por design).
- 12 tiers de prémios (não aplicável a 1 número).
- Jackpot rollover (não aplicável).
- Commit/reveal interno (usa API externa oficial — o resultado é verificável na fonte).
- Pool determinístico (não aplicável — resultado vem da API).

A auditoria segue em modelo adaptado ao jogo existente.

Correções aplicadas:
- ALTA: GET /api/euromilhoes/grelhas sem autenticação/isolamento multi-tenant → CORRIGIDO em `5f6cb636231b8d3e09eb671f07e6599f9e51558a`.
- GET exige sessão, limita admin_aldeia/vendedor à aldeia proprietária do jogo, reserva listagem transversal a super_admin, nega acesso de player e exclui `vencedorId` do payload.
- Testes de regressão adicionados em `src/__tests__/unit/euromilhoes-grelhas-get.test.ts`; validação CI pendente no SHA final.

Nota: Auditoria Euromilhões re-escopada ao modelo intencional de 1 número por grelha; a auditoria adaptada prossegue numa sessão própria.


## 9. Auditoria Euromilhões — Opção A (grelha 1 número via API externa)

Referência documental: `docs/EUROMILHOES_AUDIT.md`. Modelo intencional: um número 1–50 por participação; não implementar 5+2, 12 tiers, jackpot rollover, commit/reveal interno ou pool determinístico.

- [x] Corrigir conversão do prémio na criação de jogo recorrente: persistir `premioValorCents` e não o valor em euros; regressão A6 cobre 5€ = 500 cêntimos. Commits `05df77db` + `fdf1f6eb`.
- [x] Corrigir resposta HTTP para compra concorrente com grelha já preenchida/bloqueada: 409 em vez de 500; regressão PostgreSQL. Commits `59576bad` + `f3d0cfc`.
- [x] Testar provider externo: payload válido, fallback do fornecedor secundário, número inválido, data ausente e erro/timeout. Commit `e20d6670`.
- [x] Concorrência PostgreSQL 16: nova grelha concorrente, mesmo número, último número livre, dois fechos e dois sorteios. Commit `415a9d18`; evidência job `155478482647` no run CI `50393793376`.
- [ ] EURO-M1 (MÉDIA): adicionar AuditLog, idempotência e rate limit ao POST manual de grelhas; validar explicitamente que o jogo é do tipo Euromilhões e está aberto.
- [ ] EURO-M2 (MÉDIA): decidir se `preenchida` (inclui fecho administrativo) deve continuar visível no GET público; implementar paginação se necessário.
- [ ] EURO-M3 (MÉDIA): persistir fornecedor exacto/identificador da extracção; estudar retry persistente, alerta operacional e política de indisponibilidade. Manter sorteio fail-closed e sem número manual.
- [ ] EURO-M4 (MÉDIA): definir se o fecho administrativo parcial é permitido; se permitido, documentar o comportamento e registar AuditLog; se não, exigir preenchimento.
- [ ] EURO-M5 (MÉDIA): adicionar testes PostgreSQL de concorrência cruzada compra+fecho, compra+sorteio, fecho+sorteio e dois estornos específicos Euromilhões.
- [ ] EURO-M6 (MÉDIA): matriz de segurança específica para MFA admin, CSRF/CORS e XSS. Alinhar com os controlos transversais A01/A02.
- [ ] EURO-M7 (MÉDIA): testar timeout/HTTP 500 e resposta malformada no endpoint de sorteio completo, não apenas no adapter.

Limitações conhecidas:
- V-E.8 real mantém `SKIP — BLOCKED-EXTERNAL #63`; a API real não é interceptável por `page.route()` porque o fetch ocorre no servidor Next.js. O caminho de sorteio é coberto por testes de integração com mock do provider.
- WorldTimeAPI sem offset em cache usa o relógio do servidor; manter esta limitação documentada até existir política fail-closed ou fonte redundante.
- Não foram feitas alterações em produção/Neon.

## Auditoria End-to-End — Poio da Vaca (19-12-2026)

- [x] Modelo e 12 estágios analisados; modelo real: coordenadas letra+número, commit/reveal interno SHA-256, um resultado por sorteio, vencedor não garantido e entrega administrativa.
- [x] Concorrência PostgreSQL 16: coordenada repetida, último quadrado, dois reveals paralelos (equivalente B6.2), dois estornos excepcionais, compra+reveal e compra+estorno independente — 6/6 PASS no CI run `50479227084`, job `155757532866`.
- [x] Corrigida resposta de compra de jogo fechado de 400 para 409; commit `79593f68cc33ae3735c8d24d4330df3f411c2e0a`.
- [ ] DEFERIDO — idempotência/rate limit específico de criação de jogo: criação administrativa já tem autorização, validação, transação e AuditLog; contrato de replay/retention requer política comum e não há evidência de abuso.
- [ ] DEFERIDO — segurança transversal MFA, PII em logs, CSRF/CORS e XSS: requer matriz transversal de endpoints/roles e testes próprios; não declarar controlos certificados nesta auditoria de fluxo.
- [ ] DEFERIDO — recibos/identidade fiscal POS: requisitos fiscais e de privacidade não especificados; não gerar recibos legais sem definição.
- [ ] DEFERIDO — notificações e retry/outbox de entrega de prémio: o reveal não credita automaticamente o prémio; entrega é administrativa por desenho. Automatização exige outbox e política de retry.
- [ ] DEFERIDO — concorrência compra+reveal no mesmo jogo: compra exige `estado=aberto`, reveal exige `estado=fechado`; as guardas tornam as operações mutuamente exclusivas. O teste prova que compra concorrente após fecho é 409 e o reveal só considera participações pagas.
- [ ] Criar `docs/POIO_AUDIT.md` e validar os quatro workflows no SHA documental final. Não aplicar migrations nem alterar Neon/produção.

## 9. Jornada integral E2E — PostgreSQL 16 (2026-12-19)

- [x] Adicionar `src/__tests__/integration/postgres/full-journey.test.ts` e ligá-lo explicitamente ao job `postgres-mfa` do CI.
- [x] Validar bootstrap, associação aldeia/evento/jogos, venda POS, compra directa e reconciliação de saldo/ledger em PostgreSQL 16.
- [x] Fase 2: pedido de carregamento manual + aprovação administrativa no mesmo cenário; saldo, transação, notificação e AuditLog verificados no SHA 5a9c3c86c78303ecd70fb4323d3117ec4d2658cb.
- [x] Fase 7: esgotamento dos quatro jogos por compras reais — PASS 4/4; estabilização da ordem do assert Poio confirmada no run 50565810593.
- [x] Fase 8: reveals dos quatro jogos — PASS 4/4, runs identificados na documentação.
- [x] Fase 9: reconciliação global de prémios, créditos, transacções, AuditLog, notificações, saldo e ledger — PASS integral no run 50565810593, job 156026377879.
- [ ] Fase 10: executar estorno excepcional com participação premiada, actor autorizado, motivo, transições e efeitos compensatórios; complementar os testes de concorrência já existentes.
- Nota de evidência: execução do teste em PostgreSQL 16, run CI `50500098550`, job `155821396035`, output `6 passed | 4 skipped (10)`; a suite não demonstra ainda a jornada integral 10/10.


## Full Journey — estado actualizado a 19/12/2026

- [x] **Fase 8 — sorteios/reveals dos quatro jogos: 4/4 PASS em PostgreSQL 16.**
  - Raspadinha: commit `953666e20309e08539155899a1f22c1ba51f53e1`; run `50529574107`; job `155912877259`.
  - Poio da Vaca: commit `7ee7297674916d06f154b4c638296bd72da35c34`; run `50535981116`; job `155932977150`.
  - Rifa: commit `5069bcd85575c458a68cca56e94ab47c8219b8ec`; run `50539375265`; job `155943535944`.
  - Euromilhões: commit `1f3539eed95ac7e112d179595982072820300906`; run `50541353603`; job `155949775589`.
  - Output final do teste: `11 passed | 2 skipped (13)`; os dois SKIPs são exclusivamente fases 7 e 10.
  - Euromilhões: intercept server-side restrito ao endpoint de resultados; chamadas a handlers reais; sem `page.route()` e sem provider injectable.
  - Achados registados em `docs/FULL_JOURNEY_TEST_2026-12.md`: aliases de coordenadas Poio, discrepância `{letra, numero}` vs `{x, y}`, cashback no ledger e isolamento de compradores por fase.
- [x] **Fase 7 — esgotar os quatro jogos:** PASS 4/4; a flakiness de ordem Poio foi corrigida no teste e validada no run 50565810593.
- [x] **Fase 9 — reconciliação global/prémios:** PASS integral; run 50565810593, job 156026377879, output 15 passed | 1 skipped (16).
- [ ] **Fase 10 — estorno excepcional:** SKIP; manter intacta nesta iteração.
- Full Journey não está formalmente fechada: a Fase 7 está pendente/em execução, a Fase 9 permanece parcial e a Fase 10 continua SKIP. Não iniciar F7 (Patrocínios) antes do fecho formal.
- Issue #63 permanece OPEN; provider injectable é dívida técnica P2 fora do âmbito.


### Resultado da Fase 7 — 19/12/2026

- [x] Esgotamento real da Raspadinha, Poio da Vaca, Rifa e Euromilhões: 2 compras reais por jogo via `POST /api/participacoes`, stock inicial 2, stock final 0 e jogo fechado automaticamente.
- [x] Compra adicional por jogo rejeitada com HTTP 409; sem participação, débito ou transacção adicional.
- [x] Débitos de 200 cêntimos por compra, cashback de 10 cêntimos por compra e reconciliação individual por comprador: delta do ledger -380 cêntimos por jogo.
- [x] PostgreSQL 16: commit `22da41a496c0f76e072e0a11499982995d3d1528`; CI run `50548970774` (3125), job `postgres-mfa` `155973679021` SUCCESS. Output: `15 passed | 1 skipped (16)`; quatro cenários Fase 7 PASS, um SKIP restante pertence à Fase 10.
- [x] Fase 7 concluída: 4/4 PASS. Fase 8 mantém 4/4 PASS. Fase 9 continua PASS parcial e Fase 10 continua SKIP. Full Journey não está formalmente fechada; não iniciar F7 (Patrocínios).


## Full Journey — reconciliação Fase 9 (20/12/2026)

- [x] Acrescentada reconciliação dos quatro vencedores reais, movimentos `premio_dinheiro`, AuditLog, notificações aplicáveis e delta de saldo com cashback.
- [x] Acrescentada verificação dos compradores com saldo das fases 6–8 e correspondência de débitos às participações.
- [ ] **Fase 9 — PASS parcial / aguarda CI global verde.** O teste Fase 9 passou no PostgreSQL 16, mas o run da versão com reconciliação adicional (`50557067475`, job `155998848978`) terminou FAIL por uma asserção de ordem não determinística no teste Poio da Fase 7 (linha 381). Não alterar Fase 7 nesta iteração; repetir o job e só marcar concluído com suite verde.
- [ ] **Fase 10 — SKIP**, manter intacta até iteração própria.
- Fases 1–8: PASS, com Fase 7 e 8 sem alterações nesta iteração.
- Full Journey: não formalmente fechada; critério §16 aguarda decisão sobre Fase 10.
- Issue #63: OPEN; sem alterações.

## Full Journey — resultado validado em PostgreSQL 16 (20/12/2026)

- [x] Fase 7: PASS estável (4/4). Correcção exclusivamente de teste: ordenação das coordenadas Poio por letra/número antes da comparação. Commit b6483e64c39acb5f1a2127ea5e716e68fccb7b37.
- [x] Fase 8: PASS (4/4), inalterada.
- [x] Fase 9: PASS integral, reconciliação global validada.
- [ ] Fase 10: SKIP, intacta e pendente de decisão/iteração própria.
- Prova: CI 50565810593, job postgres-mfa 156026377879, SUCCESS; full-journey.test.ts: 15 passed | 1 skipped (16).
- Full Journey não está declarada fechada. A decisão §16 sobre a Fase 10 pertence ao utilizador.
- Issue #63 permanece OPEN. Sem alterações em produção/Neon.

---

## Full Journey — FECHADA (20/12/2026)

- [x] Fases 1–6: PASS.
- [x] Fase 7 — esgotamento dos quatro jogos: PASS 4/4.
- [x] Fase 8 — sorteios/reveals dos quatro jogos: PASS 4/4.
- [x] Fase 9 — reconciliação global: PASS.
- [x] Fase 10 — estornos excepcionais: PASS. Teste do endpoint real, validação de permissões (401/403), motivo/prova, limites de `Idempotency-Key`, bloqueio pré-resultado (409), movimento compensatório `REEMBOLSO`, AuditLog, transição, notificação e prevenção de duplicação.
- [x] Full Journey FECHADA: fases 1–10 PASS; quatro jogos funcionais cobertos nas fases 7/8.
- [x] Prova PostgreSQL 16: CI run `50569615059` (run number 3137), job `postgres-mfa` ID `156038291265`, SUCCESS. `full-journey.test.ts`: 16 testes individuais PASS, zero SKIP.
- [x] Teste Fase 10 adicionado em `5b48cb61ce978cafbccc5af1fa216188d10b47f5`; correcção de asserção em `bb5ccc565c325c8f5b3d17276c6ad082f017f7c8`.
- [x] Documentação de fecho em `docs/FULL_JOURNEY_TEST_2026-12.md`.
- [x] Response-replay de `Idempotency-Key` no estorno excepcional — **DÍVIDA #5 RESOLVIDA (21/12/2026)**. Implementação `5a86dcac` (cache persistido na mesma transacção do estorno; UNIQUE `(participacaoId, idempotencyKey)`; concorrência tratada; respostas 4xx não cacheadas); workflow de migração `9a0c44cb`; migração vazia redundante `108aa21c` inspeccionada e mantida; teste da mesma chave actualizado em `6d6a0dfd`. CI final no commit de teste: run `50815742716` SUCCESS, `postgres-mfa` job `156825145944` SUCCESS. Provas: Full Journey Fase 10 — 16/16 PASS, zero SKIP; `estorno-excepcional-idempotency.test.ts` — 4/4 PASS. Migração funcional `20261221090000_estorno_exceptional_idempotency_replay` contém as três colunas e índice UNIQUE; migração vazia `20261221121906` é redundante/inofensiva. Handler não foi alterado nesta correcção.
- [x] Issue #63 — provider injectable Euromilhões (P2), FECHADA em 21/12/2026; comentário de fecho ID `7903035675`; intercept HTTP da Full Journey mantido como cleanup opcional.
- [x] Euromilhões — `Participacao.premioEntregue=true` após crédito automático positivo, dentro da transacção do sorteio. Resolvida em 2026-12-21; commit `22b8a52edd33335be9d1f5129f7fde794f54e0f6`; CI principal run `50739680271` SUCCESS (job `ci` `156573706297`, 317 Playwright PASS / 12 SKIP; `postgres-mfa` `156573706350` SUCCESS, Full Journey 16/16 PASS incluindo Fase 9); Security Audit run `50739680145` SUCCESS; Audit Cycle 0 run `50739680194` SUCCESS (877 Vitest PASS, 317 Playwright PASS / 12 SKIP). Assert da Fase 9 actualizado isoladamente; sem reescrever cenários.
- [x] Dívida #3 — Poio: discrepância `x/y` vs `letra/numero` — **FECHADA em 21/12/2026**. Investigação `cfg.letras`: Cenário B (configurável; `POST /api/jogos` persiste `configuracao.letras` sem restringir a ASCII). Fix config-aware: helper `ae454f22dbe964f7aa662cc78ecd7d2753149abe`; handler passa `cfg.letras` `10a886baee3257a49b73466eefc6217192dc2751`; compatibilidade canónica com letras não ASCII/minúsculas `e71ff97d1b37ddde28292f867736f479205a499d`; testes endpoint `06f9a6a512e454ccb90797423e577b5b5a96fa0f`, limites `8909e681224e38b223c218f706d3ebe6be41fcca` / `b6d1ab088d44844a3434911b2aa48e1a9760109f`, legacy ASCII HTTP `f4ca880bfae2bd74ed1e70ad1429721c137857a9`, testes Greek `367941b78a99dc126be890a7161d5123a046c050`, isolamento de rate-limit por cenário `ffce1b241986cf4344186f862e58d722c8fd93a1`. Suite `poio-reveal-matching.test.ts`: **11/11 PASS** (5 helper + 6 POST `/api/sorteios` real em PostgreSQL 16: legacy ASCII A1, legacy X1, legacy grego α1, root-level grego α1, root-level canónico A1, array canónico A1; vencedor + VencedorSorteio + AuditLog verificados). Full Journey PostgreSQL **16/16 PASS**, sem workaround. CI run `50853561493` (job `ci` `156956586284` SUCCESS; `postgres-mfa` job `156956586951` SUCCESS; Vitest 873 PASS / 4 SKIP; Playwright 317 PASS / 12 SKIP). Audit Cycle 0 run `50853561340` (job `156956776903` SUCCESS; Vitest 877 PASS / 0 SKIP; Playwright 317 PASS / 12 SKIP). Security Audit `50853561321` SUCCESS; Migration & Seed Ledger `50853561380` SUCCESS; Validate all `50853561539` SUCCESS; Refactor financeiro `50853561369` SKIPPED legítimo. Sem alterações de schema/migrações ou produção.
- [x] Dívida #4 — Rifa: contrato temporal FECHADO by design (Opção A), clarificação documental em `docs/RIFA_AUDIT.md`, commit `f95a27d44acfb14f720adeadfb52a8cf1bf8bc32`; data/hora é instante mínimo para reveal, vendas mantêm-se abertas até fecho manual. Sem alterações de código.
- [ ] Rollback por falha injectada a meio da transacção do estorno — não exercitado; atomicidade validada estruturalmente e pelo resultado transaccional persistido.
- Regra de continuidade: **não iniciar a sub-fase 3 de F7** sem nova decisão explícita do utilizador. Não escrever na Neon de produção.


## F7 — sub-fase 3: validação Vercel Blob

- [x] Preparar suite isolada `f7-sponsorship-blob-real.test.ts`, sem mocks do SDK/adaptador.
- [x] Passar `BLOB_READ_WRITE_TOKEN` ao job `postgres-mfa` e ligar explicitamente a suite real ao workflow.
- [x] Documentar store de teste, isolamento, cleanup, limites de quota e procedimento para adicionar o secret.
- [x] **GAP Blob — VALIDADO:** CI run `50665898643`, job `postgres-mfa` `156340177146`, SHA `7224acf8746e806dda983012b98915683944a007`; suite real: 7/7 PASS, zero SKIP, zero FAIL.
- [x] **F7 FECHADA (20/12/2026):** commit `ed851a7f71d9536cad266389485b84ca37ed9c11`; CI run `50672544178`, job `postgres-mfa` `156359675741` SUCCESS; suite Blob real 7/7 PASS, 0 SKIP, 0 FAIL.

Dívidas técnicas previamente registadas mantêm-se inalteradas e fora do âmbito desta preparação.


## Dívidas técnicas deferidas — inventário actualizado (21/12/2026)

1. **Issue #63 (P2): RESOLVIDA/FECHADA.** Provider injectable implementado no SHA `c87c16d6258e399fa32fe99668359f8b27eede7d`; CI run `50677776955` SUCCESS; comentário de fecho GitHub ID `7903035675`. O intercept HTTP em `full-journey.test.ts` fica como cleanup opcional (#8).
2. **Euromilhões — premioEntregue: RESOLVIDA (21/12/2026).** Commit `22b8a52edd33335be9d1f5129f7fde794f54e0f6`; CI principal `50739680271` SUCCESS, `postgres-mfa` job `156573706350` SUCCESS (Full Journey 16/16 PASS, incluindo Fase 9), Security Audit `50739680145` SUCCESS e Audit Cycle 0 `50739680194` SUCCESS (877 Vitest PASS; 317 Playwright PASS / 12 SKIP). Handler actualiza `premioEntregue=true` condicionalmente na mesma `prisma.$transaction` do crédito positivo; assert de reconciliação da Fase 9 exige `true`.
3. **Poio da Vaca — matcher de coordenadas:** fix `061ae0f1`, Full Journey sem workaround `f83423d4`, testes de formatos `b54eb640`; fecho final depende do CI do HEAD final.
4. **Rifa — contrato temporal:** FECHADA by design (Opção A), clarificação `docs/RIFA_AUDIT.md`, commit `f95a27d4`; sem alteração de código.
5. **Estorno excepcional — response-replay:** RESOLVIDA (21/12/2026), implementação `5a86dcac`, teste `6d6a0dfd`, CI run `50815742716` SUCCESS; Full Journey 16/16 e suite dedicada 4/4 PASS.
6. **Atomicidade:** rollback por falha injectada a meio da transacção não exercitado.
7. **F7 POST — validação de logótipo: RESOLVIDA (21/12/2026).** Commit `93f7e7c7cf4bc0ac11fb566f037a0995be74cc9f`; CI run `50759169611` SUCCESS (tentativa 2; `postgres-mfa` job `156641948556` SUCCESS), Audit Cycle 0 `50759169695` SUCCESS, Security Audit `50759169530` SUCCESS, Migration & Seed `50759169583` SUCCESS e Validate all `50759169520` SUCCESS. A validação tipada traduz `too_large`→413 e `invalid_format`/`invalid_dimensions`→400; erros inesperados/SDK mantêm 500. Suite PostgreSQL Blob: 10/10 PASS, incluindo 3 testes HTTP reais (413, 400 formato, 400 dimensões).
8. **Cleanup opcional F8:** substituir intercept HTTP por provider no `full-journey.test.ts`; não alterar sem decisão/iteração própria.
9. **F7 PATCH — validação de logótipo: RESOLVIDA (21/12/2026).** Implementação no commit `e24386639d044e54c2b8ca8dbe565f6dc0f80074`; ajuste dos testes no commit `0ffff6b3d3f9c0e1777e3538ef7af482df8b1f2f`. CI run `50772289769` SUCCESS; job `postgres-mfa` `156677844093` SUCCESS. O PATCH reutiliza `SponsorLogoValidationError`: `too_large`→413 e `invalid_format`/`invalid_dimensions`→400; erros internos/SDK continuam 500 e conflitos de posição continuam 409. Suite PostgreSQL Blob: 13/13 PASS, incluindo três testes HTTP PATCH que confirmam persistência do logótipo original após rejeição.

Consent tracking/privacidade e revisão jurídica/fiscal F7 permanecem trabalho legal/user-side, fora deste inventário de dívida técnica.


10. **F7 PATCH — substituição isolada de logótipo: RESOLVIDA (21/12/2026).** Decisão do utilizador: PATCH multipart com `patrocinadorId` + ficheiro `logo` não vazio é uma actualização parcial válida, mesmo sem metadados. PATCH vazio continua HTTP 400. Implementação `ae81d0888c2fa38862ef01f0a9d662f4c1999a77`; testes `76e44e826703ec72c0a15ccbc774f067714a7257`; documentação `07047ecba0540bc38c7867d06f96b0abe68195c5` e commit final de evidência. CI no SHA funcional `07047ecb`: run `50787795971` SUCCESS, job `postgres-mfa` `156730228091` SUCCESS; suite Blob **15/15 PASS**, incluindo upload Blob real logo-only e PATCH vazio 400; Full Journey PostgreSQL 16 PASS; F7 sponsorship 30 PASS; CI Vitest 873 PASS / 4 SKIP; Playwright 317 PASS; Audit Cycle 0 run `50787796066` SUCCESS (877 Vitest PASS, 317 Playwright PASS); Security Audit `50787796076` SUCCESS (0 vulnerabilidades); Migration & Seed `50787796112` SUCCESS; Refactor financeiro `50787795947` SKIPPED legítimo.

- [x] Tarefa 8 (QA formalizado): template `qa-evidence/TEMPLATE.md` (15 campos obrigatórios), relatório consolidado `qa-evidence/RELATORIO-QA-BLOCK-03.md`, casos AG-QA-025..031 reexecutados (7 PASS, 0 FAIL, 0 BLOCKED, 0 SKIP-Legítimo); MANIFEST atualizado.
- [x] Tarefa 9 (Fecho Fase 1): relatório final `docs/audit/phase1-closure-report.md` (com nota AG-QA-031 sobre GET 200 intencional) + tabela consolidada; commit `docs(audit): relatório final de fecho da Fase 1 + estado da Fase 2`.

## Fase 2C — validação Vercel/Neon (30/12/2026)

- [x] Variáveis de produção do projeto `aldeiasgame` inspecionadas (nomes apenas): 13 presentes (DATABASE_URL, JWT_SECRET, NEXT_PUBLIC_APP_URL, TOTP_ENCRYPTION_KEY, CRON_SECRET, GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI, SEED_USER_PASSWORD, BLOB_READ_WRITE_TOKEN/STORE_ID/WEBHOOK_PUBLIC_KEY, NODE_ENV).
- [x] GAPs documentados em `docs/audit/vercel-neon-validation-2026-12-30.md`: NEXT_PUBLIC_BASE_URL, DATABASE_URL_UNPOOLED, BASE_URL, R2_*, AGE_*, BACKUP_*; opcionais ausentes: NEXTAUTH_SECRET, VAPID_*; condicionais ausentes: STRIPE_*/MBWAY_* (Fase 2E).
- [x] Neon validado read-only (banco `neondb`, endpoint pooler, 13 migrações, 56 tabelas).
- [x] Smoke test produção: `/`, `/jogos/rifa`, `/jogos/raspadinha-premium`, `/jogos/poio-da-vaca`, `/jogos/euromilhoes` → 200; `/login` → 404 (rota inexistente); `/api/jogos` e `/api/health` → 200. Login admin BLOCKED (credenciais desconhecidas).
- [x] Relatório `docs/audit/vercel-neon-validation-2026-12-30.md` criado; commit `docs(audit): validação Vercel/Neon + smoke test produção (2026-12-30)`.

## Rota /login (30/12/2026)

- [x] Criada `src/app/login/page.tsx` (reexporta a página inicial) — resolve o 404 em `/login` e as referências quebradas (forgot-password, reset-password, profile-sessions-active, api-client, auth-options, proxy).
- [x] Design: `/login` mostra a landing/splash com o LoginModal (via botão "Entrar"); sem alteração ao fluxo de login existente.
- [x] Relatório Fase 2C atualizado: `/login` no smoke test (404) agora anotado como corrigido em `adeda531` + secção "Correções aplicadas após smoke test".

## Playwright, Stripe e deploy /login (30/12/2026)

- [x] Playwright MCP: `@playwright/mcp@0.0.88` instalado globalmente (startup ~0,75s vs ~7s com npx); `opencode.json` (repo) alterado para command `["playwright-mcp"]` (não commitado, por decisão).
- [x] STRIPE: `STRIPE_SECRET_KEY` lida em `src/lib/stripe.ts` (obrigatória em produção) e `STRIPE_WEBHOOK_SECRET` em `src/app/api/stripe/webhook/route.ts`; ausentes em Vercel → GAP (Fase 2E precisa das vars em produção). Chave GitHub `STRIPE_SECRET_KEY` é sandbox (`sk_test_`).
- [x] Deploy: SHA `adeda531` tem deployment Vercel com status success; `/login` responde 200 em produção.
