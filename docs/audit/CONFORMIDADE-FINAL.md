# CONFORMIDADE-FINAL — Matriz consolidada

**Data:** 12/12/2026  
**SHA de entrada:** `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf`  
**Escala:** ✅ Cumprido com evidência · ⚠️ Parcial · ❌ Em falta · ❓ Não verificável.

Esta matriz distingue implementação/testes CI de deployment, configuração externa e conformidade jurídica. Um PASS de CI não é prova de estado na Neon ou Vercel de produção.

| ID | Requisito | Fonte | Implementação | Teste | Evidência | Estado |
|---|---|---|---|---|---|---|
| MT-01 | Isolamento multi-tenant — dashboard e dados de aldeia (P0 #6/#7/#8) | `RISCOS.md`, `FLOW-TECHNICAL-MAP.md` | Guards tenant-aware, incluindo `requireAldeiaAccess` | HTTP real e testes de regressão | commits `072219c`, `193544d`; CI #48412414375 | ✅ |
| MT-02 | Isolamento multi-tenant — pedidos de carregamento (P0 #9) | `RISCOS.md` | Claims tenant-scoped, RBAC real e validação de atribuição persistida | PostgreSQL 16, 5/5 no teste tenant | CI #48385355084; job #148594400397 | ✅ |
| MT-03 | RGPD-001 — GET participação cross-tenant | `RISCOS.md`, `MULTI-TENANT-MAP.md` | Guard por tenant/capacidade; nega acesso de Admin A a participação B | Matriz Playwright multi-tenant e testes de capacidade | commits `6efedf3`, `1ccd45c`, `d5585ae`, `aa0c706`; fix de detalhe `2d e02a5da` | ⚠️ |
| MT-04 | RGPD-002 | Registos de fase / inventário RGPD | Implementação e âmbito exactos carecem de artefacto único nesta consolidação | Não foi possível associar um resultado de teste inequívoco | Requer revisão do artefacto específico RGPD-002 antes de assinar | ❓ |
| FIN-01 | Float → integer cents (22 campos) | `PHASE-FINANCEIRA-COMPLETA.md`, F4-S3 | 22 campos migrados (15 Int e 7 Int? conforme plano de migração); 17 Float permanecem fora do âmbito migrado | Vitest, PostgreSQL 16, migration/seed validation | Migration `00000003_migrate_float_to_cents`; F4-S3 run #48960433376; SHA de prova `8d94202583337046b557a4c63d8a90eb17f4b38b` | ✅ |
| FIN-02 | Ledger compensatório / invariantes de carteira | `LEDGER-COMPENSATORIO-ESPECIFICACAO.md`, F4-S1, F4-S3 | Ledger operacional, movimentos compensatórios e reconciliação cobertos no âmbito implementado; não confundir com diário contabilístico de partidas dobradas | PostgreSQL 16: atomicidade, concorrência, cancelamento e reconciliação | F4-S1 5/5; F4-S3 run #48960433376; seed-ledger 16/16 | ✅ |
| FIN-03 | Idempotência de operações financeiras | Schema, serviços e suites F4 | Idempotência em wallet/payment/POS e operações abrangidas; não generalizar a todos os handlers sem prova | Testes de replay e concorrência nas suites F4 | F4-S1, F4-S2, F4-S3 e F4-S4; CI #48996569592 | ✅ |
| PAY-01 | Stripe test mode — checkout e webhook | `F4-S2-PLAN.md` | Checkout test mode, webhook assinado, rejeição de assinatura inválida e replay idempotente | 5 mock + 4 reais | Run #48814761852; 4/4 reais; F4-S2 9/9 | ✅ |
| PAY-02 | Stripe live mode | Plano operacional | Não testado; não afirmar produção/live | Sem teste live | Excluído da prova F4-S2 | ❓ |
| PAY-03 | MB WAY sandbox | `F4-S1-VERIFICACAO.md`, issues #32 | Integração implementada; credenciais/sandbox externo não confirmados | Sem prova real sandbox nesta auditoria | Issue #32; testes internos não substituem sandbox | ❓ |
| PAY-04 | Refund Stripe | F4-S2, issue #61 | Endpoint deliberadamente fail-closed, HTTP 409 `REFUNDS_TEMPORARILY_DISABLED` | Não existe prova de refund funcional; não faz parte do PASS F4-S2 | Issue #61, GAP P2 pós-commercial | ⚠️ |
| PAY-05 | Chargeback/dispute Stripe | F4-S2, issue #62 | Sem fluxo automático identificado; operação manual no Stripe Dashboard a decidir | Não testado como automação | Issue #62, GAP P2 pós-commercial | ⚠️ |
| POS-01 | POS offline — fila e sincronização | Spec F3, F4-S4 | Fila local, chave idempotente estável, retry e sincronização após reconexão | Playwright offline-sync | Run #48996569592, commit `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf`; job E2E SUCCESS | ✅ |
| POS-02 | Durabilidade da fila offline após limpeza/perda do dispositivo | F4-FINANCIAL-ARCHITECTURE.md | Fila permanece no localStorage; não existe cópia remota pré-sync | Risco documentado; não há teste de recuperação remota | GAP-P2 no artefacto F4 | ⚠️ |
| SA-01 | Super Admin cross-tenant | F4-S4, matriz RBAC | Acesso global explicitamente autorizado e isolado de papéis tenant | Playwright superadmin-isolation | Run #48996569592, job E2E SUCCESS | ✅ |
| PAYOUT-01 | Payouts manuais / IBAN | F4-FINANCIAL-ARCHITECTURE.md | IBAN/titular por aldeia; pedidos internos de depósito/levantamento; não há prova de transferência bancária automática | Testes internos de cofre/caixa; execução bancária real não demonstrada | F4-FINANCIAL-ARCHITECTURE.md §§1–3 | ⚠️ |
| MIG-01 | Migrations reproduzíveis / baseline | `MIGRATIONS-RUNBOOK.md`, `RISCOS.md` | Baseline e migrations incrementais; schema Postgres gerado a partir de `prisma/schema.prisma` | PostgreSQL 16 a partir de DB vazia, drift check | Run #48996569598 SUCCESS; #48960433376; baseline | ✅ |
| MIG-02 | Contagens físicas de schema (tabelas/enums/índices) | `MIGRATIONS-RUNBOOK.md`, F4-S3 | Verificação SQL documentada | CI verifica baseline/drift; contagem operacional deve ser repetida na Neon nova | Runbook legado indica 21 enums/52 tabelas/6 índices; F4-S3 posterior regista 23 enums; query no runbook enumera cinco nomes de índices | ⚠️ |
| LED-01 | Seeds e ledger inicial | `SEED-LEDGER.md` | Seeds transaccionais e ledger inicial idempotente | PostgreSQL 16: full 6/6, standard 5/5, minimal 5/5 | 16/16; run #47186095181 e validação posterior #48996569598 | ✅ |
| AG-01 | Reconciliação AG-004 em produção | `AG004-RUNBOOK.md` | Script e dry-run/apply controlados | CI não consulta a Neon real | Execução operacional ainda por Sandro | ❓ |
| CI-01 | CI principal / E2E | Workflows do repositório | Lint, typecheck, unit, build, Playwright e PostgreSQL gates | Todos os jobs do run principal terminaram SUCCESS | CI #48996569592, SHA `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf` | ✅ |
| CI-02 | Security Audit | `.github/workflows/security-audit.yml` | Gate configurado e relatório de dependências | Job audit SUCCESS | Run #48996569629 | ⚠️ |
| CI-03 | Audit Cycle 0 | `.github/workflows/audit.yml` | Suites de auditoria executadas | Job audit SUCCESS | Run #48996569574 | ✅ |
| CI-04 | Migration & Seed Ledger | `migration-seed-validation.yml` | Migrations, drift, seeds e ledger validados | Job migration-and-seeds SUCCESS | Run #48996569598 | ✅ |
| GAP-25 | Decisão de fallback manual Euromilhões | Issue #25 | Decisão de produto/compliance pendente; fail-closed vs dupla aprovação | Não é teste de código | Issue #25 aberta | ⚠️ |
| GAP-31 | Stripe secrets / E2E | Issue #31 | Estado original da issue está ultrapassado pela prova F4-S2 real | Test mode provado em #48814761852 | Issue permanece aberta; prova mais recente prevalece | ✅ |
| GAP-32 | MB WAY secrets/sandbox | Issue #32 | Credenciais/sandbox real pendentes | Sem prova real | Issue #32 e documentação F4 | ❓ |
| GAP-41 | Dependências transitivas HIGH | Issue #41 / RISK-DEPS-002 | Quatro entradas HIGH na cadeia Prisma, com advisories folha `deepmerge-ts` e `effect`; gate não bloqueia por HIGH | Security Audit executou; não significa remediação | Run #48996569629 SUCCESS; risco permanece | ⚠️ |
| GAP-43 | Dívida técnica `no-explicit-any` | Issue #43 | Contagem histórica 666; não é bloqueio de runtime demonstrado | Não é teste funcional | Issue #43 / relatório ESLint | ⚠️ |
| GAP-56 | B5.4 | SPEC-2 / issue #56 | GAP documental | Sem PASS funcional atribuído | Issue #56 | ⚠️ |
| GAP-57 | B7.1 | SPEC-2 / issue #57 | GAP documental | Sem PASS funcional atribuído | Issue #57 | ⚠️ |
| GAP-58 | B7.3 | SPEC-2 / issue #58 | GAP documental | Sem PASS funcional atribuído | Issue #58 | ⚠️ |
| GAP-59 | B6.5 concorrência no fecho Euromilhões | SPEC-2 / issue #59 | Evidência original observou HTTP 200 + 200; estado de remediação não comprovado neste documento consolidado | Prova original Playwright no SHA `075a6dadc78f2642ef1e270a82b77bd0697dda5e` | Issue #59; não declarar resolvido sem nova prova específica | ⚠️ |
| GAP-60 | B6.7 compromisso pré-venda recorrente | SPEC-2 / issue #60 | Evidência original `hasCommit=false`; remediação não atribuída com certeza à issue nesta matriz | Prova original Playwright no SHA `075a6dadc78f2642ef1e270a82b77bd0697dda5e` | Issue #60; não declarar resolvido sem prova específica | ⚠️ |
| GAP-61 | Refund Stripe desactivado | Issue #61 | HTTP 409 fail-closed; decisão de produto pendente | Excluído de F4-S2 PASS | Issue #61 aberta | ⚠️ |
| GAP-62 | Chargeback Stripe manual | Issue #62 | Sem automação; tratamento via Dashboard sujeito a processo operacional | Excluído de F4-S2 PASS | Issue #62 aberta | ⚠️ |

## Decisões de leitura da matriz

1. A prova F4-S2 9/9 substitui o estado antigo de #31 para a conclusão de Stripe test mode; a issue pode continuar aberta administrativamente.
2. MB WAY não é classificado como PASS real apenas por existirem handlers ou testes mockados.
3. Refund e chargeback são GAPs de produto/operacionais deliberadamente excluídos do PASS F4-S2.
4. O modelo de adquirência é tecnicamente centralizado/híbrido; a entidade legal, settlement e distribuição bancária não são demonstrados. Não declarar «modelo agregador activo» sem confirmação contratual.
5. A contagem de enums tem divergência documental (21 vs 23) e deve ser resolvida por consulta SQL na Neon nova. O número de índices também exige conferir as definições reais; o runbook enumera cinco nomes embora indique seis resultados.
6. RGPD-001 tem correcção técnica e evidência CI; deployment e teste controlado em produção continuam por executar.
7. Issues #56–#60 são GAPs SPEC 2. A evidência de uma execução antiga não prova o estado actual do código; só uma prova posterior ligada ao SHA correspondente permite reclassificar.
