# Incidente CI — Dependabot PRs contaminados (2026-12-29)

## Resumo
34 workflows com `on: push` (sem restrição de branch na maioria) + `contents: write` + `git commit`/`git push` dispararam durante `@dependabot recreate` de 3 PRs, executando scripts de migração monetária one-shot e não-idempotentes que corromperam código já migrado. Os workflows foram restringidos a `workflow_dispatch` e os 10 PRs Dependabot afetados foram fechados para recriação em CI seguro.

Não houve comprometimento externo, vazamento de dados nem merge de código contaminado.

## Timeline
- 17:30–17:35 UTC: `@dependabot recreate` comentado em 10 PRs
- 17:31 UTC: workflows `apply-*` dispararam nos PRs #45, #50 e #51
- 17:35 UTC: detetados commits `github-actions[bot]` fora do bump em #45, #50 e #51
- 17:40 UTC: investigação concluída (workflows legacy, scripts não-idempotentes, sem comprometimento externo)
- 17:46 UTC: correção do CI aplicada — commit `5906af6a6384057f048173dfd29ae697429e4de6`
- 17:46–17:47 UTC: 10 PRs Dependabot fechados com explicação (CI corrigido)

## Causa raiz
- 34 workflows em `.github/workflows/` com `on: push` + `paths` sem `branches` restriction (ou `contents: write` + `git commit`/`git push`), incluindo 22 `apply-*.yml`.
- `permissions: contents: write` e passos que executam scripts de migração e fazem `git commit` + `git push` automaticamente com `github-actions[bot]`.
- Scripts em `scripts/refactor-money/*` são one-shot e não-idempotentes (ex.: acrescentam `Cents` a campos já migrados e renomeiam `prisma.comissao` para `prisma.comissaoCents`, modelo inexistente).
- O `@dependabot recreate` fez force-push das branches recriadas sobre a nova `main` (`e8d9506d`); o diff do push incluiu alterações em `scripts/refactor-money/*` e `.github/RUN_*` vindas da `main`, fazendo os filtros `paths` dispararem em cascata (~22–25 workflows por PR).
- Os workflows não tinham trigger `pull_request`; o trigger era `push` sem restrição de branch, pelo que correram em branches Dependabot por erro de configuração, não por desenho.

## Impacto
- 3 PRs com corrupção grave e código que não compila:
  - `#45`: `valorPagoCentsCents` em `src/app/api/pagamentos/mbway/route.ts`
  - `#50`: 17 ficheiros financeiros/API com `prisma.comissaoCents`, `valorCentsPagoCents`, `data.precoCents`, etc.
  - `#51`: `valorCentsCents` em `src/app/api/cofre/levantamento/[id]/route.ts`
- 6 PRs com contaminação por commits `github-actions[bot]` (#44, #46, #48, #52, #65, #67), incluindo campos inexistentes em testes (#46, #67) e imports/restaurações fora do bump (#44, #52, #65); #48 incluía também a corrupção dos lotes 3/4 e residual.
- 1 PR limpo (#66, apenas bump `@radix-ui/react-scroll-area`).
- Nenhum comprometimento externo.
- Nenhum dado vazado.
- Nenhum merge foi efetuado.

## Correção
- 34 workflows alterados para `workflow_dispatch` only, com input `confirm` obrigatório e comentário de aviso no topo.
  - 22 workflows `apply-*.yml`
  - 7 workflows legacy `fix-*`/`patch-*`/`restore-*`
  - 5 workflows de automação com `contents: write` (`dependency-remediation`, `gen-migration`, `generate-baseline`, `refactor-money-executor`, `regen-lockfile`)
- `scripts/refactor-money/*` não foi alterado.
- 10 PRs Dependabot (#44, #45, #46, #48, #50, #51, #52, #65, #66, #67) fechados com comentário apontando para este incidente e para o commit da correção.
- Dependabot deverá recriar os PRs em CI seguro; os novos PRs serão verificados sem commits `github-actions[bot]`.

## Prevenção
- Todos os workflows com `contents: write` + `on: push` revistos.
- Nenhum workflow com `on: push` + `contents: write` permanece no repositório.
- Comentário de aviso adicionado ao topo de cada workflow `apply-*`/legacy.
- Documentação do incidente adicionada em `docs/audit/`.
- Fase 2 recomendada: arquivar `scripts/refactor-money/` e remover markers `.github/RUN_*` e workflows one-shot já concluídos.

## Ações tomadas
- [x] CI corrigido (`5906af6a6384057f048173dfd29ae697429e4de6`)
- [x] 10 PRs fechados
- [ ] Dependabot recreate (a aguardar)
- [ ] Verificar novos PRs limpos

## Referências
- Commit de correção do CI: `5906af6a6384057f048173dfd29ae697429e4de6`
- Commit pai (main antes da correção): `e8d9506d76be5f7ec49d7da36c760013dad178f5`
- Commits `github-actions[bot]` dos PRs re-triggered:
  - `#45`: `6efd7172e52c2aabb74a7743471a8c9e6347aca1`
  - `#50`: `e0632326d16ea2f7ee78bd97395bcdd2de9c812f`
  - `#51`: `f1d10efeaae4c4173c950f9d70fd29fb60c6d766`
- Workflows alterados: 34 (22 `apply-*.yml` + 12 outros com `contents: write`)
- Scripts envolvidos: `scripts/refactor-money/*`
