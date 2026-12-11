# F4-1 — Inventário financeiro de produtores, identidades e consumidores

- Data de levantamento: 11/12/2026
- Branch: `main`
- Commit de referência do levantamento: `ded28f4db9f07b0cb4ead0fbafa22f33f4abd10d`
- Schema consultado: `prisma/schema.prisma` (fonte de verdade; `schema.postgres.prisma` é gerado e não é fonte independente).
- Estado: mapa estático de fluxos runtime, entidades, identidades e pontos de leitura.
- Âmbito: movimentos em cêntimos, saldos operacionais, operações pendentes/confirmadas, pagamentos externos e documentos que identificam essas operações.
- Seeds, fixtures e testes não são contabilizados como produtores runtime.

## 1. Convenções de leitura

- **Identidade financeira canónica** identifica a operação económica de origem. Quando existe apenas uma identidade técnica de transporte (por exemplo, webhook event ID), isso é explicitado.
- **Protecção contra duplicação** descreve apenas o mecanismo visível no código/schema consultado; não significa que toda a cadeia externa esteja reconciliada.
- **Consumidor** é o endpoint/serviço que consulta o registo ou saldo posteriormente; interfaces que apenas formatam esses dados são indicadas quando identificadas.
- `Transacao`, `VendedorCashboxTransaction` e `VaultTransaction` são registos diferentes. Não se somam sem regra de natureza e estado.
- `PedidoCarregamento`, `PedidoDepositoCofre`, `EntregaSaldo`, `PosOperation` e `WebhookEvent` identificam intenções/transições/eventos; não são automaticamente movimentos liquidados.

## 2. Matriz de eventos financeiros

| Evento | Origem / produtor do movimento | Efeitos financeiros persistidos | Persistência | Identidade financeira canónica | Idempotência / protecção explícita | Consumidores identificados |
|---|---|---|---|---|---|---|
| Participação paga por saldo | `src/app/api/participacoes/post-handler.ts` | Débito `User.saldoCents`; `Transacao` tipo `pagamento_jogo`; pode emitir cashback; cria `Participacao`; em venda a dinheiro, afecta caixa em ramo distinto | Transacção Prisma interactiva; claim de stock e efeitos financeiros no mesmo callback transaccional | `PosOperation.id` para pedido POS; chave natural de negócio é a(s) `Participacao.id`; a referência do movimento usa actualmente `jogo.id` em ramos de pagamento por saldo | `Idempotency-Key` persistida em `PosOperation(scope,key)`, com `requestHash`; unicidade composta; débito condicional por saldo. O movimento não tem sempre `clientRequestId` próprio | `GET /api/wallet` e endpoints de carteira; `GET /api/vendedor/cashbox`; detalhe/histórico de participações; relatórios e totais de jogo/evento |
| Participação paga por dinheiro / vendedor | `src/app/api/participacoes/post-handler.ts` | Incremento `VendedorCashbox.saldoCents`; `VendedorCashboxTransaction(RECEBIDO_DO_JOGADOR)`; participação e totais de jogo | Mesma transacção interactiva que cria participação e reclama a operação POS | `PosOperation.id`; `Participacao.id` (o movimento de caixa referencia a primeira participação do lote) | `PosOperation(scope,key)` + hash e claim de stock. `VendedorCashboxTransaction` não declara unicidade de `referencia` | `GET /api/vendedor/cashbox`; resumo/reconciliação de caixa; fluxo de depósito no cofre |
| Aposta debitada da carteira | `src/app/api/apostas/route.ts` | Débito de `User.saldoCents`; `Transacao(pagamento_jogo)`; registo `Aposta`; possível crédito e `Transacao(cashback)` | Transacção Prisma para débito/movimento/aposta/cashback | `Aposta.id` para a aposta; a referência do movimento observado é `jogoId`, não a identidade individual da aposta | Débito condicional por saldo; não foi identificada chave idempotente persistida própria neste endpoint no trecho inspeccionado | Consultas/listagens de apostas e jogo; carteira/histórico de transacções; relatórios do jogo |
| Stripe — Checkout de participação | `src/app/api/pagamentos/stripe/route.ts` cria operação/Checkout; `src/app/api/stripe/webhook/route.ts` confirma | Reserva/estado da participação; após confirmação, `Transacao(pagamento_jogo)` com valor negativo; totais do jogo/evento; cashback em ramo aplicável | Confirmação de participação, movimento e totais agrupados em transacção Prisma | Identidade económica: `paymentOperationId` na reserva; identidade de cobrança liquidada: `Stripe Checkout Session.id`; referência de ledger `STRIPE:<session.id>` | `Idempotency-Key` + `PosOperation(scope,key)` para criação; `WebhookEvent(provider,eventId)` único + leaseToken/fencing; validação de estado, moeda e montante; verificação de ledger na repetição | `GET /api/wallet`; histórico de participações; totais de jogo/evento; reconciliação de pagamentos por referências Stripe |
| Stripe — carregamento de carteira | `src/app/api/pagamentos/stripe/route.ts`; confirmação em `stripe/webhook/route.ts` | `Transacao(carregamento_saldo)` pendente e posterior crédito `User.saldoCents); estado da transacção actualizado | Criação da intenção e confirmação em transacções Prisma; confirmação via webhook | `paymentOperationId` interno; `Stripe Checkout Session.id` e `Stripe event.id` como identidades externas distintas | `Idempotency-Key` + `PosOperation`; chave Stripe da sessão; `WebhookEvent(provider,eventId)` único e fencing; validação de valor/moeda | `GET /api/wallet`; histórico de `Transacao`; detalhes do carregamento |
| Stripe — expiração/falha de Checkout | `src/app/api/stripe/webhook/route.ts` | Participação/reserva cancelada ou `Transacao` de carregamento marcada falhada; sem crédito de carteira | Transição condicional/serviço de cancelamento; actualização de estado | `paymentOperationId` + `Stripe event.id` | `WebhookEvent` único + fencing; actualização condicionada a estado pendente | Estado da participação/carregamento; carteira e histórico de transacções |
| Stripe — refund / disputa / chargeback | `POST /api/stripe/refund` está fail-closed; o switch de webhook inspeccionado não trata eventos de refund/dispute | Não há fluxo runtime activo de refund Stripe demonstrado; `ledger.ts` contém helper genérico `reembolsar/chargeback`, não integração Stripe | Endpoint responde HTTP 409; helper de compensação usa transacção fornecida pelo chamador | Se invocado manualmente: `Transacao` original `id`; default `clientRequestId=estorno:<originalId>:<tipo>`. Identidade externa Stripe refund/dispute não integrada no fluxo inspeccionado | Helper procura `(userId,clientRequestId)`; endpoint Stripe bloqueia a operação. O helper calcula estorno integral do original | Carteira/histórico `Transacao`; não existe consumidor operacional de refund Stripe identificado |
| MB WAY — participação | `src/app/api/pagamentos/mbway/route.ts` cria associação/reserva; `src/app/api/mbway/webhook/route.ts` confirma | Participação concluída; `Transacao(pagamento_jogo)`; totais jogo/evento; cashback, quando aplicável | Confirmação financeira dentro de transacção Prisma; callback valida montante e reserva | Identidade interna `internalReference` associada à participação; identidade externa `transactionId`; movimento usa `MBWAY:<transactionId>` | `Idempotency-Key` + `PosOperation` para carregamentos; referência interna na participação; `WebhookEvent(provider,eventId)` e fencing; CAS de estado; ledger verificado em repetição | Participações; carteira/histórico; totais de jogo/evento; reconciliação por referência interna/fornecedor |
| MB WAY — carregamento de carteira | `src/app/api/pagamentos/mbway/route.ts`; confirmação em `mbway/webhook/route.ts` | `Transacao(carregamento_saldo)` pendente/processando/concluída; crédito `User.saldoCents` | Criação e confirmação em transacções Prisma; claim condicional de estado | `internalReference` gerada pela aplicação; `transactionId` e `providerReference` do fornecedor; `PosOperation.id` para pedido idempotente | `Idempotency-Key` + `PosOperation(scope,key)`; CAS pendente→processando; `WebhookEvent` único + fencing; callback valida montante | Carteira; histórico de carregamentos; `Transacao` e reconciliação de callbacks |
| Carregamento presencial confirmado por vendedor | `src/app/api/carregamento/[id]/route.ts` | Crédito `User.saldoCents`; `VendedorCashbox.saldoCents); `VendedorCashboxTransaction(RECEBIDO_DO_JOGADOR)`; pedido marcado confirmado | Transacção Prisma com claim condicional de `PedidoCarregamento` | `PedidoCarregamento.id`; `clientRequestId` do pedido quando fornecido | `PedidoCarregamento.updateMany` condicional; unicidade `(userId,clientRequestId)`; referência do movimento de caixa = pedido.id, sem unique no modelo de movimento | Carteira; histórico de carregamentos; caixa do vendedor; resumo/reconciliação de caixa |
| Carregamento confirmado por administrador | `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts` e ramo administrativo de `pedidos-carregamento/route.ts` | Crédito `User.saldoCents`; `Transacao(carregamento_saldo)`; pedido actualizado | Transacção Prisma e claim condicional do pedido | `PedidoCarregamento.id`; `clientRequestId` propagado para `Transacao` no handler dedicado | Claim por estado e unicidade `(userId,clientRequestId)` em pedido/transacção quando a chave existe | Carteira; histórico de carregamentos; transacções |
| Ajuste administrativo de carteira | `src/app/api/wallet/adjust/route.ts` | Incremento/decremento `User.saldoCents`; `Transacao`; auditoria | Transacção Prisma; movimento e resposta idempotente guardados juntos | `PosOperation.id` / `scope+Idempotency-Key`; para movimento de ajuste, referência pode ser utilizador | Chave opcional em alguns ramos; quando fornecida, `PosOperation` única + `requestHash`; débito condicional por saldo | `GET /api/wallet`; histórico de transacções; auditoria administrativa |
| Comissão de vendedor | `src/app/api/admin/vendedores/route.ts` | Incremento `User.comissaoTotalCents`; `Transacao(comissao)`; estado/registo da venda | Transacção Prisma | `COMISSAO:<venda.id>`; `Venda.id` é a origem canónica | Pesquisa prévia por `tipo+referencia` e movimento com referência determinística; a referência não tem constraint unique declarada no schema | Carteira/histórico do vendedor; resumo de comissões; relatórios administrativos |
| Bónus/meta de vendedor | Ramo administrativo de comissões / registo de bónus | `Transacao(bonus_meta)` e, conforme ramo, `User.comissaoTotalCents` ou valor de bónus | A confirmar por cada ramo de atribuição | Identidade de venda/meta ou referência de bónus; não foi localizada uma chave canónica universal no schema | Depende do ramo; não há unique global por referência no modelo `Transacao` | Resumo de comissões e histórico de carteira |
| Entrega de saldo — solicitação | `src/lib/solicitar-entrega-saldo.ts` | Cria `EntregaSaldo` em estado solicitado; reserva/valida saldo disponível do vendedor | Transacção Prisma do chamador | `EntregaSaldo.id` | ID primário identifica o pedido; não existe chave idempotente de cliente/unique por pedido no schema | Listagens e detalhe de entregas de saldo; dashboards de vendedor/admin |
| Entrega de saldo — conclusão | `src/lib/entrega-saldo.ts` | Débito carteira do vendedor; crédito carteira do admin; duas `Transacao` relacionadas pela referência; estado da entrega concluído | Transacção Prisma do chamador; claim condicional da transição | `EntregaSaldo.id` | Claim por estado com `updateMany`; as transacções usam referências da entrega, mas não há constraint unique universal por referência | Carteiras dos dois utilizadores; histórico de transacções; listagens de entregas |
| Depósito caixa→cofre | `src/lib/cofre-deposit.ts` | Débito `VendedorCashbox.saldoCents`; crédito `Vault.saldoCents`; movimentos de caixa e cofre; pedido de depósito | Transacção Prisma; confirmação usa claim condicional e débito condicional | `PedidoDepositoCofre.id` | Claim condicional por estado; `VaultTransaction.referencia` e `VendedorCashboxTransaction.referencia` recebem pedido.id; sem unique por referência nos modelos | `GET /api/vendedor/cashbox`; resumo/listagem/reconciliação do cofre; histórico de depósitos |
| Depósito de prémio ao cofre (pedido) | `src/app/api/participacoes/[id]/claim-premio/route.ts` | Marca participação como prémio entregue e cria `PedidoDepositoCofre` pendente; não movimenta caixa/cofre nesse instante | Transacção Prisma com claim condicional de `Participacao.premioEntregue` | `Participacao.id` para o direito ao prémio; `PedidoDepositoCofre.id` para a instrução de depósito | Claim condicional `premioEntregue=false`; pedido não tem unique por participação nem campo explícito de idempotência | Histórico da participação; pedidos de depósito/cofre; notificações |
| Levantamento do cofre | `src/lib/cofre-withdrawal.ts` | Cria `VaultTransaction(levantamento)`; no passo de aprovação/conclusão debita `Vault.saldoCents` | Transacções Prisma do chamador; claim e débito condicional | `VaultTransaction.id` | Claim condicional por estado e débito com saldo suficiente; sem chave idempotente de negócio adicional no modelo | Resumo/listagem do cofre; histórico de movimentos do cofre |
| Prémio convertido em carteira | `src/app/api/admin/convert-prize/route.ts` | Marca participação entregue; crédito `User.saldoCents`; `Transacao(premio_dinheiro)` | Uma transacção Prisma | `Participacao.id` (referência da transacção); a transacção tem ID próprio | Claim condicional `premioEntregue=false`; sem `clientRequestId` no movimento | Carteira/histórico; detalhe da participação; relatório de prémios |
| Prémio raspadinha — carteira / jogar novamente | `src/app/api/participacoes/[id]/claim-premio/route.ts` | Crédito carteira e `Transacao(premio_dinheiro)`; marca prémio entregue | Transacção Prisma com claim condicional | `Participacao.id` | Claim `premioEntregue=false`; movimento usa referência da participação, sem unique por referência | Carteira/histórico; detalhe da participação |
| Prémio raspadinha — pagamento pela caixa | `src/app/api/participacoes/[id]/claim-premio/route.ts` | Débito `VendedorCashbox.saldoCents`; `VendedorCashboxTransaction(PAGO_AO_JOGADOR)`; marca prémio entregue | Transacção Prisma com claim condicional e verificação de saldo | `Participacao.id` | Claim `premioEntregue=false`; movimento de caixa referencia participação, sem unique por referência | Caixa do vendedor; histórico de prémios/participação; reconciliação de caixa |
| Prémio raspadinha — destino cofre | `src/app/api/participacoes/[id]/claim-premio/route.ts` | Cria pedido de depósito; movimento de cofre só na confirmação do depósito | Transacção Prisma com claim condicional da participação | `Participacao.id` → `PedidoDepositoCofre.id` | Claim da participação; sem unique de pedido por participação | Pedidos de depósito; resumo do cofre; participação |
| Prémio Euromilhões | `src/app/api/euromilhoes/grelhas/[id]/sortear/route.ts` | Crédito `User.saldoCents`; `Transacao(premio_dinheiro)`; estado do sorteio/grellha | Transacção Prisma no ramo de crédito | `Grelha.id` / registo vencedor associado; a referência concreta deve ser lida no handler completo | Claim/estado de sorteio e unicidade dependente do registo de grelha; `Transacao` não tem unique por referência | Carteira/histórico; grelha e histórico do sorteio |
| Estorno / reembolso interno de participação | `src/app/api/participacoes/[id]/cancelar/route.ts` + `src/lib/ledger.ts` | Movimento compensatório negativo do original e ajuste de `User.saldoCents`; estado da participação reembolsado | Transacção Prisma que envolve leitura do original, compensação, saldo e participação | `Transacao original.id`; default `estorno:<originalId>:ESTORNO` em `clientRequestId` | Procura prévia por `(userId,clientRequestId)`; unique composta no schema; claim de estado da participação. Caminho legado sem original usa `estorno-part:<participacao.id>` | Carteira/histórico; detalhe e estado da participação |
| Estorno / reembolso / chargeback via helper | `src/lib/ledger.ts` (`estornar`, `reembolsar`, `chargeback`) | Cria `Transacao` de compensação com `movimentoOriginalId`; ajusta `User.saldoCents`; audit log opcional | Requer `Prisma.TransactionClient` ou cliente Prisma passado pelo chamador | `Transacao original.id` + tipo de movimento; `clientRequestId` determinístico por omissão | Unicidade `(userId,clientRequestId)` e relação `movimentoOriginalId`; helper devolve duplicado existente. O helper usa valor integral do original | Carteira/histórico e cadeia `Transacao.compensacoes`; auditoria |
| Chargeback do fornecedor | Não foi localizado handler runtime que processe evento Stripe de disputa/chargeback; helper genérico existe em `ledger.ts` | Sem efeitos externos de chargeback demonstrados | Não aplicável no fluxo runtime inspeccionado | Identidade Stripe de disputa/pagamento não ligada ao helper no webhook inspeccionado | Não existe protecção integrada de duplicação fornecedor→ledger demonstrada | Não foi identificado consumidor operacional de chargeback |

## 3. Identidades persistidas no schema

| Entidade | Chave/identidade disponível | Constraint relevante |
|---|---|---|
| `Transacao` | `id`; `userId+clientRequestId`; `movimentoOriginalId`; `referencia` | Unique composta `(userId,clientRequestId)`; índices em user, tipo, data e movimento original; referência simples não é unique |
| `PosOperation` | `id`; `scope+key`; `requestHash` | Unique `(scope,key)` |
| `WebhookEvent` | `provider+eventId`; `leaseToken` | Unique `(provider,eventId)` |
| `Participacao` | `id`; `referenciaPagamento` | Referência de pagamento indexável por consulta, não unique no modelo |
| `PedidoCarregamento` | `id`; `userId+clientRequestId`; `requestHash` | Unique composta `(userId,clientRequestId)` |
| `EntregaSaldo` | `id` | Sem chave idempotente composta declarada |
| `PedidoDepositoCofre` | `id`; referências JSON opcionais | Sem unique por operação de depósito |
| `VendedorCashboxTransaction` | `id`; `referencia` opcional | Sem unique por referência |
| `VaultTransaction` | `id`; `referencia` opcional | Sem unique por referência |
| `Venda` | `id` | ID primário; sem chave de idempotência no modelo |
| `Comissao` | `id`; `vendedorId` | Unique por vendedor na configuração; não é identidade de cada comissão/venda |

## 4. Consumidores e leituras financeiras identificadas

| Consumidor / leitura | Dados lidos | Origem |
|---|---|---|
| Carteira do utilizador | `User.saldoCents`, movimentos `Transacao` | `src/app/api/wallet/route.ts` e endpoints de histórico |
| Caixa do vendedor | `VendedorCashbox.saldoCents`, `VendedorCashboxTransaction` | `src/app/api/vendedor/cashbox/route.ts` |
| Resumo/listagem do cofre | `Vault.saldoCents`, `VaultTransaction`, pedidos | rotas `src/app/api/**/cofre/**` e serviços de cofre |
| Histórico de carregamentos | `PedidoCarregamento`, `Transacao` | rotas de carregamento e carteira |
| Histórico de entregas | `EntregaSaldo` e respectivos estados | rotas de entrega de saldo |
| Histórico de participação/prémio | `Participacao`, `AlteracaoParticipacao`, `Transacao` por referência | rotas de participação e reclamação de prémios |
| Resumo de comissões | `User.comissaoTotalCents`, `Transacao(comissao)`, `Venda` | `src/app/api/admin/vendedores/route.ts` e dashboards administrativos |
| Totais do jogo/evento | `Jogo.totalAngariado`, `Evento.totalAngariado`, participações | rotas de jogo/evento, dashboards e relatórios |
| Estado do pagamento externo | `WebhookEvent`, `Transacao`, `Participacao` | handlers Stripe e MB WAY; reconciliação por referências |

## 5. Referências de código consultadas

- `prisma/schema.prisma`
- `src/app/api/participacoes/post-handler.ts`
- `src/app/api/apostas/route.ts`
- `src/app/api/pagamentos/stripe/route.ts`
- `src/app/api/stripe/webhook/route.ts`
- `src/app/api/pagamentos/mbway/route.ts`
- `src/app/api/mbway/webhook/route.ts`
- `src/app/api/pedidos-carregamento/route.ts`
- `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts`
- `src/app/api/carregamento/[id]/route.ts`
- `src/app/api/wallet/adjust/route.ts`
- `src/app/api/admin/vendedores/route.ts`
- `src/lib/solicitar-entrega-saldo.ts`
- `src/lib/entrega-saldo.ts`
- `src/lib/cofre-deposit.ts`
- `src/lib/cofre-withdrawal.ts`
- `src/app/api/participacoes/[id]/claim-premio/route.ts`
- `src/app/api/admin/convert-prize/route.ts`
- `src/app/api/euromilhoes/grelhas/[id]/sortear/route.ts`
- `src/app/api/participacoes/[id]/cancelar/route.ts`
- `src/lib/ledger.ts`
- `src/app/api/stripe/refund/route.ts`

## 6. Limites de cobertura documental

Este documento regista o mapa estático dos caminhos runtime de escrita/leitura identificados na branch e os campos de identidade presentes no schema. Não inclui dados de produção, não executa fluxos, não valida resultados em runtime e não constitui aprovação contabilística. Seeds, scripts históricos, fixtures e testes foram excluídos da matriz de produtores runtime. Nenhuma alteração a código, schema ou dados foi feita para produzir este inventário.
