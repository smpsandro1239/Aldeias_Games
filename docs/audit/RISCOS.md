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


## AUDIT-MT-001 — Revisão estática do fluxo partilhado de participações

- Estado: parcial.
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

## AUDIT-MT-001 — Multi-tenant nos handlers partilhados

- Estado: RESOLVIDO.
- Data: 03/12/2026.
- Endpoints cobertos: `GET/PUT/DELETE /api/participacoes/[id]` e `POST /api/participacoes/verificar`.
- Correcção: validação de tenant com `aldeiaScopeDenied` e permissões tenant-aware, passando o `aldeiaId` validado a `requirePermission`/`requireAnyOfPermissions`.
- Evidência: 36/36 testes Playwright na matriz multi-tenant (9 cenários × 4 jogos).
- Commits: `6efedf3`, `1ccd45c`, `d5585ae`, `aa0c706`.
- Nota: durante a correcção confirmou-se que a resolução de `requirePermission`/`requireAnyOfPermissions` sem `aldeiaId` bloqueava operações legítimas. A resolução tenant-aware foi corrigida e os controlos positivos de acesso à própria aldeia passaram.

## RGPD-001 — Exposição cross-tenant de dados pessoais em participações

- Estado: RESOLVIDO no código e nos testes; deployment de produção por confirmar antes de qualquer utilização real.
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

## RISK-DEPS-001 — 4 ocorrências HIGH na árvore de dependências

- Estado: **DEFERIDO (pós-estabilização técnica)**; não significa remediação nem ausência de vulnerabilidades.
- Data da decisão: 03/12/2026.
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
- Tracker: issue [#41](https://github.com/smpsandro1239/Aldeias_Games/issues/41), mantida aberta como risco deferido para acompanhamento e remediação futura.

## CODE-QUALITY-001 — Uso de `any` explícito

- Estado: ABERTO, dívida técnica rastreada na issue #43; não foi corrigida em massa neste ciclo.
- Evidência: artefacto ESLint `eslint-report-47182420101` do run [47182420101](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/47182420101), com **666** mensagens cuja regra é `@typescript-eslint/no-explicit-any`.
- Acção: reduzir por módulos e prioridade, começando por autenticação/autorização, multi-tenant, dados financeiros e fronteiras de API.
- Critério: substituir por tipos explícitos, `unknown` com narrowing, schemas de validação ou tipos Prisma; não desactivar regras nem adicionar supressões genéricas.
