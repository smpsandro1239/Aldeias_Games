# F4-S2 — Plano de verificação Stripe

Data: 2026-12-11  
Estado: **F4-S2 FECHADO — PASS (9/9)**. BLOCO A 5/5 mock + BLOCO B 4/4 Stripe real test mode.

## Âmbito e critérios

F4-S2 valida o fluxo Stripe de checkout e webhook. O BLOCO A usa mocks e exige 5/5 PASS em CI. B1/B2 exigem execução real em test mode e os secrets `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET`. B3/B4 são GAPs funcionais pós-commercial, excluídos do critério de execução de F4-S2.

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

Nota de contrato: o handler actual confirma carregamentos em `Transacao.estado = concluido`; não existe um modelo `Pedido.estadoPagamento` neste fluxo de carregamento. O endpoint de checkout cria a reserva financeira em `Transacao`, identificada por `paymentOperationId`. Os testes reais foram construídos sobre esse contrato existente, sem inventar um `PedidoCarregamento` para o fluxo Stripe.

Commit de testes A1-A5: `2d449db4a0bcb480746afbd2b2bacbb69dee6af5`.  
Run de prova: [CI 48793965663](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48793965663).  
SHA executado: `2d449db4a0bcb480746afbd2b2bacbb69dee6af5`.

Evidência do job `ci`:
- `Unit Tests (Vitest)`: SUCCESS; output verbose identifica explicitamente A1, A2, A3, A4 e A5 como ✓.
- Playwright: 273 passed, 7 skipped.
- Typecheck, SQLite integration e build: SUCCESS.
- Wallet cents batch tests, postgres-mfa, lint e migration-validation: SUCCESS.
- Run global: **SUCCESS**.

## BLOCO B — Stripe real test mode

Ficheiro preparado: `src/__tests__/integration/stripe/stripe-checkout-real.test.ts`.

A suite contém:
- B1: valida o prefixo `sk_test_` antes de qualquer chamada Stripe (aborta para `sk_live_` e prefixos desconhecidos); cria Checkout Session real `cs_test_...`, confirma `livemode=false` e `payment_status=unpaid`; não completa o checkout.
- B2a: evento `checkout.session.completed` assinado por HMAC-SHA256 com o `STRIPE_WEBHOOK_SECRET` real, enviado como raw body.
- B2b: assinatura inválida → HTTP 400 e sem novos efeitos.
- B2c: replay do mesmo `event.id` com assinatura válida → idempotência.

### Verificação de segurança

- Raw body: **CONFIRMADO POR INSPECÇÃO**. `src/app/api/stripe/webhook/route.ts` lê `await request.text()` antes de chamar `verifyWebhookSignature`; não faz parse JSON antes da verificação.
- Preamble: **PASS**. O modo é validado localmente pelo prefixo `sk_test_`, sem chamada de rede prévia nem exposição da chave. A sessão criada foi depois recuperada no Stripe e confirmou `livemode=false`.
- Exposição dos secrets no CI: **FALHOU**. No run [CI 48798539539](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48798539539), job `Stripe real test-mode integration` (ID `150030087177`), o preflight registou ambos os valores de ambiente vazios:
  - `STRIPE_SECRET_KEY`: ausente no ambiente do job.
  - `STRIPE_WEBHOOK_SECRET`: ausente no ambiente do job.
  O passo terminou com `STRIPE_SECRET_KEY missing` e o teste real foi omitido. Os valores dos secrets nunca foram impressos.

Sandro confirmou que os dois secrets existem e são TEST MODE. A evidência CI demonstra apenas que não estão acessíveis ao workflow/job actual. Podem estar configurados como secrets de um GitHub Environment que ainda não está associado ao job; essa localização não é legível pela integração disponível. Não se tentou obter, copiar ou substituir valores secretos.

O workflow foi ajustado para:
- verificar a disponibilidade dos dois secrets sem imprimir valores;
- executar B1/B2 apenas quando ambos estão expostos;
- marcar a ausência como BLOQUEIO informativo e não como falha de código;
- exigir opt-in explícito `F4_S2_STRIPE_REAL_TESTS=1` para impedir chamadas Stripe reais fora do job dedicado.

### Evidência de execução real — 11/12/2026

Run CI: [48814761852](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48814761852)  
SHA testado: `fa1cd0ab00649519f4553b98c5c0e830e5d4460d`  
Job `Stripe real test-mode integration`: **SUCCESS** (job ID `150087346454`).

- Preflight dos secrets: disponível; os valores não foram impressos.
- B1: **PASS** — HTTP 200; sessão `cs_test_...`; Stripe confirmou `livemode=false`, `payment_status=unpaid`, EUR 10,00. Checkout não foi concluído.
- B2a: **PASS** — webhook assinado com HMAC e secret configurado; HTTP 200; saldo +1000 cents; uma única transação concluída; evento registado como `completed`.
- B2b: **PASS** — assinatura inválida → HTTP 400; saldo inalterado.
- B2c: **PASS** — replay do mesmo `event.id` → HTTP 200; saldo 1000 cents; uma transação e um evento, sem duplicação.
- Suite Vitest: **4 passed (4)**; ficheiro Stripe real: **1 passed**.

A mensagem de unique constraint no replay é o conflito esperado ao tentar inserir novamente a chave única do evento; o handler respondeu 200 e a reconciliação posterior confirmou um único evento e uma única transação.

**F4-S2: PASS — 9/9** (A1-A5: 5/5; B1+B2a/B2b/B2c: 4/4).  
O job dedicado Stripe está verde. À data desta actualização, o workflow CI completo ainda estava em execução; o estado global do workflow não é aqui declarado como SUCCESS.

## B3 e B4 — GAPs pós-commercial

Decisão de Sandro: **P2=C — pós-commercial; não implementar nesta fase**.

- B3 — Refund Stripe desactivado: endpoint `src/app/api/stripe/refund/route.ts` responde HTTP 409 deliberadamente (`REFUNDS_TEMPORARILY_DISABLED`). [Issue #61](https://github.com/smpsandro1239/Aldeias_Games/issues/61).
- B4 — Chargeback Stripe sem fluxo identificado/implementado. [Issue #62](https://github.com/smpsandro1239/Aldeias_Games/issues/62).

Ambos permanecem GAP-P2 documentados e não bloqueiam a conclusão funcional do escopo de refund/chargeback nesta fase. Manter refund fail-closed. Não implementar B3/B4 agora.

## Estado formal

**F4-S2 = PASS — 9/9 testes executados e aprovados.**

| Bloco | Testes | Estado |
|---|---:|---|
| A | A1-A5 | 5/5 PASS |
| B | B1 | PASS |
| B | B2a/B2b/B2c | PASS (3/3) |
| GAP | B3 refund | #61 — P2 pós-commercial |
| GAP | B4 chargeback | #62 — P2 pós-commercial |

A contagem final, quando B1/B2 forem executados, será **9 testes** (5 do bloco A + 1 B1 + 3 B2a/B2b/B2c), não 8; a tabela original de handoff subcontava um teste.

### Próximo passo

F4-S2 está fechada. B3 refund (#61) e B4 chargeback (#62) permanecem GAP-P2 pós-commercial, conforme decisão de produto. Pode avançar-se para o handoff F4-S3.
