# Inventário de produtores e consumidores de movimentos financeiros

- Data: 04/12/2026
- Estado: inventário estático parcial, baseado em pesquisa no código da branch main
- HEAD de referência consultado: `a570eb54529bef2225b9c363e6ae5046ef3e07cb`
- Não é prova de cobertura exaustiva: pesquisa textual pode não encontrar wrappers, SQL raw, aliases Prisma ou caminhos indirectos.
- Não altera o estado de comercialização: continua bloqueado.

## 1. Modelos persistidos identificados

### Carteira / movimento legado
- `User.saldo: Float`
- `Transacao.valor: Float`
- `Transacao.tipo: TipoTransacao`
- `Transacao.referencia`, `clientRequestId`, `requestHash`, `metodoPagamento`, `estado`, `dadosAdicionais`
- `Transacao` tem unicidade `(userId, clientRequestId)`; não existe ligação formal universal a movimento original/compensação nem partidas contabilísticas.
- Tipos observados: deposito, levantamento, cashback, pagamento_jogo, premio_dinheiro, comissao, bonus_meta, carregamento_saldo, transferencia_vendedor_admin, recebimento_vendedor, saldo_inicial.

### Caixa física de vendedor
- `VendedorCashbox.saldo: Float`
- `VendedorCashboxTransaction.valor: Float`, tipo, referência opcional, autor e timestamp.
- Tipos: RECEBIDO_DO_JOGADOR, DEPOSITADO_NO_COFRE, LEVANTAMENTO_COFRE, PAGO_AO_JOGADOR.
- Não foi identificada uma chave idempotente/única por operação no modelo apresentado.

### Cofre da aldeia
- `Vault.saldo: Float`
- `VaultTransaction.valor: Float`, tipo, referência, estado, autor/aprovador e timestamps.
- Tipos: deposito, levantamento, transferencia.
- Não foi identificada uma chave idempotente/única por operação no modelo apresentado.

### Operações de negócio associadas
- `Participacao.valorPago: Float`, método, estado, referência de pagamento, data e proveniência.
- `Jogo.totalAngariado`, `totalParticipacoes`, `stockAtual` e agregados de evento são contadores/totais de negócio, não substitutos do diário.
- `PedidoCarregamento`, `PedidoDepositoCofre`, `VaultTransaction`, `PosOperation` e `WebhookEvent` representam intenções, pedidos, operações idempotentes ou eventos; não devem ser somados indiscriminadamente como dinheiro liquidado.

## 2. Produtores de movimentos de carteira identificados

A pesquisa `tx.transacao.create` / `transacao.create({` encontrou os seguintes pontos de escrita relevantes:

| Caminho | Operações identificadas na pesquisa | Nota |
|---|---|---|
| `src/app/api/participacoes/route.ts` | pagamento_jogo e cashback | compra paga por saldo; também suporta outros métodos e ramos |
| `src/app/api/apostas/route.ts` | pagamento_jogo e cashback | legado/Poio; verificar coexistência e compatibilidade |
| `src/app/api/stripe/webhook/route.ts` | pagamento_jogo, cashback e carregamento_saldo | webhook de confirmação |
| `src/app/api/mbway/webhook/route.ts` | pagamento_jogo, cashback e carregamento_saldo | webhook de confirmação |
| `src/app/api/pagamentos/stripe/route.ts` | intenção/movimentos Stripe | confirmar fluxo completo e relação com webhook |
| `src/app/api/pagamentos/mbway/route.ts` | intenção/movimentos MB WAY | criação antes da chamada externa |
| `src/app/api/pedidos-carregamento/route.ts` | carregamento | pedido/intenção de carteira |
| `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts` | carregamento_saldo | confirmação administrativa |
| `src/app/api/carregamento/[id]/route.ts` | carregamento/caixa vendedor | confirmar papel exacto por ramo |
| `src/lib/entrega-saldo.ts` | transferência/entrega de saldo | serviço partilhado |
| `src/app/api/wallet/adjust/route.ts` | ajustes e transferência vendedor/admin | endpoint privilegiado; auditar cada ramo |
| `src/app/api/admin/vendedores/route.ts` | comissao | inclui confirmação e agregados de comissão |
| `src/app/api/participacoes/[id]/claim-premio/route.ts` | premio_dinheiro e operações de carteira | vários tipos de reclamação de prémio |
| `src/app/api/admin/convert-prize/route.ts` | premio_dinheiro | conversão de prémio |
| `src/app/api/euromilhoes/grelhas/[id]/sortear/route.ts` | premio_dinheiro | crédito de prémio no sorteio |
| `prisma/seed-full.ts` | múltiplos tipos | dados de teste, não fluxo runtime |

A tabela é um mapa de investigação e não afirma que todos os ramos criam sempre movimentos.

## 3. Produtores de caixa e cofre identificados

| Caminho | Modelo/efeito observado na pesquisa |
|---|---|
| `src/app/api/participacoes/route.ts` | cria `VendedorCashboxTransaction` em vendas a dinheiro |
| `src/app/api/carregamento/[id]/route.ts` | cria `VendedorCashboxTransaction` em confirmação de carregamento |
| `src/app/api/participacoes/[id]/claim-premio/route.ts` | actualiza caixa e cria movimento em pagamento de prémio ao cliente |
| `src/lib/cofre-deposit.ts` | débito de caixa, crédito do cofre, `VendedorCashboxTransaction`, `VaultTransaction` |
| `src/lib/cofre-withdrawal.ts` | actualiza saldo do cofre e processa levantamento |
| `src/__tests__/integration/real-db/cashbox-reconciliacao.test.ts` | testes de reconciliação caixa |
| `src/__tests__/integration/real-db/cofre-flow.test.ts` | testes de fluxo caixa/cofre |
| `src/__tests__/integration/real-db/cofre-withdrawal.test.ts` | testes de levantamento |

## 4. Agregados que têm de ser reconciliados

- Carteira: `User.saldo` versus soma de movimentos de carteira relevantes, considerando explicitamente saldos de abertura e movimentos pendentes.
- Caixa: `VendedorCashbox.saldo` versus movimentos de caixa por vendedor.
- Cofre: `Vault.saldo` versus movimentos confirmados por aldeia.
- Comissões: `User.comissaoTotal`, movimentos `comissao` e registos de comissão elegível.
- Jogo/evento: `totalAngariado`, `totalParticipacoes`, `stockAtual` versus participações e respectivos estados/métodos.
- Provedor: pagamentos capturados, refunds, disputas e liquidações versus operações internas e movimentos.
- Cashback: crédito emitido por compra e respectiva utilização; não existe ainda ligação formal universal entre crédito e compra originadora.

A reconciliação não pode assumir que todos os tipos de `Transacao` entram no saldo da carteira: depósitos, comissões, caixa, transferências e prémios podem ter semânticas distintas. A regra por tipo tem de ser aprovada e documentada antes de qualquer backfill.

## 5. Riscos estruturais confirmados pelo schema

1. Os três saldos principais (User, VendedorCashbox, Vault) e os respectivos movimentos legados usam `Float`.
2. `Transacao` não é um journal de partidas dobradas.
3. `VendedorCashboxTransaction` e `VaultTransaction` não exibem chave idempotente única no schema inspeccionado.
4. Não existe relação canónica em todos os movimentos que identifique o pagamento original e cada compensação.
5. O mesmo evento de negócio pode alterar carteira, caixa/cofre, agregados de jogo e cashback; a reconciliação precisa de uma identidade de operação partilhada.
6. Dados de abertura e histórico legado incluem divergências já registadas em `docs/audit/RISCOS.md`; não corrigir automaticamente nem inventar contrapartidas.

## 6. Próxima sequência segura

1. Percorrer integralmente cada produtor acima, por ramo, incluindo helpers, chamadas, transacções e testes.
2. Criar matriz de lançamento por evento de negócio: contas debitadas/creditadas, saldos afectados, agregados e referência idempotente.
3. Comparar matriz com os testes existentes e com reconciliação real-DB; identificar caminhos sem movimento, movimentos duplicados e referências insuficientes.
4. Definir plano de contas com responsável financeiro/contabilístico e regras de cashback, prémios, comissão, dinheiro físico e chargeback.
5. Só então desenhar migrations e adaptadores para o novo journal; preservar os modelos legados durante rollout.
6. Não fazer backfill financeiro sem dry-run, relatório de diferenças, evidência de origem e aprovação explícita.
7. Implementar em fatias verticais e testar com PostgreSQL 16; cada fatia exige CI verde antes da seguinte.

## 7. Limitações desta entrega

- Pesquisa GitHub estática por padrões de código; não substitui análise AST nem execução local.
- Não foram consultados saldos de produção nem executadas queries de reconciliação nesta etapa.
- Não foram alterados handlers, schema Prisma, migrations, seeds, dados financeiros, credenciais ou integrações.
- Nenhum risco financeiro foi fechado por este inventário.


## 8. Inventário integral dos campos Float no schema Prisma

- HEAD/schema consultado durante a revisão de 05/12/2026: `prisma/schema.prisma`.
- Contagem obtida por leitura programática de todas as declarações `Float`: **39 declarações** (inclui campos com o mesmo nome em modelos diferentes).
- A contagem anterior de 34 era incompleta e fica corrigida por esta secção.
- A classificação abaixo é semântica, baseada no nome, comentários e usos encontrados. Não equivale a uma decisão de migração.

### 8.1 Valores monetários ou montantes expressos em euros (33)

| Modelo | Campo | Observação de utilização |
|---|---|---|
| User | `saldo` | Saldo operacional da carteira; usado em débitos/créditos e comparações de saldo. |
| User | `comissaoTotal` | Total acumulado de comissões; apresentado em dashboards. |
| Transacao | `valor` | Movimento de carteira; semântica depende de `tipo`. |
| Comissao | `metaVendas` | Meta monetária de vendas; apresentada com `formatCurrency`. |
| Comissao | `bonusMeta` | Bónus monetário; configurado na API e seeds. |
| Plano | `precoMensal` | Preço de subscrição; enviado ao checkout. |
| Aldeia | `moedaInterna` | Saldo/unidade interna; uso actual não está uniformemente expresso em cêntimos. |
| Evento | `objectivoAngariacao` | Objectivo monetário usado no progresso do evento. |
| Evento | `totalAngariado` | Total monetário agregado. |
| Jogo | `preco` | Preço de participação/aposta. |
| Jogo | `custoQuadrado` | Preço por quadrado no Poio da Vaca. |
| Jogo | `valorPremioVaca` | Valor monetário associado ao prémio. |
| Jogo | `custoPremioDinheiro` | Custo monetário do prémio em dinheiro. |
| Jogo | `valorCompraVaca` | Custo/preço de compra da vaca. |
| Jogo | `valorMercadoVaca` | Valor de mercado indicado para a vaca. |
| Jogo | `custoMedioPrevisto` | Métrica derivada monetária calculada a partir dos prémios. |
| Jogo | `receitaEsperada` | Métrica derivada de receita monetária. |
| Jogo | `lucroLiquidoPrevisto` | Métrica derivada de lucro monetário. |
| Jogo | `totalAngariado` | Total monetário agregado do jogo. |
| Premio | `valorDinheiroAlternative` | Valor monetário alternativo de prémio. |
| Participacao | `valorPago` | Valor monetário da participação; usado em somas, pagamentos e reconciliação. |
| Venda | `valor` | Valor monetário da venda. |
| Venda | `comissao` | Montante monetário da comissão da venda. |
| PedidoCarregamento | `valor` | Montante do pedido de carregamento. |
| EntregaSaldo | `valor` | Montante da entrega/transferência de saldo. |
| GameAnalytics | `amount` | Valor opcional em euros, explicitamente indicado no comentário do schema. |
| GameAnalytics | `prizeValue` | Valor monetário opcional do prémio registado em analytics. |
| Vault | `saldo` | Saldo do cofre da aldeia. |
| VaultTransaction | `valor` | Montante de movimento do cofre. |
| VendedorCashbox | `saldo` | Saldo da caixa física do vendedor. |
| VendedorCashboxTransaction | `valor` | Montante de movimento da caixa física. |
| PedidoDepositoCofre | `valor` | Montante solicitado para depósito no cofre. |
| GrelhaEuromilhoes | `premioValor` | Valor monetário do prémio associado à grelha. |

### 8.2 Percentagens (6) — não converter para cêntimos

| Modelo | Campo | Semântica |
|---|---|---|
| User | `comissaoPercentual` | Percentagem de comissão por venda. |
| Comissao | `percentual` | Percentagem de comissão. |
| Jogo | `rentabilidadePercentual` | Percentagem de rentabilidade. |
| Jogo | `lucroMinimoPercent` | Percentagem mínima de lucro. |
| Jogo | `percentagemTotalPremios` | Percentagem total atribuída a prémios. |
| Premio | `percentagem` | Percentagem de atribuição/probabilidade do prémio. |

### 8.3 Decisão de âmbito pendente para a fase 1bc

A especificação operacional prevê **22 campos** a converter/renomear. A lista nominal original foi recuperada e reconciliada com o schema: as 22 declarações existem e são Float. O âmbito não deve ser inferido apenas pelo nome; a tabela definitiva e as exclusões estão registadas na secção 10.

Antes da migration é necessário confirmar os consumidores e as conversões de fronteira, incluindo:
- se métricas derivadas (`custoMedioPrevisto`, `receitaEsperada`, `lucroLiquidoPrevisto`) persistem em cêntimos ou são recalculadas;
- se analytics (`GameAnalytics.amount`, `prizeValue`) fazem parte do contrato financeiro ou apenas de telemetria;
- se `GrelhaEuromilhoes.premioValor` integra a mesma migração;
- se os nomes novos distinguem explicitamente euros de cêntimos e se a conversão ocorre apenas na fronteira.

**Bloqueio mantido:** nenhuma alteração de tipo, migration, seed ou dado financeiro pode ser feita até a matriz nominal dos 22 campos estar reconciliada e cada consumidor ter um plano de conversão. Esta secção não fecha nem reduz qualquer risco financeiro.


## 9. Reclassificação funcional após seguir consumidores

A leitura dos consumidores concretos permite refinar a classificação inicial. Esta secção prevalece sobre descrições preliminares da secção 8 quando exista diferença.

### 9.1 Campos Float que não representam EUR contabilístico

| Modelo.campo | Evidência funcional | Tratamento recomendado |
|---|---|---|
| `Aldeia.moedaInterna` | `src/lib/aldeia-progress.ts` credita moedas virtuais por experiência e subida de nível; o dashboard apresenta-as como “Moeda Interna” sem símbolo EUR. | Não converter automaticamente para cêntimos EUR. Avaliar migração separada para `Int` de moeda virtual/unidades, com validação de integridade e nome sem ambiguidade. |
| `GameAnalytics.amount` | `src/app/api/analytics/game-events/route.ts` recebe o valor do payload de analytics; seeds usam-no num evento `payment_success`. Não participa no saldo nem no journal de carteira. | Telemetria com semântica monetária, não saldo contabilístico. Excluir da migração do núcleo financeiro; decidir separadamente se a telemetria deve guardar cêntimos ou valor observado. |
| `GameAnalytics.prizeValue` | Mesmo endpoint de analytics; associado a eventos `scratch_reveal` e à medição de prémios, sem crédito directo de saldo. | Telemetria, não lançamento contabilístico. Excluir da migração do núcleo financeiro e documentar unidade do payload. |

### 9.2 Métricas derivadas que continuam a ser monetárias

Os campos `Jogo.custoMedioPrevisto`, `Jogo.receitaEsperada` e `Jogo.lucroLiquidoPrevisto` são calculados em `src/app/api/jogos/route.ts` a partir de preços/custos de prémios e persistidos como parte do registo do jogo. Os testes de `src/__tests__/unit/game-logic.test.ts` e `src/__tests__/integration/game-lifecycle.test.ts` confirmam fórmulas em euros.

Não são lançamentos contabilísticos, mas são montantes monetários persistidos. Se permanecerem no schema após a migração, têm de seguir a mesma unidade interna dos restantes valores monetários (cêntimos) ou ser removidos/recalculados sem persistência. Não podem ficar em euros enquanto os campos de origem passam a cêntimos sem adaptador explícito.

### 9.3 Poio da Vaca: preços e custos são valores monetários

A UI `src/components/modals/poio-config.tsx` rotula `valorCompraVaca` como “Valor da Vaca (€)”; `src/app/jogos/poio-da-vaca/poio-types.ts` calcula receita e lucro com `custoQuadrado`, `valorCompraVaca` e `valorMercadoVaca`. Os campos `custoQuadrado`, `valorPremioVaca`, `custoPremioDinheiro`, `valorCompraVaca` e `valorMercadoVaca` são valores monetários, não percentagens.

### 9.4 Euromilhões: prémio é um valor financeiro efectivo

`GrelhaEuromilhoes.premioValor` é recebido em `src/app/api/euromilhoes/grelhas/route.ts` e usado por `src/app/api/euromilhoes/grelhas/[id]/sortear/route.ts` para creditar `User.saldo` e criar `Transacao` do tipo `premio_dinheiro`. O handler valida que o valor tem no máximo duas casas decimais. É dinheiro real do domínio e não deve ser confundido com analytics.

### 9.5 Comissão: distinção entre taxa e montante

- `User.comissaoPercentual` e `Comissao.percentual` são taxas percentuais; não converter.
- `Comissao.metaVendas` é uma meta monetária (formatada como EUR na tab de comissões).
- `Comissao.bonusMeta` é um bónus monetário configurável.
- `User.comissaoTotal`, `Venda.comissao` e `Transacao.valor` são montantes monetários. O cálculo actual em `src/app/api/admin/vendedores/route.ts` faz aritmética em euros com arredondamento a duas casas, pelo que terá de ser convertido para aritmética inteira em cêntimos na migração.

### 9.6 Contagem funcional revista

Dos 33 campos inicialmente classificados como montantes:
- 30 são valores monetários persistidos no domínio ou agregados derivados monetários;
- 1 é moeda virtual de progressão (`Aldeia.moedaInterna`);
- 2 são valores observacionais de analytics (`GameAnalytics.amount`, `GameAnalytics.prizeValue`).

Os 30 campos monetários persistidos não são todos parte da primeira migração. A lista nominal original da fase 1bc foi recuperada e reconciliada na secção 10. Os oito campos monetários restantes ficam fora deste corte e não devem ser renomeados nesta subfase.

**Conclusão técnica:** já é possível excluir com evidência `Aldeia.moedaInterna` e os dois campos `GameAnalytics.*` da migração do núcleo financeiro; também é possível confirmar que `GrelhaEuromilhoes.premioValor` e os três agregados derivados são montantes monetários. Continua a não ser legítimo inventar os 8 campos de diferença para chegar a 22.


## 10. Âmbito nominal confirmado da fase 1bc

A lista nominal original da instrução do utilizador de 04/12/2026 foi recuperada do histórico e validada contra o schema actualmente publicado. **As 22 correspondências existem como declarações Float** em `prisma/schema.prisma` (SHA consultado: `047fdcdea994e867ecae7cd477c3eddf21891336`).

| # | Modelo | Campo actual (Float, euros) | Novo campo (Int, cêntimos) | Linha do schema |
|---:|---|---|---|---:|
| 1 | User | `saldo` | `saldoCents` | 29 |
| 2 | User | `comissaoTotal` | `comissaoTotalCents` | 36 |
| 3 | Transacao | `valor` | `valorCents` | 155 |
| 4 | VendedorCashbox | `saldo` | `saldoCents` | 1176 |
| 5 | VendedorCashboxTransaction | `valor` | `valorCents` | 1189 |
| 6 | Vault | `saldo` | `saldoCents` | 1126 |
| 7 | VaultTransaction | `valor` | `valorCents` | 1140 |
| 8 | Participacao | `valorPago` | `valorPagoCents` | 515 |
| 9 | Jogo | `preco` | `precoCents` | 416 |
| 10 | PedidoDepositoCofre | `valor` | `valorCents` | 1214 |
| 11 | Comissao | `bonusMeta` | `bonusMetaCents` | 180 |
| 12 | Jogo | `custoQuadrado` | `custoQuadradoCents` | 420 |
| 13 | Jogo | `valorPremioVaca` | `valorPremioVacaCents` | 421 |
| 14 | Jogo | `custoPremioDinheiro` | `custoPremioDinheiroCents` | 422 |
| 15 | Jogo | `valorCompraVaca` | `valorCompraVacaCents` | 423 |
| 16 | Premio | `valorDinheiroAlternative` | `valorDinheiroAlternativeCents` | 498 |
| 17 | Venda | `valor` | `valorCents` | 665 |
| 18 | Venda | `comissao` | `comissaoCents` | 666 |
| 19 | PedidoCarregamento | `valor` | `valorCents` | 958 |
| 20 | EntregaSaldo | `valor` | `valorCents` | 1045 |
| 21 | GrelhaEuromilhoes | `premioValor` | `premioValorCents` | 1255 |
| 22 | Plano | `precoMensal` | `precoMensalCents` | 248 |

### 10.1 Os oito montantes Float que ficam fora da fase 1bc

Estes campos são monetários, mas não constam da lista nominal aprovada para esta migração. Permanecem inalterados nesta fase:

1. `Comissao.metaVendas`
2. `Evento.objectivoAngariacao`
3. `Evento.totalAngariado`
4. `Jogo.valorMercadoVaca`
5. `Jogo.custoMedioPrevisto`
6. `Jogo.receitaEsperada`
7. `Jogo.lucroLiquidoPrevisto`
8. `Jogo.totalAngariado`

A exclusão é de âmbito, não uma afirmação de que estes campos não sejam monetários. Em particular, os três valores derivados de Jogo continuam em euros durante 1bc; os cálculos que os produzem/consomem terão de manter fronteiras explícitas para não misturar euros com cêntimos.

### 10.2 Exclusões semânticas

- Os seis campos de percentagem permanecem Float.
- `Aldeia.moedaInterna` é moeda virtual de progressão, não EUR; permanece fora da migração de cêntimos.
- `GameAnalytics.amount` e `GameAnalytics.prizeValue` são telemetria, não lançamentos contabilísticos; permanecem fora da migração do núcleo financeiro.

### 10.3 Validação da lista

- Correspondências pedidas: 22.
- Correspondências encontradas no schema: 22.
- Campos em falta: 0.
- Campos duplicados por modelo/campo: 0.
- Campos percentuais incluídos por engano: 0.
- Alterações de schema ou dados executadas nesta validação: 0.

**Decisão:** a ambiguidade da lista nominal dos 22 campos está resolvida. A fase 1bc pode avançar usando exclusivamente o mapa acima; não se deve ampliar a migration aos oito campos excluídos, à moeda virtual ou aos campos de analytics.


## 11. Follow-up — validação de cêntimos e novas fronteiras (06/12/2026)

Esta secção complementa o inventário estático anterior. O HEAD validado foi `7d3e5caa64eb9dff9dbd14c55027e5f1935707ae`; as alterações abaixo não modificaram o schema Prisma nem dados persistidos.

### 11.1 Produtores/consumidores e fronteiras adicionais

| Caminho | Campo/fluxo | Validação ou efeito observado |
|---|---|---|
| `src/app/api/wallet/carregar/route.ts` | `PedidoCarregamento.valor` | Entrada manual agora exige cêntimos exactos antes de criar pedido. |
| `src/app/api/carregamento/[id]/route.ts` | `PedidoCarregamento.valor`, `User.saldo`, `VendedorCashbox.saldo`, `VendedorCashboxTransaction.valor` | Confirmação rejeita valores legados com fracção de cêntimo antes do claim e dos créditos. |
| `src/app/api/pedidos-carregamento/route.ts` | `PedidoCarregamento.valor`, `Transacao.valor`, `User.saldo` | Confirmação via PATCH aplica a mesma barreira exact-cent antes da transacção. |
| `src/lib/cofre-withdrawal.ts` | `Vault.saldo`, `VaultTransaction.valor` | Serviço valida cêntimos exactos antes de reservar levantamento. |
| `src/lib/solicitar-entrega-saldo.ts` | `PedidoCarregamento.valor`, `EntregaSaldo.valor`, `User.saldo` | Serviço valida cêntimos exactos antes de calcular saldo entregável/reservar. |
| `src/lib/stripe.ts` e `src/app/api/pagamentos/stripe/route.ts` | Checkout e PaymentIntent | A rota e os serviços rejeitam montantes que não sejam exactos ao cêntimo. |
| `src/app/api/admin/convert-prize/route.ts` | `Premio.valorDinheiroAlternative`, `User.saldo`, `Transacao.valor` | Conversão rejeita valor com fracção de cêntimo antes do crédito. |
| `src/app/api/euromilhoes/grelhas/route.ts` | `GrelhaEuromilhoes.premioValor` | Entrada não negativa exige cêntimos exactos; zero explícito deixa de ser convertido em NULL. |
| `src/lib/validations.ts` | `Evento.objectivoAngariacao`, campos monetários de `Jogo` e `Premio` | Schemas de criação/actualização exigem valores exactos ao cêntimo. |
| `src/app/api/comissoes/route.ts` | `Comissao.metaVendas`, `Comissao.bonusMeta` | Configuração monetária exige cêntimos exactos; percentagem mantém semântica própria. |

### 11.2 Testes adicionados

- `src/__tests__/integration/real-db/wallet-manual-topup-flow.test.ts`
- `src/__tests__/integration/postgres/carregamento-atomicity.test.ts`
- `src/__tests__/integration/real-db/cofre-withdrawal.test.ts`
- `src/__tests__/integration/real-db/entregas-saldo.test.ts`
- `src/__tests__/integration/real-db/admin-convert-prize-atomicity.test.ts`
- `src/__tests__/integration/real-db/euromilhoes-correcao.test.ts`
- `src/__tests__/validations.test.ts`
- `src/__tests__/unit/comissoes-route-tenant.test.ts`

### 11.3 Evidência CI

- CI `47664638287`: SUCCESS; TypeScript, Vitest, build, ESLint, PostgreSQL 16 e Playwright. E2E: 130 passed, 3 skipped, 0 failed.
- Migration & Seed Ledger Validation `47664638279`: SUCCESS.
- Security Audit `47664638329`: SUCCESS no threshold configurado. O próprio log identifica **6 vulnerabilidades npm (1 low, 5 high)**; o sucesso do workflow não significa ausência de advisories. Não foi executado `npm audit fix --force`.
- Audit Cycle 0 `47664638335`: SUCCESS.

### 11.4 Estado e limites

- A validação exact-cent da aplicação está coberta pelos testes indicados, mas o inventário de todos os produtores/consumidores continua parcial.
- `scripts/refactor-money/1a.ts` gera byte-a-byte os actuais `src/lib/money.ts` e `src/lib/__tests__/money.test.ts`.
- `prisma/schema.prisma` mantém os 22 campos Float da fase 1bc; migration `00000003` ainda não existe.
- Não houve backfill, escrita na base de dados de produção, alteração de schema ou pagamento real.
- Próximos gates: fechar matriz de dependências; implementar parser decimal estrito com BigInt e NULL; testar overflow signed BIGINT, inválidos e rollback; só depois desenhar/aplicar migration.


## 12. Follow-up — planos e caminhos recorrentes (06/12/2026)

### 12.1 Novos produtores/caminhos de escrita

| Caminho | Campo/fluxo | Estado após auditoria |
|---|---|---|
| `src/app/api/planos/route.ts` | `Plano.precoMensal` | POST exige valor finito, não negativo e exacto ao cêntimo antes de persistir. |
| `src/app/api/jogos/route.ts` | `Jogo.preco`, `GrelhaEuromilhoes.premioValor` | O schema valida `Jogo.preco`; o prémio guardado em JSON de configuração Euromilhões também é validado antes da criação da grelha. |
| `src/app/api/euromilhoes/recorrentes/route.ts` | `Jogo.preco`, `GrelhaEuromilhoes.premioValor` | POST valida preço/prémio; cron valida configuração histórica antes de inserir grelha. |
| `src/app/api/jogos/recorrentes/route.ts` | `Jogo.preco` | Cron impede replicação de jogo cujo preço legado não seja positivo e exacto ao cêntimo. |

### 12.2 Modelos com escrita runtime não localizada

Pesquisa de referências de escrita `venda.create`, `venda.upsert` e `createMany venda` encontrou apenas inserções em `prisma/seed-full.ts`; os restantes resultados para o modelo `Venda` são consultas, exports, tipos ou UI. Portanto:
- `Venda.valor` e `Venda.comissao` continuam nos 22 campos aprovados;
- a evidência actual aponta para ausência de produtor runtime identificado;
- não concluir que a tabela é descartável: os registos existentes continuam a exigir backfill e reconciliação, e a pesquisa deve ser repetida com análise de todos os padrões de escrita Prisma antes da migration.

`Comissao.bonusMeta` é configurável pela API e seeds; a pesquisa actual não identificou cálculo runtime que o consuma para creditar prémio. Não assumir que é campo morto sem validar regras de negócio e UI.

### 12.3 Evidência CI adicional

- CI `47666037352`: SUCCESS; 595 Vitest passed / 4 skipped, TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- Migration & Seed Ledger `47666037345`: SUCCESS.
- Security Audit `47666037318`: SUCCESS no threshold configurado; persistem 6 vulnerabilidades npm (1 low, 5 high).
- Audit Cycle 0 `47666037384`: SUCCESS.

### 12.4 Estado

Os novos caminhos estão protegidos por validação exact-cent, mas a matriz completa dos 22 campos continua aberta. Não foi criada migration, alterada qualquer coluna Float ou executado backfill.


## 13. Conversor decimal estrito — fundação para backfill (06/12/2026)

Foi implementado `scripts/refactor-money/strict-decimal.ts` para converter valores de euros em cêntimos com `BigInt`, sem arredondamento.

### 13.1 Contrato do parser

- Entradas: número finito ou string decimal simples.
- Escala permitida: zero, uma ou duas casas decimais; mais casas são rejeitadas, mesmo quando as casas excedentes são zeros numa string.
- Não aceita notação exponencial, espaços, sinal positivo explícito, vírgula decimal ou tipos não numéricos.
- `NULL` só é preservado com `nullable: true`.
- Limites: `-9223372036854775808n` a `9223372036854775807n` cêntimos.
- Erros estruturados: `NULL_NOT_ALLOWED`, `INVALID_TYPE`, `NON_FINITE`, `EMPTY`, `INVALID_DECIMAL`, `SCALE_EXCEEDED`, `BIGINT_OVERFLOW`.

**Distinção importante:** o parser é deliberadamente mais estrito do que `hasExactCents`. Por exemplo, o resultado JavaScript `0.1 + 0.2` é rejeitado como resíduo binário; não se presume que o valor pretendido era 0,30 €. O futuro backfill deve reportar esses casos para decisão, não arredondá-los.

### 13.2 Testes e evidência

- `src/__tests__/unit/strict-money-decimal.test.ts`: conversões exactas, NULL, negativos, escala inválida, expoentes, espaços, tipos, valores não finitos, limites signed BIGINT e overflow.
- CI `47667920652`: SUCCESS; 620 Vitest passed / 4 skipped, TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- Migration & Seed Ledger `47667920681`: SUCCESS.
- Security Audit `47667920759`: SUCCESS no threshold configurado; 6 vulnerabilidades npm (1 low, 5 high) permanecem.
- Audit Cycle 0 `47667920705`: SUCCESS.

### 13.3 Estado

O parser é apenas uma fundação. Ainda não lê dados, não percorre os 22 campos, não produz relatório por linha/campo, não executa dry-run SQL e não integra o executor 1bc. Nenhuma migration, alteração de schema ou backfill foi executado.


## 14. Follow-up — webhooks e confirmações de valores históricos (06/12/2026)

### 14.1 Novas protecções

| Caminho | Campo/fluxo | Protecção |
|---|---|---|
| `src/lib/entrega-saldo.ts` | `EntregaSaldo.valor`, `User.saldo`, `Transacao.valor` | A confirmação que transfere saldo exige valor positivo e exacto ao cêntimo antes do claim. Rejeição/cancelamento não dependem desse guard financeiro. |
| `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts` | `PedidoCarregamento.valor`, `User.saldo`, `Transacao.valor` | O endpoint administrativo legado valida o valor antes da transacção. |
| `src/app/api/stripe/webhook/route.ts` | `Participacao.valorPago`, `Transacao.valor`, reserva de carregamento | Comparações de reserva, ledger e replay usam conversor exact-cent que rejeita valores históricos com fracção. |
| `src/app/api/mbway/webhook/route.ts` | `Participacao.valorPago`, `Transacao.valor`, carregamento | Conversão de validação deixa de arredondar; o crédito do carregamento deriva do montante validado em cêntimos. |

### 14.2 Testes

- `src/__tests__/integration/real-db/entregas-saldo.test.ts`: confirmação de entrega legada inválida não altera estado, saldos ou ledger.
- `src/__tests__/integration/postgres/carregamento-atomicity.test.ts`: endpoint administrativo legado não credita pedido com fracção de cêntimo.
- `src/__tests__/unit/stripe-webhook-reservation.test.ts`: reserva Stripe inválida não confirma participações nem credita cashback.
- `src/__tests__/unit/mbway-webhook-reservation.test.ts`: callback MB WAY não confirma reserva inválida.

### 14.3 Evidência

- CI `47669328298`: SUCCESS; 622 Vitest passed / 4 skipped, TypeScript, build, lint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- Audit Cycle 0 `47669328331`: SUCCESS.
- Migration & Seed Ledger `47669328326`: SUCCESS.
- Security Audit `47669328345`: SUCCESS no threshold; persistem 6 vulnerabilidades npm (1 low, 5 high).

Estas barreiras protegem operações futuras. Os dados históricos continuam a necessitar de conversão/reconciliação explícita no backfill; nenhuma linha Float foi alterada nesta fase.


## 15. Follow-up — Poio/apostas e cálculo de comissões (06/12/2026)

### 15.1 Novas fronteiras

| Caminho | Campo/fluxo | Protecção |
|---|---|---|
| `src/app/api/apostas/route.ts` | `Jogo.preco`, `Jogo.custoQuadrado`, `User.saldo`, `Transacao.valor` | O preço efectivo e o saldo do jogador exigem cêntimos exactos antes do débito. Um saldo Float legado inválido devolve 409 sem criar aposta. |
| `src/app/api/admin/vendedores/route.ts` | `Transacao.valor`, `User.comissaoTotal` | O valor base da comissão é validado antes do cálculo; o total geral agrega cêntimos inteiros e converte no limite da resposta. |

### 15.2 Testes

- `src/__tests__/integration/real-db/seguranca-pagamentos.test.ts`: preço Poio legado com fracção não cria aposta nem debita; saldo legado com fracção devolve 409.
- `src/__tests__/unit/vendor-commission-idempotency.test.ts`: transacção base com fracção não gera movimento de comissão nem incrementa acumulado.

### 15.3 Evidência

- CI `47671035375`: SUCCESS; 623 Vitest passed / 4 skipped, TypeScript, build, ESLint, PostgreSQL 16 e Playwright 130 passed / 3 skipped.
- Audit Cycle 0 `47671035303`: SUCCESS.
- Migration & Seed Ledger `47671035277`: SUCCESS.
- Security Audit `47671035377`: SUCCESS no threshold; permanecem 6 vulnerabilidades npm (1 low, 5 high).

Estas correcções protegem os fluxos activos identificados; não substituem a conversão/reconciliação de saldos e movimentos históricos.


## 16. Segunda passagem — consumidores e bloqueios da fase 1bc (06/12/2026)

Esta passagem consultou os consumidores encontrados para os campos da lista nominal. É uma ampliação do inventário textual, não uma certificação AST nem uma leitura da base de dados de produção.

### 16.1 Consumidores concretos confirmados

| Modelo.campo | Consumidores observados | Implicação para 1bc |
|---|---|---|
| `Participacao.valorPago` | `src/app/api/wallet/route.ts`, `src/app/api/ranking/route.ts`, `src/lib/export.ts`, `src/lib/saf-t.ts`, `src/app/api/dashboard/vendedor/route.ts` | Agregações e exports têm de ler cêntimos e converter para EUR apenas na resposta/ficheiro. A soma de prémios na wallet ainda aparece como soma directa de valores Float. |
| `User.comissaoTotal` | `src/app/api/dashboard/vendedor/route.ts`, `src/app/api/rbac/user/[id]/route.ts`, dashboards, exportações e perfil | Distinguir valor persistido em cêntimos do contrato HTTP/UI em euros; não alterar silenciosamente os nomes/semântica da API. |
| `Jogo.custoQuadrado` e `Jogo.preco` | `src/lib/game-pricing.ts`, `src/lib/rentabilidade.ts`, `src/app/api/jogos/route.ts`, configuração Poio e `src/app/jogos/poio-da-vaca/*` | O preço efectivo Poio é uma fronteira central. Migrar os campos sem actualizar helpers/configuração cria mistura EUR/cêntimos. |
| `Jogo.valorPremioVaca`, `Jogo.custoPremioDinheiro`, `Jogo.valorCompraVaca` | API de jogos, validações, formulário Poio, `use-poio-game.ts`, `rentabilidade.ts` | Preservar os contratos de configuração e apresentação em EUR; os cálculos internos têm de receber cêntimos de forma explícita. |
| `Premio.valorDinheiroAlternative` | configuração JSON de prémios, `src/lib/rentabilidade.ts`, `src/app/api/admin/convert-prize/route.ts` | O campo no modelo Premio e o valor homónimo dentro de JSON são fontes distintas; o backfill da coluna não migra automaticamente JSON histórico. |
| `GrelhaEuromilhoes.premioValor` | `src/app/api/euromilhoes/grelhas/route.ts`, sorteio/creditação e UI Euromilhões | O crédito final tem de usar os mesmos cêntimos que a grelha; validar a fronteira entre JSON de configuração e coluna persistida. |
| `Plano.precoMensal` | `src/app/api/planos/route.ts`, `src/app/api/planos/upgrade/route.ts`, checkout Stripe, seeds | O checkout externo recebe EUR; converter de cêntimos para EUR exactamente uma vez na chamada ao provedor. |
| `Venda.valor` e `Venda.comissao` | `src/app/api/export/vendas/route.ts`, tipos e seeds | A pesquisa actual não encontrou produtor runtime; export CSV continua consumidor. Não declarar o modelo morto nem excluir registos históricos. |
| `PedidoCarregamento.valor` | APIs de criação/confirmação, carregamento, dashboard vendedor e serviços de saldo | Separar montante persistido do valor devolvido à UI; confirmações já têm guards exact-cent, mas isso não converte a coluna. |
| `EntregaSaldo.valor` | `src/lib/solicitar-entrega-saldo.ts`, `src/lib/entrega-saldo.ts`, APIs de vendedor/admin | Reserva, débito e crédito devem usar o mesmo inteiro em cêntimos durante toda a transacção. |
| `Vault.saldo`, `VaultTransaction.valor`, `VendedorCashbox.saldo`, `VendedorCashboxTransaction.valor` | serviços cofre/caixa, APIs de histórico e `src/app/api/cofre/reconciliacao/route.ts` | A reconciliação contém SQL raw com `SUM(ABS("valor"))` e agregações JS em euros; tem de ser actualizada em conjunto com os nomes/tipos das colunas. |
| `PedidoDepositoCofre.valor` | `src/lib/cofre-deposit.ts`, APIs de pedido/confirmação e reconciliação | A operação atravessa caixa e cofre; ambas as pernas têm de usar o mesmo valor em cêntimos e manter atomicidade. |
| `Transacao.valor` | wallet, ajustes, pagamentos, webhooks, comissões, exportações e reconciliação | É ledger operacional legado com tipos de semântica diferente; conversão técnica não define por si só sinal, conta ou regra contabilística. |

### 16.2 Riscos técnicos adicionais encontrados

1. **SQL raw:** `src/app/api/cofre/reconciliacao/route.ts` agrega `VendedorCashboxTransaction.valor` com `SUM(ABS("valor"))`, converte o resultado com `Number` e soma em ponto flutuante. A migration terá de alterar esta query para a coluna nova e fazer agregação inteira; não basta alterar os tipos Prisma.
2. **Agregações fora do Prisma:** `src/app/api/wallet/route.ts` soma `Participacao.valorPago` directamente em JavaScript. `src/app/api/ranking/route.ts` usa `_sum.valorPago` e converte o resultado depois. Ambos precisam de revisão explícita.
3. **Exportações:** `src/lib/export.ts` e `src/app/api/export/vendas/route.ts` formatam valores com `toFixed(2)`. A apresentação deve continuar em EUR, mas a origem interna pós-migração será cêntimos.
4. **Contrato Stripe:** `src/app/api/planos/upgrade/route.ts` passa `Plano.precoMensal` ao checkout como EUR. A conversão de cêntimos para unidade externa tem de ocorrer numa única fronteira.
5. **JSON não é coluna migrada:** existem valores monetários homónimos em `Jogo.configuracao` e configurações de prémios. A migração das 22 colunas não altera JSON histórico; é necessário inventário separado e decisão explícita, sem ampliar automaticamente o âmbito 1bc.
6. **Limite de tipo:** Prisma `Int` em PostgreSQL corresponde a `INTEGER` signed de 32 bits. O máximo positivo é 2.147.483.647 cêntimos (€21.474.836,47). Antes de confirmar os 22 destinos como `Int`, verificar máximos históricos e limites de negócio; se algum puder ultrapassar esse valor, decidir `BigInt`/outro tipo antes da migration. SQLite não revela esta limitação porque o armazenamento INTEGER é de 64 bits.
7. **Dois providers:** `prisma/schema.prisma` é SQLite e `scripts/gen-postgres-schema.js` gera o schema PostgreSQL trocando apenas o provider. A mesma migration tem de ser validada nos dois ambientes; o resultado SQLite não prova compatibilidade PostgreSQL.

### 16.3 Executor e limites da evidência

- `scripts/refactor-money/strict-decimal.ts` fornece conversão estrita EUR → cêntimos com BigInt, rejeitando escala superior a duas casas, notação exponencial, espaços, tipos inválidos e overflow signed BIGINT; preserva NULL apenas quando `nullable: true`.
- `scripts/refactor-money/1bc.ts` percorre os 22 campos por paginação keyset, em transacção PostgreSQL `REPEATABLE READ READ ONLY`; exige `--dry-run`, recusa Vercel e hosts remotos e não contém operações de escrita.
- `scripts/refactor-money/scanner-core.ts` classifica valores e assinala overflow signed INTEGER de 32 bits; o relatório não imprime montantes brutos e limita amostras de IDs.
- O workflow executor inclui a fase 1bc e valida TypeScript, testes focados, SQLite, Prisma PostgreSQL, migrations PostgreSQL 16, scanner e cinco suites PostgreSQL.
- Executor run `47693642529`: SUCCESS. O scanner examinou os 22 campos, mas a base efémera do CI tinha 0 linhas; por isso, 0 inválidos/overflow não constitui evidência sobre dados históricos.
- A correcção de isolamento foi integrada em `b97c5af62f1ee2ec38c887fd3443b7a3e07b0041`. CI run `47704305572`: SUCCESS (TypeScript, Vitest, build, Playwright, lint, migration/seed ledger e PostgreSQL MFA).
- Nenhum acesso à Neon/produção, nenhuma migration financeira, nenhum backfill e nenhuma escrita de dados foram realizados.
### 16.4 Gates obrigatórios antes da migration

1. Confirmar o tipo de destino (INTEGER 32-bit vs BIGINT 64-bit) com máximos observados e limites aprovados.
2. Construir scanner read-only paginado para as 22 colunas, usando o parser estrito e preservando NULL.
3. Produzir relatório por modelo/campo: total, NULL, válidos, inválidos por código, overflow e identificadores técnicos para remediação; nunca corrigir valores automaticamente.
4. Executar scanner em PostgreSQL 16 com fixtures que incluam todos os casos-limite e confirmar que nenhuma escrita ocorre.
5. Inventariar e adaptar SQL raw, agregações Prisma/JS, JSON, exportações e fronteiras Stripe.
6. Definir plano de rollback/restauro compatível com a estratégia operacional; não prometer rollback de dados se a migration não preservar a coluna original.
7. Só depois gerar migration aditiva, manter Float original, comparar linha a linha e exigir relatório sem inválidos não resolvidos.

**Decisão desta passagem:** não alterar schema nem dados. O inventário dos consumidores avançou, mas o executor 1bc permanece por implementar. O limite de 32 bits do destino `Int` é um bloqueio de desenho que tem de ser resolvido antes de gerar a migration.


## 17. Scanner 1bc — primeira implementação read-only (06/12/2026)

Foi implementado um scanner para os 22 campos da tabela nominal da secção 10.

- Entrada obrigatória: `--dry-run`; paginação keyset por `id`, com batch configurável (1–5000, predefinição 500).
- Execução PostgreSQL numa transacção `REPEATABLE READ READ ONLY`, sem operações de escrita no código.
- Segurança de alvo: exige PostgreSQL local/efémero; recusa execução em Vercel e hosts remotos, incluindo Neon.
- Relatório: linhas examinadas, NULL, conversíveis, inválidos por código, overflow de INTEGER, mínimo/máximo em cêntimos e amostras de até dez IDs por código. Não imprime valores monetários brutos.
- Limites: o scanner só classifica representação decimal e capacidade do destino `Int`; não valida regras de negócio como sinal permitido, saldos negativos ou coerência contabilística.
- Os testes unitários cobrem conversão exacta, NULL obrigatório/opcional, escala acima de duas casas, amostras limitadas e limites signed de 32 bits.

**Estado:** scanner validado tecnicamente no CI (`47693642529`) e CI geral verde (`47704305572`). A execução CI percorreu os 22 campos, mas encontrou 0 linhas na base efémera vazia. A validação com dados históricos reais exige cópia/restauro local e autorização específica. Não foi executado scanner contra Neon/produção e não foi alterado schema ou dado financeiro.

### 16.5 Terceira passagem — consumidores adicionais identificados (06/12/2026)

A pesquisa textual adicional no HEAD `d7915f6` revelou caminhos de leitura/apresentação que não estavam individualizados na primeira matriz. Estes resultados alargam o inventário; não significam que todos estejam corrigidos ou que a lista esteja fechada.

| Campo | Caminho adicional | Observação para a migração |
|---|---|---|
| `Participacao.valorPago` | `src/app/api/wallet/route.ts` | `totalPremios` soma directamente os Float em JavaScript; precisa de soma inteira em cêntimos e validação exact-cent antes da conversão. |
| `Participacao.valorPago` | `src/app/api/public/stats/route.ts` | `_sum.valorPago` é devolvido directamente como angariado; a agregação ocorre no tipo Float da coluna e o contrato público terá de continuar em EUR. |
| `Participacao.valorPago` | `src/app/api/financeiro/route.ts` | Totais por participação usam `toCents` por linha; confirmar que valores históricos inválidos provocam falha controlada e que a origem pós-migração será cêntimos. |
| `Participacao.valorPago` | `src/app/api/dashboard/stats/route.ts` | Agregações JS usam `toCents`/`addCents`; rever validação de origem e conversão de saída, incluindo evolução mensal e totais por método. |
| `Participacao.valorPago` | `src/app/api/verificar-publico/route.ts`, `src/app/api/me/route.ts` | Montantes são devolvidos directamente em respostas HTTP; preservar semântica EUR e não expor cêntimos sem versionar o contrato. |
| `Participacao.valorPago` | `src/lib/export.ts` | PDF formata cada linha com `toFixed(2)` e calcula total com soma Float; converter de cêntimos só na camada de apresentação. |
| `Transacao.valor` | `src/app/api/export/relatorio/route.ts` | Relatório soma `v.valor` em Float e usa `toFixed(2)`; precisa de agregação exacta e de manter filtro multi-tenant. |
| `User.comissaoTotal`, `User.saldo` | `src/app/api/export/relatorio/route.ts` | Exportação de vendedores formata ambos directamente com `toFixed(2)`; migrar a leitura e conversão de saída em conjunto. |
| `Transacao.valor` | `src/app/api/comissoes/route.ts` | Existe agregação `_sum.valor`; confirmar se o total agregado é usado para cálculo ou apenas apresentação e adaptar para cêntimos. |

**Decisão:** manter estes caminhos como tarefas abertas da matriz de consumidores. Não alterar rotas ou contratos nesta passagem, porque a mudança de representação deve ser coordenada com a migration e coberta por testes de regressão específicos.

### 16.6 Quarta passagem — restantes campos e pontos de atenção (06/12/2026)

| Campo | Caminhos identificados | Risco/alteração necessária |
|---|---|---|
| `Jogo.preco` | `src/app/api/jogos/route.ts`, `src/app/api/jogos/[id]/route.ts`, `src/app/api/jogos/recorrentes/route.ts`, `src/app/api/eventos/process-recurring/route.ts`, `src/app/api/euromilhoes/recorrentes/route.ts`, `src/app/api/aldeia/[aldeiaId]/dashboard/route.ts` | Preço é criado, actualizado, copiado entre jogos e exposto em APIs. Validar exact-cent em todas as entradas; preservar EUR nos DTOs. |
| `Jogo.custoQuadrado` | `src/app/api/participacoes/post-handler.ts`, `scripts/migrate-apostas-poio.ts`, `src/app/api/jogos/route.ts` | Preço efectivo do Poio e fallback para `Jogo.preco`; qualquer conversão tem de preservar regra de negócio e rejeitar valor inválido. |
| `Jogo.valorPremioVaca`, `Jogo.custoPremioDinheiro`, `Jogo.valorCompraVaca` | `src/app/api/jogos/route.ts` e consumidores Poio identificados na passagem anterior | Inventariar JSON/configuração Poio separadamente; não confundir estes campos coluna com propriedades homónimas dentro de `configuracao`. |
| `Premio.valorDinheiroAlternative` | `src/lib/db-init.ts`, `src/lib/rentabilidade.ts`, `src/app/api/admin/convert-prize/route.ts` | Coluna de prémio tem consumidores próprios; JSON de prémios/configuração não é migrado por alterar a coluna. |
| `Plano.precoMensal` | `src/app/api/planos/route.ts`, `src/app/api/planos/upgrade/route.ts` | Converter cêntimos para EUR uma única vez ao criar Checkout/Stripe; confirmar se preço em APIs/admin permanece EUR. |
| `EntregaSaldo.valor` | `src/app/api/vendedor/saldo-angariado/route.ts`, `src/app/api/admin/entregas-saldo/route.ts`, `src/app/api/vendedor/entrega-saldo/route.ts`, `src/app/api/me/route.ts` | Há `reduce` em Float em totais e contagens de estado; converter para soma inteira exacta. |
| `PedidoCarregamento.valor` | `src/app/api/vendedor/saldo-angariado/route.ts`, `src/app/api/admin/pedidos-carregamento/route.ts`, `src/app/api/me/route.ts`, `src/app/api/carregamento/[id]/route.ts`, `src/app/api/pedidos-carregamento/route.ts` | Total angariado é soma Float; validar todas as entradas e manter consistência com valor externo de Stripe/MB WAY. |
| `Venda.valor`, `Venda.comissao` | `src/app/api/export/vendas/route.ts`, `src/app/api/me/route.ts`, `src/app/api/financeiro/route.ts`, `src/app/api/dashboard/stats/route.ts` | Financeiro/dashboard já têm soma por `toCents` em alguns caminhos; export e perfil devolvem directamente valores. |
| `GrelhaEuromilhoes.premioValor` | `src/app/api/euromilhoes/grelhas/route.ts`, `src/app/api/euromilhoes/recorrentes/route.ts`, `src/app/api/euromilhoes/grelhas/[id]/sortear/route.ts` | Valor do prémio é definido, copiado e usado no sorteio; garantir conversão consistente no crédito do prémio. |
| `PedidoDepositoCofre.valor` | `src/app/api/cofre/reconciliacao/route.ts`, `src/app/api/superadmin/cofre/route.ts`, endpoints pedido/confirmar depósito | Reconciliação usa `SUM(ABS(valor))` e agregação JS em Float; converter SQL e pós-processamento para inteiros. |

**Nota de completude:** pesquisa textual GitHub é uma passagem de descoberta, não análise AST exaustiva. Os caminhos listados devem ser confirmados com leitura integral e testes por campo antes de qualquer migration. Scripts de seed/migração e dados JSON/configuração requerem revisão específica.
