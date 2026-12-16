# Especificação técnica — Ledger compensatório e ciclo de reversões

- Data: 04/12/2026
- Estado: ESPECIFICAÇÃO PARA IMPLEMENTAÇÃO; não implementado
- Repositório: `smpsandro1239/Aldeias_Games`
- Branch de trabalho: `main`
- Regra de segurança: nenhum reembolso, estorno, chargeback ou reversão manual pode ser considerado concluído sem prova persistida no ledger e reconciliação do estado externo.

## 1. Evidência de partida

A leitura directa do HEAD `10ab6b3264d7f533e8d48318ccb27e81a40be87d` confirma:

1. `Transacao` é actualmente um registo por utilizador com `valor: Float`, `tipo: TipoTransacao`, `referencia`, `clientRequestId`, `requestHash`, `metodoPagamento`, `estado` e `dadosAdicionais`. Não representa, por si só, um diário contabilístico de partidas equilibradas nem mantém uma relação formal entre movimento original e compensação.
2. `Participacao` mantém `valorPago: Float`, método, estado, referência e data/proveniência do pagamento.
3. `POST /api/stripe/refund` responde HTTP 409 deliberadamente. O próprio handler enumera carteira, cashback, caixa, cofre, stock e receita como dependências ainda não compensáveis atomicamente.
4. O webhook Stripe reclama eventos com `claimWebhookEvent` e fencing; trata checkout concluído/expirado/falhado, mas o switch inspeccionado não trata `charge.refunded`, `refund.created` nem `charge.dispute.created`.
5. `cancelPaymentReservation` liberta reservas pendentes de MB WAY/Stripe e respectivos recursos de jogo. Não é um reembolso financeiro: não devolve dinheiro já capturado nem cria movimento compensatório.
6. Os testes PostgreSQL 16 existentes cobrem cenários concretos de POS, reservas MB WAY, callbacks duplicados, fencing e carregamentos. Não demonstram ainda o ciclo completo de refund/chargeback com fornecedor.
7. Os workflows CI, Audit Cycle 0, Security Audit e Migration & Seed terminaram SUCCESS no commit indicado; isto não valida funcionalidades que ainda não existem.

## 2. Invariantes obrigatórias

### 2.1 Imutabilidade e compensação

- Movimentos financeiros confirmados são append-only: nunca apagar nem editar valor, conta, moeda, referência externa ou ligação ao movimento original.
- Uma reversão cria novos movimentos compensatórios ligados ao movimento original e ao evento/ordem que a originou.
- Um movimento compensatório não pode exceder o montante ainda reversível do movimento original, considerando todas as compensações anteriores.
- A soma líquida por conta, operação e moeda tem de ser calculável apenas a partir de movimentos persistidos.
- Falha em qualquer validação aborta a transacção inteira; não deixar estado parcialmente compensado.

### 2.2 Precisão monetária

- Não introduzir novos cálculos monetários com `Float`.
- Persistir montantes em unidades mínimas inteiras (EUR: cêntimos) ou Decimal com escala fixa, após decisão compatível com Prisma/PostgreSQL.
- Converter os campos Float legados apenas na fronteira, com regra explícita de arredondamento e rejeição de valores que não representem exactamente cêntimos.
- Nunca somar valores de moedas diferentes. A moeda é obrigatória em cada operação financeira nova.

### 2.3 Idempotência e concorrência

- Cada comando interno recebe uma chave idempotente estável, escopo, hash canónico do pedido e versão do esquema de canonicalização.
- Reutilizar a mesma chave e o mesmo hash devolve o resultado original; mesma chave com conteúdo diferente devolve conflito.
- A unicidade deve ser imposta pela base de dados, não apenas por consulta prévia.
- A aplicação concorrente de duas reversões tem de bloquear/serializar a posição financeira original e revalidar o saldo reversível dentro da mesma transacção.
- Eventos do fornecedor são deduplicados pela identidade estável do fornecedor; quando não exista, não inventar equivalência semântica. Encaminhar para reconciliação manual.
- Callbacks fora de ordem nunca podem fazer regredir um estado terminal nem duplicar movimentos.

## 3. Modelo lógico proposto

O modelo é conceptual e não constitui ainda um schema Prisma aprovado.

### 3.1 FinancialOperation

Representa a intenção/operação de negócio: pagamento, carregamento, reembolso, disputa, reversão, prémio ou ajuste aprovado.

Campos mínimos:
- ID interno imutável.
- Tipo e estado explícitos.
- Utilizador/tenant, quando aplicável.
- Moeda e montante em unidades mínimas.
- Método/provedor e referência interna.
- Chave idempotente + hash do pedido.
- Relação com operação original e operação pai, quando aplicável.
- Datas de criação, submissão externa, confirmação e reconciliação.
- Metadados tipados/versionados sem dados pessoais desnecessários.

### 3.2 JournalTransaction e JournalEntry

Diário financeiro append-only com partidas equilibradas.

- Cada JournalTransaction pertence a uma FinancialOperation e tem uma chave idempotente única.
- Cada JournalEntry identifica conta, lado (débito/crédito), montante inteiro positivo, moeda e dimensão de negócio necessária.
- Para cada transacção e moeda, total de débitos = total de créditos.
- Uma transacção não pode ser publicada com zero entradas, montantes nulos/negativos ou contas incompatíveis.
- Contas distintas para fundos do utilizador, fundos em trânsito com fornecedor, caixa de vendedor, cofre/receita da aldeia, cashback a pagar e responsabilidades de reembolso/disputa. O plano de contas final deve ser revisto com contabilidade; estes nomes são categorias funcionais, não uma classificação fiscal.
- Não permitir que a API cliente escolha livremente contas ou lados contabilísticos.

### 3.3 ProviderEvent e ExternalReference

- Guardar fornecedor, event ID, tipo, referência externa, timestamp do fornecedor, timestamp de recepção, hash do payload bruto e estado de processamento.
- Guardar payload bruto apenas se a política RGPD/retention o permitir; preferir campos normalizados e payload minimizado/cifrado.
- Manter lease/fencing existente ou mecanismo equivalente para impedir workers antigos de concluir eventos reclamados por workers mais recentes.
- Estado de processamento separado do estado financeiro: evento recebido não significa dinheiro liquidado.

### 3.4 Relação com o legado

- Não substituir `Transacao` nem reescrever histórico na primeira migration.
- Criar uma camada de compatibilidade que escreva o novo diário e, na mesma transacção, o registo legado necessário aos ecrãs existentes.
- Cada movimento legado deve ser associado a uma origem nova quando for criado após o rollout.
- Histórico sem prova suficiente fica marcado como legado/não reconciliado; não fabricar partidas de contrapartida.
- Migração/backfill apenas depois de relatório de diferenças, aprovação explícita e execução dry-run.

## 4. Máquina de estados financeira

Estados propostos, sujeitos ao contrato do fornecedor:

`created → submitted → pending → succeeded`

Ramos terminais ou de excepção:
- `failed`: fornecedor confirmou falha ou cancelamento sem captura.
- `partially_refunded`: existe reembolso confirmado inferior ao valor capturado.
- `refunded`: total capturado integralmente reembolsado.
- `disputed`: disputa aberta; não assumir perda definitiva.
- `chargeback_lost`: disputa perdida/débito confirmado pelo fornecedor.
- `chargeback_won`: disputa ganha e fundos devolvidos pelo fornecedor.
- `reconciliation_required`: evidência contraditória, referência ausente, montante/moeda divergente ou callback não associável.

As transições têm de ser condicionais e auditáveis. Não aceitar transições arbitrárias enviadas por clientes nem mapear automaticamente qualquer callback de falha para `refunded`.

## 5. Fluxos a implementar

### 5.1 Stripe — refund

1. Autorizar utilizador/tenant e validar permissão e âmbito da operação original.
2. Carregar operação e movimentos originais; validar captura confirmada, moeda, saldo ainda reembolsável e ausência de disputa incompatível.
3. Criar comando idempotente interno em estado `created`; não chamar Stripe antes de persistir a intenção.
4. Enviar refund ao Stripe com idempotency key derivada da operação interna, sem reutilizar a chave de checkout.
5. Tratar timeout como resultado desconhecido, não como falha: consultar/reconciliar o Stripe antes de repetir.
6. Confirmar o refund por resposta autenticada ou webhook; criar partidas compensatórias e actualizar estado na mesma transacção PostgreSQL.
7. Reembolso parcial mantém saldo reversível remanescente; reembolso total só é declarado quando a soma confirmada iguala o capturado.
8. Resposta HTTP ao cliente nunca declara sucesso apenas porque o pedido externo foi aceite.

### 5.2 Stripe — disputa/chargeback

- Tratar eventos de abertura, actualização, fundos retirados, disputa ganha/perdida e fundos devolvidos, de acordo com os eventos Stripe suportados pela versão do SDK/API configurada.
- Não assumir que `charge.dispute.created` é perda final.
- Registar valor, moeda, charge/payment intent, disputa, evidência e deadline operacional.
- Ao débito efectivo do fornecedor, lançar compensação apropriada contra conta de fundos em trânsito/recebíveis; não criar automaticamente dívida do utilizador nem confiscar saldo sem base contratual e decisão explícita.
- Se a disputa for ganha, registar a reposição dos fundos como novo movimento ligado à disputa.
- Eventos duplicados/out-of-order devem ser inócuos ou enviados para reconciliação.

### 5.3 MB WAY

- Separar cancelamento de autorização/reserva antes de captura de reversão de pagamento já concluído.
- Confirmar no contrato do adquirente quais operações de cancelamento, void e refund existem e os seus identificadores/eventos.
- Callback de falha tardio após confirmação financeira não pode converter a participação para falhada nem libertar stock automaticamente.
- Callback sem referência interna única, montante ou moeda divergente fica em `reconciliation_required`.
- O movimento de reversão só nasce após confirmação verificável do fornecedor, salvo lançamento de contingência formalmente aprovado e identificado como tal.

### 5.4 Cashback e saldos associados

- Identificar a operação que originou cada crédito de cashback e a regra/versão de cálculo aplicada.
- Reverter cashback ainda não utilizado por movimento compensatório; nunca apagar o crédito original.
- Se já tiver sido gasto, não permitir saldo negativo silencioso. Criar posição de recuperação/reconciliação separada e aplicar apenas política aprovada, legal e contratualmente.
- A reversão de cashback e a reversão do pagamento original têm de partilhar a mesma operação de negócio e ser atomicamente consistentes.
- Não recalcular percentagens históricas com a regra actual.

### 5.5 POS dinheiro/offline

- Preservar venda offline em dinheiro e o mecanismo de sincronização/idempotência já existente.
- A sincronização é uma nova operação online com a mesma chave original; não gerar outra venda em cada retry.
- Dinheiro recebido localmente não é reembolsado pelo Stripe/MB WAY. Requer fluxo de caixa/recibo e autorização próprios.
- Perda do armazenamento local não pode ser descrita como recuperável sem prova de backup/replicação. Até existir mecanismo aprovado, expor estado de risco e reconciliação manual; não apagar fila silenciosamente.

## 6. Matriz de cenários de teste obrigatórios

| Cenário | Resultado exigido |
|---|---|
| Refund total confirmado | Uma operação, diário equilibrado, estado refunded |
| Refund parcial confirmado | Diário equilibrado; remanescente reversível exacto |
| Mesmo pedido repetido | Mesmo resultado; sem novos movimentos |
| Mesma chave com montante diferente | 409; sem chamada externa |
| Timeout após pedido externo | Estado pendente/desconhecido; reconciliação antes de retry |
| Dois refunds concorrentes | Total confirmado nunca excede captura |
| Webhook duplicado | Sem novo lançamento |
| Webhook fora de ordem | Sem regressão de estado |
| Disputa aberta | Estado disputed; sem perda final presumida |
| Disputa ganha | Movimento de reposição único |
| Disputa perdida | Movimento de débito único e conciliado |
| Callback MB WAY falha após sucesso | Não reverter participação nem libertar reserva |
| Referência/montante/moeda divergente | Fail-closed e fila de reconciliação |
| Cashback ainda disponível | Compensação única |
| Cashback já gasto | Sem saldo negativo automático; caso de recuperação |
| Falha entre escrita local e confirmação externa | Operação recuperável por outbox/reconciliação |
| Concorrência PostgreSQL | Invariantes preservadas sob transacções concorrentes |
| Falha a meio da transacção | Rollback integral |
| Tenant diferente | 403/404 sem fuga de dados nem mutação |

Os testes devem usar PostgreSQL 16, não apenas SQLite/mocks, para locks, índices únicos e isolamento concorrente. Os mocks continuam úteis para contrato de fornecedor, mas não substituem sandbox.

## 7. Arquitectura de execução recomendada

1. Fechar plano de contas, moeda, arredondamento e semântica de cada operação com responsável financeiro.
2. Aprovar schema append-only e estratégia de compatibilidade.
3. Implementar funções de domínio puras para construir partidas e validar equilíbrio.
4. Implementar persistência transaccional e constraints PostgreSQL.
5. Implementar outbox/inbox e worker de reconciliação com fencing.
6. Ligar primeiro carregamentos internos de teste e operações não externas.
7. Ligar reembolsos Stripe sandbox.
8. Ligar disputas Stripe sandbox.
9. Ligar reversões MB WAY sandbox após confirmação contratual do adquirente.
10. Ligar cashback, caixa, cofre e receita com matriz de reconciliação.
11. Executar testes concorrentes e E2E completo.
12. Só depois avaliar remoção do HTTP 409 de `POST /api/stripe/refund`.

Cada fase termina com evidência: commit SHA, workflow run, testes e relatório de reconciliação. Não fechar riscos por mera existência de código.

## 8. Critérios de aceitação

- Nenhum lançamento financeiro confirmado é editado ou apagado.
- Cada JournalTransaction está equilibrada por moeda.
- Não há duplicação sob replay, concorrência ou timeout.
- O montante reembolsado/retirado nunca excede o montante capturado.
- Cashback, caixa, cofre, receita e stock têm regras explícitas e testadas.
- Eventos externos desconhecidos/divergentes ficam visíveis e não alteram saldos.
- A reconciliação consegue explicar cada cêntimo desde o evento do fornecedor até às posições internas.
- Testes PostgreSQL, sandbox e E2E passam.
- A rota de reembolso permanece fail-closed até todos os critérios anteriores serem demonstrados.

## 9. Decisões ainda não tomadas — bloqueiam implementação

- Plano de contas funcional e sua validação contabilística/fiscal.
- Política de reembolso parcial e prazos por método de pagamento.
- Tratamento contratual/legal de cashback já gasto.
- Responsabilidade por chargeback e eventual recuperação de fundos.
- Operações e payloads exactos suportados pelo adquirente MB WAY contratado.
- Estratégia de moeda/Decimal compatível com o histórico Float.
- Retenção e minimização dos payloads de fornecedor.
- Outbox/inbox: reutilizar modelos existentes ou criar tabelas próprias, após inventário completo.
- Migração dos movimentos históricos: não inferir contrapartidas sem evidência.

## 10. Estado desta entrega

Esta especificação foi adicionada à documentação para orientar a implementação. Não foram alterados handlers, schema Prisma, migrations, seeds, saldos, transacções, credenciais, configurações de fornecedores ou deployments. Nenhum risco financeiro é fechado por esta entrega.
