# SPEC 2 — Inventário técnico B5–B7

- Snapshot analisado: `bbc396a4fd06bad6a05f933962ca1a73a4a8eb7d` (`main`).
- Data: 09/12/2026.
- Método: leitura estática dos handlers, serviços, schema, UI e testes existentes.
- Execução nesta ronda: **nenhum teste foi executado**. Este documento não declara PASS de runtime nem substitui a execução dos gates no SHA de fecho.
- Âmbito: B5 carregamentos; B6 fecho/sorteios Poio, Rifa e Euromilhões; B7 entrega física/monetária e reconciliação.

## Resumo executivo

| Área | Estado | Conclusão |
|---|---|---|
| B5 — Aprovar carregamentos | PARCIAL | Confirmação administrativa com claim atómico e teste PostgreSQL de concorrência. Faltam prova directa de isolamento/listagem, auditoria persistente no handler e correcção do contrato cêntimos/euros na UI. |
| B6 — Fechar e sortear | BLOQUEADO | Poio/Rifa têm commit/reveal e testes. Caminhos recorrentes criam jogos elegíveis abertos sem pré-compromisso; a venda não exige hash/seed. Risco crítico de integridade do sorteio. |
| B7 — Entregar prémios | PARCIAL | Existem fluxos distintos para entrega física, conversão monetária, reclamação de raspadinha e prémio automático Euromilhões. Faltam provas cross-tenant específicas e alguns testes concorrentes. |

### Semântica PASS/GAP/BLOCKED

- **PASS (código/teste existente):** handler e teste relevante localizados; não significa reexecução nesta ronda.
- **GAP:** ausência de controlo, teste ou prova específica identificada.
- **BLOCKED:** risco crítico que impede avançar para execução de negócio sem resolução/decisão.
- A promoção formal a PASS exige execução comprovada dos testes/gates no SHA de fecho.

---

## B5 — Aprovar carregamentos

### Handlers e contratos

| Operação | Endpoint / ficheiro | Evidência estática | Estado |
|---|---|---|---|
| Listar pedidos administrativos | `GET /api/admin/pedidos-carregamento` — `src/app/api/admin/pedidos-carregamento/route.ts:9-62` | `MANAGE_ALDEIA`; filtra por `aldeiaId` apenas quando `role=aldeia_admin` **e** `user.aldeiaId` existe. Se faltar `aldeiaId`, o `where` permanece vazio. | GAP |
| Confirmar pedido | `POST /api/admin/pedidos-carregamento/[id]/confirmar` — `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts:10-115` | Verifica tenant antes da transacção; `updateMany(id, estado='pendente')` é o claim; saldo em `saldoCents`, `Transacao` e `Notificacao` são criados na mesma transacção. | PASS (código/teste existente) |
| Confirmação duplicada/concorrente | Mesmo handler | Claim condicional impede dois créditos. A resposta de repetição é HTTP 400 (`PEDIDO_JA_PROCESSADO`). | PASS (código/teste existente) |
| Auditoria persistente | Mesmo handler | O handler escreve `logger.info` após commit, mas não cria `AuditLog` nem `AlteracaoParticipacao`. Logger operacional não substitui registo de auditoria persistente. | GAP |
| Apresentação do montante | `src/app/admindashboard/pedidos/page.tsx:71-76,242` | API devolve `valor: p.valorCents`; a UI passa esse número directamente a `formatCurrency()`, que formata o argumento como euros (`src/lib/utils.ts:65-69`). Ex.: 2500 cêntimos são apresentados como 2.500,00 €, em vez de 25,00 €. | GAP — P1 |
| Isolamento cross-tenant | GET + POST | O POST devolve 403 se um `aldeia_admin` tenta confirmar pedido de outra aldeia. Não foi localizado teste directo Admin A/B para estes endpoints. O GET não falha fechado quando falta `user.aldeiaId`. | GAP |

### Testes existentes

- `src/__tests__/integration/postgres/carregamento-atomicity.test.ts:272-333`: rejeita valor legado inválido; duas confirmações concorrentes resultam num único sucesso/crédito; saldo final e número de movimentos são verificados.
- `src/__tests__/integration/real-db/wallet-manual-topup-flow.test.ts:84-196`: pedido idempotente, confirmação única, saldo, ledger, notificação e auditoria no fluxo manual aí coberto.
- Estes testes não substituem a cobertura de GET/admin cross-tenant nem provam o AuditLog do handler `POST /api/admin/pedidos-carregamento/[id]/confirmar`.

### Endpoints adjacentes que têm de constar da matriz B5

Não devem ser confundidos com o endpoint administrativo principal, mas são produtores/consumidores do mesmo modelo:

1. `POST /api/carregamento` — `src/app/api/carregamento/route.ts`: recebe `aldeiaId` do body e cria pedido; não foi observada validação de pertença do utilizador à aldeia antes da criação.
2. `PUT /api/carregamento/[id]` — confirmação por vendedor e ramos de autorização/rejeição administrativa. O ramo admin chama `requirePermission` sem `aldeiaId`; a revisão de tenant para os ramos admin precisa de teste específico.
3. `GET/PATCH /api/pedidos-carregamento` — rota alternativa. O PATCH tem claim condicional e transacção para saldo/ledger, mas a revisão não encontrou validação explícita do tenant do administrador antes de operar sobre o pedido.
4. `GET /api/admin/pedidos-carregamento` e `POST /api/admin/pedidos-carregamento/[id]/confirmar` são os endpoints usados pela página `admindashboard/pedidos`.

**Matriz B5 a executar:** listagem Admin A/B/super-admin; pedido da Aldeia A não aparece para B; aldeiaId ausente falha fechado; confirmação A por B devolve 403 sem alterar estado/saldo/ledger/notificação; confirmação válida; retry e concorrência; montante exacto em cêntimos; AuditLog; formatação €; validação dos caminhos alternativos acima.

---

## B6 — Fechar jogos e executar sorteios

### Poio e Rifa — commit/reveal

| Passo | Endpoint / ficheiro | Evidência estática | Estado |
|---|---|---|---|
| Pré-compromisso na criação normal | `POST /api/jogos` + `src/lib/sorteio-commit.ts` | `shouldPreCommitOnCreate()` selecciona Poio/Rifa/Tombola no modo app; `persistPreSaleCommit()` grava seed, hash, registo Sorteio e AuditLog na mesma transacção antes das vendas. | PASS (código/teste existente) |
| Fecho | `PATCH /api/sorteios`, `action='commit'` | Para jogos com pré-compromisso, verifica participações pagas e pagamentos pendentes e fecha com claim condicional. Jogos legados sem pré-compromisso seguem um caminho de commit tardio. | PASS / GAP legado |
| Reveal | `POST /api/sorteios` | Verifica compromisso, client seed quando aplicável, jogo fechado e fase pendente; claim do jogo, registo Sorteio e vencedor dentro da transacção. | PASS (código/teste existente) |
| Dupla execução | Mesmo handler | Claims condicionais no jogo e Sorteio; devolve conflito quando já finalizado/revelado. Não foi localizado teste concorrente explícito de dois reveals simultâneos. | GAP de teste |
| Vencedor/saldo | Mesmo handler | Poio/Rifa persistem vencedor; o prémio monetário é tratado no fluxo administrativo B7, não se deve assumir crédito automático neste endpoint. | PASS (contrato identificado) |

### Bloqueio crítico — caminhos recorrentes sem pré-compromisso

A criação manual normal já foi actualizada para pré-comprometer a seed antes da venda. A documentação histórica de `RISK-DRAW-001` que afirma que **toda** a criação normal abre sem compromisso está parcialmente desactualizada. A falha estrutural permanece nos caminhos recorrentes:

- `POST /api/jogos/recorrentes` cria jogo com `estado='aberto'` sem chamar `shouldPreCommitOnCreate` nem `persistPreSaleCommit` (`src/app/api/jogos/recorrentes/route.ts:43-68`).
- `PUT /api/jogos/recorrentes` cria novas ocorrências abertas sem compromisso (`.../route.ts:128-145`).
- `POST /api/eventos/process-recurring` copia jogos de templates para eventos novos com `estado='aberto'`, sem hash, seed ou registo Sorteio (`src/app/api/eventos/process-recurring/route.ts:91-105`).
- `POST /api/participacoes` reexporta `post-handler`; o handler consulta e bloqueia por estado/stock, mas o select e o claim transaccional não incluem `hashSorteio` nem `seedSorteio` (`src/app/api/participacoes/post-handler.ts:207-230,412-435`).
- O caminho legacy de `PATCH /api/sorteios` cria uma seed quando o jogo ainda não tem compromisso e só depois verifica que existem participações pagas (`src/app/api/sorteios/route.ts:129-176`).

**Classificação:** BLOCKED — risco CRÍTICO / candidato P0 de integridade e imparcialidade do sorteio. O código permite que jogos recorrentes elegíveis aceitem vendas sem compromisso prévio e que a seed seja escolhida no fecho, depois de existirem participações. Não há evidência de exploração efectiva; a falha é estrutural e verificável. Não iniciar E2E de sorteios recorrentes nem promover B6 a PASS enquanto a invariável pré-venda não estiver garantida em todos os caminhos de criação e na transacção de venda.

### Euromilhões — grelha e resultado oficial

| Passo | Endpoint / ficheiro | Evidência estática | Estado |
|---|---|---|---|
| Fechar grelha | `PUT /api/euromilhoes/grelhas/[id]/fechar` | Valida tenant, permissão e estado aberto; actualiza grelha e, se aplicável, finaliza o jogo. O update de fecho não é um claim condicional dentro de transacção. | GAP de concorrência |
| Sortear | `PUT /api/euromilhoes/grelhas/[id]/sortear` | Exige grelha preenchida, números vendidos, data configurada e resultado oficial válido da mesma data; claim `estado='preenchida'`; vencedor, crédito em cêntimos, ledger, notificação e AuditLog na mesma transacção. | PASS (código/teste existente) |
| Repetição/concorrência | Mesmo handler | Claim `updateMany` impede segundo sorteio; erros de claim devolvem 409. Não foi localizado teste de duas chamadas concorrentes ao sorteio. | GAP de teste |
| Provider | `getLatestFirstNumber()` | Testes de integração substituem o provider por mock; não constituem prova de disponibilidade/contrato real da API externa. | BLOCKED para validação externa |

### Testes existentes B6

- Poio: `e2e/flow-audit-a3-a8-poio.spec.ts:324-349` — A8.1 commit/fecho; A8.2 reveal/finalização; A8.3 resultado e ausência de crédito automático.
- Rifa: `e2e/flow-audit-a4-rifa.spec.ts:227-250` — A4.4 commit/fecho; A4.5 reveal/finalização.
- Commit/reveal real-DB: `src/__tests__/integration/real-db/sorteios-correcao.test.ts:309-424,490-535,538-630` — hash, winner, AuditLog, notificações, pagamentos pendentes, sem vencedor e seed adulterada.
- Euromilhões: `src/__tests__/integration/real-db/euromilhoes-correcao.test.ts:373-460` — vencedor por número unitário e rejeição de resultado oficial de outra data.
- Multi-tenant Euromilhões: `e2e/multi-tenant.spec.ts:324-...` — fecho/sorteio cross-tenant 403.
- Falta teste directo dos caminhos recorrentes sem pré-compromisso, da invariável de venda, e de concorrência no fecho/reveal/sorteio.

---

## B7 — Entrega de prémios

### Fluxos correctos por modalidade

| Modalidade | Endpoint / ficheiro | Movimento e auditoria | Estado |
|---|---|---|---|
| Entrega física | `PUT /api/participacoes/[id]` — `src/app/api/participacoes/[id]/route.ts:73-182` | Valida tenant/permissão, vencedor, estado ainda não entregue e método/observações; claim condicional e `AlteracaoParticipacao(tipoAlteracao='entrega_premio')` na mesma transacção. Não deve criar movimento financeiro. | PASS (código/teste existente) |
| Conversão monetária administrativa | `POST /api/admin/convert-prize` | Valida tenant, valor exacto em cêntimos e valor configurado; claim condicional, incremento `saldoCents`, `Transacao` e `AlteracaoParticipacao` na mesma transacção. | PASS (código/teste existente) |
| AuditLog da conversão | Mesmo handler + `src/lib/audit.ts:32-69` | `logAudit` é chamado depois do commit financeiro e engole falhas; a evidência `AlteracaoParticipacao` é transaccional, mas o AuditLog secundário não é atómico com o crédito. | GAP de robustez |
| Raspadinha — carteira/cofre/jogar novamente/pagar cliente | `POST /api/participacoes/[id]/claim-premio` | Apenas raspadinha; claim `premioEntregue=false`, movimentos de carteira/cashbox ou pedido de cofre e `AlteracaoParticipacao` na transacção. Notificações são posteriores ao commit. | PASS (código/teste existente) |
| Euromilhões — prémio automático | `PUT /api/euromilhoes/grelhas/[id]/sortear` | Crédito em `saldoCents`, `Transacao`, notificação e AuditLog na mesma transacção do claim da grelha. | PASS (código/teste existente) |

**Importante:** `GET/PATCH /api/admin/entregas-saldo` gere transferência de saldo entre vendedor e administrador. Não é o endpoint de entrega de prémio e não deve ser usado como substituto de B7.

### Testes existentes B7

- Conversão monetária Poio: `e2e/flow-audit-a3-a8-poio.spec.ts:370-444` — vencedor de fixture, saldo, ledger 10.000 cêntimos, AuditLog e segunda conversão 409.
- Conversão monetária Rifa: `e2e/flow-audit-a4-rifa.spec.ts:252-288` — saldo, ledger, AuditLog e segunda conversão 409.
- Entrega física Rifa: `e2e/flow-audit-a4-rifa.spec.ts:290-345` — entrega, leitura, AlteracaoParticipacao e segunda entrega 409.
- Atomicidade monetária: `src/__tests__/integration/real-db/admin-convert-prize-atomicity.test.ts:131-188` — valor inválido, crédito único e concorrência 200/409.
- Isolamento de reclamação raspadinha: `src/__tests__/integration/real-db/claim-premio-validation.test.ts:281-595` — pagamento/revelação, tenant, ownership, destino cofre e email verificado.
- Entrega multi-tenant: `e2e/multi-tenant-participacoes.spec.ts:374-397` — entrega positiva na própria aldeia para os quatro tipos de jogo.

### Gaps B7

1. Não foi localizado teste negativo directo de Admin A a entregar fisicamente ou converter prémio de participação da Aldeia B.
2. A entrega física tem teste explícito de duplicação no E2E Rifa, mas não foi localizado teste concorrente real-DB para duas entregas simultâneas.
3. A conversão monetária tem teste concorrente real-DB; falta um caso cross-tenant específico no teste `admin-convert-prize-atomicity.test.ts`.
4. A auditoria durável principal é `AlteracaoParticipacao`; o `AuditLog` de `convert-prize` é best-effort fora da transacção. A decisão de exigir atomicidade do AuditLog deve ser tratada como critério de SPEC 2.
5. A reconciliação deve comparar saldo antes/depois com exactamente um movimento ledger por referência; entrega física deve manter saldo e ledger inalterados. Não existe um endpoint de reconciliação de prémios a substituir estas asserções.

---

## SPEC 2 consolidada — sequência de execução após desbloqueio

### B5 — carregar e aprovar

1. GET pendentes por tenant: Admin A, Admin B, super-admin; aldeiaId ausente deve falhar fechado.
2. POST confirmação válida: estado, saldoCents, uma Transacao e uma Notificacao.
3. Repetição e concorrência: exactamente um crédito, ledger e notificação; restantes chamadas recusadas.
4. Cross-tenant: Admin B não lista nem confirma pedido A; saldo/estado/ledger/notificação sem alterações.
5. Montante legado inválido e fronteira exact-cent.
6. AuditLog persistente e contrato de valor API/UI (cêntimos vs euros).
7. Testar ou desactivar explicitamente caminhos alternativos `/api/carregamento`, `/api/carregamento/[id]` e `/api/pedidos-carregamento` no fluxo admin.

### B6 — fechar e sortear

1. Garantir pré-compromisso antes de qualquer venda nos caminhos manuais e recorrentes.
2. Garantir que a transacção de venda rejeita jogo elegível sem compromisso válido.
3. Poio/Rifa: fecho, reveal, hash verificável, vencedor e estado final; sem dupla execução concorrente.
4. Euromilhões: fecho de grelha, resultado oficial com data correspondente, vencedor, crédito, ledger, notificação e AuditLog; provider indisponível/data errada não altera estado financeiro.
5. Cross-tenant 403 para fecho e sorteio em todas as modalidades relevantes.
6. Distinguir resultado de sorteio de entrega monetária: Poio/Rifa exigem fluxo B7 para converter/entregar prémio; Euromilhões pode creditar automaticamente; raspadinha é apurada na compra.

### B7 — entregar prémios

1. Entrega física: vencedor, tenant, método/observações, claim único, AlteracaoParticipacao; saldo/ledger inalterados.
2. Conversão monetária: valor permitido, exact-cent, claim único, saldoCents + Transacao + auditoria.
3. Concorrência/replay: apenas um claim, sem segundo crédito/movimento.
4. Raspadinha: validar cada claimType e o destino correcto (wallet, cashbox ou pedido de cofre).
5. Euromilhões: reconciliação entre premioCents, saldo e Transacao.
6. Cross-tenant negativo para entrega física, conversão e claims de operador.

### Gates SPEC 2

- Matriz PASS/GAP/BLOCKED com evidência por passo.
- Nenhum PASS final sem execução comprovada.
- Cross-tenant negativo nas rotas administrativas e de entrega.
- Saldo e ledger reconciliados em cêntimos, com referências únicas por operação.
- Idempotência e concorrência nos claims financeiros.
- Auditoria persistente alinhada com a transacção ou limitação explicitamente aceite.
- Typecheck, lint, Vitest, build, Playwright e gates PostgreSQL no mesmo SHA de fecho.
- **B6 permanece bloqueada** até a invariável de pré-compromisso ser aplicada aos caminhos recorrentes e exigida na transacção de venda, ou existir decisão formal documentada que altere esse requisito.

## Decisão desta ronda

- Inventário B5–B7: **documentado**.
- Alterações de produção/schema/fixtures: **nenhumas**.
- Testes B5–B7: **não executados**, conforme a ordem de inventariar antes de testar.
- Bloqueio: risco crítico de pré-compromisso nos caminhos recorrentes (RISK-DRAW-001).
- Próxima acção: tratar o bloqueio de integridade do sorteio antes de iniciar a execução E2E consolidada.


### Revalidação adicional B5 — isolamento tenant nos endpoints alternativos (09/12/2026)

A leitura integral dos handlers alternativos confirma uma lacuna de autorização com impacto financeiro e de confidencialidade. Estes endpoints fazem parte do domínio de carregamentos e não podem ficar fora da matriz:

1. `GET /api/pedidos-carregamento`:
   - `requireAnyOfPermissions(user.id, ['EXECUTE_VENDA', 'MANAGE_ALDEIA'])` é chamado sem `aldeiaId`.
   - O handler começa por limitar `aldeia_admin` a `user.aldeiaId`, mas depois aplica `if (aldeiaId) where.aldeiaId = aldeiaId` com o query param, substituindo o tenant autenticado.
   - A role `ALDEIA_ADMIN` concede `MANAGE_ALDEIA` globalmente na configuração RBAC de `src/lib/db-init.ts`; logo, um administrador pode solicitar explicitamente outro `aldeiaId` e a consulta não intersecta esse valor com o tenant do utilizador.
   - O resultado inclui dados de contacto dos titulares dos pedidos. É um caminho de leitura cross-tenant verificável por código.

2. `PATCH /api/pedidos-carregamento`:
   - Também chama `requireAnyOfPermissions` sem tenant.
   - Carrega pedido por ID e não verifica `pedido.aldeiaId` contra `user.aldeiaId` para administradores.
   - O ramo `confirmar` faz claim por `id + estado='pendente'`, cria `Transacao` e incrementa `User.saldoCents` na mesma transacção; o ramo `rejeitar` altera o estado.
   - Um administrador com a permissão global pode, por este caminho, confirmar/rejeitar um pedido de outra aldeia.

3. `PUT /api/carregamento/[id]`:
   - Os ramos `acao='autorizar'` e `acao='rejeitar'` chamam `requirePermission(user.id, 'MANAGE_ALDEIA')` sem tenant e não comparam `pedido.aldeiaId` com `user.aldeiaId`.
   - A autorização/rejeição é uma mutação cross-tenant possível por ID.

**Classificação:** P0 de isolamento multi-tenant e integridade financeira nos endpoints alternativos de carregamento. A falha está demonstrada pela composição de RBAC global + ausência de guard tenant no recurso; não foi executada exploração contra dados de produção e não se afirma que tenha ocorrido acesso indevido real. Bloqueia B5 e a SPEC 2 até corrigir os guards e acrescentar testes Admin A/B.

### Evidência de código

- `src/app/api/pedidos-carregamento/route.ts:16-37,62-135`
- `src/app/api/carregamento/[id]/route.ts:31-90`
- `src/lib/rbac/checkPermission.ts:72-104`
- `src/lib/db-init.ts` — role `ALDEIA_ADMIN` inclui `MANAGE_ALDEIA`.
- `src/app/api/admin/pedidos-carregamento/route.ts:21-29` — o GET principal também não falha fechado se o papel for `aldeia_admin` sem `aldeiaId`.
- `src/app/api/admin/pedidos-carregamento/[id]/confirmar/route.ts:31-50` — o tenant é verificado antes da transacção, mas o claim condicional não inclui `aldeiaId`; hardening contra TOCTOU recomendado.

**Decisão operacional:** não executar E2E de carregamentos nem alterar fixtures antes de corrigir os guards de tenant nos três endpoints alternativos e de definir o comportamento do GET principal sem aldeia. Não fazer mutações financeiras em testes até os casos negativos cross-tenant estarem preparados.

### P0 #9 — estado de implementação (09/12/2026)

Os cinco handlers identificados no âmbito B5 receberam correcções tenant-scoped nos commits `57e7f69`, `502b21b`, `9e66741`, `5fe90bf`, `2855662` e `d62a5e3`. Foi adicionado o teste PostgreSQL `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts` nos commits `77a8811` e `ce5a049`.

**Estado continua ABERTO.** A alteração de código e a criação do teste não equivalem a validação. A execução PostgreSQL tem de demonstrar Admin A→B e Admin B→A = 403 sem alterações em saldo, estado, updatedAt, ledger, notificações e AuditLog; os GETs não podem expor dados cross-tenant; Super Admin deve manter acesso permitido. Exigir CI verde no SHA final. Não iniciar B6/P0 #10 nem E2E financeiro enquanto este gate não fechar.

### P0 #9 — evidência CI PostgreSQL 16 (09/12/2026)

No SHA `057065c01f83ed18de8c965c0db1eec3f0f8a43b`, o teste `carregamento-tenant-isolation.test.ts` passou: 1 ficheiro / 4 testes, job PostgreSQL #148449427488 no workflow CI #48344974424. O teste cobre Admin A↔B para PATCH, PUT e POST confirmação, snapshots de efeitos laterais, GETs e controlos positivos Super Admin.

Gates associados ao mesmo SHA: CI #48344974424 SUCCESS; Security Audit #48344974374 SUCCESS; Migration & Seed Ledger #48344974343 SUCCESS; Audit Cycle 0 #48344974363 SUCCESS.

A validação é uma prova tenant-scoped com funções RBAC mockadas permissivas. **P0 #9 permanece ABERTO** até completar a prova de integração da resolução RBAC real e a cobertura integral de timestamps das entidades relacionadas. P0 #10 permanece por iniciar e SPEC 2 continua bloqueada.

## P0 #9 — validação final da Fase A (09/12/2026)

**SHA final de código e testes:** `699e9dcc160735da49c75f4c245371c70ed71d2d`.

A versão final do teste PostgreSQL `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts` já não simula as funções RBAC: usa `requireAldeiaAccess`, `requirePermission` e `requireAnyOfPermissions` reais, criando em PostgreSQL os papéis `ALDEIA_ADMIN`/ `SUPER_ADMIN`, permissões `MANAGE_ALDEIA`/`EXECUTE_VENDA` e atribuições tenant/global. Resultado no job PostgreSQL #148470796092 do workflow CI #48350818860: **1 ficheiro, 4 testes PASS**.

Cobertura:
- Admin A→pedido B e Admin B→pedido A: PATCH confirmar/rejeitar, PUT autorizar/rejeitar e POST administrativo confirmar devolvem 403.
- Em cada tentativa cross-tenant, snapshot persistido igual antes/depois: saldo, `User.updatedAt`, estado e `PedidoCarregamento.updatedAt`, ledger, notificações e AuditLog.
- GET administrativo e GET alternativo: ambos os admins recebem apenas os pedidos da própria aldeia; query `aldeiaId` divergente é recusada; admin sem âmbito recebe 403.
- Super Admin: confirmação administrativa, PATCH confirmar/rejeitar, PUT autorizar/rejeitar e ambos os GETs mantêm acesso global permitido.

Gates no SHA final:
- CI — Lint, Typecheck & Tests #48350818860 — SUCCESS (inclui lint, typecheck, unit, build, Playwright e PostgreSQL 16).
- Security Audit #48350818599 — SUCCESS.
- Migration & Seed Ledger Validation #48350818723 — SUCCESS.
- Audit — Cycle 0 (Bun / SQLite) #48350818690 — SUCCESS.

**Conclusão:** a matriz técnica definida para P0 #9 foi executada e passou no SHA acima. Manter P0 #9 ABERTO até revisão final do diff/handlers e aceitação formal do gate; não iniciar P0 #10 nem E2E financeiro da SPEC 2 antes desse fecho explícito.

## P0 #9 — FECHO DA FASE A (09/12/2026)

**SHA de código/testes validado:** `2e2123a7ded7734029dac3dae409a431893a5c3a`.

### Evidência PostgreSQL 16
- Workflow CI #48366363489 — SUCCESS.
- Job PostgreSQL `postgres-mfa` #148526299591 — SUCCESS.
- `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts`: 1 ficheiro, **4 testes PASS**.
- O teste usa as funções RBAC reais (`requireAldeiaAccess`, `requirePermission`, `requireAnyOfPermissions`); só a sessão/autenticação HTTP é substituída para fixar o actor de teste.
- Admin A→B e Admin B→A: PATCH confirmar/rejeitar, PUT autorizar/rejeitar e POST administrativo confirmar devolvem 403.
- Snapshots persistidos antes/depois das tentativas negadas: `saldoCents`, `User.updatedAt`, estado e `PedidoCarregamento.updatedAt`, ledger (`Transacao`), notificações e AuditLog inalterados.
- GET administrativo e GET alternativo: cada Admin A/B só recebe pedidos da própria aldeia; query com aldeia divergente é recusada; admin sem âmbito recebe 403.
- Super Admin legacy e utilizador com papel global `SUPER_ADMIN` em `UserGlobalRole` sem role legacy/aldeia: acesso global positivo demonstrado nos GETs e nos handlers mutáveis POST confirmar, PATCH confirmar/rejeitar e PUT autorizar/rejeitar.

### Gates verdes no mesmo SHA
- CI — Lint, Typecheck & Tests #48366363489 — SUCCESS: lint, typecheck, unit, build, PostgreSQL 16 e Playwright.
- Playwright: **222 passed, 3 skipped**, 0 falhas.
- Vitest CI: **661 passed, 4 skipped** (70 ficheiros passed, 2 skipped).
- Security Audit #48366363439 — SUCCESS.
- Migration & Seed Ledger Validation #48366363320 — SUCCESS.
- Audit — Cycle 0 (Bun / SQLite) #48366363377 — SUCCESS; 665 testes passaram no job de auditoria.

### Decisão
Os critérios de saída definidos para P0 #9 foram cumpridos no mesmo SHA. **P0 #9 FECHADO. Fase A FECHADA.** A autorização funcional e o isolamento tenant foram testados separadamente, incluindo a excepção global Super Admin. Não foram detectados efeitos laterais persistidos nas operações cross-tenant negadas.

**Fase B (P0 #10) pode iniciar-se.** SPEC 2 continua bloqueada até P0 #10 estar corrigido e validado. Não executar E2E financeiro/sorteios da SPEC 2 antes disso.

## Revalidação dos gates P0 — 09/12/2026

**SHA de código validado:** `123e6e3801d238322fefb4d8b102c215c41ca62d`.

### B5 — isolamento de carregamentos

O gate P0 #9 de isolamento multi-tenant está **FECHADO**. O teste PostgreSQL 16 `carregamento-tenant-isolation.test.ts` executou **5/5 PASS** no job #148594400397 do CI #48385355084. Além da matriz Admin A/B e Super Admin, cobre o caso em que a claim da sessão do vendedor aponta para B mas a atribuição persistida aponta para A; GET/PATCH/PUT são negados e os efeitos persistidos permanecem inalterados.

Isto fecha o gate de isolamento P0 #9, não toda a área B5. Os restantes pontos do inventário B5–B7 não foram revalidados nesta ronda; manter B5 global como PARCIAL até essa revisão.

### B6 — pré-compromisso de Poio e Rifa

O gate P0 #10 de integridade pré-venda está **FECHADO**. O teste PostgreSQL 16 `sorteio-precommit-recorrencias.test.ts` executou **7/7 PASS** no mesmo job:
- produtores recorrentes POST/PUT e processamento recorrente de eventos, para Rifa e Poio, com compromisso por ocorrência;
- venda sem compromisso rejeitada sem efeitos persistidos;
- venda com compromisso válido permitida e persistência de stock, participação, saldo e ledger confirmada;
- tentativa de gerar compromisso depois de participação paga rejeitada para Rifa e Poio.

O bloqueio crítico de pré-compromisso descrito no snapshot inicial fica resolvido. B6 global não é promovida automaticamente a PASS: permanecem para revalidação os restantes critérios B6 já inventariados, incluindo concorrência de fecho/reveal e o fluxo Euromilhões/provider externo.

### B7 e estado global da SPEC 2

B7 não foi objecto desta ronda e mantém o estado anterior até execução da sua matriz de entrega, reconciliação, isolamento e auditoria.

**SPEC 2 permanece BLOQUEADA.** O fecho de P0 #9 e P0 #10 é necessário, mas não suficiente para declarar B5–B7 integralmente PASS ou iniciar a execução consolidada sem a revisão dos restantes gates.


## SPEC 2 — Matriz consolidada de execução (09/12/2026)

**Gate de entrada:** P0 #9, P0 #10 e P0 #11 fechados com evidência no SHA validado. P0 #11 foi validado em `e19225092cfae07c1616c96395274441ec46d46d`: Playwright Admin A e Membro A receberam 403 ao criar carregamento na aldeia B; a contagem persistida antes/depois manteve-se inalterada.

| Bloco | Fluxos | Critério |
|---|---|---|
| 1 — Regressions | B5.1 GET admin; B5.2 POST confirmar; B6.1–B6.4 Poio/Rifa commit+reveal; B7.2 entrega física; B7.4 crédito Euromilhões | Revalidar fluxos já aprovados, sem ampliar semântica. |
| 2 — Cross-tenant | B5.6 POST carregamento (P0 #11); B7.5 isolamento completo | 403 e snapshots persistidos antes/depois. |
| 3 — GAP-tests | B5.4, B5.5, B5.7, B6.5, B7.1, B7.3 | Caracterizar comportamento actual; não promover GAP a PASS sem decisão/correcção. |
| 4 — Concorrência | B5.2 duas confirmações; B6.2 dois reveals; B6.4 dois sorteios Rifa; B6.6 dois sorteios Euromilhões | Claim único, um efeito financeiro/auditável e resposta de conflito à chamada concorrente. |

**Disciplina:** executar um bloco de cada vez. O Bloco 2 só inicia após Bloco 1 e gates CI verdes no SHA do Bloco 1. Um fluxo que falhe é classificado como regressão P0 ou falha de fixture/lógica antes de qualquer alteração.

