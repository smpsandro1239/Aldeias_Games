# Inventário de worktrees e clones locais (2026-12-29)

## Worktree canónico
- Path: `C:\Users\smpsa\Aldeias_Games`
- HEAD: `ce32a77ef7bb2889632f4ee5067989b40445c214`
- Branch: `main` (sincronizado com `origin/main`)
- Status: clean (`git status --short` vazio)
- Tree: `8ecbe5451511b63490f0df85e6b2d44b9642efdd`
- Recomendação: **preservar** — é a cópia canónica.

## Worktree(s) registado(s)
| Path | Branch | HEAD | Status | Última atividade |
|---|---|---|---|---|
| `C:\Users\smpsa\Aldeias_Games` | `main` | `ce32a77e` | clean | 2026-12-29T17:47:15Z (commit `ce32a77e`) |
| `C:\Users\smpsa\.local\share\kilo\worktree-pool\aldeias-games-6d177c05583a\confused-ridge` | detached HEAD | `5ddacd3658dcc61b55d9d716d1302734b9ec6eb3` | clean | 2026-12-28T20:58:10Z (commit `5ddacd36`); ficheiros com mtime até 2026-12-29T01:31 |

### Detalhe do worktree `confused-ridge`
- Existe: **sim**.
- É worktree do projeto: **sim** — o ficheiro `.git` aponta para `C:/Users/smpsa/Aldeias_Games/.git/worktrees/confused-ridge`.
- Aponta para: detached HEAD `5ddacd3658dcc61b55d9d716d1302734b9ec6eb3` (`feat: adicionar alteração de palavra-passe no perfil`).
- Alterações locais: **nenhuma** (`git status --short` vazio; sem ficheiros ignored/untracked relevantes).
- Ficheiros de ambiente: apenas `.env.example`; **não** tem `.env` nem `.env.local`.
- Commits não integrados em `main`: `main..HEAD` tem **3 450 commits**; `main...HEAD` está divergente (`3471` commits exclusivos de `main`, `3450` exclusivos de `HEAD`, merge-base `877ee1d77ad043fd2c1d2ec92688adc1a6230121`). `5ddacd36` não é ancestral de `main`.
- Recomendação: **investigar** antes de qualquer remoção. O working tree está limpo e sem segredos locais, mas existem milhares de commits divergentes; confirmar se são histórico antigo pré-reescrita (ex.: filter-repo) ou trabalho único antes de apagar.

## Clone(s) local(is)
| Path | HEAD | Tree | Status | Recomendação |
|---|---|---|---|---|
| `C:\Users\smpsa\Aldeias_Games_new` | `26ea3f00c9121792d6cf71dd60246bef5e0ef60a` | `5779cf9be4bc39e4ba3bbfa42295d0086f2ad327` | clean; branch `main`; 8 commits atrás de `main` canónico; sem commits únicos; sem untracked não-ignored | **apagar (após confirmação)** — cópia antiga sem trabalho único; contém cópias ignoradas de `.env`, `.env.local` e `.vercel/` que devem ser eliminadas com segurança |

### Detalhe do clone `Aldeias_Games_new`
- Existe: **sim**.
- Branch: `main`; remoto `origin` = `https://github.com/smpsandro1239/Aldeias_Games.git`.
- HEAD `26ea3f00c9121792d6cf71dd60246bef5e0ef60a` (`fix: evita textconv nas verificações de segredos da Phase 3`, 2026-12-29T10:14:59Z).
- `HEAD` é ancestral de `main` canónico (`git merge-base --is-ancestor` = sim), mas está **8 commits atrás** do `HEAD` canónico `ce32a77e`; `origin/main` local do clone ainda aponta para `26ea3f00`.
- Tree `5779cf9be4bc39e4ba3bbfa42295d0086f2ad327` é diferente de `e8d9506d^{tree}` (`46231fbe4fde8af2fccd6fb71c0001d5797b7625`) e de `ce32a77e^{tree}` (`8ecbe5451511b63490f0df85e6b2d44b9642efdd`).
- Alterações locais: **nenhuma** (`git status --short` vazio; sem untracked não-ignored).
- Ficheiros por trackear/ignorados presentes: `.env` (2842 bytes), `.env.local` (1790 bytes) e diretório `.vercel/`; todos ignorados pelo `.gitignore` (`git check-ignore` confirma `.env` e `.env.local`; `git ls-files` confirma que não são tracked). `.env.example` está tracked. Nenhum valor/conteúdo foi lido.

## Worktree do OpenCode (kilo)
| Path | Estado | Recomendação |
|---|---|---|
| `C:\Users\smpsa\.local\share\kilo\worktree-pool\aldeias-games-6d177c05583a\confused-ridge` | Existe; worktree registado do projeto; detached HEAD `5ddacd36`; working tree clean; sem `.env`/`.env.local`; 3 450 commits divergentes de `main` | **investigar** antes de apagar |

Não existem outras entradas em `C:\Users\smpsa\.local\share\kilo\worktree-pool\` além de `aldeias-games-6d177c05583a\confused-ridge`.

## Outros diretórios candidatos
- `ls C:\Users\smpsa\ | grep -i aldeias` devolve apenas `Aldeias_Games` (canónico) e `Aldeias_Games_new` (clone).
- Não foram encontrados outros clones/diretórios candidatos em `C:\Users\smpsa\`.

## Recomendações
- `C:\Users\smpsa\Aldeias_Games`: **preservar** — worktree canónico, `main` sincronizado e clean.
- `confused-ridge` (worktree OpenCode/kilo): **investigar** — clean e sem segredos, mas detached HEAD com 3 450 commits não integrados; validar se é histórico antigo ou trabalho único antes de remover.
- `C:\Users\smpsa\Aldeias_Games_new`: **apagar (após autorização explícita)** — clone antigo, 8 commits atrás, sem alterações locais nem commits únicos; contém cópias ignoradas de `.env`, `.env.local` e `.vercel/` que exigem eliminação segura.

## Estado na auditoria inicial
Nenhum worktree ou clone foi apagado nesta tarefa (ver secção "Execução (2026-12-30)" — a limpeza foi executada nessa data).

## Execução (2026-12-30)

Execução autorizada da limpeza dos worktrees/clones candidatos.

### Verificação pré-apagar
- `confused-ridge`: `git status --short` vazio; sem `.env` nem `.env.local`; HEAD `5ddacd36`, commits não integrados (3 450 divergentes de `main`).
- `Aldeias_Games_new`: clean; sem commits únicos; ignorados `.env`, `.env.local` e `.vercel/`.

### Apagados
- Worktree `confused-ridge` (diretório `C:\Users\smpsa\.local\share\kilo\worktree-pool\aldeias-games-6d177c05583a\confused-ridge`).
- Clone `C:\Users\smpsa\Aldeias_Games_new`.

### Backup preservado
- `/c/Users/smpsa/backups/aldeias-games-new-backup-2026-12-29/` — contém `.env`, `.env.local` e `.vercel/` (backup do clone `Aldeias_Games_new`).
