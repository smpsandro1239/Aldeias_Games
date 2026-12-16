# FLOW-RESUMO — Consolidação final das Fases 0–4

**Data de consolidação:** 12/12/2026  
**HEAD de entrada:** `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf`  
**Branch:** `main`  
**Âmbito:** consolidação documental das auditorias F0–F4; não altera código, schema, migrations, seeds, testes ou workflows.

## 1. Sumário executivo

A auditoria foi organizada em cinco fases, desde o inventário técnico até à validação financeira e operacional. A Fase 0 inventariou 141 route handlers e estabeleceu a baseline documental; a contagem é inventário de ficheiros/handlers, não prova de que cada endpoint foi exercitado.

A Fase 1 percorreu os fluxos de jogador, com 34 passos no âmbito reportado e 5/6 fluxos concluídos na matriz inicial. O GAP Stripe inicialmente bloqueado por exposição de secrets foi posteriormente resolvido no âmbito específico F4-S2: 5 testes com mocks e 4 provas em Stripe test mode passaram. Isto não transforma a prova de sandbox em validação de Stripe live nem de liquidação por aldeia.

A Fase 2 validou os fluxos administrativos em quatro blocos e corrigiu os problemas críticos de isolamento multi-tenant identificados, incluindo os P0 #6/#7/#8 reportados no plano da fase. A revisão HTTP dos 13 handlers multi-tenant terminou com 13/13 respostas/efeitos conformes, sem P0 confirmado nessa matriz. A prova limita-se aos handlers e cenários identificados nos artefactos.

A Fase 3 validou os 12 passos do fluxo de vendedor (12/12), incluindo venda, caixa e POS offline, com os cenários e limites documentados. A fila offline depende do armazenamento local do dispositivo: limpar os dados do navegador ou perder o dispositivo antes da sincronização pode perder vendas ainda não recebidas pelo servidor.

A Fase 4 consolidou carteira/carregamentos, Stripe, invariantes financeiras e os testes finais POS offline/Super Admin. F4-S1 fechou 5/5; F4-S2 fechou 9/9, incluindo Stripe test mode real; F4-S3 passou as provas financeiras/PostgreSQL descritas no artefacto financeiro; F4-S4 foi confirmada no commit `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf`, com offline-sync e superadmin-isolation aprovados e cleanup FK sem falha. A conclusão técnica não substitui a execução operacional na Neon, a validação jurídica/fiscal nem a decisão comercial.

## 2. Tabela consolidada

| Fase | Âmbito | Passos | PASS | GAP | P0 | Estado |
|---|---|---:|---|---|---|---|
| F0 | Inventário técnico | 141 endpoints | Inventário 141/141; RBAC funcional 28/28 em matriz específica | Moderador ausente no seed-full; limites estáticos documentados | — | ✅ FECHADA |
| F1 | Jogador | 34 | 5/6 fluxos na matriz inicial | Stripe estava inicialmente BLOCKED; prova real posterior fechada em F4-S2 | — | ✅ FECHADA |
| F2 | Admin | 26 | 4 blocos | GAPs residuais explicitados nas issues/documentos | P0 #6/#7/#8 corrigidos segundo registo da fase | ✅ FECHADA |
| F3 | Vendedor | 12 | 12/12 | Risco operacional da fila local offline | — | ✅ FECHADA |
| F4 | Financeiro | S1–S4 | S1 5/5; S2 9/9; S3 prova global; S4 2/2 E2E | Refund/chargeback pós-commercial; MB WAY sandbox pendente; POS local storage | P0 #11 tratado no âmbito F4, conforme registo da fase | ✅ FECHADA |

**Nota de contagem:** as métricas acima são as declaradas nos documentos de fase e no handoff. Não somar PASS de suites diferentes como se fossem um único denominador; os skips mantêm-se excluídos dos PASS.

## 3. P0s — correcções e evidência técnica

O registo de fase reporta oito P0s de produção corrigidos. Abaixo ficam os grupos de correcção e os commits identificáveis nos artefactos consultados. Os commits abaixo são referências de implementação; os runs de CI e testes citados nos documentos de fase são a evidência de validação. A numeração P0 original deve ser lida em conjunto com os registos históricos, porque nem todos os documentos preservam uma correspondência unívoca P0→commit.

| Grupo de correcção | Problema resolvido / controlo | Commits de referência |
|---|---|---|
| Isolamento de detalhe de participação | GET/PUT/DELETE por ID e verificação por hash com tenant guard e permissões tenant-aware; RGPD-001 | `6efedf3`, `1ccd45c`, `d5585ae`, `aa0c706`; fix RGPD-001 no commit `2d e02a5da` (SHA abreviado registado no histórico) |
| Dashboard de aldeia | `requireAldeiaAccess(user.userId, aldeiaId)` antes de devolver dados tenant-scoped | `072219cd96487ff60b013bfa9f277f9d56abdf2e` |
| Pedidos sensíveis / pending changes | Permissão `MANAGE_ALDEIA` scoped à aldeia antes de expor pedidos e dados bancários | `193544dff804d7349ddc14c30037a12284a7150a` |
| Carregamentos tenant-scoped | GET/PATCH/PUT/POST confirmar com validação tenant persistida, claims condicionais e controlo real RBAC | `51e634ffa7ae8f80d44bd2b8da338ebd2ca05b4c`; validação consolidada no CI #48385355084 |
| Pré-compromisso de sorteios recorrentes | Compromisso pré-venda persistido e venda/fecho condicionados ao compromisso | commits da Fase B registados em `RISCOS.md`; prova PostgreSQL 16 no job #148594400397, 7/7 |
| Auditoria de 13 handlers | Guards HTTP e invariantes tenant; 13/13 protegidos, 0 ambiguidades | `3396567f6e259c56570cfea50210f6063d58ce98`, `6ebbbf71ce405dd6a9a0ed82d8558e244dfc4e40` |
| P0 financeiro #11 | Controlo financeiro e de isolamento conforme registo F4; consultar F4-S1/S3 e histórico de commits no repositório | Evidência F4 e CI do SHA respectivo; a correspondência individual completa P0→SHA não está normalizada num único artefacto |
| Hardening final multi-tenant / RBAC | Regressões de isolamento, capacidade e efeitos persistidos cobertas por testes HTTP/PostgreSQL | commits e runs discriminados em `RISCOS.md` e `MULTI-TENANT-MAP.md` |

**Integridade documental:** não foi inferido um SHA completo para o registo abreviado `2d e02a5da`; a referência deve ser resolvida no histórico Git antes de ser usada como identificador de release. A auditoria não declara que a tabela substitui o histórico de commits.

## 4. Treze handlers RBAC auditados por execução HTTP real

Evidência: `e2e/p0-13-handlers-audit.spec.ts`; CI Audit Cycle 0 run `48412414375`; Playwright 246 PASS, 3 skipped. Resultado: 13/13 protegidos, 0 P0 confirmados, 0 ambíguos.

| Handler | Controlo observado | Resultado |
|---|---|---|
| `POST /api/aldeias/[id]/membros/[userId]/role` | `requireAldeiaAccess` | 403 cross-tenant |
| `GET /api/aldeias/[id]/membros/[userId]` | `requireAldeiaAccess` | 403 cross-tenant |
| `PATCH /api/aldeias/[id]/membros/[userId]` | `requireAldeiaAccess` | 403 cross-tenant |
| `DELETE /api/aldeias/[id]/membros/[userId]` | `requireAldeiaAccess` | 403 cross-tenant |
| `POST /api/aldeias/[id]/membros/registar` | `requireAldeiaAccess` | 403 cross-tenant |
| `POST /api/aldeias/[id]/membros` | `requireAldeiaAccess` | 403 cross-tenant |
| `GET /api/aldeias/[id]/membros/search` | `requireAldeiaAccess` | 403 cross-tenant |
| `POST /api/aldeias/[id]/pending-changes/[changeId]` | `requireAldeiaAccess` | 403 cross-tenant |
| `POST /api/aldeias/[id]/pending-changes` | `requireAldeiaAccess` | 403 cross-tenant |
| `POST /api/eventos` | Comparação com `user.aldeiaId` | 403 cross-tenant |
| `PUT /api/users/[id]` | Comparação com `user.aldeiaId` | 403 cross-tenant |
| `PATCH /api/users/perfil` | Identidade da sessão | 200 — SESSION_ONLY |
| `POST /api/users` | Tenant forçado pela sessão | 201 — TENANT_FORCED |

Os dois últimos resultados são controlos positivos de desenho (não são falhas): o perfil só altera o próprio utilizador e a criação força o tenant autenticado.

## 5. Referências documentais por fase

- **F0:** `FLOW-TECHNICAL-MAP.md`, `RBAC-PATTERNS.md`, `MIGRATIONS-AUDIT.md`.
- **F1:** artefactos de fluxo de jogador e registos de execução; a matriz detalhada é preservada nos documentos de fase e nos testes E2E.
- **F2:** `FLOW-ADMIN-1.md`, `MULTI-TENANT-MAP.md`, `RISCOS.md`.
- **F3:** `FASE-3-PLANO-EXECUCAO.md`, `SPEC-1-TEARDOWN-DEPENDENCIES.md` (se disponível no histórico/raiz), specs Playwright do vendedor.
- **F4:** `F4-S1-VERIFICACAO.md`, `F4-S2-PLAN.md`, `F4-FINANCIAL-ARCHITECTURE.md`, `PHASE-FINANCEIRA-COMPLETA.md`, `AG004-RUNBOOK.md`, `SEED-LEDGER.md`, `MIGRATIONS-RUNBOOK.md`.

## 6. Limites da conclusão

- A CI valida código e bases de dados efémeras; não valida a Neon que será usada comercialmente.
- Stripe foi validado em test mode; Stripe live não foi testado.
- MB WAY sandbox continua pendente de credenciais/evidência externa.
- O código consultado descreve adquirência centralizada/híbrida, mas não prova titularidade jurídica, settlement ou distribuição bancária às aldeias.
- Refund permanece fail-closed e chargeback exige processo manual até decisão/implementação posterior.
- O POS offline pode perder a fila ainda não sincronizada se os dados locais forem eliminados.
- A reconciliação AG-004 e seed-ledger na Neon comercial são operações de Sandro, conforme runbooks.
- A declaração de prontidão significa «pronto para a fase operacional de pré-comercialização com riscos documentados», não autorização automática para aceitar pagamentos reais.

**Estado:** F0–F4 tecnicamente fechadas; F5 consolida a evidência e transfere as acções operacionais para o responsável.

## 7. F6 — Vistoria vertical de isolamento dos quatro jogos

**Data:** 13/12/2026. Evidência detalhada: `VISTORIA-JOGOS.md`.

| Jogo | PASS | FAIL | BLOCKED-EXT | P1 aberto |
|---|---:|---:|---:|---|
| Poio da Vaca | 9 | 0 | 0 | — |
| Rifa/Tombola | 9 | 0 | 0 | — |
| Raspadinha | 8 | 1 | 0 | #64 — timeout Prisma com stock=1 |
| Euromilhões | 0 | 0 | 9 | — (#63) |
| **TOTAL** | **26/36** | **1** | **9** | **#64** |

V-R.5 falhou inicialmente com HTTP 500 na primeira compra. O log do servidor confirma `PrismaClientKnownRequestError`: a transacção interactiva Prisma expirou após 5 015 ms face ao timeout de 5 000 ms, na leitura `tx.jogo.findUnique()` em `raspadinha.ts` (`validateInTransaction`). V-R.3 usa stock 10 e V-R.5 stock 1, ambos com prémio único a 100%; o pool é construído com 10 e 1 entradas, respectivamente. Não há evidência de divisão por zero, pool vazio, FK ou unique. Classificação P1-DB, issue #64. Código de produção não foi alterado.

CI final `49131937170`, Playwright job `151136840768`: V-R.1–V-R.4 PASS, V-R.5 SKIPPED por #64, V-R.6–V-R.9 PASS. Euromilhões: V-E.1 não obteve resultado oficial datado; os oito seguintes não correram por dependência externa e modo serial. A matriz mantém 9/9 BLOCKED-EXTERNAL (#63), em linha com a classificação F4. Playwright totalizou 310 PASS e uma falha externa V-E.1; não houve FAIL cross-tenant observado.

**F6: FECHADA documentalmente**, com P1-DB #64 e bloqueio externo #63 conhecidos. O CI global não ficou verde: o workflow CI e o Audit Cycle 0 falharam apenas na dependência do provider Euromilhões; lint, typecheck/build/unit tests, PostgreSQL MFA, Stripe test mode, Wallet cents, Migration & Seed Ledger e Security Audit passaram. Não iniciar novas fases de teste. A execução operacional passa para Sandro.
