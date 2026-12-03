# Registo de Riscos — Aldeias Games

## RISK-PAY-001 — Stripe test-mode secrets ausentes

- **Severidade:** P2
- **Estado:** Aberto — configuração externa pendente
- **Descrição:** Não estão configurados os segredos Stripe de teste necessários para executar E2E contra o sandbox do fornecedor.
- **Variáveis esperadas:** `STRIPE_SECRET_KEY` (chave `sk_test_...`) e `STRIPE_WEBHOOK_SECRET` (segredo `whsec_...`).
- **Impacto:** Os testes automatizados não conseguem validar o ciclo real de criação/assinatura de sessões e webhooks Stripe. Os testes unitários e de integração com mocks não substituem essa validação.
- **Mitigação:** Configurar credenciais de teste no GitHub Actions Environment/Secrets, nunca no repositório, e executar os testes E2E de pagamento em sandbox.
- **Bloqueio:** Não bloqueia os gates gerais nem o desenvolvimento pré-comercial.

## RISK-PAY-002 — MB WAY sandbox secrets ausentes

- **Severidade:** P2
- **Estado:** Aberto — configuração externa pendente
- **Descrição:** Não estão configuradas as credenciais e os parâmetros de sandbox do adquirente MB WAY.
- **Variáveis esperadas:** `MBWAY_API_KEY`, `MBWAY_ENTITY_CODE`, `MBWAY_ENTITY_PHONE`, `MBWAY_API_URL` e `MBWAY_WEBHOOK_SECRET`.
- **Impacto:** Os testes automatizados não conseguem executar o ciclo de pagamento e confirmação real contra o sandbox do adquirente. Os testes com mocks não comprovam a integração externa.
- **Mitigação:** Obter credenciais de sandbox junto do adquirente, guardá-las em GitHub Actions Secrets/Environment e executar os testes E2E correspondentes.
- **Bloqueio:** Não bloqueia os gates gerais nem o desenvolvimento pré-comercial.

## AG-004 — Backfill histórico não actualizou contadores desnormalizados

- **Severidade:** P1 (integridade financeira/relatórios)
- **Estado:** Reconciliação implementada; execução real sujeita a revisão e CI
- **Descrição:** O backfill histórico de participações não actualizou correctamente os campos desnormalizados `Jogo.totalAngariado` e `Jogo.totalParticipacoes` em todos os registos afectados. Assim, os contadores do jogo podem divergir da soma e contagem das participações com `estadoPagamento = concluido`.
- **Fonte de verdade:** Participações concluídas, somando `valorPago` em cêntimos e contando os registos.
- **Mitigação:** `scripts/reconcile-game-totals.ts` compara os contadores com a fonte de verdade. `--dry-run` apenas reporta divergências; execução sem essa opção corrige cada jogo e grava um `AuditLog` com acção `backfill_correcao`, actor `sistema`, valores anteriores/posteriores e IDs das participações consideradas.
- **Idempotência:** Depois da primeira correcção, uma segunda execução sem alterações nas participações deve produzir zero correcções e zero novos registos de auditoria.
- **Protecção de reservas:** a execução normal aborta antes de qualquer escrita se existir alguma participação `pendente` ou `processando`. O fluxo actual contabiliza essas reservas em `totalParticipacoes`; reconciliar para concluídas enquanto existem reservas activas apagaria indevidamente essa contagem. O `--dry-run` continua disponível e reporta quantas reservas activas foram excluídas do cálculo. Liquidar/cancelar reservas e voltar a executar a reconciliação em janela de manutenção.
- **Limites deliberados:** Não altera participações, o backfill histórico original, stock, agregados de Evento ou o fluxo de compra. Executar numa janela de manutenção sem pagamentos/webhooks concorrentes.
- **Fora do âmbito:** Ajustes de seeds e dados de demonstração são tratados separadamente.

## Procedimento operacional AG-004

1. Confirmar que a base de dados alvo é a correcta e que existe backup recuperável.
2. Suspender temporariamente compras e processamento de webhooks durante a reconciliação.
3. Executar `npx tsx scripts/reconcile-game-totals.ts --dry-run` e guardar o JSON produzido.
4. Rever cada divergência e os IDs das participações incluídas.
5. Executar `npx tsx scripts/reconcile-game-totals.ts` apenas após aprovação da revisão.
6. Repetir `--dry-run` e confirmar zero divergências; executar novamente sem `--dry-run` e confirmar zero correcções.
7. Validar os registos `AuditLog` antes de retomar pagamentos.

**Importante:** o script não deve ser executado contra a Neon principal como parte de CI. Os testes usam uma base de dados isolada. A execução em qualquer ambiente com dados reais exige aprovação explícita e procedimento de manutenção.
