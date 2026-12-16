# Fases 0–4 concluídas — Declaração formal de encerramento técnico

**Data:** 12/12/2026  
**SHA final de entrada:** `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf`  
**Branch:** `main`

## Trabalho técnico concluído

- F0–F4 formalmente fechadas no âmbito e com as limitações registadas nos respectivos artefactos.
- Oito P0s de produção reportados como corrigidos na consolidação das fases; evidência e commits rastreáveis em `FLOW-RESUMO.md`, `RISCOS.md` e `MULTI-TENANT-MAP.md`.
- 13 handlers RBAC auditados por execução HTTP real: 13/13 protegidos, sem P0 confirmado na matriz.
- 22 campos monetários migrados de Float para Int em cêntimos (15 obrigatórios e 7 nullable no plano de migração).
- GAPs funcionais #56–#62 documentados; não são apresentados como funcionalidades implementadas.
- F4-S1: 5/5; F4-S2: 9/9, incluindo Stripe test mode real; F4-S3: provas PostgreSQL/financeiras; F4-S4: offline-sync e superadmin-isolation aprovados no CI.
- CI no SHA de entrada `2a27f1a4c8faf4fc5a482e7a20f6caad7d3c2dbf`: CI principal, Security Audit, Audit Cycle 0 e Migration & Seed Ledger Validation concluíram com SUCCESS nos runs #48996569592, #48996569629, #48996569574 e #48996569598.

## Estado técnico observado

- Adquirência Stripe: test mode validado; live mode não testado.
- MB WAY: integração de código existente; sandbox real pendente de credenciais/prova.
- Modelo de pagamentos: tecnicamente centralizado/híbrido; titularidade legal, settlement e distribuição às aldeias não demonstrados pelo repositório.
- IBAN e titular são configuráveis por aldeia; isso não prova payout bancário automático.
- Refund Stripe permanece desactivado/fail-closed (HTTP 409), issue #61.
- Chargeback/dispute sem automação comprovada; tratamento operacional manual via Dashboard sujeito a procedimento, issue #62.
- POS offline usa fila local; limpeza do armazenamento/perda do dispositivo antes da sincronização pode perder vendas ainda não recebidas pelo servidor.
- Super Admin tem acesso global previsto na política RBAC, testado separadamente do isolamento tenant.
- Migrations reproduzíveis e seeds/ledger validados em PostgreSQL 16 efémero; a Neon comercial ainda requer reconstrução e verificação operacional.

## Riscos residuais conhecidos

- Refund automático desactivado (#61) — manter fail-closed; operação compensatória manual conforme decisão.
- Chargeback manual via Stripe Dashboard (#62) — criar procedimento de resposta, evidência e reconciliação.
- Stripe live mode não testado — a prova é exclusivamente test mode.
- MB WAY sandbox pendente de secrets/credenciais e confirmação do contrato.
- `localStorage.clear()`, remoção de dados do site ou perda do dispositivo pode eliminar a fila POS ainda não sincronizada (GAP-P2).
- Quatro entradas HIGH na cadeia transitiva Prisma/dependências (#41), incluindo advisories folha `deepmerge-ts` e `effect`; o gate actual permite HIGH e não equivale a remediação.
- Dívida ESLint `no-explicit-any` (#43), contagem histórica 666; não confundir com vulnerabilidade de execução.
- Decisão de fallback Euromilhões (#25) pendente.
- GAPs SPEC 2 #56–#60 mantêm-se documentados até existir prova posterior inequívoca que os reclassifique.
- Reconciliação AG-004, reconstrução da Neon comercial, smoke tests e confirmação de deployment RGPD-001 ainda pertencem à execução operacional.

## Declaração de prontidão

**As Fases 0–4 estão tecnicamente concluídas no âmbito auditado, com os riscos e limites acima documentados. O trabalho técnico desta auditoria está encerrado.**

Esta declaração não certifica conformidade legal, licença de pagamentos, settlement bancário, operação em Stripe live/MB WAY real, nem a Neon de produção. O estado é: **pronto para a execução operacional pré-comercial, com riscos documentados**.

## Próximo passo

Execução integral de `docs/audit/CHECKLIST-COMERCIALIZACAO.md` por Sandro. Após completar e assinar as cinco fases do checklist, incluindo decisão/validação do modelo de pagamentos e os controlos de produção, poderá ser emitida a declaração «SISTEMA PRONTO PARA COMERCIALIZAÇÃO».

**F5 — Consolidação documental:** concluída com este commit.  
**Auditoria técnica F0–F4:** encerrada.
