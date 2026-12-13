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
