# Matriz de conformidade — Aldeias Games

## Pagamentos externos — verificação pendente por falta de credenciais

| Requisito | Estado | Evidência / limitação |
|---|---|---|
| Stripe E2E real (test mode) | ❓ Não verificável | `STRIPE_SECRET_KEY` não está configurada nos GitHub Secrets. |
| MBWay E2E real (sandbox) | ❓ Não verificável | Credenciais `MBWAY_*` não estão configuradas nos GitHub Secrets. |
| Webhook replay protection | ⚠️ Parcial | Lógica interna coberta por testes/mocks; fornecedor real não validado. |
| Stripe refund flow com fornecedor | ❓ Não verificável | Requer credenciais Stripe de test mode; não incluído no AG-004. |
| MBWay callback timeout com fornecedor | ⚠️ Parcial | Cenários internos/mocks não substituem validação no sandbox. |

## AG-004 — reconciliação de totais

| Controlo | Estado | Evidência exigida |
|---|---|---|
| Classificação conservadora dos quatro padrões | Em validação | Teste de integração e artefacto `ag004-dry-run`. |
| Transacção global e registo em audit_logs | Em validação | Testes de aplicação, atomicidade e auditoria. |
| Dry-run sem escrita | Em validação | Comparação dos totais antes/depois no teste e relatório JSON. |
| Idempotência | Em validação | Segunda execução sem divergências nem novos registos. |
