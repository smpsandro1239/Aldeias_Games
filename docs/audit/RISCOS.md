# Riscos — Aldeias Games 2026

## RISK-PAY-001 — Stripe test mode não configurado
- Estado: aberto
- Impacto: E2E real com Stripe não verificável.
- Bloqueia produção? NÃO — a lógica interna é testada com mocks; a integração real permanece por validar.
- Ação: configurar `STRIPE_SECRET_KEY` de test mode nos GitHub Secrets.

## RISK-PAY-002 — MBWay sandbox não configurado
- Estado: aberto
- Impacto: E2E real com MBWay não verificável.
- Bloqueia produção? NÃO — a lógica interna é testada com mocks; a integração real permanece por validar.
- Ação: configurar as credenciais `MBWAY_*` de sandbox nos GitHub Secrets.

## RISK-AG004 — Backfill histórico não actualizou contadores
- Estado: em correcção (PR #3).
- Impacto: foram reportados 4 jogos com `totalAngariado` desactualizado; a extensão real e os valores carecem de reconciliação em ambiente de produção.
- Bloqueia produção? NÃO após execução controlada e validação do script de reconciliação.
- Ação: executar `scripts/reconcile-game-totals.ts --dry-run`, rever alertas e só depois aplicar com `--apply`.

## RISK-MIGRATIONS — 13 zero-step migrations
- Estado: aberto.
- Impacto: o histórico de migrations não é, isoladamente, uma fonte de verdade completa do schema.
- Bloqueia produção? NÃO, desde que o schema actual e o processo de deploy sejam validados.
- Ação: auditoria futura em PR separado.


## AUDIT-MT-001 — Isolamento multi-tenant dos handlers partilhados

- Estado: auditoria estática concluída em `audit/multi-tenant-shared-handlers`.
- Âmbito: `src/app/api/participacoes/_lib/{euromilhoes,poio,raspadinha,rifa}.ts`, despacho em `_lib/index.ts` e fronteira HTTP em `src/app/api/participacoes/route.ts`.
- Resultado: não foi identificada uma falha P0 de isolamento nos quatro handlers no fluxo de criação de participações.
- Limite importante: os handlers não chamam `requirePermission` nem recebem `aldeiaId`; são serviços internos que operam sobre o `JogoWithEvento` validado pelo route. A fronteira HTTP é responsável pela autorização multi-tenant. Não devem ser invocados directamente por novas rotas sem repetir essa autorização.

### Evidência por handler

| Handler | Valida aldeia directamente? | Isolamento observado | Candidato P0? |
| --- | --- | --- | --- |
| Euromilhões | Não | A validação da grelha explícita compara `grelha.jogoId` com `jogo.id`; na transacção, a grelha é lida por `{ id, jogoId }`. O jogo é carregado pelo route e a autorização vendedor/admin compara `jogo.evento.aldeiaId` com `user.aldeiaId`. | Não identificado |
| Poio da Vaca | Não | As leituras de participações são sempre limitadas a `jogoId: jogo.id`; a autorização da aldeia é feita no route antes de chamar o handler. | Não identificado |
| Raspadinha | Não | As contagens/leitura de prémios são limitadas a `jogoId: jogo.id`; a leitura do jogo usa o mesmo ID já carregado e validado pelo route. | Não identificado |
| Rifa | Não | A verificação de números vendidos usa `jogoId: jogo.id`; os registos criados usam o `jogoId` validado no pedido e a restrição única é por jogo/número. A autorização da aldeia é feita no route. | Não identificado |

### Fronteira de autorização verificada

- `POST /api/participacoes`: carrega o jogo por `data.jogoId` incluindo `evento`; para `vendedor` e `aldeia_admin`, rejeita com 403 quando `jogo.evento.aldeiaId !== user.aldeiaId`, antes de chamar `handler.validate` e antes da transacção.
- `GET /api/participacoes`: `aldeia_admin` recebe apenas jogos cujo evento pertence ao seu `aldeiaId`; `vendedor` fica limitado a `vendedorId = user.id`; utilizador normal fica limitado às próprias participações. O filtro de aldeia pedido só é aceite para super_admin ou para a própria aldeia_admin.
- `requirePermission` não é usado neste caminho; a autorização é explícita no route. Os handlers não constituem uma fronteira de autorização independente.
- A compra por utilizadores normais não autenticados com dados de cliente e por utilizadores autenticados comuns não é restringida à aldeia do comprador neste route; trata-se do fluxo público de compra e não foi classificado como fuga de dados/controlo entre tenants. Pagamentos em dinheiro exigem vendedor/admin com `EXECUTE_VENDA`.

### Limitações / próximos controlos

- Esta conclusão é uma revisão estática do caminho de participações partilhado; não prova isolamento de outras rotas administrativas, sorteios, gestão de grelhas ou endpoints específicos dos jogos.
- Não foram executados testes E2E multi-tenant novos nesta auditoria. A evidência dinâmica continua a ser necessária para fechar a verificação de regressão.
- Não foi criada issue P0 porque não foi reproduzida nem localizada uma falha P0 nos quatro handlers.
