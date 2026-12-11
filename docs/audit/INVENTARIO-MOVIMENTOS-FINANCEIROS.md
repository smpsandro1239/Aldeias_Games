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
| Entrega de saldo — confirmação | `src/lib/entrega-saldo.ts`, chamado por `PATCH /api/admin/entregas-saldo` | Na acção `confirmar`: débito `User.saldoCents` do vendedor; crédito `User.saldoCents` do admin; duas `Transacao` (`transferencia_vendedor_admin` e `recebimento_vendedor`) com `dadosAdicionais.entregaId`; `EntregaSaldo.estado` passa de `solicitado` para `confirmado` | Handler abre `prisma.$transaction`; helper recebe `Prisma.TransactionClient`; claim, saldos, dois movimentos, AuditLog e leitura final ficam na mesma transacção | Identidade do pedido/operação económica: `EntregaSaldo.id`; não existe chave técnica separada no modelo | Claim condicional `updateMany({where:{id,estado:'solicitado'}})`; se falhar, lança `ENTREGA_JA_PROCESSADA`; rollback cobre estado e movimentos. Não existe unique por `dadosAdicionais.entregaId` nem por `referencia` nos movimentos | Carteiras dos dois utilizadores; histórico de `Transacao`; listagens de entregas |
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

## 2.1. Reconciliação específica — EntregaSaldo

A leitura directa de `src/lib/entrega-saldo.ts`, dos dois handlers chamadores e de `prisma/schema.prisma` corrige a descrição anterior:

| Acção | Transição persistida | Produz movimentos financeiros? | Efeitos observados |
|---|---|---|---|
| `confirmar` | `solicitado → confirmado` | **Sim** | Debita o vendedor, credita o admin e cria duas `Transacao`. Ambas guardam `dadosAdicionais.entregaId = EntregaSaldo.id`. |
| `rejeitar` | `solicitado → cancelado` | **Não** | Altera estado e cria AuditLog. |
| `concluir` | `confirmado → concluido` | **Não** | Fecha o estado e cria AuditLog; não cria movimentos nem altera saldos. |

**Identidades observadas:**

- Identidade económica do pedido: `EntregaSaldo.id` (ID do registo que representa a entrega).
- Identidade técnica separada: **NÃO COMPROVADO** — o modelo não contém uma chave técnica adicional para esta operação.
- Identidade de reconciliação dos dois movimentos: `Transacao.dadosAdicionais.entregaId`, igual a `EntregaSaldo.id`.
- Identidade de idempotência: não existe chave idempotente persistida própria; a protecção efectiva é o claim condicional sobre `EntregaSaldo.id + estado de origem`.
- Persistência: `Transacao.userId`, `tipo`, `valorCents`, `estado` e `dadosAdicionais.entregaId`; o modelo `Transacao` não declara unique para `dadosAdicionais.entregaId` nem para `referencia`.

**Fronteira transaccional comprovada:**

- `src/app/api/admin/entregas-saldo/route.ts` executa `prisma.$transaction((tx) => processarTransicaoEntregaSaldo(tx, ...))`.
- `processarTransicaoEntregaSaldo` recebe `Prisma.TransactionClient`; não abre transacção própria.
- O claim, os dois saldos, os dois movimentos, o AuditLog e a leitura final são executados através de `tx`.
- A solicitação segue o mesmo padrão: `src/app/api/vendedor/entrega-saldo/route.ts` abre `prisma.$transaction` e passa `tx` a `solicitarEntregaSaldo`; o helper também recebe `Prisma.TransactionClient` e não abre transacção.
- A prevenção de duplicação da confirmação depende do claim de estado dentro da transacção, não de uma constraint única nos movimentos.

**Evidência consultada (branch `main`, snapshot desta revisão):**

- `src/lib/entrega-saldo.ts` — blob `13eeada4fb039b4f3e6bad5426567899ae5384e2`.
- `src/lib/solicitar-entrega-saldo.ts` — blob `b074d83d1ab6a75740acf0cbd5b53936bdfe715f`.
- `src/app/api/admin/entregas-saldo/route.ts` — blob `dc4662832ff0bc5f75e505cec05966dc82ab97c4`.
- `src/app/api/vendedor/entrega-saldo/route.ts` — blob `80d3fd565ad9fe6854caba5cd16e341ac4b18574`.
- `prisma/schema.prisma` — blob `a731d7258d78423b6f446bd7e37f0bf342d01ea6`.

## 2.2. Matriz das três identidades — estado da revisão

A matriz abaixo separa identidade económica, técnica, reconciliação e mecanismo de idempotência. EntregaSaldo foi reconciliado directamente com helper, chamadores e schema. Stripe, MB WAY, carregamentos, comissões, caixa/cofre e compensações receberam nesta passagem uma actualização parcial baseada nos handlers/helpers e constraints consultados; os campos marcados `NÃO COMPROVADO` continuam por demonstrar. Participações, apostas e bónus/metas permanecem por reconciliar individualmente.

| Domínio | Identidade económica | Identidade técnica | Identidade de reconciliação | Idempotência observada | Persistência |
|---|---|---|---|---|---|
| Participações | NÃO COMPROVADO nesta revisão | NÃO COMPROVADO nesta revisão | NÃO COMPROVADO nesta revisão | NÃO COMPROVADO nesta revisão | `Participacao` / `Transacao`; rever handler e constraints |
| Apostas | NÃO COMPROVADO nesta revisão | NÃO COMPROVADO nesta revisão | NÃO COMPROVADO nesta revisão | NÃO COMPROVADO nesta revisão | `Aposta` / `Transacao`; rever handler e constraints |
| Stripe — Checkout/participação e carregamento | `paymentOperationId` identifica a operação interna/reserva; `Checkout Session.id` identifica a cobrança liquidada | `Idempotency-Key` + `PosOperation(scope,key)` na criação; `WebhookEvent(provider,eventId)` com leaseToken/fencing no callback | Participação: `Transacao.referencia = STRIPE:<session.id>`; carregamento: `Transacao.referencia = session.id` após confirmação | `PosOperation` unique `(scope,key)`; `WebhookEvent` unique `(provider,eventId)`; CAS da reserva e verificação do ledger em replay. `event.id` identifica o evento, não a cobrança | `PosOperation`, `WebhookEvent`, `Participacao.referenciaPagamento`, `Transacao`, `User.saldoCents`; rotas Stripe e webhook |
| MB WAY — participação/carregamento | `internalReference` liga a reserva interna à operação; `transactionId` identifica a transacção do fornecedor | `WebhookEvent.eventId`; se ausente, o handler usa `${transactionId}:${status}`; `PosOperation(scope,key)` para pedido idempotente quando aplicável | Participação: `Transacao.referencia = MBWAY:<transactionId>` e referência interna na `Participacao`; carregamento: registo interno localizado pela referência, com referências do fornecedor persistidas nos dados da operação | `WebhookEvent(provider,eventId)` unique + fencing; claim/CAS da operação pendente; validação do montante e verificação do ledger em repetição | `WebhookEvent`, `Participacao`, `Transacao`, `PosOperation`; rota MB WAY, webhook e schema |
| Carregamentos — canais distintos | Pedido presencial: `PedidoCarregamento.id`; Stripe: `paymentOperationId`; MB WAY: `internalReference` | `clientRequestId` quando fornecido; Stripe/MB WAY usam `PosOperation(scope,key)` na criação e `WebhookEvent` nos callbacks | Pedido presencial: `VendedorCashboxTransaction.referencia = PedidoCarregamento.id`; admin: `Transacao` e `PedidoCarregamento`; Stripe: `session.id`; MB WAY: referência interna/fornecedor | Claim condicional por estado; unique `(userId,clientRequestId)` quando fornecido; `PosOperation` unique `(scope,key)`; webhooks unique por evento | `PedidoCarregamento`, `Transacao`, `VendedorCashbox`, `VendedorCashboxTransaction`, `PosOperation`, `WebhookEvent` |
| Comissões | `Venda.id` é a origem económica da comissão | NÃO COMPROVADO — não existe chave técnica dedicada observada | `Transacao.referencia = COMISSAO:<venda.id>` e `dadosAdicionais.sourceTransacaoId = venda.id` | Pesquisa prévia por `tipo+referencia` antes do incremento/criação; sem constraint unique sobre `referencia`, pelo que a exclusão mútua concorrente não fica provada pelo schema | `Venda`, `Comissao`, `User.comissaoTotalCents`, `Transacao`; `src/app/api/admin/vendedores/route.ts` e schema |
| Bónus/metas | NÃO COMPROVADO — produtor e regra económica exacta não isolados nesta passagem | NÃO COMPROVADO | NÃO COMPROVADO | NÃO COMPROVADO — não atribuir ao mecanismo de comissões sem prova do ramo específico | `Comissao.bonusMetaCents`, `Transacao(tipo=bonus_meta)`; handler/ramo exacto ainda por reconciliar |
| Prémios — destinos carteira/caixa/cofre | Carteira/caixa: `Participacao.id`; Euromilhões: `Grelha.id`/registo vencedor, identidade exacta a confirmar no handler | NÃO COMPROVADO — sem chave técnica dedicada demonstrada para todos os ramos | Referência do movimento à participação nos ramos raspadinha; para cofre, `Participacao.id` origina `PedidoDepositoCofre.id`; Euromilhões requer confirmação da referência exacta | Claim condicional `premioEntregue=false` ou estado do sorteio; sem unique universal por referência/movimento | `Participacao`, `Transacao`, `VendedorCashboxTransaction`, `PedidoDepositoCofre`, `VaultTransaction`, grelha/sorteio |
| Entregas de saldo | `EntregaSaldo.id` | NÃO COMPROVADO — sem chave técnica separada no modelo | `Transacao.dadosAdicionais.entregaId` | Claim condicional `id + estado` dentro da transacção; sem unique por movimento | `EntregaSaldo`, duas `Transacao`, `AuditLog` |
| Caixa do vendedor | A operação de origem varia: `PedidoCarregamento.id`, `Participacao.id` (prémio) ou `PedidoDepositoCofre.id` (depósito/levantamento conforme ramo) | NÃO COMPROVADO — `VendedorCashboxTransaction` não tem chave idempotente própria | `VendedorCashboxTransaction.referencia` recebe o ID do pedido/participação nos produtores observados | Claims/estados dos recursos de origem; sem unique sobre `referencia` no modelo de movimento | `VendedorCashbox.saldoCents`, `VendedorCashboxTransaction.valorCents/referencia`; produtores em carregamentos, POS e prémios |
| Cofre | `PedidoDepositoCofre.id` identifica a instrução económica de depósito | NÃO COMPROVADO — `VaultTransaction` não declara chave idempotente própria | `VaultTransaction.referencia = PedidoDepositoCofre.id` | Claim condicional `estado='pendente'` no helper transaccional; sem unique por `referencia` no modelo `VaultTransaction` | `PedidoDepositoCofre`, `Vault.saldoCents`, `VaultTransaction`; `src/lib/cofre-deposit.ts` e rotas de confirmação |
| Estornos | `Transacao` original identificada por `originalId` | `clientRequestId` explícito ou default `estorno:<originalId>:<tipoMovimento>` | `Transacao.movimentoOriginalId = original.id` | Procura por `(userId,clientRequestId)`; schema unique composto `(userId,clientRequestId)` | `Transacao.id`, `movimentoOriginalId`, `clientRequestId`, `tipoMovimento`; `src/lib/ledger.ts` |
| Reembolsos | Helper genérico: `Transacao` original (`originalId`); reembolso Stripe externo não integrado | Helper: `clientRequestId` explícito ou `estorno:<originalId>:REEMBOLSO`; identidade Stripe refund: NÃO COMPROVADO | Helper: `movimentoOriginalId`; não há movimento runtime por reembolso Stripe demonstrado | Helper usa unique `(userId,clientRequestId)`; `POST /api/stripe/refund` responde 409 antes de chamar Stripe | `Transacao`; `src/lib/ledger.ts`, `src/app/api/stripe/refund/route.ts`; sem consumidor Stripe activo provado |
| Chargebacks | Helper genérico: `Transacao` original (`originalId`); evento/disputa Stripe não integrado no webhook observado | Helper: `clientRequestId` explícito ou `estorno:<originalId>:CHARGEBACK`; identidade externa do fornecedor: NÃO COMPROVADO | Helper: `movimentoOriginalId`; sem movimento runtime de chargeback Stripe demonstrado | Helper usa unique `(userId,clientRequestId)`; não existe consumidor operacional de chargeback identificado | `Transacao`; `src/lib/ledger.ts`; webhook Stripe inspeccionado não trata eventos de disputa/chargeback |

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


## 7. Estado da reconciliação final F4-1

- EntregaSaldo: correcção documental aplicada e reconciliada com helper, handlers chamadores e schema no snapshot indicado acima.
- Stripe, MB WAY, carregamentos, comissões, prémios, caixa, cofre, estornos, reembolsos e chargebacks: matriz parcialmente alinhada com os handlers/helpers/schema consultados; permanecem identidades, consumidores e/ou fronteiras transaccionais por confirmar nos ramos indicados como `NÃO COMPROVADO`.
- Participações e apostas: revisão individual ainda pendente; bónus/metas: produtor e regra económica exacta ainda não isolados.
- Os valores `NÃO COMPROVADO` são lacunas explícitas, não identidades inferidas.
- Divergências documento ↔ código ↔ schema ↔ helpers: **não é possível declarar zero nesta passagem**.
- F4-1: **PENDENTE**.
- F4-2: **BLOQUEADO**.
- Âmbito desta alteração: exclusivamente este documento. Código, schema, migrations, testes e dados não foram alterados.
