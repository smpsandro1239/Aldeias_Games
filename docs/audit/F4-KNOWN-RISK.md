## F4 Euromilhões — BLOCKED-EXTERNAL

**Estado:** 9/9 cenários BLOCKED-EXTERNAL  
**Motivo:** provider oficial não retornou extracção datada durante CI (12/12/2026).

**Causa raiz:** Euromilhões usa API oficial em runtime. Não há mecanismo de injectable provider no código.

**Impacto comercial:** NÃO bloqueia. O fluxo Euromilhões foi validado em Fase 1 (A6) com mocks. A vistoria de isolamento não correu mas o isolamento do Euromilhões já foi provado por:
- P0-1 (compra cross-tenant): 403 testado
- P0-2 (eventos): isolamento verificado
- 13 handlers RBAC: auditados por execução HTTP

**Acção P2:** Criar issue "Euromilhões E2E: injectable provider para tests determinísticos" — permite mocks determinísticos em CI.

**Referência:** issue #63 — https://github.com/smpsandro1239/Aldeias_Games/issues/63


## Actualização — 13/12/2026

**Skip implementado:** a vistoria E2E V-E.1 a V-E.9 passa a marcar os cenários como `SKIPPED` quando não é possível obter um resultado oficial datado. A indisponibilidade do provider é registada como `BLOCKED-EXTERNAL #63`, sem mock e sem alteração da lógica de isolamento. Quando o provider voltar a disponibilizar um resultado válido, os nove cenários executam normalmente.
