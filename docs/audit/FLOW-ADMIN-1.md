# FLOW-ADMIN-1 — Fluxo administrativo B1–B4

Estado: VALIDADO em 09/12/2026  
Commit de código validado: `03b32b09b87322ae85f134524b817e0de986a815`

## Objectivo

Documentar o percurso E2E administrativo da SPEC 1, desde autenticação MFA até à criação de evento/jogos e gestão de membros, incluindo a rejeição de uma associação duplicada.

## Fluxo e critérios

| ID | Operação | Resultado esperado | Evidência |
|---|---|---|---|
| B1.1 | Login administrativo com MFA obrigatório | MFA verificado | Playwright ✓ |
| B1.2 | Consultar dashboard da própria aldeia | HTTP 200 | Playwright ✓ |
| B2 | Criar evento na aldeia | HTTP 201 e evento persistido com aldeiaId correcto | Playwright ✓ |
| B3.1 | Criar Poio da Vaca | Jogo persistido, tipo correcto, evento/aldeia correctos e preço 200 cêntimos | Playwright ✓ |
| B3.2 | Criar Rifa | Jogo persistido, tipo correcto, evento/aldeia correctos e preço 200 cêntimos | Playwright ✓ |
| B3.3 | Criar Raspadinha | Jogo persistido, tipo correcto, evento/aldeia correctos e preço 200 cêntimos | Playwright ✓ |
| B3.4 | Criar Euromilhões | Jogo persistido, tipo correcto, evento/aldeia correctos e preço 200 cêntimos | Playwright ✓ |
| B4.1 | Adicionar membro existente à aldeia | HTTP 201 e papel MEMBRO persistido | Playwright ✓ |
| B4.2 | Repetir associação do mesmo membro | HTTP 409 | Playwright ✓ |

## Teardown

O hook de limpeza remove os dados da fixture pela cadeia de dependências e apenas para os IDs criados no cenário. A descoberta das FKs para User foi consolidada em [SPEC-1-TEARDOWN-DEPENDENCIES.md](SPEC-1-TEARDOWN-DEPENDENCIES.md).

Output observado no CI:

```text
[SPEC 1 teardown] logs_acesso=1; audit_logs=7; refresh_tokens=1; userIds=2
```

O hook terminou sem erro FK e o teste B4.2 foi assinalado como passed.

## Evidência CI

SHA de código: `03b32b09b87322ae85f134524b817e0de986a815`

- Playwright: 222 passed, 3 skipped, 0 failed.
- CI — Lint, Typecheck & Tests: SUCCESS (run 48299723158).
- Audit — Cycle 0 (Bun / SQLite): SUCCESS (run 48299724015).
- Migration & Seed Ledger Validation: SUCCESS (run 48299723196).
- Security Audit: SUCCESS (run 48299722841).

## Limites

- Os três testes skipped permanecem explicitamente skipped; não são contabilizados como PASS.
- Esta prova cobre o fluxo e fixtures executados no SHA indicado. Não substitui testes de provedores reais Stripe/MB WAY nem certifica conformidade legal ou prontidão comercial.
- Não houve alteração de regras de negócio, schema ou código de produção nesta correcção do teardown.


## Revalidação no SHA documental

SHA: `3e37726c02a391007e9dca86f276655a0d419b02`

- CI run [#48304193033](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304193033): SUCCESS.
- Playwright: 222 passed, 3 skipped, 0 failed.
- Teardown: `logs_acesso=1; audit_logs=7; refresh_tokens=1; userIds=2`.
- B4.2: passed — associação duplicada devolve HTTP 409.
- Audit Cycle 0 [#48304192882](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304192882): SUCCESS.
- Migration & Seed Ledger [#48304192918](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304192918): SUCCESS.
- Security Audit [#48304192983](https://github.com/smpsandro1239/Aldeias_Games/actions/runs/48304192983): SUCCESS.

**Estado formal: FECHADA em 09/12/2026.** Os três skipped mantêm-se fora da contagem PASS.
