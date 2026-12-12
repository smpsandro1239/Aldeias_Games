# F4 — Arquitectura financeira: modelo actual

**Estado:** auditoria da arquitectura híbrida concluída; F4-S3 validada por CI em 2026-12-12. A classificação técnica está documentada; a qualificação jurídica/contratual da adquirência permanece por confirmar.  
**Âmbito:** MB WAY, Stripe, transferência bancária, carteira do utilizador, caixa do vendedor e cofre da aldeia.  
**Conclusão executiva:** o código combina recursos financeiros por aldeia com credenciais globais de adquirentes. MB WAY e Stripe estão tecnicamente configurados como integrações centralizadas (um conjunto de credenciais por ambiente da aplicação), mas os webhooks creditam a carteira do utilizador/confirmam participações — não creditam directamente o cofre da aldeia. O destino bancário efectivo dos fundos depende da conta de comerciante contratada junto do adquirente e não pode ser inferido apenas pelo código.

## 1. Modelo actual — o que o código faz

### 1.1 MB WAY

**Configuração do adquirente**

Em `src/lib/mbway.ts`, as configurações são lidas uma vez do ambiente do processo:

- `MBWAY_API_URL`
- `MBWAY_API_KEY`
- `MBWAY_ENTITY_CODE`
- `MBWAY_ENTITY_PHONE`
- `MBWAY_SANDBOX`

O cliente HTTP envia a chave como Bearer token e o código de entidade em `X-Entity-Code`. Não recebe `aldeiaId` nem procura credenciais por aldeia. Assim, a integração implementada usa uma configuração de adquirente global à aplicação, não credenciais MB WAY próprias de cada aldeia.

**Iniciação e confirmação**

`POST /api/pagamentos/mbway` inicia pagamentos para uma participação ou carregamento de saldo. A rota valida a associação interna e o montante, cria/persiste a referência interna e chama `initiatePayment`. A chamada ao adquirente usa o cliente global descrito acima. O número de telemóvel recebido é o do pagador; não é uma credencial de comerciante por aldeia.

O webhook `POST /api/mbway/webhook` valida a assinatura HMAC, reclama o evento e associa-o a uma transacção/participação interna. Para carregamento, `processCarregamento` incrementa `User.saldoCents` e conclui a transacção. Para participação, conclui a participação e regista o movimento de pagamento no ledger do utilizador.

**Destino contabilístico na aplicação**

- Carregamento MB WAY confirmado: aumenta a carteira do utilizador.
- Pagamento MB WAY de participação: conclui a participação e regista o movimento correspondente.
- O webhook MB WAY não cria nem incrementa `Vault.saldoCents` e não cria `VaultTransaction`.

O código prova o destino contabilístico interno, mas não prova em que conta bancária o adquirente liquida os fundos. Com uma única `MBWAY_ENTITY_CODE` e uma única `MBWAY_API_KEY` no processo, o desenho é de adquirente centralizado. A entidade jurídica titular dessa conta e o contrato de liquidação não são dedutíveis do repositório.

### 1.2 Stripe

**Configuração do adquirente**

`src/lib/stripe.ts` lê `STRIPE_SECRET_KEY` de `process.env` e cria uma única instância Stripe reutilizada pela aplicação. `createCheckoutSession` cria sessões com cartão e metadata interna. Não foi encontrada utilização de Stripe Connect, `transfer_data`, `application_fee_amount` ou conta conectada por aldeia no código pesquisado.

O webhook usa `STRIPE_WEBHOOK_SECRET` global para validar os eventos recebidos.

**Iniciação e confirmação**

`POST /api/pagamentos/stripe` valida e reserva uma participação ou uma operação de carregamento de carteira antes de criar a sessão Checkout. A metadata inclui o utilizador e, no caso de participação, o jogo; não configura uma conta Stripe de destino por aldeia.

Em `checkout.session.completed` / `checkout.session.async_payment_succeeded`, `src/app/api/stripe/webhook/route.ts` valida estado pago, moeda e montante e encaminha para:

- `processCarregamento`: credita `User.saldoCents` e conclui a transacção de carregamento;
- `processParticipacao`: conclui as participações e regista o movimento de pagamento no ledger do utilizador.

O webhook Stripe não credita `Vault.saldoCents`, não cria `VaultTransaction` e não distribui automaticamente receitas ao cofre da aldeia.

**Destino contabilístico na aplicação**

O saldo creditado é o da carteira do utilizador; um pagamento de jogo é registado como pagamento/participação. Não há, nestes handlers, uma transferência automática do montante para o cofre da aldeia nem uma distribuição por aldeia.

A conta Stripe que recebe/liquida o pagamento é determinada pela conta associada à chave secreta global. O código consultado não demonstra quem é o titular jurídico dessa conta nem a conta bancária de liquidação.

### 1.3 Transferência bancária

O modelo de dados `Aldeia` contém `iban` e `nomeTitularConta`. A página `src/app/aldeia/[aldeiaId]/...` edita estes campos no contexto da aldeia; a API `src/app/api/aldeias/[id]/route.ts` trata-os como campos sensíveis e exige aprovação do fluxo administrativo aplicável. Portanto, os dados bancários configurados no registo da aldeia são **per-aldeia**.

O componente `src/app/configuracoes/transferencia-section.tsx` é um componente de formulário controlado por props; isoladamente não determina persistência nem âmbito. A persistência per-aldeia é demonstrada pelo schema e pelo ecrã/API de definições da aldeia.

Em `POST /api/wallet/carregar`, uma transferência cria um `PedidoCarregamento` pendente associado a `aldeiaId`; a rota não credita o saldo nem o cofre. O IBAN/titular enviados no pedido podem ser guardados nos dados da notificação. A mensagem ao utilizador diz expressamente que o saldo só será creditado após confirmação administrativa. Este é um fluxo manual, não uma integração bancária automática.

### 1.4 Cofre / Vault

O modelo `Vault` tem `aldeiaId String @unique` e relação directa a `Aldeia`: existe um cofre por aldeia. O saldo é `Vault.saldoCents`; os movimentos são `VaultTransaction`.

O cofre recebe fundos através de fluxos internos explícitos:

1. **Depósito de vendedor:** é criado um `PedidoDepositoCofre` pendente. Na confirmação por administrador, `processarPedidoDepositoCofre` debita a caixa do vendedor, cria o movimento `DEPOSITADO_NO_COFRE`, incrementa o saldo do Vault da aldeia e cria uma `VaultTransaction` confirmada — tudo na mesma transacção DB.
2. **Depósito directo de administrador:** `criarPedidoDepositoCofre`, quando chamado no modo administrador, cria o pedido já confirmado e incrementa o Vault, com movimento de cofre.
3. **Levantamento:** o pedido reserva fundos do Vault; aprovação/rejeição é uma operação interna. O handler consultado não executa uma transferência bancária externa.

Não foi encontrado um caminho nos webhooks MB WAY ou Stripe que deposite automaticamente no Vault. Também não foi identificada uma integração de payout bancário externo neste fluxo de levantamento.

## 2. Tabela de recursos financeiros

| Recurso | Per-aldeia? | Global (.env)? | Onde verificado |
|---|---|---|---|
| Vault / saldo do cofre | **SIM** — um Vault por `aldeiaId` | Não | `prisma/schema.prisma`, modelos `Aldeia` e `Vault`; `src/lib/cofre-deposit.ts` |
| MB WAY credenciais | **NÃO** — não há credenciais por aldeia no modelo/cliente | **SIM** — API URL, API key, entity code, entity phone e webhook secret | `src/lib/mbway.ts`; `src/app/api/mbway/webhook/route.ts` |
| Stripe credenciais | **NÃO** — não há conta conectada/destino por aldeia nos handlers consultados | **SIM** — secret key e webhook secret | `src/lib/stripe.ts`; `src/app/api/stripe/webhook/route.ts` |
| IBAN / titular da conta | **SIM** — campos em `Aldeia` | Não identificado como configuração global do adquirente | `prisma/schema.prisma`; `src/app/aldeia/[aldeiaId]/...`; `src/app/api/aldeias/[id]/route.ts` |
| Cofre: depósitos | **SIM** — pedido e movimento associados à aldeia/Vault | Não | `PedidoDepositoCofre.aldeiaId`; `src/lib/cofre-deposit.ts` |
| Carregamento manual por transferência | **SIM** — pedido associado a `aldeiaId` | Não é gateway | `src/app/api/wallet/carregar/route.ts` |

## 3. Classificação do modelo actual

**Classificação técnica: HÍBRIDO, com adquirência centralizada.**

- **Camada de adquirência (MB WAY e Stripe):** global/centralizada na aplicação, sem credenciais ou contas de destino por aldeia demonstradas no código.
- **Camada de configuração bancária manual:** per-aldeia (IBAN e titular).
- **Camada de carteira e contabilidade operacional:** carteira por utilizador, caixa por vendedor e cofre por aldeia.
- **Liquidação externa:** não demonstrada no código; depende dos contratos e das contas de comerciante configuradas nos fornecedores.

Isto é compatível tecnicamente com um **agregador** (a plataforma centraliza a cobrança e faz reconciliação/distribuição interna), mas o repositório, por si só, não prova que a plataforma seja legalmente o comerciante/intermediário, nem que os fundos sejam liquidados numa conta da plataforma. Também não prova um modelo **directo** em que cada aldeia é comerciante perante o adquirente. Por isso, a classificação do modelo de negócio/legal permanece **AMBÍGUA** até decisão e confirmação contratual.

## 4. Questões abertas para Sandro

1. **Modelo pretendido:** a plataforma será um agregador central (uma conta de comerciante da plataforma, cobrança central e distribuição/liquidação posterior às aldeias) ou cada aldeia será comerciante directo, com a sua própria conta/entidade MB WAY e conta Stripe?
2. **Titularidade e enquadramento:** qual é a entidade que celebra os contratos com Stripe/adquirente MB WAY e recebe a liquidação? Cada aldeia tem NIF e conta bancária próprios? Quem emite o documento fiscal/recibo ao participante? Quem assume IVA, comissões, reembolsos, chargebacks e obrigações de intermediação/pagamento? Estas questões exigem validação jurídica/fiscal e confirmação dos contratos dos fornecedores; não são respondidas pelo código.
3. **Se o modelo for directo por aldeia:** confirmar se cada aldeia terá credenciais/conta de comerciante próprias nos dois fornecedores ou se será usado um produto de marketplace/connect suportado pelo fornecedor. A escolha altera o desenho técnico.
4. **Âmbito do saldo:** o carregamento MB WAY/Stripe é saldo do utilizador utilizável em várias aldeias, ou fundos pertencentes/afectos a uma aldeia específica? O modelo actual credita `User.saldoCents` e não mantém uma alocação financeira por aldeia nesse crédito.
5. **Liquidação no cofre:** o Vault representa dinheiro já recebido numa conta bancária da aldeia, fundos a receber, ou apenas uma contabilidade interna? Actualmente, os webhooks dos adquirentes não o alimentam.

## 5. Refactor potencial — apenas após decisão

Se for escolhido **agregador**, será necessário documentar e validar o papel da entidade central, a titularidade das contas, a reconciliação por aldeia e o mecanismo operacional/jurídico de distribuição. A implementação actual não demonstra a liquidação bancária nem a distribuição de fundos do adquirente para cada aldeia.

Se for escolhido **modelo directo por aldeia**, o refactor provável inclui:

- modelo persistente de configuração de fornecedor por aldeia, com referências seguras a segredos (não guardar chaves em texto simples na tabela);
- resolução de credenciais/adquirente por `aldeiaId` em cada iniciação;
- associação inequívoca de cada pagamento a uma aldeia e validação dessa associação no webhook;
- gestão de endpoints/secrets de webhook por conta ou estratégia de webhook multi-conta suportada pelo adquirente;
- Stripe Connect ou equivalente, se aplicável, com onboarding/KYC e destino de liquidação; não basta substituir `STRIPE_SECRET_KEY` por uma coluna;
- MB WAY: confirmar primeiro o produto/contrato do adquirente e se suporta múltiplas entidades/credenciais por cliente;
- reconciliação contabilística, comissões, reembolsos, chargebacks, falhas e idempotência por conta/aldeia;
- rever o modelo de carteira global do utilizador: definir se o saldo é global ou segregado por aldeia;
- rever o significado do Vault e os fluxos de depósito/levantamento para não confundir crédito contabilístico interno com liquidação bancária real.

A necessidade exacta e o desenho final dependem da decisão de negócio e das capacidades/contratos dos fornecedores. Não iniciar este refactor antes dessa decisão.

## 6. Impacto nas fases F4

- **F4-S3: PASS.** Em 2026-12-12, o Run `48960433376` (commit `8d94202583337046b557a4c63d8a90eb17f4b38b`) concluiu com sucesso: Vitest global `671 passed`, `0 failed`, `4 skipped`; migrações completas em PostgreSQL 16; baseline com exactamente 23 enums; prova Stripe real F4-S2 `4/4 passed`. O teste MB WAY de corrida foi corrigido na fixture, alinhando as três leituras sequenciais de `participacao.findUnique` com a ordem efectiva do handler.
- **F4-S2:** a prova Stripe real demonstra Checkout em test mode, confirmação por webhook assinado, rejeição de assinatura inválida e idempotência do replay (`4/4`). Não prova contas Stripe por aldeia, Connect, liquidação directa ou distribuição para Vault. Se for decidido modelo directo por aldeia, a arquitectura e a prova F4-S2 terão de ser reavaliadas.
- **F4-S4:** desbloqueada para handoff. Deve definir a próxima prova financeira/de segurança, mantendo explícita a distinção entre adquirência centralizada, configuração bancária per-aldeia e liquidação externa não demonstrada.

## 7. Limitações desta auditoria

Auditoria do código e validação runtime limitada às provas registadas em F4-S3: CI Run `48960433376`, Vitest global, migrações/baseline PostgreSQL 16 e integração Stripe em test mode. Não foram consultados extractos bancários, contratos de adquirência, titularidade de contas de comerciante ou documentação jurídica/fiscal. A ausência de referências a Connect/transferências foi verificada nos handlers e helpers financeiros consultados, não constitui prova sobre configurações externas ao repositório.


## 8. F4-S4 — risco operacional POS Offline (GAP-P2)

A fila de vendas POS offline é persistida no `localStorage` do dispositivo e sincronizada com chave de idempotência estável quando a ligação regressa, incluindo tentativas periódicas enquanto a aplicação permanece aberta. **A limpeza dos dados do navegador (por exemplo, `localStorage.clear()`, remoção dos dados do site ou perda do dispositivo) antes da sincronização elimina definitivamente as vendas ainda apenas locais.** O MVP aceita este risco como GAP-P2: não existe cópia remota nem mecanismo de recuperação para vendas que nunca chegaram ao servidor. O operador deve manter o dispositivo e os dados locais intactos até confirmar a sincronização; a mitigação estrutural (IndexedDB persistente/backup remoto e reconciliação) fica para fase posterior.
