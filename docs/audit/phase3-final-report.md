# Phase 3 — relatório final da reescrita de histórico

**Data de execução:** 2026-12-29 (force-push registado às 2026-12-29T10:26:15Z)

## Identificadores

| Item | Valor |
|---|---|
| SHA pré-rewrite (`main`) | `21ea8a3c66fcce4a3db4a4f53bd2046c1332e7aa` |
| SHA pós-rewrite (`main`) | `26ea3f00c9121792d6cf71dd60246bef5e0ef60a` |
| Tree SHA (antes = depois) | `5779cf9be4bc39e4ba3bbfa42295d0086f2ad327` |
| Tag `v0.9.0-financial-ready` (reescrita) | `f9ee125869f3ffab4dae394515acdaa848ec898d` |

O tree SHA idêntico antes e depois prova que o conteúdo de todos os ficheiros em `main` ficou byte-for-byte igual; apenas os SHAs dos commits mudaram. Os 34 ficheiros sensíveis já não estavam no `HEAD`; foram removidos do histórico.

## Caminhos removidos (34/34)

A lista completa, com data e SHA do mirror, está em `docs/audit/filter-repo-paths.txt`.

## Verificações B3

| Verificação | Resultado |
|---|---|
| `git log --no-textconv --all --full-history -S <prefixo>` (branches + tags) | PASS — zero resultados |
| `git log --no-textconv --all --full-history -G <prefixo>` (branches + tags) | PASS — zero resultados |
| `git grep --no-textconv` em todos os commits alcançáveis | PASS — zero ocorrências |
| Tree antes vs depois | PASS — `5779cf9be4bc39e4ba3bbfa42295d0086f2ad327` |
| Ausência dos 34 caminhos em todo o histórico | PASS — 34/34 ausentes |

Verificações adicionais do script `scripts/phase3.sh`: `git fsck --full` sem erros; bundle criado e verificado (`101 refs`, `The bundle records a complete history.`); `git-filter-repo` reescreveu 3929 commits; prefixo de pesquisa omitido dos logs.

## RESSALVA RESIDUAL ACEITE — 2026-12-29

**Classificação:** ACCEPTED RISK.

O GitHub mantém o ref `refs/pull/68/head` a apontar para o commit antigo `31328af13cbfce65eb068fb36478afb33403c541` (PR #68 já merged). Num `git clone --mirror` novo, `git log --all -S <prefixo>` ainda encontra 3 commits através desse ref de PR; branches e tags estão limpos.

**Decisão (2026-12-29):** o risco é aceite e não será contactado o GitHub Support para purga do ref/cached views. O segredo antigo foi rotacionado e é inutilizável: TOTP substituído em BD local + Neon + aplicação, token revogado e password alterada. O valor antigo exposto não concede acesso.

## Backups e evidências

- Mirror: `/c/Users/smpsa/backups/Aldeias_Games_mirror_2026-12-29`
- Bundle: `/c/Users/smpsa/backups/Aldeias_Games_2026-12-29.bundle`
- Rewrite: `/c/Users/smpsa/backups/Aldeias_Games_rewrite_2026-12-29`
- Log de preparação/verificação: `/c/Users/smpsa/backups/phase3-20261229-101710.log`
- Log do force-push: `/c/Users/smpsa/backups/phase3-force-push-20261229.log`
- Clone de verificação pós-push: `/c/Users/smpsa/backups/verify-after-push`
- Tentativa anterior abortada (preservada): `/c/Users/smpsa/backups/phase3-aborted-run1/`

## Ações de segurança confirmadas pelo utilizador

- Token comprometido revogado.
- TOTP rotacionado.
- Password alterada.

(Nenhum valor sensível é reproduzido neste documento.)

## Dependabot

Os 10 PRs abertos do Dependabot (números 44, 45, 46, 48, 50, 51, 52, 65, 66, 67) referenciam commits antigos e ficaram desatualizados com a reescrita. Recomendação: fechar e deixar o Dependabot recriar, ou pedir `@dependabot recreate`.

## Conclusão

Phase 3 concluída em 2026-12-29 para o histórico reescrito de branches e tags: o segredo foi removido de todo o histórico e o conteúdo de `main` está preservado (tree SHA idêntico). A ressalva residual em `refs/pull/68/head` está documentada acima como ACCEPTED RISK (2026-12-29), com o segredo antigo rotacionado e inutilizável; não há purga pendente. Fase 1 documental fechada.
