# Fase 2 — Aldeia Admin: fecho formal

Data: 10/12/2026  
Branch: `main`  
SHA de referência da validação: `3ee989545d7846379646eef1b87b753e28a1fc7e`  
CI: [run #2548](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48556762509) — `success`

## Decisão

**FASE 2 FECHADA COM EXCEPÇÃO DOCUMENTADA.**

A decisão é final para o âmbito auditado. B6 não deve ser reaberto nem repetido; só um novo FAIL funcional comprovado justifica reabrir a fase.

| Verificação | Estado | Evidência / limite |
|---|---|---|
| B6.2 — concorrência Poio | PASS | Duas chamadas paralelas; estado final revelado, jogo finalizado e exactamente um vencedor/uma participação vencedora. |
| B6.4 — concorrência Rifa | PASS | Duas chamadas paralelas; estado final revelado, jogo finalizado e exactamente um vencedor/uma participação vencedora. |
| B6.6 — concorrência Euromilhões | SKIP-Legítimo | O teste exige resultado oficial datado e interpretável da API externa. Não declarar concorrência Euromilhões validada. |
| CI consolidada | PASS | Build, TypeScript, Vitest e Playwright verdes; Playwright: 262 PASS, 7 SKIPPED. |

O skip B6.6 é uma excepção externa documentada, equiparável na natureza ao bloqueio A2b Stripe por ausência de secret externo, aceite no fecho da Fase 1. O skip não é convertido em PASS nem em FAIL.

## Passos executados e cobertura

A Fase 2 foi definida como 26 passos, organizados em B1–B9. Os resultados individuais devem ser lidos em conjunto com os inventários e issues associados; este fecho não transforma cobertura parcial ou GAP documental em PASS.

| Bloco | Âmbito | Estado no fecho |
|---|---|---|
| B1 | Login admin e dashboard | Cobertura da Fase 2; não reclassificar como PASS sem evidência individual específica. |
| B2 | Criar evento | Cobertura da Fase 2; consultar matriz/artefactos do ciclo para detalhe por assert. |
| B3 | Criar os quatro tipos de jogo | Cobertura da Fase 2; consultar matriz/artefactos do ciclo para detalhe por assert. |
| B4 | Gerir vendedores | Cobertura da Fase 2; consultar matriz/artefactos do ciclo para detalhe por assert. |
| B5 | Aprovar carregamentos | B5.2 PASS na prova concorrente: uma única confirmação efectiva, crédito de 1000 cêntimos e uma transacção `carregamento_saldo`. GAPs B5.4, B5.5 e B5.7 mantêm-se conforme inventário SPEC 2. |
| B6 | Fechar e sortear | B6.2 PASS; B6.4 PASS; B6.6 SKIP-Legítimo. B6.5 e B6.7 permanecem GAP-EXECUTED, conforme inventário SPEC 2. |
| B7 | Entregar prémio | B7.1 e B7.3 permanecem GAP-DOC, conforme issues #57 e #58. |
| B8 | Analytics e SAF-T | Não elevar a PASS sem evidência específica do endpoint/exportação. |
| B9 | Audit log e RGPD | Cobertura parcial/associada aos fluxos e invariantes existentes; não inferir cobertura integral do bloco. |

### GAPs mantidos explicitamente

- B5.4 — GAP-DOC (issue #56).
- B5.5 — GAP-DOC: existe cobertura de integração PostgreSQL para atomicidade, mas não prova o fluxo E2E vendedor + QR.
- B5.7 — GAP-DOC: sem prova dedicada ao GET `/api/carregamento`.
- B6.5 — GAP-EXECUTED (issue #59): foram observadas duas respostas HTTP 200; não declarar idempotência/concorrência aprovada.
- B6.7 — GAP-EXECUTED (issue #60): fixture recorrente sem compromisso pré-venda (`hasCommit=false`).
- B7.1 — GAP-DOC (issue #57).
- B7.3 — GAP-DOC (issue #58).
- B6.6 — SKIP-Legítimo, separado dos GAPs: dependência externa de resultado oficial datado.

GAP significa lacuna documentada, não bug corrigido nem teste aprovado.

## Bugs corrigidos durante a Fase 2

- Dashboard da aldeia: acrescentado `requireAldeiaAccess(user.userId, aldeiaId)` em `GET /api/aldeia/[aldeiaId]/dashboard` (commit `072219cd96487ff60b013bfa9f277f9d56abdf2e`).
- Pedidos de alteração sensíveis: acrescentado guard tenant-aware em `GET /api/aldeias/[id]/pending-changes` (commit `193544dff804d7349ddc14c30037a12284a7150a`).
- Sorteio Poio: contexto da aldeia do recurso passado ao guard `requirePermission` (commit `67129e12fe9b02481d505499bb39174ccdae383b`).
- Resolver RBAC: preservado o tipo/valor de retorno `permissions` como array (commit `3ee989545d7846379646eef1b87b753e28a1fc7e`).

## Handlers RBAC / multi-tenant auditados

A auditoria registou 13 handlers no conjunto multi-tenant:

1. `POST /api/aldeias/[id]/membros/[userId]/role`
2. `GET /api/aldeias/[id]/membros/[userId]`
3. `PATCH /api/aldeias/[id]/membros/[userId]`
4. `DELETE /api/aldeias/[id]/membros/[userId]`
5. `POST /api/aldeias/[id]/membros/registar`
6. `POST /api/aldeias/[id]/membros`
7. `GET /api/aldeias/[id]/membros/search`
8. `POST /api/aldeias/[id]/pending-changes/[changeId]`
9. `POST /api/aldeias/[id]/pending-changes`
10. `POST /api/eventos`
11. `PUT /api/users/[id]`
12. `PATCH /api/users/perfil`
13. `POST /api/users`

Os resultados observados foram 403 para os acessos cross-tenant protegidos, 200 para actualização limitada à sessão e 201 para criação com tenant forçado pela sessão. A evidência de execução está associada ao Audit Cycle e a `e2e/p0-13-handlers-audit.spec.ts`; não extrapolar estes resultados para handlers não listados.

## Gates e evidência

- Commit validado: `3ee989545d7846379646eef1b87b753e28a1fc7e`.
- CI #2548 / run ID `48556762509`: sucesso.
- Playwright: 262 PASS, 7 SKIPPED.
- B6.2 e B6.4 passaram; B6.6 foi SKIP-Legítimo.
- Documentação de inventário SPEC 2: `docs/audit/FLOW-TECHNICAL-MAP.md` e `docs/audit/SPEC-2-INVENTARIO-B5-B7.md`.

## Transição

A Fase 2 está encerrada com a excepção acima. A execução seguinte é a **Fase 3 — Vendedor**, segundo `docs/audit/FASE-3-PLANO-EXECUCAO.md`. Não repetir diagnóstico da Fase 2.
