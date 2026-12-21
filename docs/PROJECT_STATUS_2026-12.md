# Estado consolidado do projecto — Dezembro 2026

**Data de consolidação:** 21/12/2026  
**Branch:** `main`  
**SHA de referência funcional:** `5391d24a4b4b507d25f6664d92cf789f71235a6c`  
**Estado:** **PAUSA TÉCNICA DECLARADA — ciclo de fecho concluído**

## 1. Resumo executivo

O ciclo técnico de entrega e validação dos quatro jogos, Full Journey, F7 Patrocínios e dívidas explicitamente acompanhadas neste ciclo está concluído. Não há implementação técnica adicional autorizada nesta pausa.

Esta declaração é delimitada ao âmbito e aos marcos acima. **Não é uma certificação global de segurança, reconciliação financeira, conformidade jurídica/fiscal, prontidão operacional ou autorização para comercialização.** O backlog histórico de segurança, financeiro e operações em `TODO.md` continua a ser referência para trabalho futuro e não é apagado por este fecho.

## 2. Estado dos marcos

| Área | Estado | Evidência principal |
|---|---|---|
| Full Journey — fases 1–10 | **FECHADA** | PostgreSQL 16, 16/16 PASS no fecho consolidado; CI final funcional abaixo. |
| F7 — Patrocínios | **FECHADA** | Commit `ed851a7f71d9536cad266389485b84ca37ed9c11`; run `50672544178`, job `156359675741`; Blob real 7/7 PASS. |
| Issue #63 — provider Euromilhões | **FECHADA** | Provider injectable; run `50676034604`, job `156370701538`; teste de injecção/reset PASS. |
| Dívida #2 | **FECHADA** | Estado e evidência detalhados no histórico de `TODO.md`. |
| Dívida #3 — matcher Poio | **FECHADA** | SHA `5391d24a4b4b507d25f6664d92cf789f71235a6c`; run `50856611460`, job PostgreSQL `156967298600`; `poio-reveal-matching.test.ts` 11/11 PASS. |
| Dívida #4 — semântica temporal Rifa | **FECHADA by design** | A data/hora é o instante mínimo para reveal; fecho de vendas é administrativo. Ver `docs/RIFA_AUDIT.md`. |
| Dívida #5 — response-replay | **FECHADA** | Commit funcional `6d6a0dfd15b93af2a66a01b1d7fbb66e7c6d9519`; run `50815742716`; suite response-replay 4/4 PASS. |
| Dívidas #7 e #9 | **FECHADAS** | Evidência e commits registados no histórico de `TODO.md`. |
| PATCH logo-only F7 | **FECHADO** | Validado no ciclo F7; ver documentação F7 e histórico CI. |

### Validação do SHA funcional de referência

No SHA `5391d24a4b4b507d25f6664d92cf789f71235a6c`:

| Workflow | Run ID | Resultado |
|---|---:|---|
| CI — Lint, Typecheck & Tests | `50856611460` | SUCCESS |
| Audit — Cycle 0 | `50856611501` | SUCCESS |
| Migration & Seed Ledger | `50856611614` | SUCCESS |
| Security Audit | `50856611443` | SUCCESS |
| Refactor financeiro | `50856611521` | SKIPPED legítimo por filtro de paths |

Jobs principais: CI `156967297895`; PostgreSQL `postgres-mfa` `156967298600`; Audit Cycle 0 `156967220149`; Migration & Seeds `156967161131`; Security Audit `156967176289`.

Resultados reportados nos logs: Full Journey PostgreSQL 16/16 PASS; Poio matcher 11/11 PASS; Vitest CI 873 PASS / 4 SKIP; Playwright 317 PASS / 12 SKIP; Audit Cycle 0 Vitest 877 PASS / 0 SKIP e Playwright 317 PASS / 12 SKIP. Os SKIPs de suites gerais não devem ser confundidos com falhas.

Os três checks externos Vercel associados ao SHA apresentaram `build-rate-limit`. São falhas de quota/infraestrutura de deployment, não falhas dos workflows GitHub Actions acima. **Não se declara deployment Vercel concluído.**

## 3. Classificação formal das duas notas opcionais

### #5 — rollback por injecção de falha no estorno excepcional

**Classificação: ACCEPT — limitação de cobertura de teste, não bug demonstrado.**

O handler `src/app/api/participacoes/[id]/estorno-excepcional/route.ts` executa o claim condicional da participação, movimentos compensatórios, registo do estorno, transição, AuditLog e notificações no mesmo callback de `prisma.$transaction`. A documentação e o teste Full Journey identificam explicitamente esta garantia estrutural. Os testes de concorrência verificam serialização/ausência de duplicação, mas **não são apresentados como prova de injecção de falha intermédia**. Não foi demonstrada uma lacuna no uso da transacção; fica aceite a ausência desse teste específico. Reavaliar apenas se for prioritária uma prova de rollback por falha injectada, sem alterar produção por defeito.

### #6 — substituir o intercept fetch no teste Full Journey

**Classificação: DEFER — refactor opcional, risco desproporcional ao ganho imediato.**

A Fase 8 Euromilhões em `src/__tests__/integration/postgres/full-journey.test.ts` usa `vi.spyOn(globalThis, 'fetch')`, intercepta apenas o URL do fornecedor de resultados e delega os restantes pedidos para o fetch original. O spy é restaurado em `finally`. Desde a Issue #63 existe provider injectable em `src/lib/euromilhoes-api.ts`, pelo que a substituição é tecnicamente viável. O ganho é sobretudo isolamento/legibilidade do teste; o intercept actual é funcional e a F8 está fechada. Adiar a alteração evita mexer numa suite fechada sem benefício funcional demonstrado. Reavaliar apenas por decisão explícita.

## 4. Arquitectura e limites operacionais

- Aplicação multi-tenant com isolamento por aldeia.
- Prisma dual-schema: `prisma/schema.prisma` é a fonte SQLite; `scripts/gen-postgres-schema.js` deriva o schema PostgreSQL. `prisma/schema.postgres.prisma` é gerado e não deve ser commitado manualmente.
- Valores monetários persistidos em cêntimos inteiros (`Int`), sem regressar a `Float` para montantes.
- PostgreSQL 16 é o ambiente de validação de integração; SQLite é usado em testes/dev.
- Nenhuma acção desta consolidação escreve na Neon de produção.
- O projecto permanece pré-comercial. CI verde não equivale a aprovação legal/fiscal nem a readiness operacional.

## 5. Jogos e auditorias de referência

- Poio da Vaca: `docs/POIO_AUDIT.md` — inclui a resolução config-aware de `cfg.letras`, com tabelas customizadas e Unicode.
- Rifa: `docs/RIFA_AUDIT.md` — clarificação do contrato temporal, sem alteração de código.
- Auditoria transversal dos quatro jogos: `docs/AUDIT_GLOBAL_2026-12.md`.
- Jornada integral e histórico das fases: `docs/FULL_JOURNEY_TEST_2026-12.md`.
- F7, design, evidência Blob e deferrals legais: `docs/F7_SPONSORSHIP_DESIGN_2026-12.md`.

Consultar os relatórios para ressalvas, deferrals e provas detalhadas. Este dashboard não substitui nem reescreve essas auditorias.

## 6. Trabalho futuro — fora da pausa técnica

Trabalho a decidir e executar pelo utilizador, não iniciado automaticamente:

- Revisão jurídica/fiscal do modelo e categorias (incluindo ICSP, Banco de Portugal e IVA).
- Consent tracking e política de privacidade dos patrocinadores.
- Observabilidade, monitorização e prontidão operacional.
- Preparação comercial, apenas depois dos gates legais/fiscais e operacionais.
- Eventual limpeza da migration vazia `20261221121906`, se confirmada como segura e prioritária.

O backlog histórico em `TODO.md` mantém os restantes temas transversais como pendentes/deferidos. A pausa aqui declarada significa que não se inicia nenhum deles sem nova instrução.

## 7. Regra de retoma

**Não reabrir áreas fechadas nem iniciar #5, #6, observabilidade, alterações de schema, deploy ou trabalho de produção sem decisão explícita do utilizador.** Qualquer retoma deve começar por verificar o HEAD e o estado real dos workflows, e terminar com evidência por SHA, run, job e logs.
