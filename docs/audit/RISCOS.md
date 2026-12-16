## Actualização — Neon P0 e carregamento presencial (15/12/2026)

- A migration de reconciliação Neon foi aplicada em 53 statements individuais SUCCESS; 22 conversões financeiras verificadas e histórico local de 11 migrations/checksums confirmado por SQL. A CLI `prisma migrate status` ainda não foi executada.
- Branch de recuperação pré-DDL `br-bitter-hat-abse3mx5` mantida, não protegida por limitação do plano Neon. Não apagar.
- **RISK-LEDGER-TOPUP-001 — lacuna de ledger no carregamento presencial:** identificada em `PUT /api/carregamento/[id]`; o endpoint creditava `User.saldoCents` e caixa do vendedor sem criar `Transacao(carregamento_saldo)`. Corrigido no commit `46c6d783ec3cde11717a2e1d2277aa910716cbad`; teste PostgreSQL de concorrência/replay reforçado no commit `b5b118d8eada7cfc28d88a38ea0d964495ddfb51`. Estado: **CORRECÇÃO NO CÓDIGO; CI PENDENTE** na última consulta (runs `49524556986`, `49524557039`, `49524557187`, `49524557225`).
- **RISK-SEED-LEDGER-002 — criação de utilizadores de teste sem ledger:** `src/scripts/check-test-users.ts` cria/actualiza quatro contas com saldo positivo sem chamar o helper de ledger inicial. A relação exacta com os cinco utilizadores observados na Neon não está provada; uma quinta conta não consta da allowlist do reconciliador. Não executar reconciliador nem backfill em produção sem revisão e autorização específica.
- Observação Neon read-only: cinco utilizadores positivos sem movimento `saldo_inicial`; uma transacção `carregamento_saldo` de 5.000 cêntimos com estado e referência NULL; sete movimentos de outro utilizador também com estado NULL. Origem e estado económico por provar. Não inferir liquidação nem corrigir saldos.
- Cofre: saldo de 100 € corresponde ao depósito confirmado de 100 €; levantamento de 50 € pendente não é movimento liquidado. A aparente divergência da soma simples é falsa.
- P0 continua aberto: executar CLI Prisma real; confirmar deployment/endpoints/logs Vercel; rodar password Neon e configurar `DATABASE_URL`/ `CRON_SECRET`; fechar investigação dos dados históricos sem ajustes inferidos.
- Evidência detalhada: [NEON-EXECUCAO-2026-12-15.md](NEON-EXECUCAO-2026-12-15.md).

## RISK-P0-NEON-SCHEMA — divergência de schema e histórico em produção

- Estado: **SCHEMA E HISTÓRICO RECONCILIADOS; validação operacional ainda pendente** (15/12/2026).
- Alvo: Neon `aldeias-games` (`cold-hill-52744899`), branch default `br-patient-pond-abyxtlgb`, PostgreSQL 15.
- Migration `20261215060000_reconcile_neon_legacy_schema`: teste isolado PG15 e execução de produção concluídos, 53/53 statements SUCCESS.
- Integridade financeira: 22/22 campos Float→Int cents com contagens, NULLs e somas convertidas correspondentes antes/depois; contagens das tabelas críticas preservadas.
- Histórico: 24 linhas reais copiadas para `migration_archive."_prisma_migrations_legacy_archive"`; comparação bidireccional `EXCEPT ALL` = 0 diferenças antes da remoção; removidas apenas as 24 linhas legadas identificadas; 11 registos locais com checksums SHA-256 inseridos. Estado SQL: 11 concluídas, 24 arquivadas, zero pendentes/rollback.
- Backup pré-DDL: branch `KEEP-backup-neon-live-before-ddl-20261215` (`br-bitter-hat-abse3mx5`, LSN `0/1F8E6710`). Não protegida devido ao plano Neon Free; snapshots adicionais indisponíveis por limite atingido. Não apagar.
- Pendente: executar a CLI `prisma migrate status` contra a Neon; os registos foram criados por SQL equivalente a `migrate resolve --applied`, não pela CLI.
- Pendente: validar endpoints HTTP e logs do deployment activo. A integração Vercel não tem acesso ao projecto `aldeiasgame`; deployment conhecido SHA `672c1ebb` não revalidado após a migração.
- Pendente externo: rodar password Neon/actualizar `DATABASE_URL` na Vercel e configurar `CRON_SECRET` em Production.
- Critério de fecho P0: CLI Prisma limpa, endpoints health/aldeias/jogos/eventos/login/session/refresh verdes e logs sem P2022/P2021 no deployment que recebe tráfego.
- Evidência detalhada: `docs/audit/NEON-RECONCILIACAO-PLANO.md`.

## Actualização — correcções transaccionais #57/#58/#59/#60/#64 e validação CI a5b5b3d5 (14/12/2026)

- **CI do SHA `a5b5b3d5` verde** nos workflows obrigatórios: CI `49416701087` success, Audit Cycle 0 `49416701079` success, Security Audit `49416701168` success, Migration & Seed `49416701082` success; Refactor financeiro `skipped` por filtro de paths (esperado).
- **B7.1 (#57) FECHADO tecnicamente**: `logAuditInTransaction(tx, …)` grava AuditLog dentro da mesma transacção financeira em `convert-prize`; falha de auditoria faz rollback (teste real-DB dedicado verde). Falha residual: nenhum dos caminhos de conversão falha sem registo de auditoria.
- **B7.3 (#58) FECHADO tecnicamente**: notificações de `claim-premio` (4 sites) e de `pending-changes` (aprovar/rejeitar) são best-effort pós-commit (`try/catch` + log observável); falha de notificação já não inverte nem induz repetição do movimento financeiro cometido. #56 (carregamento) verificado com o mesmo padrão.
- **#64 (timeout raspadinha stock=1)**: causa raiz era `prisma.*` global dentro do callback `$transaction` em `post-handler.ts` (bloqueio SQLite → expiração 5 s antes de `validateInTransaction`). Corrigido para `tx.*`; varredura completa confirma zero `prisma.*` dentro de transacções; E2E V-R.5 sem skip. Sem aumento de timeout.
- **B6.5 (#59)**: fecho de grelha Euromilhões usa claim CAS `updateMany({ id, estado: "aberta" })` com `count === 1`; concorrente recebe 409. Commit `536054d9`.
- **B6.7 (#60)**: recorrente Euromilhões em modo `externo` — compromisso é o sorteio oficial, não seed do servidor; `shouldPreCommitOnCreate` exclui externo (consistente com criação normal). Criação jogo+grelha transaccional; protocolo documentado no código. Commit `536054d9`.
- **Dependências**: `npm audit` actual = **4 high, 0 critical** (`deepmerge-ts`, `effect`, `@prisma/config`, `prisma`), correcção apenas via Prisma 7.10.1 (major breaking); projecto pinado em 6.19.3. Sem `npm audit fix --force`. Estado: **DECISÃO DO SANDRO / PENDENTE** (issue #41).
- **F4 reconciliação documento↔implementação**: arquitectura híbrida (adquirência global MB WAY/Stripe, cofre/Vault per-aldeia, IBAN per-aldeia) confirmada por inspecção de código vs `F4-FINANCIAL-ARCHITECTURE.md`; webhooks creditam carteira/`User.saldoCents`, nunca o Vault (por desenho). Persistência monetária em cêntimos inteiros (`*Cents` Int 26 campos) coexiste com Float legados (`totalAngariado`, percentagens, `moedaInterna`, previsões) — sem migração sem aprovação. Divergência é de nomenclatura histórica (F4-1/F4-2 vs F4-S1..S4), não de implementação. Questões de plano de contas, refunds/chargebacks, política de cashback gasto e contrato MB WAY permanecem **abertas para decisão do Sandro** (não bloqueiam as correcções transaccionais acima).
- **Limite local conhecido**: `raspadinha-pool.test.ts` exige PostgreSQL (`setupPostgresTestDatabase`); em dev SQLite falha por ambiente, não por regressão.

## Actualização — inventário estático de movimentos financeiros (04/12/2026)

- Criado `docs/audit/INVENTARIO-MOVIMENTOS-FINANCEIROS.md` no commit `1796421911c415b997d2cdfe53a6370ee074457c`.
- Modelos inspeccionados: User.saldo, Transacao, VendedorCashbox, VendedorCashboxTransaction, Vault e VaultTransaction.
- Confirmado no schema consultado: saldos e valores destes modelos usam Float; Transacao não é diário de partidas dobradas; movimentos de caixa/cofre não expõem chave idempotente única no schema inspeccionado.
- Produtores encontrados por pesquisa textual: participações/apostas, Stripe, MB WAY, carregamentos, ajustes de carteira, entrega de saldo, comissões, prémios, caixa de vendedor e serviços cofre. Lista e caminhos no inventário.
- Risco permanece ABERTO: levantamento estático parcial, não análise AST exaustiva; não foram executadas reconciliações de produção nesta etapa. Não inferir contas, contrapartidas ou saldos históricos.
- Nenhum código runtime, schema, migration, seed ou dado financeiro foi alterado. Endpoint Stripe refund mantém HTTP 409; comercialização bloqueada.

## Actualização — especificação do ledger compensatório (04/12/2026)

- Evidência adicional: no HEAD `10ab6b3264d7f533e8d48318ccb27e81a40be87d`, `Transacao` é um registo de movimento por utilizador com `Float`, tipo, referência, idempotência e metadados; não constitui um diário de partidas equilibradas nem modela formalmente a relação original/compensação.
- `POST /api/stripe/refund` permanece deliberadamente em HTTP 409. A suspensão é um controlo fail-closed correcto enquanto não existir compensação atómica e reconciliável de carteira, cashback, caixa, cofre, stock e receita.
- O cancelamento de reservas pendentes em `cancelPaymentReservation` liberta stock/recursos e marca participações como falhadas. Não devolve fundos capturados e não deve ser classificado como refund.
- A especificação `docs/audit/LEDGER-COMPENSATORIO-ESPECIFICACAO.md` foi criada no commit `a595846d877e00cc76f921f546a42be3541ae853`. Define arquitectura proposta, invariantes, estados, fluxos, testes e critérios de aceitação.
- Estado do risco financeiro: ABERTO. Esta especificação não implementa movimentos compensatórios nem fecha RISK-PAY-001/002.
- Bloqueios de decisão: plano de contas e validação contabilística; precisão monetária e migração de Float; refunds parciais; cashback já gasto; responsabilidade por chargeback; contrato real MB WAY; política de retenção de eventos.
- Testes consultados no SHA anterior: CI `47407911306` SUCCESS incluindo Playwright e PostgreSQL 16; Audit Cycle 0 `47407911433` SUCCESS; Security Audit `47407911650` SUCCESS segundo o gate configurado; Migration & Seed `47407911515` SUCCESS. Estes resultados não testam a nova especificação nem comprovam sandbox.
- Nenhum handler, schema, migration, seed, saldo, movimento financeiro, credencial ou deployment foi alterado. Comercialização permanece bloqueada.

# Riscos — Aldeias Games 2026

## RISK-PAY-001 — Stripe sandbox não validado
- Severidade: ALTA
- Estado: PENDENTE EXTERNO
- Origem: TODO.md e ausência de evidência de ciclo real sandbox.
- Impacto: criação, confirmação, webhook, idempotência e reconciliação com Ledger não foram comprovados com o fornecedor real.
- Correcção: lógica interna e mocks existentes; não equivale a integração real validada.
- Testes: testes automatizados/mocks; ciclo sandbox completo ainda não executado.
- Pendências: credenciais de teste, endpoint webhook, eventos subscritos e execução de ponta a ponta.
- Critério de fecho: pagamento sandbox completo, webhook assinado, replay/out-of-order, ledger e reconciliação demonstrados.
- Bloqueia pagamentos reais: SIM.

## RISK-PAY-002 — MB WAY sandbox não validado
- Severidade: ALTA
- Estado: PENDENTE EXTERNO
- Origem: TODO.md e ausência de evidência de ciclo real sandbox.
- Impacto: iniciação, confirmação, callback, expiração, idempotência e reconciliação com Ledger não foram comprovados com o fornecedor real.
- Correcção: controlos internos, referências pré-associadas e testes simulados documentados; contrato real e callback permanecem por validar.
- Testes: testes automatizados/mocks; ciclo sandbox completo ainda não executado.
- Pendências: credenciais, URL contratual, eco da referência, callbacks e execução de ponta a ponta.
- Critério de fecho: pedido sandbox completo, callback autenticado, replay/out-of-order, ledger e reconciliação demonstrados.
- Bloqueia pagamentos reais: SIM.

## RISK-AG004 — Reconciliação de contadores históricos
- Estado: fechado tecnicamente em main em 03/12/2026; reconciliação da base de dados de produção continua pendente.
- Implementação e validação: PRs #33, #35, #37 e #38. O workflow AG-004 passou no commit `849dda39890d2857597a924d710641322ffd0534` (run [47093083364](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47093083364)), detectando 8 jogos, 4 divergências — uma por cada padrão `backfill_historico`, `soma_em_falta`, `soma_divergente` e `contagem_divergente` — e confirmou idempotência com dois dry-runs consecutivos.
- Runbook: `docs/audit/AG004-RUNBOOK.md`.
- Bloqueia comercialização? SIM, até Sandro executar e rever o runbook em ambiente de produção, primeiro com `--dry-run` e só depois decidir explicitamente se autoriza `--apply`.
- Neon de produção não foi alterada por esta auditoria. Estado de reconciliação real: POR RECONCILIAR.

## RISK-MIGRATIONS — Squash e baseline
- Estado: RESOLVIDO em `main` através do PR #39 (squash merge).
- Implementação: 25 migrations históricas arquivadas em `prisma/migrations_archive/`; baseline PostgreSQL gerada a partir de `prisma/schema.prisma` via schema PostgreSQL derivado; migration incremental `00000001_add_saldo_inicial` preservada.
- Validação: CI em PostgreSQL 16 aplicou as duas migrations de uma base vazia e confirmou 52 tabelas, 21 enums, os cinco índices parciais e os dois tipos de transacção. Run 47150512128 — SUCCESS.
- Fonte de verdade: `prisma/schema.prisma`. A Neon actual é descartável e será substituída por uma Neon vazia antes da comercialização.
- Bloqueia comercialização? SIM, até o runbook ser executado pelo responsável numa Neon nova e os controlos pós-deploy serem confirmados. A CI não altera nem valida a Neon actual.
- Runbook: `docs/audit/MIGRATIONS-RUNBOOK.md`.


## AUDIT-MT-HANDLERS-001 — Revisão estática do fluxo partilhado de participações

- Estado: EM INVESTIGAÇÃO.
- Âmbito concluído: revisão estática dos quatro handlers principais `euromilhoes.ts`, `poio.ts`, `raspadinha.ts`, `rifa.ts`, do despacho em `_lib/index.ts` e das fronteiras `POST /api/participacoes` e `GET /api/participacoes`.
- Resultado limitado: não foi identificada uma falha P0 no fluxo partilhado de criação/listagem revisto. Esta conclusão não abrange os endpoints auxiliares nem constitui prova E2E de isolamento.
- Pendente: auditoria integral de `[id]/claim-premio`, `[id]/prova`, `[id]/revelar`, `verificar` e restantes operações sob `src/app/api/participacoes/`; testes E2E multi-tenant para os quatro jogos.
- Trabalho em curso: commits directos em `main`, sem PRs por defeito, segundo a política de trabalho de 03/12/2026.

### Evidência já revista

| Handler / endpoint | Valida aldeia directamente? | Isolamento observado | Falha P0 identificada? |
| --- | --- | --- | --- |
| Euromilhões | Não | Grelha explícita comparada com `jogo.id`; leitura transaccional por `{ id, jogoId }`; autorização de vendedor/admin feita na fronteira HTTP através de `jogo.evento.aldeiaId`. | Não identificada no fluxo revisto |
| Poio da Vaca | Não | Leituras de participações limitadas a `jogoId: jogo.id`; autorização feita no route. | Não identificada no fluxo revisto |
| Raspadinha | Não | Contagens e leituras de prémios limitadas a `jogoId: jogo.id`; jogo previamente carregado na fronteira HTTP. | Não identificada no fluxo revisto |
| Rifa | Não | Verificação de números vendidos limitada a `jogoId: jogo.id`; criação usa o jogo validado na fronteira HTTP. | Não identificada no fluxo revisto |
| `POST /api/participacoes` | Sim, para vendedor/admin | Carrega jogo com evento e compara `evento.aldeiaId` com `user.aldeiaId` antes de chamar o handler. | Não identificada no fluxo revisto |
| `GET /api/participacoes` | Sim, por filtros de consulta | Admin de aldeia limitado à própria aldeia; vendedor às próprias vendas; utilizador comum às próprias participações. | Não identificada no fluxo revisto |

### Limitações e próximos controlos

- Os handlers são serviços internos e não substituem autorização na fronteira HTTP; qualquer nova rota que os invoque tem de validar o tenant.
- Os endpoints auxiliares indicados acima ainda não foram auditados integralmente.
- Não foram executados novos testes E2E multi-tenant nesta revisão.
- Não foi criada issue P0 porque não foi identificada uma falha P0 no âmbito efectivamente revisto.

### Relação com AG-004

O workflow `.github/workflows/audit-ag004.yml` tem filtro `push.paths`: só é executado quando mudam os scripts, a biblioteca, os testes de reconciliação ou o próprio workflow AG-004. O commit `6a306b9` alterou `.github/workflows/audit.yml` e `.github/workflows/dependency-remediation.yml`, fora desse filtro. A ausência de execução AG-004 nesse push é, portanto, comportamento esperado, não uma falha de trigger.

## AUDIT-MT-ENDPOINTS-001 — Isolamento multi-tenant nos endpoints de detalhe e verificação

- Estado: IMPLEMENTADO (nova matriz CI pendente).
- Data: 03/12/2026.
- Endpoints cobertos: `GET/PUT/DELETE /api/participacoes/[id]` e `POST /api/participacoes/verificar`.
- Correcção: validação de tenant com `aldeiaScopeDenied` e permissões tenant-aware, passando o `aldeiaId` validado a `requirePermission`/`requireAnyOfPermissions`.
- Evidência histórica: 36/36 testes Playwright na matriz multi-tenant (9 cenários × 4 jogos) em 03/12/2026. A matriz actual foi ampliada para 14 cenários × 4 jogos (**56 casos**) para incluir entrega de prémio, rejeição de mutação financeira/revelação, bloqueio de DELETE e criação cross-tenant por admin/vendedor; execução no SHA actual pendente.
- Commits: `6efedf3`, `1ccd45c`, `d5585ae`, `aa0c706`.
- Nota: durante a correcção confirmou-se que a resolução de `requirePermission`/`requireAnyOfPermissions` sem `aldeiaId` bloqueava operações legítimas. A resolução tenant-aware foi corrigida e os controlos positivos de acesso à própria aldeia passaram.

## RGPD-001 — Exposição cross-tenant de dados pessoais em participações

- Estado: PENDENTE EXTERNO — correcção validada em CI; confirmação do deployment e teste controlado em produção ainda não efectuados.
- Severidade: CRÍTICA — exposição de dados pessoais, relevante para a segurança do tratamento (artigo 32.º do RGPD).
- Data de detecção: 03/12/2026.
- Data de fecho técnico: 03/12/2026.
- Exposição: um administrador da aldeia A conseguia obter, através de `GET /api/participacoes/[id]`, dados pessoais de participações da aldeia B, incluindo nome, email e telefone.
- Prova pré-correcção: teste autenticado com MFA válido — esperado HTTP 403, recebido HTTP 200 (Poio da Vaca).
- Prova pós-correcção: 36/36 cenários da matriz multi-tenant passaram; os acessos cross-tenant são recusados e os controlos positivos da própria aldeia e super-admin mantêm o comportamento esperado.
- Endpoint público `GET /api/participacoes/[id]/prova`: comportamento público intencional, fora do âmbito desta correcção.
- `claim-premio` e `revelar`: revisão anterior indicou validação de ownership; não são apresentados como cobertos pela matriz específica 2c.
- Acção obrigatória antes de comercialização/uso com dados reais: confirmar que o commit com a correcção está efectivamente deployed em produção e executar um teste controlado de isolamento entre duas aldeias. A CI verde, por si só, não prova deployment.

## AUDIT-MT-002 — Prova pública (informativo)

- Estado: comportamento intencional documentado.
- Endpoint: `GET /api/participacoes/[id]/prova`.
- A rota é pública por desenho e não limita administradores autenticados à aldeia; não deve ser confundida com o endpoint privado de detalhe `GET /api/participacoes/[id]`.

## Excepções de âmbito multi-tenant

- Super-admin: acesso global legítimo, conforme política de autorização documentada no contexto do #29.
- Vendedor: após 2c, acesso a participações limitado à sua aldeia e às regras de ownership aplicáveis.


## SEED-LEDGER-001 — Correspondência entre saldo inicial e ledger

- Estado: IMPLEMENTADO E VALIDADO em CI; reconciliação de produção pendente.
- Data: 03/12/2026.
- Controlo: os três seeds criam uma transacção `saldo_inicial` por utilizador com saldo positivo, usando referência determinística e índice UNIQUE parcial.
- Atomicidade: seed completo em transacção Prisma (30 s; maxWait 5 s).
- Concorrência: inserção idempotente com `ON CONFLICT` inferindo o índice parcial.
- Evidência PostgreSQL 16: workflow Migration & Seed Ledger Validation run [47188372978](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47188372978) — SUCCESS; seed-full (6/6), seed standard (5/5), seed-minimal (5/5), total 16/16, mismatch=0.
- Reconciliação: `scripts/reconcile-seed-ledger.ts`, com dry-run read-only, apply protegido por variável explícita e AuditLog.
- Testes: dry-run sem escrita, apply, dry-run posterior sem faltas, duas execuções concorrentes e rerun mantêm uma única entrada; incluídos no workflow verde.
- Documentação e procedimento operacional: `docs/audit/SEED-LEDGER.md`.
- Limite: não foi executado em produção; não afirmar que qualquer carteira de produção foi reconciliada.

## RISK-DEPS-001 — baseline histórico de advisories (substituído em 04/12/2026)

- Estado: HISTÓRICO — a contagem e classificação desta secção foram substituídas pela reavaliação actualizada em RISK-DEPS-002, com base no Security Audit run `47351959633`. Manter esta secção apenas como trilho da decisão anterior; não usar os números abaixo como baseline actual.
- Data da decisão anterior: 03/12/2026. A iniciativa integral de resolução reabre a avaliação; não significa remediação nem ausência de vulnerabilidades.
- Evidência original: Security Audit run [47188373154](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47188373154), commit `6f8739a2b16d7a731400265efc54bee1de95b0aa`.
- Evidência após o gate CRITICAL: Security Audit run [47205501871](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47205501871), tentativa 2, commit `2e063cc898151007a10e54c035f9b5fea8aa2fc4`; artefacto `audit-artifacts/npm-audit.json`.
- Resultado do JSON actual: **4 entradas HIGH, 0 CRITICAL e 1 MODERATE**. As quatro entradas de `vulnerabilities` são `@prisma/config`, `deepmerge-ts`, `effect` e `prisma`. Isto não representa quatro advisories independentes: `@prisma/config` e `prisma` são agregadores na cadeia transitiva; os dois advisories folha identificados são:
  - `deepmerge-ts <8.0.0` — GHSA-ggr8-5vv4-36mx: stack exhaustion ao combinar grafos de objectos recursivos.
  - `effect <=3.22.0` — GHSA-7589-6fvf-x4pw: ReDoS em `Schema.TemplateLiteral`.
- As entradas agregadoras no JSON:
  - `@prisma/config >=6.13.0-dev.1` — severity HIGH; `via: ["deepmerge-ts", "effect"]`; dependência transitiva de `prisma`.
  - `prisma 6.13.0-dev.1 - 7.10.0 || 7.11.0-dev.1 - 8.1.0-dev.4` — severity HIGH; `via: ["@prisma/config"]`; dependência directa no projecto.
- Dependência MODERATE separada: `dompurify <3.4.18` — GHSA-qm7q-q8h9-jg8q; não integra as quatro entradas HIGH.
- Origem HIGH: cadeia `prisma` → `@prisma/config` → `deepmerge-ts` / `effect`, associada à CLI Prisma usada em build/desenvolvimento. Exposição em runtime da aplicação não identificada na análise efectuada; isto não prova impossibilidade de exploração.
- Fix indicado pelo npm: `npm audit fix --force` propõe `prisma@7.10.1`, uma actualização major. Não executar durante esta estabilização sem plano e testes próprios de compatibilidade de schema, migrations, client e providers.
- Impacto de deferir: findings HIGH continuam visíveis no relatório e logs; o gate não bloqueia por HIGH. Não declarar as vulnerabilidades corrigidas.
- Gate actual: `.github/workflows/security-audit.yml` usa `npm audit --audit-level=critical`; falha com CRITICAL. O relatório JSON completo é sempre gerado e carregado como artefacto `npm-audit.json`.
- Gate futuro: reconsiderar `--audit-level=high` após migração validada para Prisma 7 ou correcção compatível, e após nova avaliação dos advisories.
- Revisão obrigatória: antes de qualquer deployment a utilizadores reais, reavaliar os advisories e confirmar se surgiu caminho de exploração aplicável; registar a decisão.

### Reavaliação — 04/12/2026

- Último relatório npm audit inspeccionado: Security Audit run [47351959633](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47351959633), SHA `e1713b5567f9f70b60e7c546724ad0ce18cdec00`; artefacto `audit-artifacts/npm-audit.json`.
- O log do mesmo run confirma **5 vulnerabilidades HIGH, 0 CRITICAL**. Os cinco registos npm são três pacotes folha/agregadores de advisory (`deepmerge-ts`, `effect`, `dompurify`) e dois agregadores Prisma (`@prisma/config`, `prisma`); não são cinco causas independentes.
- `deepmerge-ts <8.0.0` — GHSA-ggr8-5vv4-36mx; stack exhaustion em grafos recursivos. A cadeia indicada é `prisma` → `@prisma/config` → `deepmerge-ts`.
- `effect <=3.22.0` — GHSA-7589-6fvf-x4pw; ReDoS em `Schema.TemplateLiteral`. Também transitivo através de `@prisma/config`.
- `dompurify <=3.4.18` — GHSA-qm7q-q8h9-jg8q e GHSA-hrxw-jjj6-2g2j; bypass de `SAFE_FOR_TEMPLATES`. O relatório indica correcção disponível com `npm audit fix` (sem `--force`); esta remediação isolada ainda não foi aplicada nem validada.
- `@prisma/config` e `prisma` são os dois registos agregadores da cadeia Prisma; o npm continua a indicar que a correcção automática desta cadeia exige `prisma@7.10.1`, uma actualização major relativamente ao Prisma 6.19.3 usado pelo projecto.
- A pesquisa no repositório não encontrou uso de `jsPDF.html()` nem referências directas a DOMPurify; a árvore de dependências identifica DOMPurify como dependência opcional de `jspdf`. Isto reduz a evidência de caminho de exploração, mas não equivale a remediação.
- O workflow `Security Audit` run `47351959633` terminou SUCCESS porque o gate usa `npm audit --audit-level=critical`; o mesmo relatório contém 5 HIGH. O resultado não significa ausência de vulnerabilidades.
- O CI run `47351959703` e Cycle 0 run `47351959551` passaram no SHA `e1713b5567f9f70b60e7c546724ad0ce18cdec00`; isso valida os testes actuais, não elimina os advisories.
- Próxima remediação segura: aplicar e testar a actualização não-major de DOMPurify isoladamente; manter Prisma 6.19.3 até existir plano de compatibilidade e bateria de testes própria para a cadeia Prisma. Não executar `npm audit fix --force`.


- Resultado do npm audit neste artefacto: **5 entradas de pacotes HIGH, 0 CRITICAL, 0 MODERATE**. Não são cinco advisories independentes:
  - `deepmerge-ts 7.0.3` — GHSA-ggr8-5vv4-36mx; folha vulnerável da cadeia Prisma.
  - `effect 3.19.13` — GHSA-7589-6fvf-x4pw; folha vulnerável da cadeia Prisma.
  - `dompurify 3.4.17` — dois advisories associados (GHSA-qm7q-q8h9-jg8q e GHSA-hrxw-3w34-4h5w); npm classifica o pacote como HIGH e indica `fixAvailable: true`.
  - `@prisma/config 6.19.3` e `prisma 6.19.3` são agregadores da cadeia transitiva, não duas vulnerabilidades independentes adicionais.
- `dompurify` surge como dependência opcional de `jspdf`; a pesquisa no repositório não encontrou uso de `jsPDF.html()`. Isto reduz a evidência de caminho explorável, mas não justifica ignorar a actualização.
- Para Prisma, o npm continua a indicar correcção através de `prisma@7.10.1` (major). Não actualizar sem avaliação específica de schema, migrations, client, providers, seeds e aplicação.
- O workflow continua a usar `npm audit --audit-level=critical`; por isso pode terminar SUCCESS com estas cinco entradas HIGH. SUCCESS não significa vulnerabilidades resolvidas.
- Aguardar novo artefacto no SHA actual antes de considerar esta contagem como baseline final desta etapa.

- Tracker: issue [#41](https://github.com/smpsandro1239/Aldeias_Games/issues/41), mantida aberta como risco deferido para acompanhamento e remediação futura.

## CODE-QUALITY-001 — Uso de `any` explícito

- Estado: EM INVESTIGAÇÃO; dívida técnica rastreada na issue #43 e ainda não corrigida em massa.
- Último artefacto completo disponível: `lint.json` do Security Audit run [47330067417](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47330067417), SHA `f48394b2803ca491a6e3e2a892454438511da37d`.
- Contagem nesse artefacto: **666** ocorrências de `@typescript-eslint/no-explicit-any`, distribuídas por **171 ficheiros**; 668 ficheiros analisados, 0 erros ESLint e 1.328 warnings.
- Distribuição das ocorrências: `src/app` 287; `src/__tests__` 249; `src/features` 58; `src/lib` 42; `src/components` 14; hooks 5; restantes 11.
- A contagem não é assumida como actual no HEAD actual, porque os commits posteriores ainda aguardam artefacto ESLint completo.
- Acção: reduzir por módulos e prioridade, começando por autenticação/autorização, multi-tenant, dados financeiros, fronteiras de API, webhooks e jogos.
- Critério: substituir por tipos explícitos, `unknown` com narrowing, schemas de validação ou tipos Prisma; não desactivar regras nem adicionar supressões genéricas.

---

# Inventário reconciliado — 04/12/2026

## Convenção de estados

Usar exclusivamente os estados oficiais:
- **ABERTO** — risco identificado, investigação ainda não iniciada ou insuficiente.
- **EM INVESTIGAÇÃO** — causa, impacto ou evidência em análise.
- **EM CORRECÇÃO** — alteração técnica em curso.
- **IMPLEMENTADO** — código alterado, validação incompleta.
- **VALIDADO EM CI** — testes automatizados relevantes passaram no SHA identificado.
- **PENDENTE EXTERNO** — depende de credenciais, fornecedor, deployment ou operação autorizada.
- **RESOLVIDO** — todos os critérios objectivos de encerramento foram comprovados.
- **DEFERIDO** — decisão formal de adiamento, com justificação e revisão obrigatória.

Um risco pode ter uma correcção validada em CI e continuar **PENDENTE EXTERNO** para produção. O estado não deve ser promovido com base apenas em código implementado ou num workflow verde.

## Reconciliação do inventário — Fase 0

- Branch auditada: `main`.
- HEAD consultado em 04/12/2026: `ee19a5b1ac13e523d332a99b92eb771e111c050a`.
- Ficheiros reconsultados nesta ronda: `README.md`, `TODO.md`, `PROGRESS.md`, `prisma/schema.prisma`, handlers Stripe/MB WAY, serviço de cancelamento Stripe e este inventário.
- A Fase 0 permanece **EM INVESTIGAÇÃO**. A validação CI verde não substitui a auditoria dos produtores/mutadores, a cobertura endpoint-a-endpoint, a reconciliação de dados reais ou a validação dos fornecedores.

### Validação CI observada no HEAD actual

Os quatro workflows associados ao evento `push` no SHA `ee19a5b1ac13e523d332a99b92eb771e111c050a` terminaram com **SUCCESS**:

- CI — Lint, Typecheck & Tests: run [47399027086](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47399027086).
- Audit — Cycle 0 (Bun / SQLite): run [47399027150](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47399027150).
- Migration & Seed Ledger Validation: run [47399027101](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47399027101).
- Security Audit: run [47399027121](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47399027121).

O workflow de deployment para o mesmo SHA, run [47400513312](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47400513312), terminou com **FAILURE** no passo `Deploy Project Artifacts to Vercel`. Checkout, instalação, pull do ambiente e build dos artefactos terminaram com SUCCESS. A causa exacta da falha de publicação não foi extraída nesta ronda; não atribuir a falha a quota, configuração ou código sem inspeccionar o log do passo. Não existe evidência nesta execução de que este SHA tenha sido publicado.

Interpretação:
- Os quatro workflows de validação automatizada passaram no SHA acima.
- O sucesso de Security Audit significa apenas que os critérios configurados no workflow passaram; não prova ausência de vulnerabilidades nem substitui a revisão do artefacto npm.
- Migration & Seed Ledger Validation valida os cenários executados no workflow; não reconcilia a base Neon de produção.
- Audit Cycle 0 passou no âmbito automatizado definido pelo workflow; não fecha os riscos externos, os riscos de desenho ainda não implementados nem a auditoria integral de endpoints.
- O deployment permanece **não confirmado** para este SHA.

### Causa confirmada da falha de deployment — run 47400513312

- Job `deploy`, ID `145277374066`, terminou FAILURE no passo `vercel deploy --prebuilt --prod`.
- A mensagem exacta devolvida pela Vercel foi: `Resource is limited - try again in 24 hours (more than 100, code: "api-deployments-free-per-day")`.
- O `vercel build --prod` terminou com `Build Completed in .vercel/output`; portanto, esta falha específica é o limite diário de deployments do plano/conta, não uma falha de compilação da aplicação.
- Não repetir deployment até o limite temporal indicado pela Vercel ser ultrapassado ou existir capacidade/plano adequado. Não alterar código para tentar contornar o limite.
- O deployment do SHA `ee19a5b1ac13e523d332a99b92eb771e111c050a` permanece **não publicado por este workflow**.

### Próximas acções da Fase 0

1. Inspeccionar o log do passo de publicação Vercel e classificar a causa exacta; não repetir deployment até compreender a falha.
2. Rever o artefacto completo de Security Audit e classificar cada advisory, incluindo dependências de desenvolvimento.3. Reconciliar issues abertas com os identificadores deste ficheiro, sem duplicar issues nem encerrar itens sem evidência.4. Concluir o inventário de produtores, mutadores e transições de jogos, pagamentos e participações.5. Concluir a auditoria endpoint-a-endpoint, registando autenticação, permissão, tenant, ownership, validação, rate limit, atomicidade, auditoria e teste.
6. Manter bloqueados pagamentos reais e comercialização enquanto subsistirem reversões financeiras, política de corte, compromisso pré-venda, reconciliação histórica e validações externas pendentes.
7. Só depois de concluir estes pontos, fechar a Fase 0 e iniciar a implementação integrada.

## RISK-DRAW-001 — Compromisso criptográfico apenas no fecho do jogo

- Severidade: CRÍTICA
- Estado: ABERTO
- Origem: TODO.md, secção “Lacunas P1/P0 ainda abertas”.
- Impacto: o compromisso actual, criado no fecho depois das vendas, não demonstra que a seed foi escolhida antes de se conhecerem os participantes.
- Causa raiz documentada: o compromisso não é publicado na criação/activação do jogo.
- Correcção: não implementada.
- Testes: existem testes de commit/reveal e verificação pública, mas não provam compromisso pré-venda.
- Pendências: desenhar ciclo de vida seguro da seed, publicação do hash antes da primeira venda, imutabilidade e migração de jogos existentes.
- Critério de fecho: prova automatizada de que o compromisso é publicado antes da primeira participação e não pode ser substituído após a primeira venda; verificação pública independente.
- Bloqueia comercialização: SIM, até resolução e avaliação legal/transparência.

### Revalidação de controlos de exposição — 04/12/2026

- Estado do risco principal: **permanece ABERTO**. A criação/activação ainda não publica compromisso antes das vendas; a API de participações ainda não exige esse compromisso na transacção; a seed continua em texto na base de dados.
- Correcções de defesa em profundidade incorporadas na `main`:
  - remoção de `seedSorteio` das respostas de listagem, detalhe e consulta individual de jogos;
  - endpoint público de verificação só carrega a seed quando a fase está `revelado`;
  - remoção da seed da interface de logging de sorteios e dos chamadores auditados, evitando que o logger a receba;
  - testes de regressão para as respostas públicas antes do reveal.
- Commits: `a5cdafc`, `6decdb1`, `aed0ad3`, `d14f09c`, `0589369`, `c6764ed`, `2eb6bf8`, `dc36271`, `b34e39e`, `25c438b`, `4fe9e62`, `042a437`.
- Validação no SHA `042a4371bf04f806f9752c53edce217cef13bfa9`: CI run [47374433736](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47374433736) — SUCCESS (postgres-mfa, migration-validation, ci e lint); Migration & Seed Ledger Validation run [47374433315](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47374433315) — SUCCESS; Security Audit run [47374433073](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47374433073) — SUCCESS. Audit Cycle 0 run [47374433332](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47374433332) permanecia em execução na última consulta.
- Estes resultados validam os controlos e testes incluídos no SHA, mas **não** demonstram compromisso pré-venda, cifragem em repouso, migração de jogos existentes ou conformidade legal. O estado ABERTO e o bloqueio de comercialização mantêm-se.
- Nota de escopo: o endpoint de teste/simulação pode devolver uma seed efémera como parte explícita do resultado de demonstração; essa seed não é a seed persistida de um sorteio real. A revisão não confunde a simulação com prova de imprevisibilidade de um sorteio comercial.

### Evidência complementar — criação do jogo no HEAD 9f1dc9e8

- A criação é feita por `POST /api/jogos`. O handler prepara `jogoData` com `estado: 'aberto'` e `dataAbertura: new Date()`, e não atribui `hashSorteio`, `seedSorteio` nem `clientSeedCommit`.
- O jogo fica, portanto, imediatamente aberto para participação sem existir qualquer compromisso criptográfico publicado. O compromisso só pode ser solicitado posteriormente por `PATCH /api/sorteios`, que exige pelo menos uma participação paga.
- A janela de exposição não é apenas teórica: o caminho normal de criação abre o jogo sem commit; o caminho posterior de commit rejeita zero participações pagas. O fluxo actual torna estruturalmente impossível satisfazer o critério de compromisso pré-venda para jogos novos.
- Evidência: [criação de jogos](https://github.com/smpsandro1239/Aldeias_Games/blob/9f1dc9e8a6520d9f60f271b6267f79e60321943d/src/app/api/jogos/route.ts), preparação de `jogoData`; [commit/reveal](https://github.com/smpsandro1239/Aldeias_Games/blob/9f1dc9e8a6520d9f60f271b6267f79e60321943d/src/app/api/sorteios/route.ts), condição `participacoesPagas === 0`.
- Consequência para a correcção: a alteração não pode limitar-se ao handler de sorteio. Tem de abranger a criação/activação, todos os caminhos de abertura/reabertura, alterações de configuração após compromisso, migração de jogos existentes e os testes dos quatro tipos de jogo. Euromilhões e raspadinha têm mecanismos de apuramento próprios e não devem ser incluídos cegamente no mesmo fluxo.

### Evidência complementar — caminhos adicionais que contornam o compromisso

- O endpoint de jogos recorrentes `POST /api/jogos/recorrentes` cria directamente um jogo com `estado: 'aberto'`, sem gerar hash, seed ou registo `Sorteio`.
- Foi confirmado um terceiro caminho: `POST /api/eventos/process-recurring` copia os jogos do template para o novo evento com `estado: 'aberto'`, sem gerar compromisso nem criar um registo `Sorteio`. A criação do evento, cópia dos jogos e avanço da recorrência também decorrem em operações separadas, não numa única transacção. Este endpoint tem de passar pelo mesmo serviço de abertura e por uma fronteira transaccional/idempotente própria.

- O processamento de recorrências (`PUT /api/jogos/recorrentes`, autenticado por `CRON_SECRET`) também cria directamente novos jogos com `estado: 'aberto'`, copiando a configuração, sem criar compromisso criptográfico.
- A compra em `POST /api/participacoes` verifica que o jogo existe, está aberto, não está finalizado/eliminado e tem stock; o `select` usado nessa verificação não inclui `hashSorteio` e não existe condição que exija compromisso antes de aceitar a participação.
- Assim, mesmo que a criação normal fosse corrigida isoladamente, os jogos recorrentes continuariam a abrir vendas sem compromisso; e o próprio endpoint de vendas não impõe actualmente a invariável pré-venda.
- Evidência: [criação e execução de jogos recorrentes](https://github.com/smpsandro1239/Aldeias_Games/blob/15564a3432151026f683147f51ab404b7867401c/src/app/api/jogos/recorrentes/route.ts), [POST de participações](https://github.com/smpsandro1239/Aldeias_Games/blob/15564a3432151026f683147f51ab404b7867401c/src/app/api/participacoes/route.ts), verificação transaccional do jogo e decremento de stock.
- Acção necessária: centralizar a criação/activação de jogos elegíveis num único serviço transaccional que gere o compromisso e snapshot antes de permitir estado aberto; fazer todos os caminhos (criação manual, recorrência, duplicação/importação e activação) usar esse serviço; e fazer a transacção de venda rejeitar jogos elegíveis sem compromisso válido. A classificação por tipo tem de ser explícita: raspadinha e Euromilhões têm modelos de apuramento próprios e não podem ser forçados ao commit/reveal genérico.

### Evidência complementar — edição depois do compromisso

- O handler `PUT /api/jogos/[id]` carrega o jogo e aplica `updateJogoSchema`, mas não verifica `hashSorteio`, `seedSorteio` ou a existência de um `Sorteio` pendente antes de persistir `updateData`.
- O caminho permite actualizar campos recebidos pelo schema, incluindo configuração e estado, mesmo quando o jogo já está comprometido. A lógica específica da raspadinha também permite regenerar/substituir o pool de prémios, embora raspadinha esteja fora do commit/reveal genérico.
- Consequência: mesmo depois de existir um hash publicado, não há neste handler uma barreira explícita que congele os parâmetros relevantes do jogo. A prova criptográfica pode continuar válida para a seed e ainda assim deixar de vincular, de forma demonstrada, as regras/configuração que determinam os participantes elegíveis e o resultado.
- Evidência: [PUT /api/jogos/[id]](https://github.com/smpsandro1239/Aldeias_Games/blob/9f1dc9e8a6520d9f60f271b6267f79e60321943d/src/app/api/jogos/%5Bid%5D/route.ts), construção de `updateData` e `tx.jogo.update` sem guard de compromisso.
- Acção necessária: definir um snapshot canónico dos parâmetros vinculados ao compromisso (tipo, regras, stock/intervalo, prémios e versão do algoritmo), impedir mutações incompatíveis após compromisso ou exigir novo ciclo formal de cancelamento/recompromisso antes de qualquer participação. A edição de metadados não determinantes deve ser separada das regras do sorteio.

### Evidência adicional — revisão directa do handler no HEAD 240b32a3

- Em `PATCH /api/sorteios`, a operação `commit` é rejeitada se já existir `hashSorteio`, `seedSorteio` ou se o jogo estiver finalizado; porém, o próprio fluxo aceita jogos em estado `aberto` ou `fechado`.
- Na transacção, o handler conta participações com `estadoPagamento='concluido'` e rejeita o compromisso quando `participacoesPagas === 0`. Portanto, **o compromisso actual exige pelo menos uma venda paga e não pode ser publicado antes da primeira participação**. Isto confirma o risco P0/CRÍTICO, não apenas uma lacuna documental.
- O `clientSeedCommit` é opcional. Sem esse compromisso externo prévio, o operador pode escolher a server seed depois de conhecer as participações já pagas; o hash publicado não prova imprevisibilidade pré-venda.
- Evidência: [handler PATCH /api/sorteios](https://github.com/smpsandro1239/Aldeias_Games/blob/240b32a3d7c291d8ad6bd56eb7a106756a652339/src/app/api/sorteios/route.ts), condições de elegibilidade e contagem dentro da transacção.
- Não foi alterado código: corrigir isto exige mover a geração/commit para a criação/activação do jogo, definir política de cancelamento/reabertura e migração de jogos existentes, sem quebrar a atomicidade nem a verificação pública.

## RISK-DRAW-002 — Seed do servidor armazenada em texto

- Severidade: ALTA
- Estado: ABERTO
- Origem: TODO.md e PROGRESS.md.
- Impacto: acesso indevido à base de dados pode revelar seeds ainda não reveladas e comprometer a imprevisibilidade do sorteio.
- Causa raiz documentada: seed em repouso sem cifragem por chave externa/KMS.
- Correcção: não implementada.
- Testes: os testes de commit/reveal não demonstram protecção criptográfica em repouso.
- Pendências: modelo de cifragem, gestão externa de chaves, rotação, recuperação, controlo de acesso e migração.
- Critério de fecho: seed cifrada em repouso com chave fora da base de dados, rotação e recuperação testadas, sem regressão da verificação pública.
- Bloqueia comercialização: SIM.

### Evidência adicional — persistência em texto confirmada no HEAD 240b32a3

- O handler gera a seed com `crypto.randomBytes(64).toString('hex')` e grava o mesmo valor em `Jogo.seedSorteio` e `Sorteio.seed` na mesma transacção do compromisso.
- O schema Prisma declara ambos os campos como `String`, e a migration baseline PostgreSQL cria colunas `TEXT`; não existe cifragem aplicada nestes caminhos.
- No reveal, o handler lê a seed directamente de `jogo.seedSorteio` e compara-a com `Sorteio.seed`. A resposta HTTP só a revela após o reveal, mas isso não protege a seed contra leitura directa da base de dados antes dessa fase.
- Evidência: [handler de commit/reveal](https://github.com/smpsandro1239/Aldeias_Games/blob/240b32a3d7c291d8ad6bd56eb7a106756a652339/src/app/api/sorteios/route.ts), [schema Prisma](https://github.com/smpsandro1239/Aldeias_Games/blob/240b32a3d7c291d8ad6bd56eb7a106756a652339/prisma/schema.prisma) e [baseline PostgreSQL](https://github.com/smpsandro1239/Aldeias_Games/blob/240b32a3d7c291d8ad6bd56eb7a106756a652339/prisma/migrations/00000000_baseline/migration.sql).
- Não foi alterado código nem dados. A remediação continua a exigir chave externa/KMS, envelope encryption, rotação e procedimento de recuperação testado.

## RISK-DRAW-003 — Fonte do resultado do Euromilhões sem corroboração independente

- Severidade: ALTA
- Estado: ABERTO
- Origem: TODO.md e PROGRESS.md.
- Impacto: a validação de data/número contra uma única API não demonstra independência nem preserva prova bruta da resposta consultada.
- Correcção: validação actual da data e do resultado documentada; segunda fonte e persistência de URL/hash bruto não implementadas.
- Testes: testes de data e resultado oficial; não cobrem corroboração independente.
- Pendências: seleccionar fonte oficial independente, guardar URL, timestamp, payload bruto ou hash verificável e política de divergência.
- Critério de fecho: duas fontes independentes concordantes ou procedimento formal de divergência, com evidência imutável consultável.
- Bloqueia comercialização: SIM para a modalidade enquanto não houver prova adequada.

## RISK-POS-OFFLINE-001 — Compatibilidade e preservação da fila offline

- Severidade: ALTA
- Estado: EM INVESTIGAÇÃO
- Origem: TODO.md, auditoria POS offline.
- Impacto: browsers sem Web Locks podem não suportar a operação offline; dados legados/corrompidos exigem reconciliação e não podem ser descartados nem sincronizados cegamente.
- Correcção: serialização Web Locks, falha segura sem suporte, preservação de entradas inválidas e idempotência server-side documentadas.
- Testes: existem testes da fila offline e sincronização; é necessária confirmação no HEAD actual e matriz de browsers.
- Pendências: decidir fallback IndexedDB transaccional ou matriz explícita de browsers suportados; provar que falhas de armazenamento não perdem vendas.
- Critério de fecho: testes de concorrência multi-separador, falhas de escrita/leitura, browsers suportados e reconciliação sem perda/duplicação.
- Bloqueia operação POS offline: SIM até delimitação e validação.

## RISK-FIN-HIST-001 — Divergências históricas entre participações, agregados e Ledger

- Severidade: CRÍTICA
- Estado: EM INVESTIGAÇÃO
- Origem: TODO.md e evidências históricas de Neon registadas em PROGRESS.md.
- Impacto: saldos, contadores ou movimentos podem não representar a mesma realidade económica; não se pode corrigir por inferência.
- Casos registados: Poio da Vaca 2026 (30 € sem contador/caixa correspondente); Rifa Cabaz Natal (4 € por saldo sem débito Ledger); Raspadinha Aldeia Viva (1,50 € por saldo sem débito e contador divergente); Campanha de Verão EuroMilhões V. de Prado (5 € adicionais no agregado sem origem identificada); cinco contas de teste com saldo de abertura de 1.000 € sem movimento de abertura, diferença absoluta agregada indicada de 4.950 €.
- Correcção: nenhuma alteração automática autorizada; os casos e valores foram preservados para investigação.
- Testes: reconciliações agregadas de cashboxes/vaults sem divergências não resolvem estas divergências individuais.
- Pendências: validar novamente a origem de cada registo, separar fixtures de dados reais, identificar movimentos em falta e obter aprovação antes de qualquer ajuste.
- Critério de fecho: relatório por registo com fonte de verdade, correspondência participação/caixa/carteira/Ledger/audit log e zero diferenças inexplicadas; ajustes apenas com autorização e trilho de auditoria.
- Bloqueia comercialização: SIM.

## RISK-FIN-IDEMP-001 — Idempotência não obrigatória em todos os consumidores de carteira

- Severidade: ALTA
- Estado: EM INVESTIGAÇÃO
- Origem: TODO.md, secção de idempotência de carteira.
- Impacto: consumidores legados que omitam `Idempotency-Key` podem não ter a mesma garantia de replay que o cliente actualizado.
- Correcção: `POST /api/wallet/adjust` persiste operação e resposta quando a chave é enviada; a obrigatoriedade permanece opcional por compatibilidade.
- Testes: testes de replay, payload divergente e corrida de chave documentados; confirmar cobertura no HEAD actual.
- Pendências: inventariar todos os clientes/consumidores, decidir versão/compatibilidade e tornar a chave obrigatória sem quebrar integrações legítimas.
- Critério de fecho: todos os consumidores financeiros identificados e protegidos por chave idempotente ou mecanismo equivalente, com testes de retry concorrente.
- Bloqueia operações financeiras: SIM até cobertura integral.

## RISK-E2E-001 — Percurso financeiro e dos quatro jogos não encadeado num único E2E

- Severidade: ALTA
- Estado: ABERTO
- Origem: TODO.md e PROGRESS.md.
- Impacto: os módulos podem passar isoladamente e falhar na sequência real de registo, autenticação, carregamento, compra, sorteio, prémio e reconciliação.
- Correcção: existem testes por módulo e fluxos reais de base de dados; não existe evidência do percurso integral único.
- Testes: não há prova de um único cenário ponta a ponta que cubra todo o ciclo.
- Pendências: construir cenário isolado e repetível com fixtures, fornecedor simulado/sandbox e reconciliação final.
- Critério de fecho: percurso integral e cenários adversos aprovados no CI, com evidências persistidas e sem alterar produção.

## RISK-LEGAL-001 — Conformidade legal e regulamentar não demonstrada

- Severidade: CRÍTICA
- Estado: PENDENTE EXTERNO
- Origem: TODO.md.
- Impacto: o código não prova que rifas, tombolas, prémios, pagamentos, fiscalidade, RGPD e termos de utilização cumprem os requisitos aplicáveis.
- Correcção: nenhuma avaliação jurídica/regulamentar documentada neste inventário.
- Pendências: parecer profissional e evidência documental para cada modalidade, modelo de angariação, prémios, pagamentos e tratamento de dados.
- Critério de fecho: validação jurídica/regulamentar documentada por profissional competente e requisitos incorporados nos procedimentos e produto.
- Nota: não é possível resolver este risco apenas por alterações de código.

### Actualização de estado — RISK-DEPS-001 (04/12/2026)

A decisão histórica de deferimento de 03/12/2026 mantém-se preservada. Com o início do plano integral, o risco é reaberto para investigação antes da fase de remediação:
- Estado actual: EM INVESTIGAÇÃO.
- O registo histórico de 4 entradas HIGH e 1 MODERATE não é uma contagem actual.
- Security Audit run `47320611270` terminou com SUCCESS, mas o gate usa `--audit-level=critical`; SUCCESS não prova ausência de findings HIGH/MODERATE.
- Próximo passo: inspeccionar o artefacto npm-audit do run mais recente concluído, distinguir advisories folha de agregadores, confirmar versões e dependências directas/transitivas, avaliar compatibilidade Prisma antes de qualquer major.
- Critério: cada advisory actual classificado, corrigido ou formalmente deferido com justificação, owner e revisão; testes completos após alterações.


### Actualização de estado — CODE-QUALITY-001 (04/12/2026)
- Estado actual: EM INVESTIGAÇÃO.
- Evidência histórica: 666 ocorrências no artefacto ESLint run `47182420101`; contagens posteriores no TODO incluem 669 ocorrências num run diferente. Nenhuma destas contagens é actual.- O CI run `47320611290` terminou com SUCCESS, mas a contagem actual por regra ainda tem de ser extraída do artefacto ESLint correspondente ao HEAD actual.
- Critério: todas as ocorrências actuais eliminadas ou justificadas individualmente, sem supressões genéricas e sem desactivar regras.

## Pendências operacionais transversais

- AG-004: implementação e dry-run CI validados; reconciliação da Neon de produção não executada. Estado **PENDENTE EXTERNO**.
- Migrations: baseline e migration incremental validadas em PostgreSQL 16 vazio no CI; runbook de substituição/instalação numa Neon nova e controlos pós-deploy continuam pendentes. Estado **PENDENTE EXTERNO**.
- SEED-LEDGER-001: seeds validados em PostgreSQL 16 com 16/16 e mismatch=0 no run documentado; reconciliação da base de produção não executada. Estado **PENDENTE EXTERNO**.
- RGPD-001: correcção validada em testes; deployment de produção e teste controlado entre duas aldeias não confirmados. Estado **PENDENTE EXTERNO**.
- Stripe e MB WAY: validação sandbox real pendente; não confundir testes simulados com integração real.
- Deployment: workflow Vercel SUCCESS observado não substitui verificação HTTP pós-deploy, identificação do deployment activo e smoke tests com configuração real.
- Credenciais, backups e qualquer escrita em Neon de produção exigem autorização explícita.

## Histórico de normalização documental — 04/12/2026

- A duplicação do identificador `AUDIT-MT-001` foi resolvida com dois identificadores distintos, sem eliminar as descrições nem as evidências: `AUDIT-MT-HANDLERS-001` e `AUDIT-MT-ENDPOINTS-001`.
- O segundo registo passa a representar o conjunto de endpoints de detalhe/verificação anteriormente descrito; os endpoints auxiliares ainda não auditados permanecem pendentes no primeiro registo e na Fase 1.
- Os estados foram normalizados para o vocabulário oficial. A validação em CI e a confirmação operacional/deployment são mantidas como condições diferentes.
- Esta actualização documental não encerra a Fase 0 nem qualquer risco técnico por si só.


## AUDIT-MT-CLAIM-001 — Tipo de reclamação de prémio não validado

- Severidade: CRÍTICA
- Estado: IMPLEMENTADO (validação automatizada pendente).
- Origem: revisão directa de `src/app/api/participacoes/[id]/claim-premio/route.ts` no HEAD anterior `b9103b374ef9513596e2f0230211ef39989bd97c`.
- Causa raiz: `claimType` era copiado do body sem validação por enum. Para papéis em `ROLES_WITH_CASHBOX`, um valor desconhecido não entrava nos ramos `cofre`, `jogar_novamente` ou `pagar_cliente` e caía no ramo final que credita a carteira.
- Condição adicional corrigida: a correspondência de email só é aceite para utilizador final com `emailVerificado=true`; operadores não podem usar o email preenchido na venda como prova de titularidade. O super-admin também não pode reclamar para a própria carteira/replay uma participação pertencente a terceiro.
- Impacto potencial: crédito indevido de prémio e criação de movimento financeiro associado a uma participação de outro tenant.
- Correcção 1: commit `62affd6cc1cf1a29b97fbca33696ccc9eb772caf` em `main`. O handler lê o body como `unknown`, rejeita JSON malformado e payloads que não sejam objectos, e aceita apenas `carteira`, `cofre`, `jogar_novamente` ou `pagar_cliente`. A validação acontece antes da consulta da participação e de qualquer mutação financeira.
- Correcção 2: commit `6004b229bd953bb92bd053dbd05bf96846574557` em `main`. O tenant guard passou a abranger todas as modalidades de reclamação efectuadas por operadores, incluindo `jogar_novamente`.
- Correcção 3: commits `9f9c9cdc2ce17f1000425780e58ffd90bcd0c340` e `41669987b867eee8099eaae46ea232f974785698` revalidam ownership e tenant no próprio `updateMany` dentro da transacção, evitando TOCTOU entre leitura/autorização e mutação financeira.
- Testes de regressão: `src/__tests__/integration/real-db/claim-premio-validation.test.ts`; os casos cobrem tipo desconhecido (400), operador A a reclamar prémio de B (403), super-admin sem/na aldeia errada/correcta no claim para cofre, email de titularidade verificado e recusa de super-admin a creditar na própria carteira/replay prémio de terceiro.
- CI anterior: runs `47326693845`, `47326693831` e `47326693839` foram lançados para o SHA `62affd6`; não validam os commits posteriores `6004b22` e `89fea6f`. O run `47326693845` tinha lint, migration-validation e postgres-mfa verdes, mas o job geral ci ainda estava em execução na última consulta. O deployment Vercel foi `skipped`.
- Pendências: aguardar CI do HEAD actual; acrescentar testes para JSON malformado e payloads permitidos; confirmar os restantes modos de claim e concorrência; rever se a autorização alternativa por email corresponde ao modelo funcional pretendido. A cobertura de super-admin no cofre foi adicionada no commit `bf9a8c2` e está detalhada em `AUDIT-MT-CLAIM-002`.
- Critério de fecho: teste de regressão e casos positivos/negativos aprovados no mesmo SHA; cada modalidade de claim só credita o destinatário correcto; concorrência não permite claim duplicado; autorização tenant-aware comprovada.
- Bloqueia comercialização: SIM.

## AUDIT-MT-READ-001 — Autorização por capacidade no detalhe da participação

- Severidade: ALTA
- Estado: IMPLEMENTADO (CI pendente).
- Origem: revisão directa de `GET /api/participacoes` e `GET /api/participacoes/[id]`.
- Correcção: o detalhe exige tenant guard e `MANAGE_ALDEIA` ou `EXECUTE_VENDA`; a listagem exige capacidade tenant-aware (`MANAGE_ALDEIA`/`VIEW_VENDAS` para admin; `VIEW_VENDAS`/`EXECUTE_VENDA` para vendedor), mantendo vendedor limitado às participações que registou.
- Testes: `src/__tests__/integration/real-db/participacao-read-permission.test.ts` e `src/__tests__/integration/real-db/participacao-list-permission.test.ts`; cobrem operador sem capacidade (403), operador com EXECUTE_VENDA no tenant (200) e filtro de listagem às vendas próprias.
- Pendências: validar CI e confirmar com a política de privacidade se EXECUTE_VENDA deve permitir leitura de todos os dados pessoais da aldeia ou se o acesso deve ficar limitado às próprias vendas/VIEW_VENDAS; rever minimização do payload completo.
- Critério de fecho: teste positivo/negativo aprovado, matriz de papéis aprovada e payload minimizado.

## AUDIT-MT-PUT-001 — Mutação de estado e auditoria no endpoint PUT

- Severidade: CRÍTICA
- Estado: IMPLEMENTADO (CI pendente)
- Origem: revisão directa de `PUT /api/participacoes/[id]`.
- Correcção: commit `842e0845c556f45bfc1be19589e378682b16a241` substitui a mutação genérica por um contrato estrito que só aceita `premioEntregue`, `metodoEntrega` e `observacoes`; bloqueia `estadoPagamento` e `revelado`, exige `MANAGE_ALDEIA` no tenant validado e executa actualização condicional + `AlteracaoParticipacao` na mesma transacção.
- Teste de regressão: `src/__tests__/integration/real-db/participacao-prize-delivery-atomicity.test.ts`, commits `16565017fba7ed26923432a306c996891ed8549b` e `d2be0403f6e42add60e3eb7ff230cafc959ec2d4`, cobre rejeição de alteração financeira genérica, duas entregas concorrentes com exactamente um sucesso e rejeição de anulação posterior.
- Correcção adicional: commit `ed8902d54c8ce417d1b12e2a22832f1b3ef4e9a6` torna a transição monotónica: o PUT só permite `premioEntregue=true`; anular uma entrega devolve 409. Isto impede reabrir a possibilidade de claim e creditar o mesmo prémio novamente sem estorno no Ledger.
- Impacto potencial antes da correcção: alteração indevida de estado de pagamento, divergência entre participação e Ledger, autorização inconsistente e trilho de auditoria sem atomicidade.
- Pendências: executar testes no CI e confirmar consumidores além do modal administrativo. Qualquer reversão futura exige fluxo próprio de estorno financeiro, não o PUT genérico.
- Critério de fecho: schemas estritos, autorização tenant-aware em todos os ramos, transição monotónica, atomicidade comprovada, testes de abuso e regressão.


## AUDIT-MT-VERIFY-001 — Enumeração de hashes entre tenants

- Severidade: ALTA
- Estado: IMPLEMENTADO (CI pendente)
- Origem: revisão directa de `POST /api/participacoes/verificar`.
- Correcção já presente: valida aldeia e permissões tenant-aware antes de devolver os dados da participação.
- Correcção aplicada: commits `82816e6cbd2a0bb8b33cbdd2001bdc2397e7798e` e `7244cc639e8cee693b900290961b648df3e21744`. Hashes fora do tenant ou sem a capacidade necessária passam a produzir a mesma resposta genérica de hash inexistente; o log deixou de registar o hash bruto.
- Teste de regressão: `src/__tests__/integration/real-db/participacoes-verify-tenant.test.ts` compara a resposta de hash cross-tenant com hash inexistente.
- Estado: IMPLEMENTADO; CI ainda pendente para o SHA com o teste (os testes usam base SQLite isolada via test-db.ts).
- Pendências: confirmar execução do teste no PostgreSQL CI, preservar verificação legítima para operador autorizado e rever minimização dos dados devolvidos no caminho autorizado.

## AUDIT-MT-PROOF-001 — Minimização de dados na prova pública

- Severidade: ALTA
- Estado: IMPLEMENTADO (validação CI pendente; revisão de payload ainda aberta).
- Origem: revisão directa de `GET /api/participacoes/[id]/prova`.
- Contexto: a rota é pública por desenho e não deve ser tornada privada sem decisão de produto.
- Correcção parcial: commit `049e9df3ed578f3aad4551306a8a4003328a0bb0` redige o nome do cliente e do vendedor para visitantes anónimos; os testes `participacao-prova-public-privacy.test.ts` e `participacao-public-proof-privacy.test.ts` cobrem identidade pública e ocultação pré-revelação.
- Impacto residual: a resposta continua a expor campos como valor pago, aldeia e informação de prémio; é necessário confirmar se cada campo é estritamente necessário à verificação pública e qual o contrato de divulgação/consentimento.
- Pendências: executar testes no CI; rever todos os campos da resposta anónima e documentar o contrato público aprovado.
- Critério de fecho: prova pública verificável com minimização de dados e documentação do contrato de divulgação.

## Estado da auditoria multi-tenant após revisão de 04/12/2026

A leitura directa dos ficheiros no HEAD actual confirma que os achados antigos de ausência de validação de tenant em GET/PUT/DELETE por ID e em `verificar` já não descrevem o código actual: os handlers agora usam `aldeiaScopeDenied` e, quando aplicável, permissões tenant-aware. O documento `docs/audit/MULTI-TENANT-MAP.md` ainda continha a análise estática anterior e foi identificado como desactualizado. A matriz Playwright existente cobre 36 cenários (9 × 4 jogos), mas não cobre todos os ramos de claim, prova pública, permissões sem capacidade, enumeração de hashes nem atomicidade do PUT. Esses pontos permanecem abertos nos riscos acima.


### Actualização de evidência — 04/12/2026, commit 62affd6

A validação estrita do campo `claimType` foi implementada em `src/app/api/participacoes/[id]/claim-premio/route.ts`. Esta alteração não fecha o risco: o teste específico ainda aguarda confirmação no job CI. A execução `47326693845` estava em curso; os jobs `lint`, `migration-validation` e `postgres-mfa` terminaram com sucesso, mas o job geral `ci` não tinha terminado. Os workflows Security Audit e Migration & Seed Ledger Validation terminaram com sucesso no mesmo SHA. O deployment Vercel foi `skipped`, pelo que não existe confirmação de produção.


### Evidência adicional — isolamento de operador em todas as modalidades

A revisão do ramo `jogar_novamente` revelou que a validação de aldeia estava limitada a `cofre` e `pagar_cliente`, embora `jogar_novamente` incremente o saldo do operador autenticado. O tenant guard foi alargado a todas as modalidades para perfis `vendedor`, `aldeia_admin` e `super_admin` (este último mantém o âmbito global). Foi acrescentado teste de integração com operador A e participação B, autenticada pela correspondência de email; o resultado esperado é 403 e nenhuma mutação financeira. Código: `6004b229`; teste: `89fea6f`. CI para estes commits ainda não confirmado.


## UNIQUE errors classification — resolved (05/12/2026)


---

## RISK-MONEY-FLOAT — RESOLVIDO (07/12/2026)

**Estado:** RESOLVIDO via refactor integer cents (1bc-5).

**Evidência:** [PHASE-FINANCEIRA-COMPLETA.md](./PHASE-FINANCEIRA-COMPLETA.md)
**HEAD:** https://github.com/smpsandro1239/Aldeias_Games/commit/2a56c64753599d0f2bef6dd05b08d223f22283fd

Todos os writes de saldo/valor em produção usam `*Cents` (Int). Fronteira API devolve euros com `fromCents`.

### ISSUE AG-004
**Estado:** runbook pronto; **execução em Neon produção ainda pendente** (Sandro).
Não bloqueia o fecho de código; bloqueia go-live comercial até migração/seed prod.


## RGPD-002 — Dashboard + Pending-Changes cross-tenant

- Detectado: 09/12/2026.
- Endpoints afectados:
  - `GET /api/aldeia/[aldeiaId]/dashboard`
  - `GET /api/aldeias/[id]/pending-changes`
- Exposição potencial antes da correcção:
  - Dashboard: membros, eventos, jogos, contribuições e membros online de outra aldeia.
  - Pending-changes: IBAN, titular da conta e identidade de quem submeteu/decidiu pedidos pendentes.
- Severidade: **P0** — a listagem de pending changes inclui dados financeiros sensíveis.
- Correcção:
  - Dashboard: `requireAldeiaAccess(user.userId, aldeiaId)`.
  - Pending-changes GET: `requirePermission(user.userId, 'MANAGE_ALDEIA', id)`.
  - Commit dashboard: `072219cd96487ff60b013bfa9f277f9d56abdf2e`.
  - Commit pending-changes: `193544dff804d7349ddc14c30037a12284a7150a`.
- Teste de regressão: `e2e/p0-tenant-isolation-admin.spec.ts` (12 cenários HTTP).
- Invariant estático: `src/lib/__tests__/no-cross-tenant-access.test.ts`.
- Nota: sem exposição real identificada; aplicação pré-comercial. Registo preventivo para o inventário de tratamentos (Art. 30 RGPD). A ausência de evidência de exploração não equivale a prova de ausência de acesso indevido.
- Estado: correcção implementada; fecho condicionado a CI verde.


## SPEC 2 — Revalidação de RISK-DRAW-001 no HEAD `bbc396a` (09/12/2026)

A revisão do código actual corrige parcialmente a evidência histórica anterior:

- A criação manual `POST /api/jogos` agora chama `shouldPreCommitOnCreate` e `persistPreSaleCommit` para Poio/Rifa/Tombola em modo app; seed, hash, registo Sorteio e AuditLog são persistidos na transacção de criação (`src/app/api/jogos/route.ts:357-416`; `src/lib/sorteio-commit.ts:21-109`).
- O risco permanece nos caminhos recorrentes:
  - `POST /api/jogos/recorrentes` cria jogo aberto sem pré-compromisso;
  - `PUT /api/jogos/recorrentes` cria novas ocorrências abertas sem pré-compromisso;
  - `POST /api/eventos/process-recurring` copia jogos para eventos recorrentes como abertos sem compromisso.
- O handler de venda `src/app/api/participacoes/post-handler.ts` não selecciona nem valida `hashSorteio`/`seedSorteio`; o claim transaccional valida estado aberto, não finalizado e stock, mas não a existência/validade do pré-compromisso.
- O caminho legacy de `PATCH /api/sorteios` ainda consegue criar compromisso para jogo sem pre-commit depois de verificar que existem participações pagas.

**Classificação actual:** risco CRÍTICO / candidato P0 de integridade e imparcialidade. A falha estrutural está demonstrada por código; não existe evidência de exploração efectiva. O bloqueio comercial permanece. A descrição histórica que atribui o defeito à criação manual normal deve ser lida como evidência de um SHA anterior; no HEAD actual, o problema residual está nos caminhos recorrentes e na ausência da guarda na venda.

Acção necessária antes de B6: centralizar a abertura/criação recorrente no serviço de pré-compromisso e fazer a transacção de venda rejeitar jogos elegíveis sem compromisso válido. Não alterar apenas o handler de sorteio.


## SPEC 2 — P0 B5: endpoints alternativos de carregamento sem guard tenant (09/12/2026)

**Estado:** ABERTO — bloqueia B5 e SPEC 2.

A revisão do HEAD `bfbdb90ac16432207076cd55ba690d65b596e21d` encontrou três caminhos alternativos que não aplicam o tenant autenticado ao recurso:

- `GET /api/pedidos-carregamento`: o filtro `where.aldeiaId=user.aldeiaId` para `aldeia_admin` é posteriormente substituído pelo query param `aldeiaId`; a autorização `requireAnyOfPermissions` é chamada sem tenant. A role `ALDEIA_ADMIN` tem `MANAGE_ALDEIA` no RBAC global de `src/lib/db-init.ts`. O payload inclui dados de contacto dos titulares.
- `PATCH /api/pedidos-carregamento`: autorização sem tenant; carrega por ID sem comparar `pedido.aldeiaId`; a confirmação altera estado, credita `saldoCents` e cria `Transacao` dentro da transacção.
- `PUT /api/carregamento/[id]`: os ramos admin `autorizar` e `rejeitar` verificam `MANAGE_ALDEIA` sem tenant e não comparam o tenant do pedido com o do utilizador.

Evidência: `src/app/api/pedidos-carregamento/route.ts:16-37,62-135`; `src/app/api/carregamento/[id]/route.ts:31-90`; `src/lib/rbac/checkPermission.ts:72-104`; `src/lib/db-init.ts` role `ALDEIA_ADMIN`.

**Classificação:** P0 de isolamento multi-tenant e integridade financeira, demonstrado por caminho de código; não foi executada exploração contra dados reais nem se afirma incidente/exposição efectiva. Corrigir com tenant guard no recurso e incluir `aldeiaId` no claim transaccional; remover/subordinar query param a tenant autenticado. Testes obrigatórios: Admin A → pedido B deve devolver 403/404 sem alteração de saldo, estado, ledger ou notificação; GET A não pode devolver pedidos B.

## P0 #9 — execução da correcção tenant-scoped (09/12/2026)

**Estado:** ABERTO — correcções de código aplicadas; validação PostgreSQL/CI ainda pendente.

Foram alterados os cinco handlers do âmbito B5:
- `GET/PATCH /api/pedidos-carregamento`: GET limita o âmbito ao tenant autenticado, rejeita query `aldeiaId` divergente e falha fechado sem âmbito; PATCH carrega o pedido, valida o tenant persistido antes da permissão e inclui `aldeiaId` no claim.
- `GET /api/admin/pedidos-carregamento`: falha fechado sem aldeia atribuída, aplica filtro tenant e mantém acesso global explícito para Super Admin.
- `POST /api/admin/pedidos-carregamento/[id]/confirmar`: lookup antes dos guards; tenant e permissão scoped antes da transacção; claim inclui `aldeiaId`.
- `PUT /api/carregamento/[id]`: os ramos administrativos validam o tenant persistido antes da permissão e usam updates condicionais tenant-scoped; o ramo vendedor valida ownership/tenant antes de efeitos laterais e inclui tenant no claim.

Foi acrescentado `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts`, com matriz Admin A/B, snapshots de saldo, estado, timestamp, ledger, notificações e AuditLog, leituras e controlo positivo Super Admin. O teste ainda não foi executado com resultado confirmado.

Commits de código/testes desta ronda: `57e7f69`, `502b21b`, `9e66741`, `5fe90bf`, `2855662`, `d62a5e3`, `77a8811`, `ce5a049`.

**Não declarar P0 #9 fechado:** falta evidência de testes PostgreSQL negativos/positivos e CI verde associada ao SHA final. Até essa prova, B5 e SPEC 2 continuam bloqueadas; P0 #10 não foi iniciado.

## P0 #9 — evidência de validação (09/12/2026)

**SHA de código/testes validado:** `057065c01f83ed18de8c965c0db1eec3f0f8a43b`.

O teste `src/__tests__/integration/postgres/carregamento-tenant-isolation.test.ts` executou em PostgreSQL 16 no job `postgres-mfa`:
- Workflow CI #48344974424; job #148449427488.
- Resultado: 1 ficheiro, **4 testes PASS**, 0 falhas.
- Inclui Admin A→B e Admin B→A nas mutações PATCH, PUT e POST confirmar, snapshots de saldo/estado/updatedAt/ledger/notificações/AuditLog, GETs tenant-scoped/fail-closed e controlo positivo Super Admin nos handlers mutáveis e GETs.

Gates no mesmo SHA:
- CI — Lint, Typecheck & Tests #48344974424 — SUCCESS.
- Security Audit #48344974374 — SUCCESS.
- Migration & Seed Ledger Validation #48344974343 — SUCCESS.
- Audit — Cycle 0 (Bun / SQLite) #48344974363 — SUCCESS.

**Classificação permanece P0 #9 ABERTO.** A prova executa com os guards RBAC funcionais mockados como permissivos, isolando especificamente a camada de tenant. Não substitui testes de integração da resolução real de permissões/atribuições globais. Além disso, os snapshots verificam o timestamp do pedido; não demonstram invariância de todos os timestamps de todas as entidades relacionadas. Antes do fecho formal, acrescentar prova real de RBAC global/tenant e completar a matriz de timestamps se essa invariável for exigida para todas as entidades. Não iniciar P0 #10 nem E2E financeiro da SPEC 2 nesta fase.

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

## Revalidação formal — P0 #9 e P0 #10 (09/12/2026)

**SHA de código validado:** `123e6e3801d238322fefb4d8b102c215c41ca62d`.

### P0 #9 — FECHADO; Fase A FECHADA

A classificação formal foi reaberta nesta ronda depois de uma revisão adicional dos cinco handlers B5 ter encontrado um caminho de vendedor não coberto pela matriz anterior: o GET alternativo e os ramos vendedor de PATCH/PUT confiavam no `aldeiaId` da sessão sem confirmar a atribuição persistida. `requireAldeiaAccess` também não reconhecia a atribuição legada persistida de vendedor em `User.role + User.aldeiaId`.

Correcção aplicada no commit `51e634ffa7ae8f80d44bd2b8da338ebd2ca05b4c`:
- `requireAldeiaAccess` reconhece a atribuição legada de vendedor apenas quando o `User.aldeiaId` persistido corresponde ao tenant pedido.
- GET, PATCH e PUT de pedidos de carregamento validam a atribuição persistida antes de devolver dados ou executar mutações nos ramos vendedor.
- Os updates de expiração/tentativas em `PUT /api/carregamento/[id]` incluem `aldeiaId` no predicado de escrita.
- O teste PostgreSQL acrescenta tentativa com claim de sessão B para vendedor cuja atribuição persistida é A, cobrindo GET/PATCH/PUT e snapshot antes/depois.

**Evidência PostgreSQL 16:** job `postgres-mfa` #148594400397 no CI #48385355084 — `carregamento-tenant-isolation.test.ts`: **5/5 PASS**. A matriz mantém Admin A/B, Super Admin e agora o cenário de claim vendedor divergente. Os snapshots verificam saldo, estado, timestamps, ledger, notificações, AuditLog e efeitos da caixa do vendedor.

**Gates no mesmo SHA:**
- CI #48385355084 (run #2508) — SUCCESS.
- Audit Cycle 0 #48385355092 (run #996) — SUCCESS.
- Migration & Seed Ledger #48385355218 (run #904) — SUCCESS.
- Security Audit #48385355066 (run #2272) — SUCCESS.

**Decisão:** P0 #9 FECHADO. Fase A FECHADA.

### P0 #10 — FECHADO; Fase B FECHADA

A invariável de pré-compromisso foi revalidada para Rifa e Poio nos produtores recorrentes, na venda e no fecho:
- `POST /api/jogos/recorrentes`, `PUT /api/jogos/recorrentes` e `POST /api/eventos/process-recurring` criam um compromisso novo por jogo/ocorrência e não expõem a seed.
- `POST /api/participacoes` rejeita a venda sem compromisso válido; com compromisso válido permite a venda e confirma a persistência de stock, participação, saldo e ledger.
- `PATCH /api/sorteios` rejeita a criação tardia de compromisso depois de existir participação paga.

**Evidência PostgreSQL 16:** no mesmo job #148594400397, `sorteio-precommit-recorrencias.test.ts`: **7/7 PASS**, incluindo testes positivos e negativos para Rifa e Poio.

**Decisão:** P0 #10 FECHADO. Fase B FECHADA.

### SPEC 2 — continua BLOQUEADA

O fecho dos dois P0 remove estes bloqueios específicos, mas **não equivale a SPEC 2 PASS nem autoriza automaticamente a execução integral**. B5–B7 ainda precisam de revalidação consolidada e fecho dos restantes critérios inventariados. Manter SPEC 2 BLOQUEADA até essa revisão separada.

## RBAC Multi-tenant — 13 handlers auditados

- Data: 09/12/2026
- Método: HTTP real (não análise estática), com comparação dos efeitos persistidos antes/depois.
- Resultado: 13/13 protegidos, 0 P0 confirmados, 0 ambíguos.
- Invariant: src/lib/__tests__/no-cross-tenant-access.test.ts actualizado para reconhecer mecanismos de autorização distintos; commits 3396567f6e259c56570cfea50210f6063d58ce98 e correcção final 6ebbbf71ce405dd6a9a0ed82d8558e244dfc4e40.
- Testemunho HTTP: e2e/p0-13-handlers-audit.spec.ts.
- CI: https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48412414375 — SUCCESS; Playwright 246 PASS, 3 skipped; SPEC 2 Bloco 1: 9/9 PASS.
- Excepções classificadas: PATCH /api/users/perfil é SESSION_ONLY (altera apenas o utilizador autenticado); POST /api/users força o tenant da sessão (TENANT_FORCED).

## R-P0-PROD-20261215 — Divergência de schema Neon vs código (P0 produção aberto)

- **Severidade:** P0 — produção com HTTP 500 em `/api/aldeias`, `/api/jogos`, `/api/eventos` e `/api/auth/login` (login impossível).
- **Causa provada:** cadeia de migrations da Neon (24 antigas, 20260528…20261203) disjunta da cadeia local rebaseada; objectos esperados pelo código (`*Cents`, `aldeias.nif/tipoPagamento`, enums de patrocínio/movimento) não existem na Neon. Evidência: logs runtime P2022 do deployment `dpl_9KwWgtA8bSc1nJsq4in2gtvgTsr9` (SHA `672c1ebb`).
- **Mitigação preparada:** migration guardada `20261215060000_reconcile_neon_legacy_schema` (delta sem perda de dados, sem DROPs; extra `aldeias.isPublic` e `sorteios_jogoId_idx` mantidos) + plano em `NEON-RECONCILIACAO-PLANO.md`. Riscos da execução: `ROUND` meio-centavo (política da `00000003`), uniques se duplicados surgirem (re-verificar antes), locks ACCESS EXCLUSIVE breves, uso do endpoint directo (pooler pode falhar DDL).
- **Estado:** NÃO resolvido — aguarda autorização expressa do Sandro para backup + aplicação + reconciliação de `_prisma_migrations`. Não declarar RESOLVIDO sem validar login/sessão/refresh com conta de teste.
- **Secundários:** password Neon exposta em transcript de diagnóstico (rodar); `CRON_SECRET` em falta na Vercel Production (crons 401); `STRIPE_*`/`MBWAY_*` ausentes do ambiente Production.

**Actualização 15/12 — preparação tecnicamente fechada, execução aguarda autorização:**
- Prova CI completa no SHA `9c17839e`: CI #49485966546, Audit Cycle 0 #49485966430, Migration & Seed #49485966512 (drift zero incl. reconcile no-op), Security #49485966737 — todos SUCCESS; post-refactor-proof #49483834858 SUCCESS. Runs do `fd21e96c` cancelados por superação (não falhas) estão substituídos por estes.
- Integridade da migration re-verificada: sem DROPs/DELETE/TRUNCATE; `ROUND` nas 22 conversões; NULL anulável e negativos preservados (provado em PGlite com dados representativos); overflow INTEGER falha ruidoso. Limitação: cenários Neon-like sem PG16 nativo local (sem Docker) — cenário from-zero provado em PG16 de CI.
- Risco residual principal deixa de ser técnico e passa a execução: endpoint directo (actual é pooler), backup legível, diff resíduo e somas pré/pós — todos com critérios de paragem no plano `NEON-RECONCILIACAO-PLANO.md`.
- Pendências atribuídas ao Sandro: autorizar a execução; rodar a password Neon + actualizar `DATABASE_URL`; criar `CRON_SECRET`. Até lá o risco mantém-se **aberto** (login 500).


## Actualização 15/12/2026 — provas de reconciliação Neon e arquivo do histórico

- Migration legada: PostgreSQL 16 nativo descartável, workflow #49488962343 **SUCCESS**. Prova conversões, NULL nullable, idempotência e bloqueio fail-closed de NULL obrigatório antes de DDL; fixtures sintéticas, não dados Neon.
- Arquivo histórico: workflow #49489269559 **SUCCESS** no SHA 18aa979e, com 24 registos sintéticos arquivados em schema separado `migration_archive`, e histórico Prisma canónico validado (11 migrations locais).
- Reforço de integridade: commit 99dbd09e adicionou comparação bidireccional `EXCEPT ALL` de todas as colunas antes de remover os registos sintéticos. Run #49492230615 ainda em curso no momento deste registo; não considerar a prova reforçada fechada até SUCCESS.
- Limite: nenhuma destas provas acedeu ou alterou as 24 linhas reais da Neon. O risco de execução de produção permanece **ABERTO** e requer autorização expressa, backup verificável, endpoint directo, diff físico e validação de dados antes de reconciliar histórico.
- Operações secundárias por resolver: rodar password Neon/actualizar `DATABASE_URL` e criar `CRON_SECRET` em Vercel Production. Não foram executadas nesta missão.

### Resultado da comparação integral do arquivo — 15/12/2026

- Workflow #49492230615 **SUCCESS**, SHA `99dbd09e90b9e52cf89ef49f60173d820126e103`; comparação bidireccional `EXCEPT ALL` de todas as colunas antes de remover registos sintéticos, arquivo em schema separado e estado final Prisma validado.
- A prova permanece isolada/sintética. Risco de execução na Neon real continua ABERTO e não autorizado.

## DRIFT-ALDEIAS-IS-PUBLIC

- **Estado:** DRIFT CONHECIDO — coluna `aldeias.isPublic` existe na Neon, não existe em `schema.prisma` nem é usada no código (confirmado em C.1 audit anterior).
- **Justificativa:** modelo de isolamento estrito ("bolha por aldeia") tornou a coluna obsoleta. Introduzido na seed original, nunca acionado pela aplicação.
- **Decisão:** DROP da Neon agendado pós-F7/Fase C (com backup e autorização do Sandro). Não remover nem repor a coluna sem decisão explícita.
- **Documentação:** registado aqui para evitar que nova escrita na Neon o reative sem revisão.
- **Referência:** TODO.md atualizado com "DROP aldeias.isPublic da Neon (após F7/Fase C fechadas, com backup)".
