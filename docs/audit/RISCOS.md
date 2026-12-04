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
2. Rever o artefacto completo de Security Audit e classificar cada advisory, incluindo dependências de desenvolvimento.
3. Reconciliar issues abertas com os identificadores deste ficheiro, sem duplicar issues nem encerrar itens sem evidência.
4. Concluir o inventário de produtores, mutadores e transições de jogos, pagamentos e participações.
5. Concluir a auditoria endpoint-a-endpoint, registando autenticação, permissão, tenant, ownership, validação, rate limit, atomicidade, auditoria e teste.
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
- Evidência histórica: 666 ocorrências no artefacto ESLint run `47182420101`; contagens posteriores no TODO incluem 669 ocorrências num run diferente. Nenhuma destas contagens é actual.
- O CI run `47320611290` terminou com SUCCESS, mas a contagem actual por regra ainda tem de ser extraída do artefacto ESLint correspondente ao HEAD actual.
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


### Evidência adicional — não-enumeração de hashes

A rota `POST /api/participacoes/verificar` foi alterada para devolver a resposta genérica de hash inexistente quando o recurso encontrado pertence a outro tenant ou quando o utilizador não tem a capacidade necessária. O hash bruto deixou de ser escrito no log de alerta. O teste de integração compara a resposta cross-tenant com a resposta de hash inexistente. Código: `82816e6`; teste: `7244cc6`. Validação CI pendente.


## AUDIT-MT-REVEAL-001 — Revelação concorrente de participação

- Severidade: ALTA
- Estado: IMPLEMENTADO (CI pendente)
- Origem: revisão de `POST /api/participacoes/[id]/revelar`; a implementação anterior fazia leitura e depois `update` incondicional, permitindo que pedidos concorrentes observassem `revelado=false` e ambos respondessem sucesso.
- Correcção: commit `039dae27d24525dae82eec47b9e7cf4e13c964e9` substitui a mutação por `updateMany` condicionado por `id`, `userId` e `revelado=false`; só uma chamada pode actualizar a linha. Conflito retorna 409.
- Teste: `src/__tests__/integration/real-db/participacao-reveal-atomicity.test.ts`, commit `137283af67f4161f321ae967cd8bb5edbf8182f8`, verifica bloqueio de não-proprietário e duas chamadas concorrentes com exactamente um sucesso.
- Pendências: CI PostgreSQL, confirmar compatibilidade do contrato HTTP para clientes que esperem o objecto `data` antigo (a resposta agora é `{success:true}`) e verificar se a revelação precisa de registo de auditoria.
- Critério de fecho: teste concorrente aprovado, contrato consumidor actualizado/compatível e ausência de mutação por utilizador diferente.


## AUDIT-PII-VERIFY-001 — Email devolvido como telefone na verificação de hash

- Severidade: ALTA
- Estado: IMPLEMENTADO (CI pendente)
- Origem: revisão de `POST /api/participacoes/verificar`; o campo `telefone` usava `telefoneCliente || user.email`, expondo o email como se fosse telefone.
- Correcção: commit `3893515aa1dca7ed2100e3628b47e84279f17035` remove o email do select do utilizador e usa apenas `telefoneCliente` ou null.
- Teste: `src/__tests__/integration/real-db/participacoes-verify-tenant.test.ts`, commit `7205a234809fe62eb7baf38b469b79f8f751c4f9`, confirma que o campo telefone é null e que a resposta não contém email quando não existe telefone registado.
- Pendências: validar consumidores e CI; avaliar se o número de telefone é estritamente necessário para a verificação de hash.
- Critério de fecho: teste que prove ausência de email na resposta e validação CI.


### Evidência adicional — transacção de entrega de prémio

A rota PUT tinha apenas um consumidor funcional encontrado no código: o modal administrativo que envia `premioEntregue`, `metodoEntrega` e `observacoes`. A API foi restringida a esses campos; alterações de `estadoPagamento` e `revelado` são rejeitadas e devem usar os respectivos fluxos. A permissão `MANAGE_ALDEIA` recebe explicitamente o `aldeiaId`. A alteração condicional e o registo de auditoria passaram para a mesma transacção. Código `842e084`; teste concorrente `1656501`. CI ainda pendente.


### Nota sobre ambiente dos testes de integração — 04/12/2026

Os testes adicionados em `src/__tests__/integration/real-db/` usam `src/__tests__/helpers/test-db.ts`, que cria uma base SQLite isolada por worker. A designação histórica da pasta não significa que estes testes executem em PostgreSQL. Os workflows PostgreSQL de migrations/seeds e MFA são evidências separadas e não substituem a execução destes testes. A validação PostgreSQL específica dos handlers ainda terá de ser planeada quando os testes SQLite estiverem verdes.

## AUDIT-MT-CLAIM-002 — Reclamação para cofre sem tenant de destino

- Severidade: CRÍTICA
- Estado: IMPLEMENTADO (CI pendente)
- Origem: revisão directa de `src/app/api/participacoes/[id]/claim-premio/route.ts`.
- Causa raiz: `super_admin` pertence a `ROLES_WITH_CASHBOX`, mas o fluxo antigo permitia reclamar para cofre sem aldeia de destino; o pedido era opcional enquanto a participação podia ser marcada entregue.
- Correcção: commit `aa07f499c1d0cb2e1ab6b7b01955fb4e7d7d6d8f` exige que também o super-admin tenha `aldeiaId` igual ao tenant do evento para `claimType=cofre`; o pedido de depósito passou a ser obrigatório dentro da transacção antes de marcar o prémio como entregue.
- Testes: `src/__tests__/integration/real-db/claim-premio-validation.test.ts`, commit `bf9a8c24d4c34f44b2bae580482c529d5417af0b`, cobre super-admin sem aldeia, com aldeia diferente e com aldeia coincidente; os dois primeiros esperam 403 sem mutação, o último espera pedido criado e prémio entregue.
- Pendências: executar testes no CI; rever restantes modalidades de claim para super-admin e confirmar se o contexto de aldeia vem de sessão/seleção autorizada.
- Critério de fecho: testes para aldeia nula, coincidente e diferente; nenhum caso pode marcar prémio como entregue sem pedido válido associado ao tenant correcto.
- Bloqueia comercialização: SIM.


## AUDIT-MT-DELETE-001 — Eliminação física de participações e perda de evidência

- Severidade: CRÍTICA
- Estado: IMPLEMENTADO (CI pendente)
- Origem: auditoria do `DELETE /api/participacoes/[id]` e das relações em `prisma/schema.prisma`/baseline PostgreSQL. `NumeroVendido.participacaoId` e `AlteracaoParticipacao.participacaoId` usam `ON DELETE SET NULL`; `Transacao.referencia` é texto sem FK.
- Correcção: commit `9f235bf688d570adfd67fda44a997275f8561988` substitui a eliminação física por bloqueio fail-closed HTTP 409, depois de autenticação, validação tenant e `MANAGE_ALDEIA`.
- Teste: `src/__tests__/integration/real-db/participacao-delete-protection.test.ts`, commit `c36fe11b54bb246dea1f9e282a7ac1b4120ff31b`, confirma que participações pagas preservam número vendido e Ledger, e que participações pendentes com referência externa não são apagadas.
- Impacto potencial antes da correcção: perda de rastreabilidade financeira, referências órfãs, divergência entre números vendidos e participações e destruição de evidência.
- Pendências: desenhar um fluxo formal de cancelamento/reembolso com reversões financeiras, preservação de evidência e regras para participações pendentes; não reactivar DELETE físico sem esse fluxo.
- Critério de fecho: operação de eliminação substituída por cancelamento auditável; testes de estado pago/pendente, Ledger, números vendidos e concorrência aprovados.


### Evidência adicional — DELETE protegido

O DELETE físico está agora bloqueado para todos os estados de participação. O handler valida autenticação, tenant e capacidade `MANAGE_ALDEIA`, mas responde 409 sem apagar. O objectivo é preservar Ledger, números vendidos e histórico até existir cancelamento/reembolso formal. Implementação `9f235bf`; teste `c36fe11`. CI ainda pendente.

## RISK-DRAW-004 — Resultado e seed da raspadinha expostos antes da revelação

- Severidade: CRÍTICA
- Estado: IMPLEMENTADO (CI pendente; decisão de produto sobre o momento exacto da revelação ainda necessária).
- Origem: auditoria de POST/GET de participações, prova pública, verificação pública por hash e fluxo de raspadinha/POS.
- Causa inicial: POST/GET devolviam `seedRaspe`, `resultadoRaspe`, `dadosVerificacao` e `dadosParticipacao.grid`; a prova pública e a verificação por hash também divulgavam resultado antes de `revelado=true`.
- Correcções implementadas:
  - `sanitizeScratchParticipation` é aplicado às respostas POST, GET de listagem, GET por ID e verificação por hash; antes da revelação remove seed, resultado, dados de verificação, grid, estado de vencedor e prémio.
  - `GET /api/participacoes/[id]/prova` e `POST /api/verificar-publico` ocultam resultado, grid, prémio e estado de vencedor até `revelado=true`.
  - `POST /api/participacoes/[id]/revelar` só permite jogador autenticado; exige ownership ou email confirmado, valida o jogo esperado, revalida ownership no UPDATE, é idempotente e só então devolve o grid.
  - `claim-premio` exige participação revelada.
  - Vendas POS de raspadinha por vendedor/admin/super-admin exigem email do jogador; o operador não recebe o grid nem pode revelar. O jogador tem de iniciar sessão com esse email confirmado e retomar o bilhete no painel.
  - O cliente normal chama a rota de revelação para obter o grid; o fluxo POS mostra instruções ao operador/jogador e não revela o resultado ao operador.
- Evidência de código: `src/app/api/participacoes/_lib/security.ts`, `src/app/api/participacoes/route.ts`, `src/app/api/participacoes/[id]/route.ts`, `src/app/api/participacoes/[id]/revelar/route.ts`, `src/app/api/participacoes/[id]/prova/route.ts`, `src/app/api/verificar-publico/route.ts`, `src/app/jogos/raspadinha-premium/use-raspadinha-game.ts` e `src/features/cliente`.
- Testes: `src/__tests__/unit/participacao-scratch-sanitizer.test.ts`; `raspadinha-reveal-owner.test.ts`; `participacao-public-proof-privacy.test.ts`; `participacao-prova-public-privacy.test.ts`; `raspadinha-pos-email-required.test.ts`; `verificacao-publica.test.ts` (agora testa o handler HTTP, hash adulterado e ocultação pré/pós-revelação).
- Pendências: validar todos os testes no CI/E2E e confirmar o comportamento operacional para compradores POS sem conta/email confirmado; esses bilhetes não podem ser revelados nem reclamados até o jogador criar/confirmar a conta.
- Decisão de produto: o fluxo actual entrega o resultado ao jogador autenticado através da rota server-side logo após a compra/retoma; a animação de raspagem é apresentação, não uma barreira criptográfica. Se o requisito for manter o resultado secreto até o jogador raspar efectivamente os nove quadrados, será necessária uma arquitectura adicional de progresso server-authoritative. Não assumir esse requisito sem decisão explícita.
- Critério de fecho: CI/E2E aprovados; vendedor nunca recebe resultado antes do jogador; comprador autenticado consegue revelar e reclamar; prova pública só revela após estado persistido; política sobre raspagem visual versus segredo até ao gesto documentada.
- Bloqueia comercialização: SIM até validar CI e confirmar a política de revelação.

## Inventário de métodos HTTP — participações

Na árvore actual de `src/app/api/participacoes/` existem handlers GET/POST no recurso de colecção e GET/PUT/DELETE no recurso por ID, além dos POST/GET auxiliares `claim-premio`, `prova`, `revelar` e `verificar`. **Não existe handler PATCH** nesta árvore. A auditoria não deve inventar uma rota PATCH; qualquer futura introdução terá de ser acompanhada por autorização, validação, testes e registo próprio.

## AUDIT-MFA-001 — MFA para operadores com capacidades financeiras

- Severidade: ALTA
- Estado: EM INVESTIGAÇÃO
- Origem: revisão de `src/lib/auth.ts` e `src/proxy.ts`, cruzada com permissões de `vendedor` e operações em `participacoes`.
- Comportamento actual: MFA é exigido para `super_admin` e `aldeia_admin`; o papel `vendedor` não é sujeito ao mesmo requisito.
- Impacto potencial: contas de vendedor comprometidas podem executar vendas, consultar dados de clientes dentro das capacidades atribuídas e iniciar operações de reclamação/pagamento sem segundo factor.
- Lacuna documental: não foi encontrada uma matriz formal que justifique a isenção de MFA por papel e por operação.
- Pendências: definir a matriz de MFA por papel/ação; avaliar step-up MFA para `pagar_cliente`, `cofre` e outras operações financeiras; documentar controlos compensatórios caso o vendedor permaneça isento.
- Critério de fecho: política aprovada, testes de autenticação/MFA por papel e operação e evidência de enforcement ou deferimento formal.
- Bloqueia comercialização: SIM até existir decisão formal e controlos correspondentes.


## RISK-DEPS-002 — Vulnerabilidades transitivas de dependências (npm audit; issue #41)

- Severidade: ALTA
- Estado: EM INVESTIGAÇÃO — não resolvido.
- Evidência inicial: artefacto `npm-audit.json` do workflow Security Audit run `47339672461`, correspondente ao commit `c234649808b322a2e7bcedcb5c57e15f5cb4ed0a`. Reavaliação mais recente: run `47351959633`, SHA `e1713b5567f9f70b60e7c546724ad0ce18cdec00` (04/12/2026).
- Resultado reportado: **5 vulnerabilidades HIGH, 0 CRITICAL** (952 dependências totais: 336 prod, 490 dev, 202 optional).
- Pacotes e advisories:
  1. `deepmerge-ts` — GHSA-ggr8-5vv4-36mx; stack exhaustion ao combinar grafos recursivos; range vulnerável <8.0.0.
  2. `effect` — GHSA-7589-6fvf-x4pw; ReDoS em `Schema.TemplateLiteral`; range vulnerável <=3.22.0.
  3. `dompurify` — GHSA-qm7q-q8h9-jg8q e GHSA-hrxw-jjj6-2g2j; bypass de sanitização SAFE_FOR_TEMPLATES; o audit indica range vulnerável <=3.4.18 e <3.5.0, com correcção disponível.
  4. `@prisma/config` — agregador transitivo que herda os advisories de `deepmerge-ts` e `effect`.
  5. `prisma` — dependência directa agregadora; o audit indica fix disponível em Prisma 7.10.1, que é major relativamente à linha Prisma 6.19.3 usada pelo projecto.
- Interpretação: os cinco registos npm não equivalem a cinco causas independentes. O conjunto contém dois advisories transitivos em dependências usadas pelo ecossistema Prisma, um pacote DOMPurify com advisories próprios e dois agregadores Prisma.
- Decisão de segurança: **não actualizar Prisma 6 para 7 automaticamente**. Antes de qualquer upgrade major, avaliar compatibilidade de schema, migrations, client gerado, runtime e testes. DOMPurify deve ser actualizado dentro de uma versão compatível e validado nos pontos de sanitização HTML.
- Pendências: identificar a árvore exacta de dependências e os caminhos de execução (produção/dev); verificar a versão instalada de DOMPurify e a versão corrigida compatível; testar a actualização isolada; avaliar mitigação/upgrade da cadeia Prisma sem forçar major; repetir `npm audit` e guardar o novo artefacto.
- Critério de fecho: advisories eliminados ou aceites formalmente com exposição, mitigação, owner e prazo documentados; nenhum upgrade de major sem suite completa verde.
- Bloqueia comercialização: SIM enquanto persistirem advisories HIGH sem avaliação de exposição e decisão formal.

### Continuação da auditoria — 04/12/2026

- A revisão do CI do commit `c234649` confirmou que a falha Vitest não era uma falha única: existiam três asserções falhadas em dois ficheiros.
- `participacao-reveal-atomicity.test.ts`: o handler implementa resposta idempotente; duas chamadas concorrentes podem legitimamente receber HTTP 200, sendo uma delas a resposta `alreadyRevealed`. A asserção anterior confundia sucesso HTTP idempotente com duas transições de estado. O teste foi corrigido para exigir dois HTTP 200, exactamente uma resposta `alreadyRevealed=true` e sucesso persistido.
- `participacoes-aldeia-filter.test.ts`: os mocks autenticavam IDs inexistentes na base de dados isolada. O handler consulta `resolvePermissions`, que procura o utilizador real; o teste recebia 500 por fixture inválida, não por falha demonstrada do isolamento. Os fixtures passaram a criar utilizadores, role, permission e atribuições RBAC reais para admin A, admin B e vendedor.
- Commits dos testes: `52f700fec5d924c8c1f2da3f0d645a422c66bead` e `718c4fc55f38fc34da3e0d957708d2767eddee7e`.
- Validação dos commits: workflows iniciados para o HEAD `718c4fc55f38fc34da3e0d957708d2767eddee7e`; estavam pendentes/em execução no momento desta actualização. **Não declarar as falhas resolvidas até CI concluir.**
- Security Audit do commit `c234649` terminou SUCCESS, mas o artefacto continha os cinco registos HIGH descritos em RISK-DEPS-002. O estado SUCCESS do workflow significa apenas que o job terminou segundo o gate configurado; não significa zero vulnerabilidades.


### Evidência mais recente — Security Audit run 47399027121 (04/12/2026)

- SHA auditado: `ee19a5b1ac13e523d332a99b92eb771e111c050a`; artefacto `audit-artifacts`, ID `15876628465`, contendo `npm-audit.json` e `lint.json`.
- Resultado exacto do npm audit: **5 HIGH, 0 CRITICAL, 0 MODERATE, 0 LOW**.
- Registos:
  1. `deepmerge-ts <8.0.0`, GHSA-ggr8-5vv4-36mx — stack exhaustion em grafos recursivos; agregado por `@prisma/config`.
  2. `effect <=3.22.0`, GHSA-7589-6fvf-x4pw — ReDoS em `Schema.TemplateLiteral`; agregado por `@prisma/config`.
  3. `dompurify <=3.4.18`, GHSA-qm7q-q8h9-jg8q, e `dompurify <3.5.0`, GHSA-hrxw-jjj6-2g2j — dois advisories SAFE_FOR_TEMPLATES no mesmo pacote.
  4. `@prisma/config` — agregador transitivo dos advisories `deepmerge-ts` e `effect`.
  5. `prisma` — dependência directa agregadora; npm indica `prisma@7.10.1` como fix, uma actualização major relativamente ao Prisma 6.19.3 actual.
- A contagem de cinco entradas não corresponde a cinco causas independentes: são dois advisories em dependências transitivas Prisma, dois advisories DOMPurify e dois registos agregadores da cadeia Prisma.
- O artefacto mantém o finding DOMPurify como corrigível sem major, mas **não foi alterado o lockfile** nem validada a versão corrigida. Prisma não deve ser actualizado automaticamente para 7.10.1.
- O workflow passou porque o gate configurado é `npm audit --audit-level=critical`; por isso, o SUCCESS coexistiu com cinco findings HIGH. RISK-DEPS-002 mantém-se **EM INVESTIGAÇÃO** e bloqueia comercialização até remediação ou aceitação formal sustentada.
- O relatório `lint.json` foi incluído no artefacto, mas a contagem/classificação do lint não foi reprocessada nesta ronda; não inferir que lint está limpo a partir do sucesso do workflow.

### Reconciliação de issues abertas — 04/12/2026

Consulta GitHub: issues abertas do repositório, após revisão dos títulos e corpos.

- **#41 — dependências Prisma/transitivas:** issue canónica de RISK-DEPS-002; actualizada com a evidência de 04/12/2026. Mantida aberta/deferida, não corrigida.
- **#40 e #43 — redução de `no-explicit-any`:** duplicados confirmados pelo âmbito e critérios de aceitação. #40 permanece como referência canónica; #43 foi fechada com razão `duplicate`. Não confundir com conclusão da dívida técnica.
- **#31 — Stripe test mode secrets:** permanece aberta; depende de credenciais sandbox configuradas como GitHub Secrets. Não executar E2E real Stripe sem essas credenciais.
- **#32 — MB WAY sandbox secrets:** permanece aberta; depende de credenciais/endpoints sandbox do adquirente. Não executar E2E real MB WAY sem esses segredos.
- **#25 — fallback manual Euromilhões:** permanece aberta à espera de decisão explícita de produto/compliance. O comportamento fail-closed não deve ser alterado por inferência.
- Não foram encerradas as issues #25, #31, #32 ou #41. A #40 mantém-se como trabalho técnico aberto.

Esta reconciliação cobre as issues abertas devolvidas pela pesquisa GitHub em 04/12/2026; deve ser repetida antes do fecho formal da Fase 0.


### Continuação da auditoria — resultados CI/E2E no HEAD `0ff44d6c5a79e503acb5e6d1553ae36bdbdc5388` — 04/12/2026

**Workflows consultados directamente no GitHub:**

- CI — Lint, Typecheck & Tests: run [47340357259](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47340357259) — FAILURE.
- Audit — Cycle 0 (Bun / SQLite): run [47340357359](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47340357359) — FAILURE.
- Security Audit: run [47340357529](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47340357529) — SUCCESS (não equivale a zero advisories).
- Migration & Seed Ledger Validation: run [47340357178](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47340357178) — SUCCESS.

**Resultado do CI principal:**

- `postgres-mfa`: SUCCESS, incluindo testes PostgreSQL 16 de MFA, carregamentos, caracterização financeira POS, fencing de leases de webhooks e unicidade de referências MB WAY/RGPD.
- `lint`: SUCCESS.
- `migration-validation`: SUCCESS, incluindo histórico completo de migrations, seeds e reconciliação do ledger.
- Job `ci`: FAILURE exclusivamente no passo Playwright; TypeScript, Vitest e build passaram.
- Playwright: 126 passed, 3 failed, 1 flaky e 3 skipped.

**Falhas Playwright discriminadas:**

1. `e2e/login-compra-raspadinha.spec.ts`: o teste não encontrou o botão “Raspar Tudo” após escolher “Saldo Aldeias”. A causa funcional ainda não está determinada; não classificar como mero selector obsoleto sem inspeccionar o estado da página e a resposta da compra.
2. `e2e/multi-tenant-participacoes.spec.ts`, cenário de entrega de prémio de raspadinha na própria aldeia: esperado 200, recebido 409. A fixture criada por `createParticipation` marca `ganhador=true`, mas não marca `revelado=true`; a política da aplicação exige revelação antes da entrega. A fixture do cenário positivo deve representar um prémio efectivamente revelado, mantendo um teste negativo separado para impedir entrega antes da revelação. O erro FK no `afterAll` é consequência da limpeza interrompida após a falha e também deve ser tornado robusto.
3. `e2e/verificacao-publica.spec.ts`: o POST de compra envia uma raspadinha autenticado como `aldeia_admin`, sem `dadosCliente.email`. A API recusa correctamente a venda POS sem email do jogador ou quando o email é o do operador. O teste tem de fornecer um email de comprador distinto do operador; não remover nem enfraquecer a validação de segurança.

**Flakiness:**

- O cenário de super-admin consultar participação da aldeia B para Euromilhões foi recuperado num retry. Continua a contar como flaky e requer investigação separada; não é PASS estável.

**Reconciliação das falhas Vitest anteriores:**

- No CI do HEAD acima, o passo Unit Tests (Vitest) terminou SUCCESS. Assim, as falhas Vitest anteriores nos testes de atomicidade de revelação e filtros de participações já não se reproduzem nesta execução.
- Esta evidência não fecha automaticamente os riscos funcionais cobertos por esses testes; apenas confirma que a suite Vitest passou neste SHA.

**Cycle 0:**

- Unit tests, ESLint, TypeScript, build e Playwright terminaram SUCCESS dentro do job de auditoria.
- O job falhou no gate final porque o resultado Playwright comunicado ao gate foi FAILURE; o run Cycle 0 reportou 126 passed, 3 failed, 1 flaky e 3 skipped.
- Portanto, não existe uma segunda falha independente de compilação ou lint a corrigir neste run.

**Acções técnicas pendentes:**

- Corrigir as fixtures E2E para respeitar o contrato POS de raspadinha e o pré-requisito de revelação para entrega de prémio.
- Investigar o fluxo UI da compra autenticada antes de alterar o teste de “Raspar Tudo”.
- Corrigir a limpeza E2E para remover dependências/relacionamentos do utilizador sem deixar FK órfãs, sem apagar dados fora das fixtures identificadas.
- Investigar o cenário flaky do super-admin.
- Reexecutar CI e Cycle 0 no novo SHA; só promover estados para VALIDADO EM CI com runs verdes e resultados estáveis.

**Estado:** Fase 0 continua EM INVESTIGAÇÃO. Nenhuma destas falhas E2E está declarada resolvida. Não houve alteração de código da aplicação, migrations ou base de dados nesta continuação.


### Correcções de fixtures E2E — 04/12/2026

Na sequência da análise das falhas do run CI `47340357259`, foram feitas duas alterações limitadas aos testes E2E, sem alterar a lógica da aplicação:

- Commit `ab40416fdeff3ccd376c446cfc05fb2f18eaa061`: `e2e/verificacao-publica.spec.ts` passa a enviar `dadosCliente.email` distinto do email do operador administrativo. Mantém-se a validação de produção que exige email do jogador nas vendas POS de raspadinha.
- Commit `f2ac6a591e78ed987bd59e01040d382cd941e88a`: `e2e/multi-tenant-participacoes.spec.ts` permite que a fixture do cenário positivo de entrega represente uma raspadinha já revelada. A alteração aplica-se apenas ao cenário de entrega e não remove o requisito de revelação do handler.

**Validação ainda pendente no momento deste registo:**

- CI — Lint, Typecheck & Tests: run 47343923161, pendente.
- Audit — Cycle 0: run 47343923050, em execução.
- Security Audit: run 47343923064, pendente.
- Migration & Seed Ledger Validation: run 47343923209, em execução.

A falha `login-compra-raspadinha.spec.ts` não foi alterada: o teste autentica um operador administrativo e escolhe “jogar com os meus dados”, mas a compra POS de raspadinha não pode usar o email do operador como email do jogador. É necessário rever o fluxo/modal de dados do jogador e a intenção do teste antes de o alterar. Não contornar o controlo de segurança nem assumir que a ausência do botão “Raspar Tudo” é apenas um problema de selector.

O erro de chave estrangeira no `afterAll` do teste multi-tenant permanece pendente de diagnóstico; não foi mascarado nem resolvido por esta alteração.

**Estado:** alterações de fixtures implementadas; não declarar VALIDADO EM CI até os workflows terminarem e os testes afectados passarem sem flakiness.


### Revalidação integral das falhas E2E — 04/12/2026 — HEAD `038d34c80e03c6f0c29e63b6c74eb72cdf3042d1`

**Correcções aplicadas e respectivas causas:**

- `ab40416fdeff3ccd376c446cfc05fb2f18eaa061`: o teste de verificação pública envia agora email do jogador distinto do operador POS.
- `f2ac6a591e78ed987bd59e01040d382cd941e88a`: a fixture do cenário positivo de entrega de prémio de raspadinha representa uma participação já revelada. A exigência de revelação na API mantém-se.
- `cbb14f8a7536e20c93a05482c2ee15af55b48d3b`: o teste de compra via UI escolhe “Inserir dados do cliente” e preenche nome, telefone e email próprio do jogador; deixa de confirmar indevidamente os dados pessoais do operador.
- `e8784ae7030f19d705b652ba8ae38a9f4459bf5c`: a limpeza E2E remove `AlteracaoParticipacao` associada aos utilizadores descartáveis da fixture antes de os apagar. A causa da violação FK era o registo de auditoria criado pelo PUT de entrega do prémio.
- `8ba3470799d780da55bba5e5b3105c579797a5e6`: o teste usa o heading “Válida” como selector específico, evitando strict-mode violation por texto repetido.
- `038d34c80e03c6f0c29e63b6c74eb72cdf3042d1`: a expectativa pública foi alinhada com a resposta de segurança real: hash válida, mas resultado reservado até à revelação pelo jogador. Não se enfraqueceu a protecção de privacidade nem se expôs o resultado a um email não verificado.

**Evidência CI no HEAD acima:**

- CI — Lint, Typecheck & Tests: run [47347939786](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47347939786) — SUCCESS. Jobs `lint`, `ci`, `postgres-mfa` e `migration-validation` todos SUCCESS.
- Playwright: 130 passed, 3 skipped, 0 failed. Os cenários de compra POS, entrega de prémio, limpeza das fixtures e verificação pública passaram.
- Unit tests (Vitest), TypeScript, build e PostgreSQL 16: SUCCESS.
- Audit — Cycle 0: run [47347940015](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47347940015) — SUCCESS. Gate final confirmou `unit_tests=success lint=success typecheck=success build=success playwright=success`; Playwright 130 passed, 3 skipped.
- Migration & Seed Ledger Validation: run [47347939903](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47347939903) — SUCCESS.
- Security Audit: run [47347939780](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47347939780) — SUCCESS no gate configurado (`npm audit --audit-level=critical`). O mesmo log reporta **5 vulnerabilidades HIGH**; sucesso do workflow não significa ausência de advisories.
- O relatório de npm audit indica que a correcção automática sugerida exigiria Prisma 7.10.1 (breaking change). Não foi executado `npm audit fix --force`, nem actualizada a major do Prisma.

**Deployment:**

- Deploy Vercel run [47349411412](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47349411412) — FAILURE apenas no passo de publicação.
- O build de produção e a criação dos artefactos Vercel concluíram com sucesso.
- A publicação foi recusada pela quota externa `api-deployments-free-per-day` (>100 deployments/24h). Não classificar como falha de build nem como regressão da aplicação; não houve deploy validado.

**Estado actualizado:**

- As três falhas E2E originalmente identificadas e o erro FK da limpeza estão corrigidos e validados em CI neste HEAD.
- A verificação pública continua a ocultar o resultado até à revelação pelo jogador; o teste valida expressamente esse comportamento.
- A dívida de 5 advisories HIGH permanece aberta; requer análise por dependência/transitividade e plano compatível com Prisma 6.
- A Fase 0 continua EM INVESTIGAÇÃO: o sucesso dos workflows acima não fecha riscos externos (Stripe/MB WAY sandbox), riscos financeiros, RGPD, multi-tenant, dependências ou validações de produção.


### Follow-up — deployment de produção validado após reposição de quota — 04/12/2026

A execução subsequente no commit documental `7d22703844a88233999e2aaf156c3ea5093a868d` confirmou novamente a validação do mesmo código de aplicação do HEAD `038d34c80e03c6f0c29e63b6c74eb72cdf3042d1` (sem alterações adicionais de código entre ambos):

- CI run [47349984878](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47349984878): SUCCESS; 130 Playwright passed, 3 skipped; lint, Vitest, TypeScript, build, PostgreSQL 16 e migration-validation SUCCESS.
- Cycle 0 run [47349984816](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47349984816): SUCCESS; gate completo aprovado; 130 Playwright passed, 3 skipped.
- Security Audit [47349984777](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47349984777): SUCCESS no threshold configurado; os 5 advisories HIGH continuam registados e não foram corrigidos por este run.
- Migration & Seed Ledger Validation [47349984885](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47349984885): SUCCESS.
- Deploy Vercel [47351417172](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47351417172): SUCCESS. Build pré-compilado publicado, alias de produção `https://aldeiasgames.vercel.app` atribuído e Vercel reportou `Ready in 16s`.

A falha de quota do run `47349411412` ficou ultrapassada pela publicação posterior. O deployment de produção está validado pelo workflow; não foi executado qualquer fluxo transaccional real nem alterada a base de dados de produção.

A Fase 0 continua EM INVESTIGAÇÃO pelos riscos ainda abertos, em particular 5 advisories HIGH e integrações Stripe/MB WAY sandbox, além dos restantes riscos de segurança, dados e operação ainda não fechados neste ficheiro.

### Correcção técnica — DOMPurify (04/12/2026)

A reavaliação dos advisories publicados em 03/12/2026 corrige a proposta anterior de remediação apenas para DOMPurify 3.4.18:

- O lockfile actual fixa `dompurify@3.4.17` como dependência opcional de `jspdf@4.2.1`; não é uma dependência directa declarada no `package.json`.
- GHSA-qm7q-q8h9-jg8q é corrigido em `3.4.18`, mas GHSA-hrxw-jjj6-2g2j afecta todas as versões anteriores a `3.5.0`. Logo, `3.4.18` **não elimina todos os findings** e não deve ser aceite como remediação completa.
- A versão mínima que cobre ambos os advisories é `3.5.0`; a versão publicada mais recente identificada nesta revisão é `3.5.1`. A gama `^3.3.1` declarada por jsPDF permite versões 3.x compatíveis, mas a resolução efectiva tem de ser feita e verificada pelo npm.
- Não foi alterado `package.json` nem `package-lock.json`. Não foi executado `npm install`/ `npm audit fix` e não há prova de testes após actualização. A vulnerabilidade permanece **ABERTA**.
- Próxima acção: gerar o lockfile com npm (sem `--force`), confirmar que a resolução instalada é pelo menos `3.5.0` e que Prisma permanece em `6.19.3`; executar `npm ls dompurify jspdf prisma @prisma/config deepmerge-ts effect`, `npm audit --json`, testes Vitest, TypeScript, build e Playwright. Rever o diff do lockfile antes de aceitar.
- Evidência externa: advisory do projecto DOMPurify [GHSA-hrxw-jjj6-2g2j](https://github.com/cure53/DOMPurify/security/advisories/GHSA-hrxw-jjj6-2g2j); catálogo de advisories e versões corrigidas consultado em 04/12/2026.
- Limitação operacional desta execução: a integração GitHub disponível permite editar ficheiros, mas não executar comandos npm nem regenerar o lockfile. Por segurança, não se fabricou um lockfile nem se declarou a correcção concluída.


### Evidência complementar — inventário de criação, recorrência, mutação e venda (04/12/2026)

Revisão estática no HEAD `033771d41619c757de9cf9898bfb9a08bc02eabb`. Esta secção amplia o âmbito de RISK-DRAW-001; não representa correcção.

**Caminhos adicionais de criação encontrados:**

- `POST /api/jogos`: cria jogos com `estado: 'aberto'` e `dataAbertura` imediata. O `createJogoSchema` valida a configuração de rifa/tombola, mas não exige compromisso criptográfico nem snapshot imutável.
- `POST /api/jogos/recorrentes`: cria directamente um jogo do tipo recebido em `estado: 'aberto'`; não restringe o tipo ao conjunto de jogos com commit/reveal genérico e não cria compromisso.
- `PUT /api/jogos/recorrentes` (cron): cria ocorrências derivadas em `estado: 'aberto'`, copiando configuração/preço/stock, sem compromisso; actualiza a próxima data em operação separada.
- `POST /api/eventos/process-recurring` (cron): cria um novo evento e copia cada jogo do template em `estado: 'aberto'`, sem compromisso. A criação do evento, dos jogos e a actualização da recorrência não estão abrangidas por uma única transacção visível no handler.
- `POST /api/euromilhoes/recorrentes`: cria jogo Euromilhões aberto e uma grelha aberta. Euromilhões está explicitamente fora do commit/reveal genérico e exige auditoria separada da fonte oficial e da grelha; não deve ser forçado para o mecanismo de rifa/Poio.
- Seeds e fixtures também criam jogos abertos, mas são caminhos de dados de desenvolvimento/teste e devem ser classificados separadamente de endpoints de negócio e dados de produção.

**Mutação e transições:**

- `PUT /api/jogos/[id]` usa `updateJogoSchema = baseJogoSchema.partial().omit({ eventoId: true })`; não existe guarda para compromisso pendente/revelado antes de persistir. O handler aceita alterações aos campos presentes no schema, incluindo configuração, preço, stock, tipo/estado e prémios quando fornecidos. Para raspadinha, a lógica pode regenerar ou substituir `configuracao.pool`; raspadinha não usa o commit/reveal genérico, mas necessita de invariantes próprios após vendas.
- `aplicarSoftDelete('jogo')` define `eliminado: true` e `estado: 'fechado'` sem verificar compromisso ou fase do sorteio. É uma transição de disponibilidade/arquivo, não deve reabrir nem alterar os parâmetros determinantes do resultado.
- O DELETE físico em `/api/jogos/[id]` só permite apagar quando não existem participações; a revisão actual não encontrou aí um caminho de reabertura.

**Venda — prova adicional:**

- `POST /api/participacoes` faz a releitura transaccional do jogo e bloqueia se não estiver aberto, finalizado, eliminado ou sem stock. Porém o select transaccional só lê `stockAtual`, `preco`, `tipo`, `nome`, `eventoId`, `limitePorUsuario`, `estado`, `isFinalizado` e `eliminado`; não lê nem valida `hashSorteio`, `seedSorteio` ou um registo `Sorteio` pendente. A actualização condicional de stock também não inclui qualquer condição de compromisso. Assim, a serialização de stock/idempotência não fecha o bypass criptográfico: uma venda pode ser criada para jogo aberto sem commit válido.

**Regras de desenho que ficam confirmadas antes da implementação:**

1. Separar explicitamente tipos com sorteio final commit/reveal (pelo menos rifa/tombola e Poio da Vaca, sujeito à confirmação de regras por tipo) de raspadinha e Euromilhões, que têm apuramentos próprios.
2. A criação dos tipos commit/reveal tem de produzir um jogo não vendável, snapshot canónico dos parâmetros, seed protegida por cifragem, hash público e registo de compromisso; só uma transição atómica posterior pode abrir vendas.
3. Todos os caminhos de criação, incluindo templates e cron, têm de invocar o mesmo serviço de preparação/abertura ou criar sempre em estado não vendável até esse serviço concluir.
4. A venda tem de verificar o compromisso dentro da mesma transacção que bloqueia/actualiza o stock, usando a linha do jogo bloqueada; a validação fora da transacção é insuficiente.
5. A edição tem de separar metadados não determinantes de parâmetros determinantes. Depois do compromisso, parâmetros do snapshot ficam imutáveis; alterações exigem cancelamento auditado antes de vendas ou um novo ciclo de compromisso, nunca mutação silenciosa.
6. A protecção da seed e a compatibilidade de reveal/verificação pública são pré-requisitos da implementação; não copiar a seed em texto para novos campos/logs.

**Limitação da revisão:** pesquisa estática e leitura de handlers; não foram executados testes, não foi alterado código, schema, configuração de produção ou dados. A cobertura de importações, operações administrativas adicionais e mutações indirectas através de serviços ainda deve ser completada antes do desenho final. RISK-DRAW-001 e RISK-DRAW-002 permanecem ABERTOS.


### Evidência complementar — consumidores, reveal e sorteios externos (04/12/2026)

Revisão dos consumidores de `Jogo.seedSorteio`, `Sorteio.seed`, do endpoint de verificação pública e dos fluxos externos.

**1. Consumidores e exposição da seed**

- `PATCH /api/sorteios` (commit) gera 64 bytes aleatórios, mas grava a seed em texto em `Jogo.seedSorteio` e em `Sorteio.seed`. O commit continua a ser posterior a participações pagas e exige pelo menos uma participação concluída. A `clientSeedCommit` é opcional.
- `POST /api/sorteios` (reveal) lê a seed em texto de `Jogo.seedSorteio`, compara-a com o registo pendente e, numa transacção, finaliza o jogo, muda a fase para `revelado`, grava resultado/vencedor e timestamp. O claim condicional do jogo e do sorteio impede duas revelações concorrentes; a seed é devolvida na resposta de sucesso depois da transacção.
- `GET /api/jogos/[id]/verificar-sorteio` é público. Selecciona `Sorteio.seed` na consulta, mas só inclui a seed no objecto `reveal` quando `fase === 'revelado'`. Não foi encontrado envio da seed pendente na resposta normal. A consulta continua a carregar o segredo desnecessariamente antes do reveal; deve passar a seleccionar apenas os campos públicos e carregar a seed separadamente apenas quando for revelada.
- `logSorteio` regista os primeiros 16 caracteres da seed em metadata de auditoria. Isto não equivale a revelar a seed completa, mas é uma exposição desnecessária de material secreto e deve ser removida; registar apenas hash/identificador de versão, nunca prefixo da seed.
- O commit grava `commitSalt` no audit log. O salt é parte da prova pública e não é a seed secreta; manter a distinção explícita.
- `GET /api/jogos` e `GET /api/jogos/[id]` não seleccionam explicitamente a seed para a resposta; a listagem usa o objecto completo do jogo, pelo que a revisão deve confirmar a serialização efectiva do Prisma e garantir por allowlist que `seedSorteio` nunca é exposta. A rota individual também constrói `publicJogo` a partir do objecto completo, sem remover explicitamente `seedSorteio`, `hashSorteio` ou `clientSeedCommit`. Este é um ponto concreto de exposição potencial: a resposta pode conter os campos escalares sensíveis do jogo, incluindo `seedSorteio`, antes do reveal. Exige teste HTTP de regressão e correcção por allowlist.

**2. Fluxo de resultados externos**

- `POST /api/sorteios/externo` cria um registo `Sorteio` com seed aleatória em texto, hash e resultado, e actualiza o jogo numa transacção de array. Não cifra a seed, não associa compromisso pré-venda nem regista payload bruto verificável da fonte externa. Depois, actualiza participações vencedoras fora dessa transacção, pelo que o estado do sorteio/jogo e os marcadores de vencedor podem divergir se uma actualização falhar.
- O handler procura jogos por `modoSorteio='externo'`, `detalhesSorteioExterno` e `sorteado=null`; não restringe a lista a `estado='fechado'` nem exige uma evidência verificável da fonte oficial. O resultado recebido é aceite do corpo do pedido. A rota necessita de um desenho de prova próprio para sorteios externos, com fonte, URL, timestamp, hash do payload bruto, validação do formato e corroboração independente quando aplicável.
- A geração de seed neste fluxo externo não deve ser confundida com um compromisso provably-fair pré-venda: o hash é calculado depois de os resultados externos serem fornecidos e não prova que o resultado não foi escolhido/adaptado pelo operador.

**3. Integridade e compatibilidade do modelo**

- `Sorteio` tem `@@unique([jogoId])`, pelo que o modelo actual só suporta um registo por jogo. A utilização de `findFirst` para pendentes e de histórico mais recente não cria capacidade real para ciclos de recompromisso; um desenho com cancelamento e novo compromisso exigirá decisão explícita sobre histórico e cardinalidade/migração.
- O reveal genérico não pode ser aplicado cegamente a Euromilhões e raspadinha: os handlers recusam estes tipos, que têm apuramentos próprios. O endpoint externo actual, contudo, escreve na mesma tabela `Sorteio`, pelo que os estados e a semântica de `fase` precisam de ser formalizados por modalidade.
- `dryRun` do reveal gera uma seed efémera e não persiste vencedores/finalização. O log auxiliar guarda um prefixo dessa seed; remover essa prática é parte da remediação de exposição.

**4. Estado e prioridade**

- RISK-DRAW-001 permanece CRÍTICO/ABERTO: abertura de vendas sem compromisso prévio e mutações não protegidas.
- RISK-DRAW-002 permanece ALTO/ABERTO: seeds persistidas em texto em ambos os fluxos genérico e externo; logs guardam prefixo de seed.
- RISK-DRAW-003 permanece ALTO/ABERTO: o endpoint externo aceita resultados fornecidos pelo operador sem prova persistida da origem/corroboração independente.
- Nova verificação prioritária: testar as respostas HTTP de `GET /api/jogos` e `GET /api/jogos/[id]` com um jogo comprometido mas ainda não revelado. A leitura actual de `GET /api/jogos/[id]` espalha o objecto Prisma completo e não remove explicitamente os campos de seed/commit; não declarar exposição explorável confirmada sem teste, mas tratar como potencial fuga de segredo até prova em contrário.

**Limitação:** revisão estática dos handlers e utilitários em `main`; não foram executados testes HTTP, não foi alterado código/schema/dados nem consultados segredos de ambiente. Os riscos mantêm-se abertos.


### Decisão de arquitectura preliminar — 04/12/2026 (sem implementação)

A revisão conjunta do schema Prisma e dos caminhos de criação/venda confirma que não é seguro corrigir o risco com uma alteração isolada ao handler de sorteio. Fica registado o seguinte desenho-alvo e os bloqueios que têm de ser resolvidos antes de alterar o schema ou o fluxo financeiro:

1. **Separar compromisso de resultado.** O modelo actual `Sorteio` exige `resultado String` e tem `@@unique([jogoId])`, apesar de ser criado antes do reveal com resultado vazio. Esta estrutura mistura compromisso e resultado e só permite um registo por jogo. A solução deve preservar um histórico append-only de ciclos/estados, sem sobrescrever compromissos cancelados ou anteriores. A opção preferencial a avaliar é um modelo próprio de compromisso (por exemplo, `SorteioCommitment`) relacionado com o jogo e com o eventual resultado; não fica aprovada uma alteração concreta de schema nesta fase.
2. **Vincular regras, não apenas seed.** O compromisso deve abranger um snapshot canónico e versionado dos parâmetros que determinam a elegibilidade e o resultado: tipo de jogo elegível, configuração normalizada, intervalo/stock relevante, regras de selecção, versão do algoritmo e identificador do jogo. A serialização tem de ser determinística, com ordem de chaves definida e testes de vectores conhecidos. Metadados meramente descritivos devem ficar fora do snapshot.
3. **Ciclo de vida fail-closed.** Um jogo elegível é criado em estado não vendável; o serviço central gera seed, cifra-a com chave externa à base de dados, cria o snapshot e o compromisso, persiste evidência e só então permite a abertura. Qualquer falha intermédia reverte a operação. O estado aberto sem compromisso válido deve ser impossível para jogos abrangidos.
4. **Venda como última barreira.** A transacção de `POST /api/participacoes` tem de validar o compromisso e a versão/snapshot do jogo no mesmo limite transaccional em que reserva stock e cria a participação. Não basta validar antes da transacção nem confiar apenas no estado HTTP do jogo.
5. **Cobertura de todos os produtores.** Criação manual, criação de recorrências, cron `PUT /api/jogos/recorrentes`, cópia de templates em `POST /api/eventos/process-recurring`, duplicação/importação e qualquer reabertura têm de invocar o mesmo serviço. A recorrência de eventos também precisa de idempotência e atomicidade entre criação do evento, jogos e avanço do template.
6. **Imutabilidade após compromisso.** `PUT /api/jogos/[id]` deve distinguir campos determinantes de metadados. Alterações determinantes após compromisso ou primeira venda são recusadas; qualquer cancelamento/recompromisso exige política explícita, razão auditada e novo registo sem apagar o anterior.
7. **Cifragem e gestão de chaves.** AES-256-GCM pode ser usado como primitiva de cifragem autenticada, mas a chave-mestra não pode residir na base de dados nem ser inventada no código. A implementação depende de um mecanismo externo de gestão/fornecimento de chave, versão de chave, rotação e procedimento de recuperação. Não migrar seeds existentes até existir configuração e plano de rollback comprováveis.
8. **Âmbito por modalidade.** O commit/reveal genérico aplica-se apenas aos jogos cujo apuramento é efectivamente feito por esse algoritmo (a confirmar formalmente para cada tipo). Raspadinha e Euromilhões permanecem fora deste fluxo genérico; exigem controlos próprios e provas adequadas à sua mecânica.
9. **Migração e legado.** Jogos já abertos, fechados, vendidos ou comprometidos não podem receber um compromisso retroactivo apresentado como pré-venda. A política deve classificá-los separadamente (legado, suspenso, cancelado ou não elegível), sem alterar participações ou dados financeiros históricos.

**Bloqueios de desenho ainda por fechar:** lista formal de tipos elegíveis; contrato e serialização do snapshot; semântica de cancelamento/recompromisso; cardinalidade e retenção histórica; fornecedor/contrato de gestão de chaves; migração de dados legados; compatibilidade dos endpoints de verificação pública; estratégia de lock/ordem de locks entre jogo, compromisso e venda; matriz de testes concorrentes e de falha.

**Decisão de segurança:** não iniciar alteração de schema nem de handlers financeiros até estes contratos estarem especificados e os testes de compatibilidade do modelo actual estarem identificados. Não executar migrações em Neon, não alterar dados históricos e não criar chaves de produção durante esta fase.

### Validação CI do inventário — commit `f74446ec8e1c4fc04967476de057b47c14176380`

- CI — Lint, Typecheck & Tests: run [47376179998](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47376179998) — SUCCESS.
- Migration & Seed Ledger Validation: run [47376179940](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47376179940) — SUCCESS.
- Security Audit: run [47376180005](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47376180005) — SUCCESS; o gate actual não prova ausência de findings HIGH, pelo que o artefacto continua a ser necessário para a avaliação de dependências.
- Audit Cycle 0: run [47376179964](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47376179964) — SUCCESS.
- Estes workflows validam o estado do repositório neste SHA, mas não resolvem RISK-DRAW-001/002 nem substituem testes de compromisso pré-venda, cifragem ou deployment.


### Inventário funcional por modalidade e decisão de âmbito — 04/12/2026

Revisão estática de `prisma/schema.prisma`, `src/app/api/sorteios/route.ts`, `src/app/api/jogos/route.ts`, `src/app/api/participacoes/route.ts` e dos produtores recorrentes. Este inventário é uma classificação técnica provisória, não uma aprovação regulamentar nem uma declaração de elegibilidade comercial.

| Tipo persistido | Mecânica observada | Âmbito do commit/reveal genérico | Observações / bloqueios |
|---|---|---|---|
| `poio_da_vaca` | O reveal calcula uma coordenada a partir de `normalizePoioConfig`, do hash final e de `hashToIndex`; procura a participação paga correspondente à coordenada. | **Candidato a elegível** | O snapshot tem de incluir letras, números por letra, dimensões efectivas e versão do algoritmo. A regra para coordenada sem participação correspondente tem de ficar definida antes de congelar o contrato. |
| `rifa` | O reveal selecciona pseudo-aleatoriamente uma participação paga com `hashToIndex`; o número é extraído dos dados dessa participação. | **Candidato a elegível** | O snapshot deve vincular regras de selecção e parâmetros do jogo; não basta vincular apenas o intervalo numérico, porque o vencedor é seleccionado entre participações pagas. |
| `tombola` | Enumeração legacy; a rota de reveal encaminha-a pelo mesmo ramo genérico de selecção de participação que a rifa. | **Compatibilidade legacy a avaliar** | Não assumir que é um tipo comercial distinto nem criar novos jogos deste tipo sem decisão de produto/migração. Preservar jogos existentes e provar comportamento com fixtures. |
| `raspadinha` | O prémio é apurado no momento da compra; a rota de sorteio final recusa explicitamente este tipo. | **Excluído do commit/reveal genérico** | Requer protocolo próprio de aleatoriedade, prova e não antecipação de resultado; os campos `seedRaspe` e `resultadoRaspe` são um fluxo separado. |
| `euromilhoes` | Utiliza grelhas, datas e resultado oficial externo; a rota genérica recusa este tipo. | **Excluído do commit/reveal genérico** | Requer fonte oficial verificável, payload bruto preservado, hash, timestamp e corroboração independente (RISK-DRAW-003). |

**Conclusão do âmbito:** o primeiro protocolo de compromisso pré-venda deve ser desenhado apenas para `poio_da_vaca` e `rifa`. `tombola` fica em modo de compatibilidade legado até ser tomada uma decisão explícita. Raspadinha e Euromilhões ficam fora do protocolo genérico. Esta classificação não deve ser codificada como enum/allowlist definitiva antes de validar todas as rotas, jobs, testes e dados históricos.

#### Evidência adicional do fluxo actual

- O handler `PATCH /api/sorteios` gera seed e compromisso apenas quando um operador solicita a acção `commit`. Antes de gravar, fecha o jogo e verifica que existe pelo menos uma participação paga e que não existem pagamentos pendentes. Logo, o compromisso é posterior à venda e não protege a fase de comercialização.
- O mesmo handler grava a seed em texto em `Jogo.seedSorteio` e `Sorteio.seed`; o hash é calculado com seed, salt, jogo, timestamp e client-seed opcional. O reveal usa `normalizePoioConfig` para Poio e selecciona uma participação paga para os restantes tipos não excluídos. Isto reforça a necessidade de snapshot e allowlist explícita por tipo.
- `POST /api/jogos` cria o jogo sem compromisso prévio; o modelo `Jogo.estado` tem default `aberto`. O fluxo de criação manual não separa criação não vendável, preparação criptográfica e publicação.
- `POST /api/jogos/recorrentes` cria um jogo aberto. O cron `PUT /api/jogos/recorrentes` cria cópias abertas e actualiza a próxima data em operações separadas, sem transacção conjunta nem chave idempotente visível no handler.
- `POST /api/eventos/process-recurring` cria o evento, copia os jogos do template em estado aberto e avança o template em operações separadas; não existe uma transacção única no trecho revisto. Reexecuções/concorrência podem deixar evento/jogos parcialmente criados ou avançar o template sem uma criação completa.
- `POST /api/euromilhoes/recorrentes` cria jogo Euromilhões e grelha aberta separadamente; o cron subsequente cria grelhas com verificação prévia `findFirst`, sem que a leitura e criação estejam protegidas por uma unicidade transaccional visível no código revisto.
- A API `POST /api/participacoes` exige `Idempotency-Key`, mas a leitura parcial da rota aqui analisada não prova que a validação de compromisso é efectuada no mesmo limite transaccional da reserva de stock e criação da participação. Esta condição permanece por inspeccionar integralmente antes de qualquer alteração; não declarar que o bloqueio de venda está corrigido.

#### Próximos contratos técnicos obrigatórios

1. Definir função pura `buildDrawSnapshotV1` com tipos explícitos por modalidade, normalização e serialização determinística; cobrir vectores conhecidos e alterações de qualquer campo determinante.
2. Definir a prova publicada como hash de um envelope versionado que inclua, no mínimo, identificador do jogo, tipo, snapshotHash, commitmentId, algoritmo/versão e timestamp de compromisso. A seed secreta não pode integrar a resposta pública antes do reveal.
3. Especificar o algoritmo de selecção de vencedor de Poio e Rifa, incluindo o caso sem participação na coordenada vencedora, limites, viés de módulo de `hashToIndex` e ordenação estável das participações elegíveis. Se necessário, substituir modulo simples por rejection sampling com vectors versionados.
4. Inspeccionar a transacção completa de `POST /api/participacoes`, incluindo reservas e confirmação de pagamentos, para definir a ordem de locks e evitar corrida entre compra, compromisso e fecho.
5. Definir unicidade idempotente para cada ocorrência recorrente (template + ocorrência/data), e criar evento, jogos e avanço do template na mesma transacção ou com padrão de outbox/recuperação equivalente.
6. Identificar todos os caminhos de criação fora das rotas HTTP (seeds, scripts, serviços internos, testes e jobs) e separar claramente dados de teste/legado de jogos vendáveis.

**Estado:** levantamento estático actualizado; nenhuma implementação de código/schema, migração ou alteração de dados foi feita. RISK-DRAW-001 e RISK-DRAW-002 continuam abertos. O âmbito por modalidade é provisório até à revisão integral dos consumidores e confirmação das regras de produto.


### Confirmação integral da barreira de venda — RISK-DRAW-001 — 04/12/2026

Foi agora inspeccionado o corpo completo de `POST /api/participacoes` (linhas 388–910 de `src/app/api/participacoes/route.ts` no estado revisto). A suspeita anterior fica confirmada como ausência de controlo, não apenas como falta de evidência:

- A rota lê o jogo antes da transacção e valida `estado === 'aberto'` (linhas 491–520).
- Dentro da transacção, adquire o lock operacional através de `tx.jogo.updateMany`, decrementa stock e actualiza totais (linhas 681–722).
- A releitura transaccional do jogo selecciona `stockAtual`, `preco`, `tipo`, `nome`, `eventoId`, `limitePorUsuario`, `estado`, `isFinalizado` e `eliminado`, mas não selecciona `hashSorteio`, `seedSorteio`, `clientSeedCommit` nem qualquer registo de compromisso.
- Não existe validação de compromisso antes do decremento de stock ou da criação das participações. A rota prossegue para `tx.participacao.create` e operações financeiras sem exigir compromisso pré-venda.

**Conclusão:** para `poio_da_vaca`, `rifa` e o caminho legacy `tombola`, a API de vendas aceita actualmente jogos abertos sem compromisso criptográfico. Isto confirma o núcleo de RISK-DRAW-001 como CRÍTICO e bloqueador de comercialização. A verificação deve ser feita dentro da mesma transacção e depois de adquirir o lock do jogo, antes de qualquer mutação de stock, participação, carteira ou ledger. A implementação deve usar o registo de compromisso e o snapshot versionado; não basta testar se `hashSorteio` é truthy.

**Nota de âmbito:** não aplicar esta condição aos tipos excluídos do protocolo genérico. Raspadinha e Euromilhões têm de continuar a usar os seus fluxos próprios, com validações específicas que também têm de ser auditadas separadamente.

**Estado da investigação:** confirmado por leitura integral do handler; sem execução de testes, sem alteração de código e sem migração. RISK-DRAW-001 mantém-se ABERTO até existir implementação, testes concorrentes e CI verde.


## DRAW-PROTOCOL-001 — Contrato técnico do compromisso em duas fases

- Data: 04/12/2026.
- Estado: DESENHO TÉCNICO EM DEFINIÇÃO; não implementado.
- Relação: RISK-DRAW-001, RISK-DRAW-002 e RISK-DRAW-003.
- Decisão de arquitectura: separar o compromisso pré-venda das regras e algoritmo, do compromisso no fecho sobre o universo efectivo de participações elegíveis. Um único hash publicado antes das vendas não pode comprometer uma lista de participantes que ainda não existe.

### Fase A — compromisso pré-venda (regras e aleatoriedade)

1. Só os tipos explicitamente suportados pelo protocolo genérico podem entrar neste fluxo inicial: `poio_da_vaca` e `rifa`. `tombola` permanece excluída até prova de compatibilidade do ramo legacy. `raspadinha` e `euromilhoes` mantêm protocolos próprios.
2. O jogo nasce em estado não vendável. O serviço central gera uma server seed criptograficamente aleatória, cifra-a com envelope encryption e uma chave gerida fora da base de dados, constrói o snapshot canónico de regras, calcula o commitment e persiste tudo atomicamente. Só após a persistência válida pode publicar o compromisso e permitir a abertura de vendas.
3. O commitment deve vincular, no mínimo: domínio e versão do protocolo, ID do jogo, tipo elegível, hash do snapshot canónico, algoritmo de selecção e versão, hash da server seed, salt e timestamp UTC em formato fixo. A serialização e separadores têm de ser inequívocos; não reutilizar concatenações ambíguas sem encoding/versionamento explícito.
4. Snapshot candidato `DrawRulesSnapshotV1`:
   - `protocol: "aldeias-draw"`, `protocolVersion: 1`;
   - `gameId`, `gameType`;
   - `selectionAlgorithm` e versão;
   - `participationPolicyVersion` (definição do que é elegível e como se resolve pagamento/reembolso/cancelamento);
   - para Poio: `letras` ordenadas e normalizadas, `numerosPorLetra`, dimensões efectivas e versão da normalização;
   - para Rifa: regras e limites que definem números seleccionáveis, quantidade por participação e versão do handler;
   - parâmetros adicionais apenas quando alterem o universo elegível ou o resultado.
5. O snapshot não deve incluir metadados mutáveis sem efeito no resultado (por exemplo, descrição ou imagem). Preço, stock, limite por utilizador, prémios e datas só entram se a análise de domínio provar que afectam a elegibilidade ou a função de selecção; qualquer campo determinante omitido é uma falha de integridade.
6. O compromisso inicial não fixa o número de participantes nem a lista de participações. Fixa antecipadamente a seed e as regras sob as quais a lista final será avaliada.

### Fase B — fecho e compromisso do universo elegível

1. O fecho tem de bloquear novas vendas e alterações de estado relevantes sob controlo transaccional/concorrente.
2. Construir um snapshot final ordenado e imutável das participações elegíveis, com os campos mínimos necessários à selecção e prova (IDs, tipo de entrada/elemento sorteável, dados normalizados relevantes, estado de pagamento e referência temporal definida pela política).
3. A ordenação deve ser total, determinística e independente da ordem devolvida pela base de dados (por exemplo, chave explícita estável com desempate por ID). Não usar ordem natural não especificada.
4. Calcular `eligibleSetHash` sobre serialização canónica versionada. Persistir snapshot ou artefacto verificável e hash na mesma transacção que fecha o jogo. O reveal deve consumir exactamente este snapshot; não voltar a consultar uma lista mutável e assumir que é equivalente.
5. A política de pagamentos tem de resolver explicitamente pagamentos tardios, pendentes, chargebacks, reembolsos, participações canceladas e vendas offline sincronizadas. A política deve definir um instante de corte e impedir que uma alteração posterior reescreva retroactivamente o universo.
6. O commitment de fecho deve vincular o commitment da Fase A, `eligibleSetHash`, contagem, versão da política e instante de fecho.

### Reveal e verificação independente

- O resultado é função determinística da server seed revelada, do commitment inicial, do hash do universo elegível e do algoritmo versionado.
- A verificação pública tem de reconstruir os dois snapshots, validar ambos os commitments, confirmar contagem/ordenação e reproduzir a selecção sem depender do estado actual mutável da aplicação.
- Poio: a coordenada seleccionada pode não ter participação correspondente. A regra tem de ser explícita e determinística; a opção segura inicial é resultado sem vencedor, sem novo sorteio ou tentativa discricionária.
- Rifa: seleccionar uma entrada elementar elegível, não apenas uma linha de participação quando uma participação puder representar vários números. A unidade de sorteio deve corresponder exactamente à unidade vendida.
- Não usar `hash mod N` como prova de selecção uniforme: `hashToIndex` actual usa resto de BigInt e introduz viés de módulo quando N não divide 2^256. O protocolo novo deve usar rejection sampling com contador/domain separation e testes de vectores conhecidos; o algoritmo actual deve ser identificado como legado e nunca reetiquetado como uniforme.
- Definir comportamento para conjunto elegível vazio: fecho sem sorteio/vencedor e procedimento de cancelamento/reembolso separado; nunca forçar um índice inválido nem regenerar seed.

### Imutabilidade, concorrência e histórico

- Depois da Fase A, alterações a campos do snapshot são recusadas. Metadados não determinantes podem continuar editáveis através de allowlist explícita.
- Cancelamento e recompromisso não podem sobrescrever a prova anterior. O schema actual `Sorteio @@unique([jogoId])` suporta apenas um registo por jogo; a implementação tem de decidir e testar um modelo append-only de ciclos/compromissos antes de introduzir recompromisso.
- Todos os produtores de jogos elegíveis (criação manual, recorrência, templates/eventos recorrentes, duplicação/importação e reabertura) têm de chamar o mesmo serviço. A venda tem de validar o compromisso pré-venda dentro da transacção, depois do lock do jogo e antes de qualquer mutação de stock, participação, carteira ou ledger.
- A criação de snapshot final, fecho, selecção e reveal têm de ser idempotentes e protegidos contra concorrência/replay.
- Jogos já existentes não podem receber compromisso retroactivo apresentado como pré-venda. Exigem classificação explícita como legado, sem venda nova ou protocolo alternativo claramente identificado.

### Achados técnicos adicionais confirmados no HEAD `ca2f7f4`

- `src/lib/lottery-utils.ts`: `hashToIndex` valida hash SHA-256 e max positivo, mas usa `BigInt(hash) % BigInt(max)`; portanto não implementa rejection sampling e não sustenta uma afirmação de uniformidade exacta.
- `src/lib/poio-utils.ts`: `normalizePoioConfig` deriva dimensões por omissão, mas aceita valores numéricos/configuração sem validação de limites, consistência entre `x`, `y`, `letras` e `numerosPorLetra`. O snapshot não pode ser congelado a partir desta função isoladamente até existir validação estrita e partilhada por criação, venda e reveal.
- `src/app/api/participacoes/_lib/rifa.ts`: uma participação representa um número individual em `prepareData`, mas o pedido pode conter vários números e o handler cria várias participações; o snapshot deve representar cada participação/entrada sorteável com identidade estável.
- `src/app/api/participacoes/_lib/poio.ts`: uma participação representa uma coordenada; a validação de coordenadas e a normalização de configuração são parte do contrato de elegibilidade.
- `prisma/schema.prisma`: `Jogo` mantém campos de configuração, dimensões, preço, stock, limites, estado e hashes de sorteio; `Participacao` guarda dados JSON serializados, estado de pagamento, datas e IDs; `Sorteio` tem relação única por jogo. Não existe ainda modelo persistente próprio para commitment pré-venda nem snapshot imutável do conjunto elegível.

### Pendências antes da implementação

1. Fechar a matriz de campos determinantes por modalidade e confirmar o impacto real de preço/stock/limite/prémios.
2. Definir política de pagamento e instante de corte com os fluxos Stripe, MB WAY, dinheiro, saldo, POS offline, reembolso e chargeback.
3. Definir schema append-only para compromisso inicial, compromisso de fecho, artefacto do conjunto elegível e eventos de cancelamento.
4. Especificar envelope encryption, KMS/secret externo, rotação e recuperação sem expor seed em logs/API.
5. Especificar rejection sampling, domain separation e vectores de teste independentes.
6. Auditar todos os produtores, mutadores e transições de estado antes de centralizar a abertura.
7. Só depois implementar em commits pequenos, com testes unitários, integração transaccional, concorrência, recorrência e verificação pública.

- Estado de implementação: nenhuma alteração de código, schema, migration, seed, dados ou deployment foi feita nesta etapa.
- Critério de passagem para implementação: nenhuma das sete pendências pode ficar implícita; decisões em aberto têm de ser resolvidas ou isoladas por uma política explícita fail-closed.


### Inventário de produtores, transições e mutadores — revisão 04/12/2026 (HEAD após DRAW-PROTOCOL-001)

#### Produtores de jogos em runtime

| Caminho | Comportamento observado | Classificação para o protocolo |
|---|---|---|
| `POST /api/jogos` | Cria o jogo directamente em `estado='aberto'`, com `dataAbertura`, configuração, stock e prémios; não cria commitment. | Produtor principal. Para Rifa/Poio terá de criar em estado não vendável e chamar serviço central antes da abertura. |
| `POST /api/jogos/recorrentes` | Cria jogo directamente aberto; tipo vem do body e não há validação de elegibilidade do protocolo nesta rota. | Produtor de risco. Validar tipo e delegar abertura central. Não permitir que um tipo não suportado entre no protocolo genérico. |
| `PUT /api/jogos/recorrentes` | Cron cria cópia aberta com configuração/stock do template e actualiza a próxima data em operações separadas. | Produtor de risco e problema de atomicidade/idempotência; cada ocorrência necessita compromisso próprio antes de vender. |
| `POST /api/eventos/process-recurring` | Cria evento activo, copia cada jogo do template em estado aberto e depois avança a recorrência; operações separadas. | Produtor de risco. Tem de validar modalidade e comprometer cada jogo elegível antes de abrir vendas; a ocorrência e cópias exigem desenho idempotente/transaccional. |
| `POST /api/euromilhoes/recorrentes` | Cria jogo Euromilhões aberto e cria uma grelha aberta separadamente. | Modalidade excluída do protocolo genérico; manter protocolo externo próprio e rever atomicidade jogo/grelha. |
| `GET/PUT /api/euromilhoes/recorrentes` (cron) | Cria novas grelhas para jogo Euromilhões existente; não cria novo jogo. | Não é produtor de jogo genérico; produtor de ciclos/grelhas do protocolo Euromilhões. |
| Seeds, fixtures e testes | Criam jogos directamente, por vezes abertos, para dados de demonstração/teste. | Excluir explicitamente do serviço runtime; garantir que nunca são usados como evidência de compromisso comercial. |

#### Mutadores e transições observados

1. `PUT /api/jogos/[id]` usa `updateJogoSchema = baseJogoSchema.partial().omit({ eventoId: true })`. O schema permite actualizar `tipo`, `configuracao`, `preco`, `stockInicial`, `limitePorUsuario`, `estado`, `modoSorteio`, prémios, dimensões e campos económicos. Não existe guard de compromisso/snapshot neste handler antes de persistir.
2. O mesmo handler só impede a transição para fechado quando já existem participações pagas, devolvendo erro 400. Portanto, o fecho administrativo normal não constitui actualmente o mecanismo de fecho de jogos com vendas; o protocolo de sorteio terá de definir e implementar um fecho próprio que bloqueie novas vendas e fixe o universo elegível sem exigir apagar participações pagas.
3. Para raspadinha, o PUT pode substituir explicitamente o pool ou regenerá-lo quando os prémios mudam. É comportamento específico desta modalidade e não deve ser confundido com mutação do snapshot genérico de Rifa/Poio.
4. `POST /api/participacoes` decrementa stock através de `updateMany` condicionado a jogo aberto, não finalizado, não eliminado e stock suficiente. A transacção ainda não verifica commitment pré-venda nem hash/versionamento do snapshot depois do lock e antes da mutação.
5. `cancelPaymentReservation` (Stripe/MB WAY) altera participações pendentes para falhadas, repõe stock/contadores, remove números vendidos, liberta números de grelhas Euromilhões e repõe resultados de pool de raspadinha. O futuro snapshot de fecho não pode simplesmente incluir todas as linhas: tem de aplicar a política de elegibilidade por estado de pagamento e tratar cancelamentos/reversões de forma consistente.
6. `aplicarSoftDelete('jogo')` fecha e marca eliminado via `updateMany`, sem verificar commitment, participações ou registar um ciclo formal de cancelamento. O protocolo deve impedir que soft-delete seja usado para apagar/contornar prova; a eliminação deve preservar evidência e seguir política explícita.
7. O commit/reveal actual em `PATCH /api/sorteios` fecha o jogo por claim condicional e exige pelo menos uma participação paga. Este fluxo não é equivalente ao futuro fecho de universo elegível: precisa de ser substituído/adaptado para produzir o snapshot final antes do reveal.
8. O handler de edição notifica administradores após alterações, mas notificação/audit log não substituem uma barreira de imutabilidade transaccional.

#### Campos candidatos a vínculo e decisões ainda não fechadas

- `tipo`, `configuracao`, `dimensoesCampo`: determinantes para Rifa/Poio e têm de ser normalizados/validados por uma única implementação partilhada.
- Rifa: `numeroInicial`/`numeroFinal` e regras que definem a unidade vendida. A validação de participação admite números entre 1 e 99, enquanto o schema de criação valida intervalo apenas quando os limites são números; confirmar alinhamento integral entre UI, schema, handler e reveal.
- Poio: `letras`, `numerosPorLetra`, `x`, `y`, dimensões e versão da normalização. A função actual de normalização aceita dimensões/configuração sem validação estrita.
- `stockInicial`: potencialmente determina o universo físico de números/quadrados e tem de ser comparado com a configuração específica. Não assumir que `stockAtual` deve entrar no commitment: é mutável por vendas/cancelamentos e pertence ao estado operacional.
- `preco` e `limitePorUsuario`: não alteram por si só o algoritmo de selecção, mas podem alterar o universo elegível e as condições de venda. A decisão deve ficar vinculada à política de participação e à auditoria da venda; avaliar se entram directamente no snapshot de regras.
- Prémios e campos económicos: avaliar caso a caso. Não os omitir se definirem o prémio prometido ou a elegibilidade; não incluir campos de previsão financeira sem relação com o resultado.
- `estado`, `dataAbertura`, `dataFecho`, `isFinalizado`, `eliminado`: transições de ciclo de vida; não são apenas configuração. Devem ser controladas por operações de domínio, com claims condicionais e eventos append-only.

#### Conclusão da ronda

- Inventariados os produtores runtime conhecidos e os mutadores mais relevantes encontrados por pesquisa no repositório.
- Confirmado que o bloqueio não é apenas a criação sem commitment: edição de configuração/estado, recorrências, soft-delete, reservas/cancelamentos e fecho actual também têm de integrar o desenho.
- O protocolo não pode ser implementado como uma função chamada apenas no `POST /api/jogos`. É necessária uma fronteira de domínio que controle criação, abertura, venda, cancelamento, fecho, snapshot e reveal.
- Estado: análise documental; nenhum código, schema, migration, dados financeiros ou deployment foi alterado nesta ronda.
- Riscos relacionados mantêm-se ABERTOS: RISK-DRAW-001, RISK-DRAW-002 e RISK-POS-OFFLINE-001; a política de elegibilidade também depende da resolução de RISK-FIN-IDEMP-001.


## DRAW-PRODUCERS-001 — Inventário de produtores e mutadores de jogos

- Data: 04/12/2026.
- Estado: PARCIALMENTE INVENTARIADO; não implementado.
- HEAD de referência desta inspecção: `3230912`.
- Âmbito: handlers de criação, recorrência e actualização inspeccionados directamente na branch `main`.

### Produtores identificados

| Caminho | Operação | Comportamento observado | Implicação |
|---|---|---|---|
| `POST /api/jogos` — `src/app/api/jogos/route.ts` | Criação manual | Usa `createJogoSchema`; o estado tem default `aberto`; cria o jogo dentro de transacção; para Euromilhões cria também uma grelha. | A criação de jogos elegíveis não passa por serviço de commitment. O estado aberto é permitido no input e não existe fase intermédia não vendável. |
| `POST /api/jogos/recorrentes` — `src/app/api/jogos/recorrentes/route.ts` | Criação de recorrência | Cria directamente `Jogo`, estado `aberto`, com configuração recorrente genérica e sem compromisso. | Caminho independente que terá de ser centralizado ou explicitamente excluído por tipo. |
| `PUT /api/jogos/recorrentes` — mesmo ficheiro | Execução de cron | Para cada template vencido, cria directamente um novo jogo aberto, copia configuração/preço/stock e depois actualiza a próxima data do template; as duas operações não estão na mesma transacção. | Risco de duplicação parcial/replay e criação vendável sem commitment. Exige idempotência e transacção/claim atómico. |
| `POST /api/eventos/process-recurring` — `src/app/api/eventos/process-recurring/route.ts` | Criação de evento recorrente e cópia dos jogos-template | Cria o evento e, em loop, cria cada jogo copiado com estado `aberto`; as operações observadas não estão agrupadas numa única transacção. | Pode deixar evento parcialmente criado ou subconjunto de jogos; todos os jogos copiados contornam o compromisso. |
| `POST /api/euromilhoes/recorrentes` — `src/app/api/euromilhoes/recorrentes/route.ts` | Criação de recorrência Euromilhões | Cria jogo tipo `euromilhoes`, estado aberto e grelha inicial aberta. | Modalidade excluída do protocolo genérico; precisa de protocolo externo próprio, sem ser encaminhada para DrawRulesSnapshotV1. |

### Mutador identificado

- `PUT /api/jogos/[id]` — `src/app/api/jogos/[id]/route.ts`.
- O handler valida o body com `updateJogoSchema`, definido como `baseJogoSchema.partial().omit({ eventoId: true })`.
- O schema permite alterações parciais a `tipo`, `configuracao`, `preco`, `stockInicial`, `limitePorUsuario`, `estado`, `modoSorteio` e outros campos do jogo. Não existe, no trecho inspeccionado, uma allowlist dependente de estado/commitment.
- A escrita é transaccional para actualizar o jogo e substituir prémios, mas a transacção não contém guard explícito de commitment nem comparação condicional de versão/estado.
- Consequência: mesmo que a criação futura passe a comprometer regras, este endpoint poderá invalidar o snapshot se não for alterado para bloquear campos determinantes após o compromisso. A separação entre metadados editáveis e regras congeladas é obrigatória.

### Validações de entrada observadas

- `baseJogoSchema` aceita os cinco tipos: `poio_da_vaca`, `rifa`, `tombola`, `raspadinha`, `euromilhoes`.
- `configuracao` é `z.record(z.string(), z.any())`; não existe schema estrito por modalidade nesta camada.
- `estado` aceita `aberto`, `fechado` e `suspenso`, com default `aberto`.
- A validação de Rifa/Tombola verifica intervalo numérico, stock e campos de data/hora/local, mas a validação de configuração Poio não é equivalente a um contrato estrito versionado.
- `updateJogoSchema` reutiliza o schema base parcial; não impede alteração de modalidade nem de configuração depois de haver participações ou compromisso.

### Separação obrigatória por modalidade

- Protocolo genérico candidato: `poio_da_vaca` e `rifa`, após validação estrita e confirmação de compatibilidade de todos os produtores.
- `tombola`: legacy; não incluir até a semântica de criação, venda e reveal ser demonstrada.
- `raspadinha`: excluída; resultado instantâneo exige integridade própria do pool/seed.
- `euromilhoes`: excluído; grelhas e resultado oficial externo exigem cadeia de evidência independente.

### Limites desta inspecção

- Este inventário cobre os cinco handlers acima e o schema de validação; não prova que sejam os únicos pontos de escrita de `Jogo` em todo o repositório.
- Não foram ainda auditados todos os scripts de importação, ferramentas administrativas, seeds, tarefas de manutenção, acções server-side, serviços internos nem chamadas directas a Prisma fora destes handlers.
- Não foram alterados handlers, schema Prisma, migrations, seeds, dados ou configurações de produção.
- Não foram executados testes nesta etapa; é uma inspecção estática dos conteúdos obtidos da branch `main`.

### Próximas verificações obrigatórias

1. Pesquisa global de todos os usos de `jogo.create/createMany/update/updateMany/upsert` e de SQL directo sobre a tabela `Jogo`.
2. Identificar todos os caminhos de activação, reabertura, suspensão, fecho, duplicação, importação e alteração de stock/configuração.
3. Inspeccionar a política de pagamento/cancelamento e sincronização offline para fixar o instante de corte da Fase B.
4. Definir idempotência e atomicidade dos crons de recorrência antes de os integrar no serviço central.
5. Só depois consolidar a matriz completa de produtores/mutadores e desenhar os guards transaccionais.

- RISK-DRAW-001 permanece ABERTO.
- RISK-DRAW-002 permanece ABERTO.
- DRAW-PROTOCOL-001 permanece em definição.


### Mutadores adicionais encontrados na pesquisa global

A pesquisa global encontrou caminhos adicionais fora dos handlers de criação inicialmente inspeccionados:

- `src/lib/stripe-reservations.ts`: ao expirar/cancelar reservas Stripe, altera participações pendentes para `falhou`, devolve stock ao jogo e decrementa agregados; para raspadinha, também altera o `pool` na configuração do jogo. Este fluxo é particularmente relevante para a Fase B: o universo elegível tem de distinguir reservas pendentes de vendas pagas e impedir que cancelamentos posteriores alterem o snapshot já fechado. A alteração do pool da raspadinha pertence ao protocolo próprio dessa modalidade.
- `src/lib/eliminacoes.ts`: soft-delete de jogo executa `updateMany` que marca `eliminado=true` e `estado='fechado'`. Tem de respeitar o ciclo de commitment e não pode apagar/invalidar silenciosamente a prova nem excluir participações após o fecho.
- `src/app/api/sorteios/route.ts`: o commit/reveal actual altera o jogo para fechado e grava seed/hash no mesmo registo; o commit actual continua a ocorrer após participações pagas e não é a Fase A pré-venda proposta. A rota também faz claim condicional no reveal. A futura migração deve evitar misturar os dois protocolos.
- `src/app/api/participacoes/route.ts`: venda adquire lock do jogo via `updateMany`, decrementa stock e pode fechar automaticamente o jogo quando o stock chega a zero. A validação do compromisso pré-venda tem de ocorrer dentro desta transacção, antes da primeira mutação de stock/totais, e a política de fecho automático tem de ser integrada com a Fase B sem corrida com vendas concorrentes.
- `src/lib/db-init.ts`: usa `jogo.upsert` para criar/actualizar fixtures de demonstração. Não é um produtor de jogos de negócio para produção, mas é uma escrita persistente que deve ser classificada como bootstrap/demo e impedida de alterar jogos reais ou compromissos existentes.
- Scripts de seed e testes de integração também criam jogos directamente; são fixtures de ambiente de teste/desenvolvimento e não devem ser obrigados a obter compromissos de produção, mas a separação de ambiente tem de ser comprovada.

### Pesquisa global — limitações e conclusão

- Pesquisa GitHub por `prisma.jogo.create`, `createMany`, `updateMany`, `upsert`, `tx.jogo.create` e usos relacionados identificou os caminhos acima, scripts de seed, testes e documentação histórica.
- A pesquisa indexada não é prova de ausência de outros usos: pode não encontrar aliases de Prisma, variáveis de transacção com nomes diferentes, SQL dinâmico ou abstrações internas. É necessária uma pesquisa completa no checkout e análise AST/grep antes de declarar o inventário fechado.
- O mapa actual já prova que a centralização não pode limitar-se a `POST /api/jogos`: há cron de recorrência, cópia de templates, mutação de configuração, venda, libertação de reservas, eliminação e sorteio/reveal a interagir com estado/stock/configuração.
- DRAW-PRODUCERS-001 mantém-se PARCIALMENTE INVENTARIADO até a pesquisa integral ser executada e revista.


## DRAW-PAYMENT-CUTOFF-001 — Estados de pagamento e corrida no fecho

- Data: 04/12/2026.
- Estado: LACUNA DE PROTOCOLO CONFIRMADA POR INSPECÇÃO ESTÁTICA.
- Relação: DRAW-PROTOCOL-001, DRAW-PRODUCERS-001, RISK-DRAW-001 e RISK-POS-OFFLINE-001.

### Estados e transições observados

- Os estados de participação incluem `pendente`, `processando`, `concluido`, `falhou` e `reembolsado`.
- A venda online cria participações `concluido` para dinheiro/saldo e `pendente` para MB WAY/Stripe.
- Stripe confirma participações pendentes em `src/app/api/stripe/webhook/route.ts`, actualiza ledger e totais na transacção. O caminho inspeccionado não adquire lock do jogo nem verifica estado/commitment do jogo antes de passar a participação para `concluido`.
- MB WAY confirma participações pendentes/processando em `src/app/api/mbway/webhook/route.ts`, cria ledger e actualiza totais. O caminho inspeccionado também não adquire lock do jogo nem verifica estado/commitment antes da confirmação.
- `src/lib/stripe-reservations.ts` cancela reservas expiradas/falhadas, altera estado para `falhou` e devolve stock na transacção.
- A rota de commit/reveal actual conta pagamentos pendentes/processando e recusa o commit se existirem. Contudo, a contagem isolada não constitui um protocolo de corte se os webhooks puderem confirmar em concorrência sem adquirir o mesmo lock.
- `src/app/api/participacoes/_lib/poio.ts` e a consulta de números ocupados consideram pendente/processando/concluído para evitar sobreposição; o reveal actual usa participações pagas/concluídas. A política nova tem de preservar a diferença entre reserva de disponibilidade e elegibilidade final.
- A política de Rifa/Poio não pode assumir que `createdAt` ou `dataPagamento` isoladamente resolve a elegibilidade: tem de definir evento de confirmação, referência de pagamento, estado final e tratamento de callbacks tardios.

### Corrida a resolver

Uma sequência concorrente possível no desenho actual é: o processo de fecho conta zero reservas pendentes; entretanto um webhook confirma uma reserva pendente; o fecho grava o snapshot elegível; a confirmação pode terminar depois do snapshot. Sem lock comum ou estado de corte condicional, o resultado pode divergir da lista que o reveal considera elegível.

### Contrato obrigatório para o corte

1. Introduzir uma transição de jogo para estado de fecho/snapshot que seja condicional e serializada na mesma linha/lock usado por criação de reservas e confirmação de pagamentos.
2. Todas as confirmações Stripe/MB WAY têm de participar no mesmo protocolo de lock/claim do jogo e verificar que o jogo ainda aceita confirmações para o ciclo actual.
3. Definir o destino de callbacks válidos recebidos depois do corte: não os converter silenciosamente em participações elegíveis; reconciliar como pagamento tardio com compensação/reembolso formal e auditável, sem apagar a reserva nem alterar o snapshot.
4. O fecho só pode finalizar quando não existirem reservas pendentes/processando, ou quando estas forem resolvidas por regra temporal formal e comprovável. A verificação e a mudança de estado têm de ser atómicas.
5. O snapshot final deve guardar a política/versionamento, a data/hora de corte UTC, IDs de participações e referências aos movimentos de pagamento/ledger usados para provar elegibilidade.
6. Reembolsos, chargebacks e correções posteriores não podem reescrever o snapshot histórico. Devem gerar eventos compensatórios auditáveis e uma política explícita sobre se afectam ou não o direito ao sorteio.
7. Testes de concorrência devem sincronizar webhook Stripe/MB WAY, cancelamento de reserva, venda POS/offline e fecho, cobrindo todas as ordens de interleaving relevantes.

### Estado da evidência

- Foram inspeccionados os caminhos de confirmação Stripe e MB WAY e a libertação de reservas Stripe.
- Não foi demonstrada uma barreira de concorrência partilhada entre estes webhooks e o fecho/commit.
- Não foi executado teste concorrente novo; esta é uma lacuna confirmada pela leitura dos handlers, não uma reprodução dinâmica.
- Nenhuma alteração de código, pagamento, ledger ou dado foi efectuada.
- RISK-DRAW-001 permanece ABERTO; DRAW-PAYMENT-CUTOFF-001 permanece por implementar e testar.


## DRAW-STATE-MACHINE-001 — Máquina de estados e transições observadas

- Data: 04/12/2026.
- Estado: MAPEAMENTO PARCIAL COM LACUNAS CONFIRMADAS.
- HEAD de referência: `bcfccae`.
- Não implementado; não constitui ainda uma especificação normativa.

### Estados observados — jogo

Há divergência entre camadas:
- `src/lib/validations.ts` aceita `aberto`, `fechado`, `suspenso`.
- `src/types/project.ts` declara `rascunho`, `aberto`, `pausado`, `fechado`, `finalizado`.
- O fluxo de venda exige `estado='aberto'`, `isFinalizado=false` e `eliminado=false).
- A rota de sorteio aceita `aberto` ou `fechado` no commit e grava `fechado`; o reveal grava `isFinalizado=true`.
- A venda pode fechar automaticamente o jogo quando o stock chega a zero.
- A eliminação lógica grava `eliminado=true` e `estado='fechado'`.
- Euromilhões tem ciclo próprio de grelhas: fechar grelhas preenchidas pode marcar `isFinalizado=true` quando não há grelhas abertas.
- O endpoint de actualização pode gravar estado e outros campos sem transição central ou guard de commitment.

Conclusão: não existe uma única máquina de estados normativa partilhada pelo schema de validação, tipos, API, jobs e modalidades. `suspenso`/ `pausado` são representações divergentes; `rascunho` e `finalizado` existem nos tipos mas não no enum do handler de criação.

### Estados observados — participação/pagamento

- Estados usados: `pendente`, `processando`, `concluido`, `falhou`, `reembolsado`.
- Stripe: cria reserva pendente; webhook confirma `pendente -> concluido); expirador/cancelador pode fazer `pendente -> falhou) e libertar stock.
- MB WAY: reserva/claim pode fazer `pendente -> processando`; webhook confirma `pendente|processando -> concluido); falhas podem fazer transições para `falhou`; existe caminho de reconciliação em que um webhook pode confirmar antes da resposta síncrona do pedido.
- Dinheiro/saldo: a venda pode concluir imediatamente no fluxo de participação.
- O tipo declara `reembolsado`, mas a pesquisa realizada não encontrou um fluxo geral e canónico de reembolso de participação que faça transição consistente, ledger compensatório e política de elegibilidade do sorteio.
- A eliminação física de participações está bloqueada na rota individual, que exige fluxo formal de cancelamento/reembolso; isto preserva histórico, mas não define por si só o direito ao sorteio após chargeback/reembolso.

### Matriz de transições relevante para o protocolo

| Evento | Transição observada | Efeito em stock/ledger | Implicação para o sorteio |
|---|---|---|---|
| Compra imediata (dinheiro/saldo) | inexistente -> concluído | reserva stock e movimento financeiro no fluxo da venda | Deve provar compromisso A válido antes de criar a participação |
| Reserva Stripe | inexistente -> pendente | stock reservado; receita só reconhecida no webhook | Pendente não é elegível, mas bloqueia o fecho enquanto não resolvida |
| Confirmação Stripe | pendente -> concluído | ledger e totais actualizados atomicamente com confirmação | Tem de sincronizar com corte do jogo |
| Expiração/cancelamento Stripe | pendente -> falhou | devolve stock e reduz agregados | Tem de ocorrer antes do snapshot ou ser registada como evento posterior |
| Reserva MB WAY | pendente -> processando | claim da participação e operação financeira | O estado processando bloqueia fecho, sujeito a timeout formal |
| Confirmação MB WAY | pendente/processando -> concluído | ledger e totais actualizados | Tem de sincronizar com corte do jogo |
| Falha MB WAY | pendente/processando -> falhou | pode libertar stock e actualizar transacção | Não elegível; transição concorrente com webhook precisa de CAS e prova |
| Reembolso/chargeback | sem fluxo canónico confirmado | não foi estabelecido um contrato uniforme de compensação | Política de elegibilidade e snapshot histórico por definir |
| Fecho por stock zero | aberto -> fechado | ocorre na transacção da venda | Não equivale ao fecho auditável do universo elegível |
| Fecho administrativo | aberto -> fechado | handler impede fechar se houver pagamentos concluídos (regra actual) | Regra não substitui fecho de duas fases e é incompatível com jogos com vendas pagas |
| Compromisso actual | aberto/fechado -> fechado | grava seed/hash no jogo e Sorteio | É pós-venda, não commitment pré-venda |
| Reveal actual | fechado -> finalizado via flag | grava resultado e vencedor | Não consome snapshot imutável do universo |
| Soft delete | qualquer estado -> fechado + eliminado | não remove histórico financeiro | Tem de ser bloqueado/encaminhado se houver commitment/snapshot |
| Euromilhões | grelha aberta -> preenchida -> sorteada; jogo finalizado quando não há grelhas abertas | fluxo próprio por grelha | Fora do protocolo genérico |

### Deficiências de testes de ciclo de vida

- `src/__tests__/integration/game-lifecycle.test.ts` contém muitos testes de domínio/modelo em memória. Os testes de stock e transições alteram variáveis locais e verificam condições simuladas; não exercitam a transacção Prisma real nem concorrência entre API/webhooks/fecho.
- Os cenários de fluxo completo constroem objectos em memória e alteram stock/estado directamente; não demonstram isolamento, locks, CAS, rollback nem consistência ledger.
- Existem testes unitários específicos para webhooks Stripe/MB WAY e libertação de reservas, mas não foi encontrada nesta pesquisa evidência de testes integrados que sincronizem esses webhooks com fecho/reveal do sorteio.
- A classificação de ficheiro como `integration` não garante que o teste use base de dados real; o conteúdo inspeccionado deve ser avaliado pelo que efectivamente executa.

### Requisitos para uma máquina normativa

1. Unificar estado persistido, validação Zod e tipos TS; eliminar a ambiguidade `suspenso`/ `pausado` e definir estados legados.
2. Separar `salesStatus` (rascunho/aberto/suspenso/fechado) de `drawPhase` (not_committed/committed/closing/snapshot_committed/revealed/cancelled), evitando sobrecarregar `estado` e `isFinalizado`.
3. Definir transições permitidas por modalidade, com precondições, actor autorizado, CAS/versão e evento de auditoria.
4. Definir o fecho por stock zero como fecho comercial, não como compromisso do universo; deve iniciar o fluxo de fecho de sorteio de forma explícita e idempotente.
5. Formalizar o ciclo de pagamentos, incluindo timeout, falha, callback tardio, reembolso, chargeback e reconciliação.
6. Bloquear alteração de campos determinantes e soft delete depois do commitment; cancelamento deve preservar prova append-only.
7. Construir testes PostgreSQL reais com transacções concorrentes, failpoints e verificação do ledger/snapshot após rollback e retry.
8. Separar e testar os ciclos próprios de raspadinha e Euromilhões.

### Pendências de investigação

- Inspeccionar a implementação integral dos webhooks e do serviço de cancelamento MB WAY, incluindo todas as transições e libertação de stock.
- Identificar fluxo externo de chargeback/reembolso Stripe e tratamento de reversões MB WAY; confirmar se existe handler noutra pasta/serviço.
- Enumerar todos os escritores da coluna `Jogo.estado`, `isFinalizado`, `eliminado` e dos campos de stock/configuração com pesquisa de repositório integral.
- Rever schema Prisma e migrations para confirmar tipos persistidos e índices/CAS disponíveis.
- Obter checkout/execução de testes reais para validar a matriz; pesquisa indexada GitHub não é prova de exaustividade.

- DRAW-STATE-MACHINE-001 permanece ABERTO.
- RISK-DRAW-001 permanece ABERTO.
- RISK-DRAW-002 permanece ABERTO.


### Investigação adicional — reembolsos, chargebacks e callbacks tardios

- `src/app/api/stripe/webhook/route.ts` trata explicitamente `checkout.session.expired`, `checkout.session.async_payment_failed`, `checkout.session.completed` e `checkout.session.async_payment_succeeded`. Na tabela de eventos inspeccionada não existem handlers para `charge.refunded`, `refund.created`, `charge.dispute.created` ou eventos equivalentes de disputa/reversão.
- `src/app/api/participacoes/[id]/route.ts` bloqueia a eliminação física da participação (HTTP 409) para preservar o histórico e indica que é necessário um fluxo formal de cancelamento/reembolso.
- O estado persistido `reembolsado` existe no enum Prisma e nos tipos TS, mas a pesquisa por transições executáveis encontrou apenas fixtures de seed e testes que confirmam que a rota de actualização não permite ao utilizador alterar directamente esse estado. Não foi identificado um fluxo canónico de reembolso da participação com movimento compensatório de ledger.
- `src/lib/mbway.ts` contém uma resposta de reembolso em modo sandbox; isso não demonstra uma integração de reembolso real nem uma transição de participação/ledger.
- O webhook MB WAY trata callbacks de falha/cancelamento e chama `cancelPaymentReservation`; o caminho de sucesso de participação confirma a participação e cria ledger. Estes caminhos carecem ainda da barreira de corte do jogo descrita acima.
- O fluxo de pagamento MB WAY inclui um claim `pendente -> processando` e reconciliação quando o webhook chega antes da resposta síncrona. A política do sorteio não pode confundir o estado processando da participação com o estado da transacção externa, nem permitir que um callback de falha tardio reverta uma participação/ledger já concluídos.

### Consequência para elegibilidade

Até existir fluxo de reembolso/chargeback:
- Não é possível afirmar que o estado `reembolsado` é operacionalmente suportado para participações de Rifa/Poio.
- Não é possível definir a elegibilidade pós-chargeback com base apenas no estado actual da participação.
- O snapshot final deve preservar o estado e evidência no instante de corte; qualquer reversão posterior deve ser um evento financeiro compensatório ligado à participação, sem apagar ou reescrever a prova original.
- A comercialização com pagamentos reais permanece bloqueada enquanto o tratamento de reversões não estiver implementado, testado e reconciliado.

### Qualidade da evidência de testes

Foi inspeccionado `src/__tests__/integration/real-db/participacao-prize-delivery-atomicity.test.ts`: o teste que tenta enviar `estadoPagamento: "reembolsado"` ao endpoint de actualização espera HTTP 400. Isto prova que a API genérica não permite essa alteração directa; não prova a existência de um fluxo de reembolso.


### Validação complementar — reservas Stripe/MB WAY e POS offline (04/12/2026)

- `src/lib/stripe-reservations.ts`: `cancelPaymentReservation` e `cancelStripeReservation` executam a libertação numa transacção Prisma. A função reclama apenas participações `pendente` / `processando` por actualização condicional, marca-as `falhou`, repõe `stockAtual`, decrementa contadores de jogo/evento, remove números vendidos e repõe números ocupados de grelhas Euromilhões e resultados consumidos do pool da raspadinha. As actualizações de contadores usam condições `gte` e a transacção falha se os totais não forem coerentes.
- O cancelamento é idempotente no sentido limitado de que, quando já não encontra reservas elegíveis, termina sem nova libertação. Não cria movimento financeiro compensatório nem trata um reembolso efectivo ao cliente; libertar uma reserva não equivale a devolver dinheiro.
- Stripe: o webhook processa `checkout.session.expired` e `checkout.session.async_payment_failed` através de `cancelStripeReservation`. Se a reserva já não estiver pendente/processando, o helper não altera a participação nem valida a existência e o montante do ledger de uma confirmação anterior. O evento pode, assim, terminar como processado sem uma reconciliação explícita do estado financeiro final. Isto é uma lacuna de observabilidade/reconciliação; não prova, por si só, que o saldo ou a participação sejam alterados incorrectamente.
- Stripe: o webhook inspeccionado continua sem ramos para `charge.refunded`, `refund.created` ou `charge.dispute.created`. Mantém-se a ausência de fluxo canónico de reembolso/chargeback e de movimento compensatório de ledger.
- MB WAY: o webhook valida HMAC sobre o corpo bruto, reclama cada evento com `WebhookEvent` e lease token de fencing, verifica montante contra a reserva interna, rejeita referências ambíguas e, na confirmação de participação, grava estado concluído, movimento `pagamento_jogo` e totais na mesma transacção. Replays de participação concluída só são aceites quando o ledger existe e o montante coincide ao cêntimo.
- MB WAY: callbacks de falha tardios para participações concluídas verificam igualmente a existência e o montante do movimento de ledger antes de serem ignorados. Se o ledger faltar ou divergir, o webhook falha fechado para reconciliação. O caminho de falha chama o serviço transaccional de libertação de reserva.
- Identidade de evento MB WAY: quando o payload não fornece `eventId`, a chave de deduplicação é derivada de `transactionId:status`. Esta alternativa agrupa callbacks com a mesma transacção e estado; não substitui uma identificação de evento estável fornecida pelo adquirente nem a idempotência financeira por referência própria.
- POS offline: `use-offline-sales.ts` restringe a fila a dinheiro, exige operador, jogo, quantidade, timestamp e chave idempotente válidos, guarda a venda antes de a confirmar localmente, usa Web Locks para sincronização entre separadores, mantém a mesma chave no retry e preserva entradas inválidas/corruptas para reconciliação manual. Resultados sem `success === true` permanecem na fila; a consolidação preserva entradas concorrentes e não reintroduz vendas já removidas por outra sessão.
- Limite de evidência: os testes de `mbway-webhook-reservation.test.ts` e da fila offline inspeccionados são testes unitários com mocks/ambiente de browser simulado. Não provam concorrência real em PostgreSQL, execução com o adquirente, persistência local em todos os browsers nem recuperação após perda/limpeza dos dados do dispositivo.

### Estado e acções

- Não foi identificada nesta revisão uma falha que justifique marcar como resolvido o risco de reembolso/chargeback; `RISK-PAY-001` e `RISK-PAY-002` continuam pendentes de validação sandbox.
- Permanecem por implementar/validar: reconciliação explícita de callbacks Stripe sem reserva elegível; integração real de reembolso/chargeback Stripe e MB WAY; movimentos compensatórios; política de recuperação da fila offline quando o armazenamento local é perdido; testes PostgreSQL concorrentes de sucesso/falha/cancelamento e corrida de callbacks.
- Nenhuma credencial, pagamento real, registo financeiro ou base de dados foi alterado nesta etapa.


### Correcção de âmbito da evidência — testes PostgreSQL 16 e associação MB WAY (04/12/2026)

- A nota anterior que descrevia os testes de MB WAY/POS como exclusivamente unitários era demasiado abrangente. Existem também testes PostgreSQL reais em `src/__tests__/integration/postgres/pos-characterization.test.ts`: vendas POS concorrentes, replay idempotente da venda, reserva MB WAY concorrente, callbacks MB WAY duplicados e callbacks concorrentes de carregamento sem duplicação do saldo.
- O workflow CI do commit `a00eaf7522ccf0557faac76cc9b5ecdcaf7fc2a6`, run `47395459732`, job `postgres-mfa` (`145259851314`), executou com sucesso o passo `Test POS financial characterization against PostgreSQL 16`. O mesmo job passou também os testes de fencing de webhooks, unicidade de referências MB WAY e atomicidade de carregamentos. Isto constitui evidência PostgreSQL para os cenários cobertos, não prova exaustiva de todos os estados/corridas dos fornecedores.
- A rota `POST /api/pagamentos/mbway` gera a referência interna e persiste-a em `Participacao.referenciaPagamento` (ou na intenção interna de carregamento) antes de chamar `initiatePayment`, enviando essa referência ao fornecedor. O webhook associa por campos dedicados (`referenciaPagamento` / `Transacao.referencia`), valida ambiguidades e não procura `transactionId` em JSON livre. A nota antiga em `TODO.md` sobre callback anterior à associação deve, portanto, ser tratada como histórica/desactualizada quanto à ordem de persistência implementada.
- Limite que permanece: não foi apresentada evidência contratual ou teste sandbox com o adquirente real que confirme que o fornecedor devolve sempre a referência enviada. Os testes PostgreSQL usam callbacks simulados com referências conhecidas; não substituem a validação ponta-a-ponta com o fornecedor.
- CI do commit `a00eaf7522ccf0557faac76cc9b5ecdcaf7fc2a6`: CI, Audit Cycle 0, Migration & Seed Ledger Validation e Security Audit terminaram todos com `success`. No CI, TypeScript, Vitest, build, Playwright, lint, PostgreSQL 16 e validação de migrations/seeds passaram. O sucesso do Security Audit corresponde aos gates configurados, não significa ausência de vulnerabilidades.
- Esta clarificação não altera o estado dos riscos de reembolso/chargeback, corte de pagamentos ou compromisso pré-venda de sorteios; permanecem ABERTOS.
