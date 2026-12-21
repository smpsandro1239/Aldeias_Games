# Auditoria End-to-End — Euromilhões (modelo grelha de 1 número)

- Modelo aceite: **Opção A** — cada participação reserva um número inteiro de 1 a 50; o resultado é o primeiro número devolvido pelo fornecedor externo.
- Não é o Euromilhões tradicional 5+2. Esta auditoria não exige nem implementa 5+2, 12 tiers, jackpot rollover, commit/reveal interno do resultado ou pool determinístico.
- Referência de código auditada: SHA `f3d0cfc6379fb1a4eebd760110929e9d2605e794`.
- Ambiente: SQLite de teste e PostgreSQL 16 em CI. Nenhuma escrita em produção/Neon foi efectuada.

## Fluxo end-to-end

```text
Admin da aldeia / Super Admin
  -> POST /api/euromilhoes/grelhas ou POST /api/euromilhoes/recorrentes
  -> Jogo.tipo=euromilhoes + GrelhaEuromilhoes.estado=aberta
Jogador / vendedor POS
  -> POST /api/participacoes (Idempotency-Key obrigatório)
  -> valida número 1..50, grelha, prazo e preço do Jogo
  -> transacção: pagamento + Participacao + stock/ledger + númerosOcupados
  -> quando os 50 números ficam ocupados: estado=preenchida
Admin da aldeia / Super Admin
  -> PUT /api/euromilhoes/grelhas/:id/fechar (CAS aberta -> preenchida)
  -> PUT /api/euromilhoes/grelhas/:id/sortear
  -> consulta fornecedor externo, valida número/data e janela temporal
  -> transacção: CAS preenchida -> sorteada + vencedor + crédito + ledger
     + premioEntregue=true + notificação + libertação de comissão + AuditLog
```

## Inventário confirmado

| Categoria | Contagem confirmada | Elementos |
|---|---:|---|
| Rotas específicas Euromilhões | 5 | grelhas GET/POST, grelhas público GET, fechar PUT, sortear PUT, recorrentes GET/PUT/POST |
| Ficheiros de rotas genéricas utilizados | 3 | participações GET/POST, cancelar participação e estorno excepcional (rotas partilhadas) |
| Handlers de domínio | 1 | `src/app/api/participacoes/_lib/euromilhoes.ts` |
| Modelos Prisma específicos | 1 | `GrelhaEuromilhoes`; integra `Jogo`, `Participacao`, `Transacao`, `AuditLog`, `Notificacao`, `User` |
| Ficheiros de UI | 9 | 5 em `src/app/jogos/euromilhoes/`; 4 em `src/app/admindashboard/euromilhoes/` |
| Ficheiros de teste directamente relacionados | 8 | A6, 2 real-db, 3 unit (provider + 2 GET), PostgreSQL POS characterization, Playwright V-E |
| Ficheiros de domínio/docs auxiliares | 3 | `src/lib/time.ts`, `src/lib/euromillions-api.ts`, `docs/RASPADINHA_AUDIT.md` |
| Ficheiros Euromilhões identificados na árvore | 24 | pesquisa de caminhos `euromilhoes` no tree recursivo, incluindo o novo teste do provider |

Nota: os 5 endpoints específicos acima incluem 7 métodos HTTP porque a rota recorrentes expõe POST/GET/PUT e grelhas expõe GET/POST. A rota de participações é partilhada com os restantes jogos.

## Modelos Prisma

- `GrelhaEuromilhoes`: `jogoId`, `numero`, `estado`, `numerosOcupados`, `premioValorCents`, `sorteioData`, `bloqueioData`, `dataFecho`, `dataSorteio`, `dataResultadoOficial`, `numeroSorteado`, `fonteResultado`, `vencedorId`; unique `(jogoId, numero)`.
- `Jogo`: tipo `euromilhoes`, `precoCents`, stock, limite por utilizador, configuração JSON, recorrência e modo de sorteio externo.
- `Participacao`: uma participação por número, `grelhaId`, dados do número, estado de pagamento, marcador `ganhador` e `premioEntregue` (true após crédito automático positivo).
- `Transacao`: débito/pagamento e crédito de prémio em cêntimos.
- `AuditLog` e `Notificacao`: proveniência da operação de sorteio e aviso ao vencedor.

Fonte: `prisma/schema.prisma`, modelo `GrelhaEuromilhoes` (linhas 1343–1365).

## Endpoints e autorização

| Endpoint | Método | Controlo observado |
|---|---|---|
| `/api/euromilhoes/grelhas` | GET | autenticação; Super Admin global; admin/vendedor limitado à aldeia; jogador 403; select explícito |
| `/api/euromilhoes/grelhas` | POST | autenticação, ownership da aldeia, `MANAGE_ALDEIA`, validação de jogoId/prémio |
| `/api/euromilhoes/grelhas/publico` | GET | público com rate limit; exige jogo existente, tipo Euromilhões e estado aberto; select sanitizado |
| `/api/euromilhoes/grelhas/:id/fechar` | PUT | autenticação, tenant, `MANAGE_ALDEIA`, CAS `estado=aberta` |
| `/api/euromilhoes/grelhas/:id/sortear` | PUT | autenticação, tenant, `MANAGE_ALDEIA`, resultado oficial e CAS `estado=preenchida` |
| `/api/euromilhoes/recorrentes` | POST | autenticação, `CREATE_JOGO`, cria Jogo+grelha numa transacção |
| `/api/euromilhoes/recorrentes` | GET/PUT | exige `CRON_SECRET` |
| `/api/participacoes` | POST | autenticação/dados de cliente, validação, Idempotency-Key, rate limit, permissões e transacção |

## Integração de hora e resultado externo

### Relógio

- `src/lib/time.ts` consulta WorldTimeAPI em `https://worldtimeapi.org/api/timezone/Europe/Lisbon`.
- Timeout: 5 segundos; cache de offset: 5 minutos.
- Falha da WorldTimeAPI: preserva último offset válido; sem cache usa o relógio do servidor. Este fallback é uma limitação operacional, não uma prova de hora oficial.
- `getNextFriday()` avança para a sexta-feira seguinte a partir de sexta-feira às **19:30**; sorteio agendado às 21:30. `getBloqueioData()` subtrai 2 horas.
- Corrigido no histórico recente: `8e265be` + `a7bd1f2`; teste de fronteira 19:29/19:30 incluído.

### Resultado

- `src/lib/euromillions-api.ts` tenta, por ordem:
  1. `https://euromillions-api.vercel.app/api/euromillions/latest`
  2. `https://api.fugete.com/euromillions/latest`
- Endpoints HTTPS públicos; não há chave/API authentication configurada.
- Timeout por fornecedor: 8 segundos. Sem cache nem fila de retry; tenta o segundo fornecedor após falha do primeiro.
- Normaliza vários formatos de payload; exige array não vazio, primeiro número inteiro 1–50 e data textual não vazia.
- O endpoint de sorteio volta a validar número, data parseável, correspondência com a data calendarizada e hora >= sorteioData.
- Se ambos os fornecedores falharem ou a resposta for inválida: resultado `null`; o endpoint responde 503 e não permite número manual.
- Resultado de data diferente: 409; a grelha não transita.
- A proveniência persistida é `fonteResultado="api"`; não distingue o fornecedor exacto. Não existe verificação criptográfica de assinatura da fonte.

## Análise dos 12 estágios

Estados: OK / LACUNA / NÃO APLICÁVEL / DEFERIDO.

| # | Ficheiro:linha | Observação | Estado |
|---:|---|---|---|
| 1 Criação de grelha | `grelhas/route.ts:92–160`; `time.ts:40–65` | Auth + RBAC + tenant; valida jogoId e valor monetário; estado inicial aberta; usa getNextFriday/bloqueio. Não há AuditLog de criação, idempotência nem rate limit. O POST não confirma explicitamente `Jogo.tipo` nem `Jogo.estado`. | LACUNA (MÉDIA) |
| 2 Configuração | `recorrentes/route.ts:35–120`; `schema.prisma:1343–1365` | Jogo.tipo, preço e configuração JSON; prémio por grelha em cêntimos. Corrigido bug de unidade no POST recorrente: grava agora `premioValorCents`, não euros. 5+2/12 tiers/jackpot N/A. | OK |
| 3 API externa | `euromillions-api.ts:1–65`; `sortear/route.ts:82–128` | Dois fornecedores HTTPS, timeout 8s, fallback, validação de número/data e fail-closed 503. Sem autenticação do fornecedor, cache, retry persistente, alerta ou identificação do fornecedor na proveniência. | LACUNA (MÉDIA) |
| 4 Activação/listagem | `grelhas/publico/route.ts:1–34`; `grelhas/route.ts:9–88` | GET público rate-limited e sanitizado; GET privado autenticado/tenant. Sem paginação. Público inclui estados aberta e preenchida; exclui sorteada. Como fechar também escreve preenchida, uma grelha fechada pode continuar listada. | LACUNA (MÉDIA) |
| 5 Compra | `participacoes/_lib/euromilhoes.ts:35–220`; `participacoes/post-handler.ts:108–220, 430–610` | Validação 1–50, preço do jogo, Idempotency-Key/POSOperation, rate limit e efeitos financeiros/ocupação na transacção. O estado passa a preenchida quando 50 números estão ocupados. Concorrência do mesmo número provada em PostgreSQL. | OK |
| 6 POS vendedor | `participacoes/post-handler.ts:250–820`; `pos-characterization.test.ts` | Venda POS e cashbox cobertas por testes PostgreSQL; limites e comissão são tratados pelo fluxo comum de POS. Não existe auditoria separada de recibo fiscal universal/NIF nesta funcionalidade. | OK, com recibo fiscal DEFERIDO |
| 7 Fecho | `fechar/route.ts:7–75` | Auth/tenant/permission; CAS `updateMany(id, estado=aberta)`; 2 fechos simultâneos: 1×200 + 1×409. Não exige grelha cheia nem data de bloqueio; não grava AuditLog próprio. | LACUNA (MÉDIA) |
| 8 Sorteio | `sortear/route.ts:31–302` | Valida estado, números vendidos, resultado externo, data e hora; CAS `preenchida -> sorteada`; transacção inclui vencedor, crédito, ledger, notificação, comissão e AuditLog. API falhada devolve 503 sem fallback manual; dois sorteios simultâneos: 1×200 + 1×409. Sem fila/alerta de retry. | OK, operação externa DEFERIDA |
| 9 Prémio | `sortear/route.ts:150–290` | `updateMany` claim da grelha e da participação; para prémio positivo, incrementa `saldoCents`, cria `Transacao` com referência `SORTEIO-<grelhaId>`, notificação e actualiza `Participacao.premioEntregue=true` na mesma transacção. Falha faz rollback; retry do sorteio não volta a creditar nem a alterar o marcador. Prémio de valor zero não é marcado como entregue porque não houve crédito. | OK |
| 10 Estorno | `participacoes/[id]/cancelar/route.ts:15–133`; `estorno-excepcional/route.ts:66–365` | Cancelamento normal Euromilhões elegível antes do bloqueio e antes do resultado; após resultado final, estorno excepcional reservado a Super Admin, com Idempotency-Key e ledger compensatório. Stripe externo permanece fail-closed quando não implementado. Concorrência específica Euromilhões ainda sem teste próprio. | OK funcional; concorrência DEFERIDA |
| 11 Concorrência PostgreSQL | `pos-characterization.test.ts` | Cinco cenários PASS no job PostgreSQL: criação concorrente de nova grelha, mesmo número, último número livre, dois fechos e dois sorteios. Outros cruzamentos compra+fecho, compra+sorteio, fecho+sorteio e dois estornos específicos Euromilhões não foram testados. | LACUNA (MÉDIA) |
| 12 Segurança | endpoints acima; `e2e/vistoria-euromilhoes-isolamento.spec.ts` | GET público sanitizado, GET privado autenticado, RBAC/tenant, rate limit público e compra; testes V-E cobrem isolamento. MFA/CSRF/CORS e XSS por payload específico não têm matriz Euromilhões própria. API externa é pública e sem autenticação. | LACUNA (MÉDIA) |

### Itens explicitamente NÃO APLICÁVEIS

- Combinação de cinco estrelas/números + duas estrelas: **NÃO APLICÁVEL** — este produto vende um único número 1–50.
- 12 tiers de prémios: **NÃO APLICÁVEL** — existe um valor de prémio configurado por grelha.
- Jackpot rollover: **NÃO APLICÁVEL** — não há jackpot acumulado interno.
- Commit/reveal interno do resultado: **NÃO APLICÁVEL** — o resultado é obtido de API externa e a proveniência/data são guardadas.
- Pool determinístico: **NÃO APLICÁVEL** — não existe sorteio interno de números; o número vem da fonte externa.
- Seed/clientSeed: **NÃO APLICÁVEL** ao resultado oficial. Os hashes por participação no handler não substituem nem determinam o número oficial.

## Correcções aplicadas nesta auditoria

| Gap | Correcção | SHA |
|---|---|---|
| Prémio em grelha recorrente guardava euros no campo Cents | POST recorrente passou a persistir `premioValorCents` já convertido; teste A6 verifica 5€ -> 500 cêntimos | `05df77db484ada5fb9841f3417e69fc7a3ec4c0d`; teste `fdf1f6eb68951e5382e5e95d5f0498485542c9b0` |
| Último número da grelha podia produzir HTTP 500 quando a outra compra já tinha preenchido a grelha | POST participações traduz estado da grelha fechada/bloqueada em HTTP 409; teste de concorrência PostgreSQL | `59576bad7bc61002e63d0ec508610d622951f2b1`; teste `f3d0cfc6379fb1a4eebd760110929e9d2605e794` |
| Resultado externo sem testes directos do adapter | Adicionados testes para resposta válida, fallback HTTP, número fora de intervalo, ausência de data e timeout/erro de rede | `e20d6670f248ad8ceabe2a1d5cc8cbcf41d55d20` |
| Concorrência de fecho/sorteio/último número não coberta no POS PostgreSQL | Adicionados testes concorrentes com Postgres 16 | `415a9d18ada05b584c989d65697c6473a1728f7f` |

## Cobertura de testes e evidência

- `src/__tests__/unit/euromilhoes-api.test.ts`: 4 testes de fornecedor externo (validação, fallback, range, data, timeout).
- `src/__tests__/integration/euromilhoes-a6.test.ts`: fluxo monetário, compra, fecho/sorteio e isolamento; inclui regressão de prémio recorrente 5€ = 500 cêntimos.
- `src/__tests__/integration/real-db/euromilhoes-correcao.test.ts`: fluxo de compra e sorteio com provider mockado, crédito único, ledger, notificação, AuditLog, rejeição de data antiga e indisponibilidade 503.
- `src/__tests__/integration/postgres/pos-characterization.test.ts`: job PostgreSQL 16 `155478482647`; **2 ficheiros / 32 testes PASS**. Cinco cenários de concorrência Euromilhões acima referidos.
- Playwright V-E: V-E.1..V-E.7, V-E.3a e V-E.9 PASS; V-E.8 mantém SKIP `BLOCKED-EXTERNAL #63`. O E2E real não consegue interceptar com `page.route()` o fetch executado no servidor Next.js. O caminho de sorteio está coberto nos testes de integração com mock do módulo provider; não se declara V-E.8 PASS.
- O teste de sorteio de integração valida número 9, vencedor, crédito, transacção única, notificação e AuditLog; a repetição devolve 409 sem crédito adicional.



## Lógica de prémios — modelo grelha 1 número

### Configuração do prémio

- O prémio é definido por grelha, não por um pool global:
  - `premioDescricao`: descrição opcional.
  - `premioValorCents`: inteiro em cêntimos, convertido a partir de `premioValor` por `toCents`.
- A configuração é recebida no `POST /api/euromilhoes/grelhas`.
- Não existe pool global de prémios nem número de prémios garantidos.

### Atribuição do prémio

- O sorteio compara `numeroSorteado`, obtido da API externa, com os números ocupados/vendidos na grelha.
- Só uma participação correspondente com `estadoPagamento = concluido` pode ser declarada vencedora.
- Se não existir correspondência paga, não há vencedor nem crédito.
- O modelo permite no máximo um vencedor e um prémio por grelha.

### Garantia de pagamento

- O sorteio reclama a grelha com um CAS: `updateMany` condicionado por `id` e `estado = preenchida`, alterando o estado para `sorteada`.
- Se `count !== 1`, é lançado `GRELHA_JA_SORTEADA` e a rota responde 409.
- A participação vencedora também é reclamada condicionalmente por `id`, `grelhaId`, `estadoPagamento = concluido` e `ganhador = false`.
- Quando `premioValorCents > 0`, a mesma transacção:
  - incrementa `User.saldoCents` apenas se o utilizador existir e `deletedAt = null`;
  - cria `Transacao` do tipo `premio_dinheiro`, com referência `SORTEIO-{grelhaId}`;
  - cria a notificação ao vencedor;
  - grava o `AuditLog` do sorteio.
- A falha de qualquer operação reverte a transacção inteira; não fica um crédito parcial.

### Cenários em que o prémio não é pago

- O número sorteado não corresponde a número vendido: não há vencedor nem crédito.
- O número está marcado como vendido mas não existe participação paga correspondente: `NUMERO_MARCADO_VENDIDO_SEM_PARTICIPACAO_PAGA`; rollback e resposta 409.
- O utilizador vencedor foi eliminado/inactivado (`deletedAt != null)): `UTILIZADOR_VENCEDOR_INDISPONIVEL`; rollback e resposta 409.
- Valor do prémio inválido: `VALOR_PREMIO_INVALIDO`; rollback e resposta 409.
- Se o valor configurado for zero, a atribuição do vencedor pode ser registada, mas não é criado movimento de crédito monetário.

### Receita e custo

- Receita bruta do jogo: soma dos preços efectivamente pagos pelas participações/números vendidos.
- Custo de prémios: zero ou um crédito por grelha, no montante configurado nessa grelha; acrescem as comissões aplicáveis.
- O sistema não garante “X prémios”; garante o processamento transaccional do prémio configurado quando existe vencedor válido.
- Máximo: um prémio por grelha.

### Comparação com Euromilhões 5+2

- Este é o modelo intencional da Opção A: uma grelha corresponde a um número de 1–50.
- Não existem pool de prémios, 12 escalões/tier nem jackpot rollover.
- Múltiplos vencedores ou prémios garantidos exigiriam um modelo de prémios diferente, fora do âmbito desta implementação.

## Gaps deferidos para TODO.md

1. AuditLog, idempotência e rate limit para criação manual de grelhas; validar tipo/estado do jogo antes da criação.
2. Decidir semântica de grelhas fechadas/preenchidas no GET público e adicionar paginação se a escala o exigir.
3. Guardar fornecedor exacto e versão/identificador da extracção; estudar retry persistente, alerta e política de indisponibilidade.
4. Definir se fecho manual de grelha parcial é permitido; adicionar AuditLog ao fecho.
5. Testar corridas cruzadas compra+fecho, compra+sorteio, fecho+sorteio e estorno concorrente em PostgreSQL.
6. Matriz de segurança específica para MFA admin, CSRF/CORS e XSS; controles transversais permanecem no backlog A01/A02.
7. Testar timeout/HTTP 500 do fornecedor ao nível do endpoint completo e não apenas do adapter.

## Limitações conhecidas

- `BLOCKED-EXTERNAL #63`: V-E.8 real depende da publicação do resultado oficial e da disponibilidade de fornecedor externo. Não é contado como PASS.
- Os fornecedores são APIs públicas de terceiros; a aplicação valida estrutura, número, data e calendário, mas não valida assinatura criptográfica da fonte.
- A indisponibilidade de WorldTimeAPI pode levar ao relógio do servidor quando ainda não existe offset válido.
- Não foram executadas alterações em produção/Neon.
- O modelo de um número não equivale ao Euromilhões tradicional 5+2; essa diferença é intencional e está formalizada na Opção A.


## Correcção — marcador de entrega no sorteio automático (21/12/2026)

- O handler `PUT /api/euromilhoes/grelhas/[id]/sortear` marca agora `Participacao.premioEntregue=true` depois do crédito positivo, ledger e notificação, ainda dentro da mesma transacção Prisma.
- O claim do vencedor exige `premioEntregue=false`; a actualização final usa `updateMany` condicional (`id + grelhaId + ganhador=true + premioEntregue=false`) e exige exactamente uma linha alterada.
- Uma falha nesta actualização lança erro e reverte a transacção inteira: estado da grelha, crédito, movimento financeiro, notificação e marcador.
- Em prémio de valor zero, não há crédito automático e o marcador mantém-se false.
- A asserção de reconciliação em `src/__tests__/integration/postgres/full-journey.test.ts` foi actualizada para exigir `premioEntregue=true` para os quatro vencedores. O cenário Euromilhões da Full Journey e a Fase 9 passaram em PostgreSQL 16 no job `postgres-mfa`.
- Sem alterações ao schema Prisma. Na `full-journey.test.ts` foi alterada apenas a asserção de reconciliação de `premioEntregue` para esperar `true`; nenhum cenário ou fluxo da Full Journey foi reescrito.

### Evidência final CI — 21/12/2026

- HEAD de validação: `22b8a52edd33335be9d1f5129f7fde794f54e0f6`.
- CI run `50739680271`, job `postgres-mfa` `156573706350` — SUCCESS; a Full Journey PostgreSQL 16, incluindo a Fase 9, passou.
- CI principal: run `50739680271`, job `ci` `156573706297` — SUCCESS; 96 ficheiros Vitest PASS, 2 SKIP e Playwright 317 PASS.
- Audit Cycle 0: run `50739680194`, job `156571739430` — SUCCESS; 877 Vitest PASS e 317 Playwright PASS.
- Security Audit: run `50739680145` — SUCCESS. Migration & Seed Ledger: run `50739680199` — SUCCESS.
