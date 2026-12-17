# Fase 3 — Vendedor: plano de execução

Estado: **ABERTA — planeamento formalizado; execução por iniciar**  
Pré-condição: Fase 2 fechada com excepção documentada em `FLOW-ADMIN.md`.  
Método: execução directamente em `main`; reutilizar fixtures e helpers existentes; não criar dados em produção.

## Âmbito validado

### Bloco 1 — operação POS

- **V1** Login vendedor.
- **V2** Dashboard POS.
- **V3** Confirmar carregamento.
- **V4** Venda de participação.
- **V5** Comissão.
- **V6** Fecho de caixa.

### Bloco 2 — entrega e histórico

- **V7** Entrega ao admin.
- **V8** Histórico.
- **V9** Comissão pós-entrega.

### Bloco 3 — resiliência e isolamento

- **V10** Offline.
- **V11** Multi-tenant vendedor.
- **V12** Venda cruzada proibida.

## Fixtures e código existentes a reutilizar

| Recurso existente | Utilização na Fase 3 |
|---|---|
| `prisma/seed-full.ts` | Reutilizar os vendedores semeados, aldeias, jogos, cashbox e movimentos de caixa existentes. O seed inclui `user-joao-vendedor` e movimentos `RECEBIDO_DO_JOGADOR`; confirmar os identificadores/estado actual no seed antes de depender deles. |
| `e2e/helpers/auth.ts` | Reutilizar o fluxo de autenticação já existente; usar `loginAs` quando for necessária uma identidade de fixture isolada. |
| `e2e/cofre-cashbox-flow.spec.ts` | Ponto de partida E2E já existente para login vendedor, dashboard, separador Caixa, pedido de depósito e confirmação administrativa. Não duplicar este percurso; expandir assertivas e snapshots financeiros. |
| `src/features/vendedor/use-offline-sales.ts` | Reutilizar as funções puras `selectOfflineSalesForOperator`, `isSyncableOfflineSale`, `countOfflineSalesRequiringReconciliation`, `preserveConcurrentOfflineSales`, `mergeOfflineSalesAfterSync` e `withOfflineSalesLock`. |
| `src/app/api/vendedor/cashbox/route.ts` | Contrato existente de leitura de cashbox: sessão, permissões `EXECUTE_VENDA`/`MANAGE_ALDEIA`, saldo em cêntimos e movimentos do próprio vendedor. |
| `e2e/flow-audit-spec2-bloco4.spec.ts` | Reutilizar padrões de fixture isolada por tenant, autenticação por cookie e snapshots antes/depois; não reutilizar a lógica específica de sorteios. |

## Sequência de execução

### V1 — Login vendedor
- Fixture de vendedor dedicado, palavra-passe de teste válida e aldeia associada.
- Validar sessão real, cookie HttpOnly, papel e associação tenant.
- Negativas: credenciais inválidas, utilizador desactivado e utilizador sem papel/permissão de vendedor.

### V2 — Dashboard POS
- Abrir o dashboard autenticado e validar carregamento do POS, jogos elegíveis e cashbox.
- Confirmar que os dados apresentados pertencem ao vendedor/aldeia da sessão.
- Guardar snapshot dos saldos e movimentos iniciais.

### V3 — Confirmar carregamento
- Percorrer o fluxo real de confirmação aplicável ao vendedor, identificando primeiro o endpoint e o contrato existentes.
- Validar estado anterior/posterior, saldo, ledger/transacção, cashbox e AuditLog, conforme aplicável.
- Repetir a mesma operação e executar duas chamadas concorrentes; exigir um único efeito financeiro.

### V4 — Venda de participação
- Venda positiva com dinheiro e fixture de jogo aberta, stock disponível e dados válidos.
- Validar participação, pagamento em cêntimos, contador/stock, movimento de cashbox e referência idempotente.
- Negativas: stock esgotado, payload inválido, jogo fechado, método de pagamento não permitido e repetição da mesma chave.

### V5 — Comissão
- Calcular a comissão com a regra configurada no código/fixture, sem assumir percentagens.
- Validar valor em cêntimos, beneficiário, momento de atribuição e correspondência com venda.
- Garantir que replay não duplica comissão.

### V6 — Fecho de caixa
- Fechar/entregar o montante suportado pelo contrato real.
- Verificar saldo antes/depois, movimentos `DEPOSITADO_NO_COFRE` ou equivalentes, pedido, estado e AuditLog.
- Concorrência e repetição não podem debitar duas vezes nem deixar caixa/cofre divergentes.

### V7 — Entrega ao admin
- Reutilizar o percurso de pedido de depósito de `e2e/cofre-cashbox-flow.spec.ts`.
- Validar a transferência vendedor → admin/cofre com snapshots das duas partes e confirmação administrativa.
- Não confundir entrega de caixa com entrega de prémio ou transferência de saldo entre contas.

### V8 — Histórico
- Validar paginação, ordenação, tipos, montantes em cêntimos, referências e ownership.
- Confirmar que o vendedor só consulta o seu histórico.

### V9 — Comissão pós-entrega
- Validar se a comissão é calculada/creditada antes ou depois da entrega conforme implementação existente.
- Comparar comissão, saldo e movimentos antes/depois da entrega; não inferir regra de negócio sem ler o código.
- Testar replay e transições concorrentes.

### V10 — Offline
- Reutilizar a fila local e funções puras existentes.
- Validar venda offline exclusivamente em dinheiro, chave idempotente estável, operador atribuído, sincronização online, falhas/retries e preservação de entradas inválidas.
- Testar dois separadores concorrentes com Web Locks; sem suporte, exigir falha segura sem perda da fila.
- Não simular aprovação de vendas online quando o servidor não confirmou.

### V11 — Multi-tenant vendedor
- Criar vendedor A e vendedor B em aldeias distintas.
- Validar acesso próprio permitido e leitura/alteração de recursos do outro tenant negada.
- Verificar efeitos persistidos antes/depois, não apenas HTTP 403.

### V12 — Venda cruzada proibida
- Vendedor A tenta vender jogo/evento da aldeia B.
- Exigir rejeição antes de qualquer mutação; verificar participação, saldo, cashbox, ledger, comissão e stock sem alterações.
- Cobrir também tentativa de manipular `jogoId`, `aldeiaId` ou identificador do operador no body.

## Gates por cenário

1. **Efeito financeiro:** saldo/cashbox/cofre e movimentos correspondentes verificados na mesma operação.
2. **Cêntimos:** asserts sobre inteiros `*Cents`; conversão para euros apenas na apresentação.
3. **Idempotência:** repetição sequencial e concorrente não duplica participação, débito, crédito, comissão ou movimento.
4. **Tenant:** validar ownership e efeitos persistidos; 403 isolado não prova ausência de mutação.
5. **Offline:** fila inválida/corrupta preservada e visível para reconciliação; mesma chave original nos retries.
6. **CI:** TypeScript, lint, Vitest, build e Playwright verdes no mesmo SHA; gates PostgreSQL quando houver impacto em schema/transacções concorrentes.

## Disciplina de implementação

- Antes de cada teste, mapear o handler, componente, serviço, permissões e testes existentes; confirmar os contratos reais.
- Criar apenas fixtures determinísticas que faltem; evitar alterar o seed global se uma fixture isolada servir.
- Não duplicar o E2E de depósito existente: expandir ou extrair helpers se necessário.
- Não introduzir endpoints nem regras de comissão por suposição.
- Usar directamente `main`, sem branches/PRs. Se CI falhar, diagnosticar job/step/assert antes de corrigir.
- Não tocar em `prisma/schema.postgres.prisma`: é gerado e gitignored; a fonte é `prisma/schema.prisma`.
- Não executar operações na Neon/produção nem alterar secrets.
- Registar cada resultado como PASS, BLOCKED ou GAP com SHA, workflow run e assert; não declarar PASS sem execução.

## Ordem recomendada

1. Inventário de handlers/fixtures e contratos reais V1–V12.
2. V1 + V2.
3. V3 + V4.
4. V5 + V6.
5. V7 + V8 + V9.
6. V10.
7. V11 + V12.
8. CI consolidada e relatório final `FLOW-VENDEDOR.md`.

A Fase 3 só fecha quando os 12 passos tiverem classificação explícita, os efeitos financeiros e cross-tenant estiverem provados e todos os gates aplicáveis estiverem verdes.
