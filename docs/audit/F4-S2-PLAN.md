# F4-S2 — Plano de verificação Stripe

Data: 2026-12-11  
Estado: execução A1-A5 submetida ao CI; resultado pendente.

## Âmbito e critérios

F4-S2 valida o fluxo Stripe de checkout e webhook. O BLOCO A usa mocks e deve obter 5/5 PASS em CI. B1/B2 exigem execução E2E real e os secrets `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET`. B3/B4 são GAPs funcionais, não testes bloqueados por infraestrutura, e estão excluídos do critério PASS de F4-S2.

## BLOCO A — testes com mock

Ficheiro: `src/__tests__/unit/stripe-webhook-checkout-session.test.ts`

| Caso | Prova | Estado |
|---|---|---|
| A1 | Assinatura inválida → HTTP 400, sem transacção/crédito | A AGUARDAR CI |
| A2 | Replay do mesmo `event.id` → processamento/crédito único | A AGUARDAR CI |
| A3 | `checkout.session.completed` → reserva de carregamento concluída, referência da sessão gravada e saldo creditado em cêntimos | A AGUARDAR CI |
| A4 | `checkout.session.async_payment_failed` → reserva falhada, sem crédito; replay sem efeitos | A AGUARDAR CI |
| A5 | Criação de checkout pelo contrato real (`valor`, `descricao`, `metadata`, `Idempotency-Key`) com SDK Stripe mockado; valida montante em cêntimos, metadata, sessão e reserva | A AGUARDAR CI |

Nota de contrato: o handler actual confirma carregamentos em `Transacao.estado = concluido`; não existe um modelo `Pedido.estadoPagamento` neste fluxo de carregamento. A3 verifica a transição real da reserva `Transacao` pendente para concluída.

Commit de testes: `1e2aa33c4be027a894c76cacf803f655a377646f`.  
CI push run observado: `48793694259` — `Migration & Seed Ledger Validation`, estado inicial `queued`. Este run, por si só, não prova os testes Vitest. É necessário observar o workflow `ci` e o passo `Unit Tests (Vitest)` para classificar A1-A5.

## BLOCO B — Stripe real

| Caso | Classificação | Condição |
|---|---|---|
| B1 — checkout real | BLOCKED até confirmação | Requer `STRIPE_SECRET_KEY` |
| B2 — webhook com assinatura Stripe real | BLOCKED até confirmação | Requer `STRIPE_WEBHOOK_SECRET` |

Confirmação de secrets: **DESCONHECIDO**. Necessário Sandro confirmar via GitHub UI: **Settings → Secrets and variables → Actions**. Não foi possível consultar os valores dos GitHub Secrets através da integração.

## B3 e B4 — GAPs excluídos do critério PASS de F4-S2

B3, B4 excluídos do critério PASS de F4-S2. São GAPs funcionais (features em falta), não testes bloqueados por infra.

- B3 — Refund Stripe desactivado: o endpoint `src/app/api/stripe/refund/route.ts` responde HTTP 409 deliberadamente (`REFUNDS_TEMPORARILY_DISABLED`). Issue [#61](https://github.com/smpsandro1239/Aldeias_Games/issues/61). Decisão de produto pendente.
- B4 — Chargeback Stripe sem fluxo identificado/implementado. Issue [#62](https://github.com/smpsandro1239/Aldeias_Games/issues/62). Decisão de produto pendente.

Severidade inicial de ambos: P2. Manter refund fail-closed até existir implementação financeira compensatória segura. B3/B4 não são classificados como BLOCKED.

## Estado provisório

F4-S2 permanece **INCOMPLETO — A1-A5 à espera de prova CI**. B1/B2 continuam BLOCKED até confirmação dos secrets. B3/B4 são GAP P2 e aguardam decisão de produto. Não avançar para F4-S3 enquanto A1-A5 não obtiverem 5/5 PASS em CI.
