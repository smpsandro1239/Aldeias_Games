# F4-S2 — Plano de verificação Stripe

Data: 2026-12-11  
Estado: BLOCO A concluído com 5/5 PASS em CI; BLOCO B condicionado aos secrets Stripe.

## Âmbito e critérios

F4-S2 valida o fluxo Stripe de checkout e webhook. O BLOCO A usa mocks e exige 5/5 PASS em CI. B1/B2 exigem execução real e os secrets `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET`. B3/B4 são GAPs funcionais, não testes bloqueados por infraestrutura, e estão excluídos do critério PASS de F4-S2.

## BLOCO A — testes com mock

Ficheiro: `src/__tests__/unit/stripe-webhook-checkout-session.test.ts`

| Caso | Prova | Estado |
|---|---|---|
| A1 | Assinatura inválida → HTTP 400, sem transacção/crédito | PASS |
| A2 | Replay do mesmo `event.id` → processamento/crédito único | PASS |
| A3 | `checkout.session.completed` → reserva de carregamento concluída, referência da sessão gravada e saldo creditado em cêntimos | PASS |
| A4 | `checkout.session.async_payment_failed` → reserva falhada, sem crédito; replay sem efeitos | PASS |
| A5 | Criação de checkout pelo contrato real (`valor`, `descricao`, `metadata`, `Idempotency-Key`) com SDK Stripe mockado; valida montante em cêntimos, metadata, sessão e reserva | PASS |

**Resultado: 5/5 PASS.**

Nota de contrato: o handler actual confirma carregamentos em `Transacao.estado = concluido`; não existe um modelo `Pedido.estadoPagamento` neste fluxo de carregamento. A3 verifica a transição real da reserva `Transacao` pendente para concluída.

Commit de testes: `2d449db4a0bcb480746afbd2b2bacbb69dee6af5`.  
Run de prova: [CI 48793965663](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48793965663).  
SHA executado: `2d449db4a0bcb480746afbd2b2bacbb69dee6af5`.

Evidência do job `ci`:
- `Unit Tests (Vitest)`: SUCCESS; o output verbose identifica explicitamente A1, A2, A3, A4 e A5 como ✓.
- Playwright: 273 passed, 7 skipped.
- Typecheck, SQLite integration e build: SUCCESS.

Restantes jobs do run:
- Wallet cents batch tests: SUCCESS.
- postgres-mfa: SUCCESS.
- lint: SUCCESS.
- migration-validation: SUCCESS.

Run global: **SUCCESS**.

## BLOCO B — Stripe real

| Caso | Classificação | Condição |
|---|---|---|
| B1 — checkout real | BLOCKED até confirmação | Requer `STRIPE_SECRET_KEY` |
| B2 — webhook com assinatura Stripe real | BLOCKED até confirmação | Requer `STRIPE_WEBHOOK_SECRET` |

Confirmação de secrets: **DESCONHECIDO**. Necessário Sandro confirmar via GitHub UI: **Settings → Secrets and variables → Actions**. Não foi possível consultar os valores dos GitHub Secrets através da integração. Não afirmar execução real enquanto estes requisitos não forem confirmados e os testes não forem executados.

## B3 e B4 — GAPs excluídos do critério PASS de F4-S2

B3 e B4 estão excluídos do critério PASS de F4-S2. São GAPs funcionais (features em falta), não testes bloqueados por infraestrutura.

- B3 — Refund Stripe desactivado: o endpoint `src/app/api/stripe/refund/route.ts` responde HTTP 409 deliberadamente (`REFUNDS_TEMPORARILY_DISABLED`). Issue [#61](https://github.com/smpsandro1239/Aldeias_Games/issues/61). Decisão de produto pendente.
- B4 — Chargeback Stripe sem fluxo identificado/implementado. Issue [#62](https://github.com/smpsandro1239/Aldeias_Games/issues/62). Decisão de produto pendente.

Severidade inicial de ambos: P2. Manter refund fail-closed até existir implementação financeira compensatória segura. B3/B4 não são classificados como BLOCKED.

## Estado formal

**F4-S2 = PARCIAL.**

- BLOCO A: 5/5 PASS, provado no run CI 48793965663.
- BLOCO B: B1/B2 BLOCKED até confirmação dos secrets e execução real.
- B3/B4: GAP-DOC P2, issues #61/#62 abertas; decisão de produto pendente.

Aguardar as decisões P1/P2 de Sandro sobre os GAPs B3/B4 e a confirmação dos secrets para determinar se F4-S2 pode ser promovida a PASS ou se permanece PARCIAL. **Não avançar para F4-S3 nesta fase.**
