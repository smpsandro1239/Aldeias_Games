#!/usr/bin/env bash
# Phase 3 — preparar backup e reescrita do histórico Git.
# IMPORTANTE: este script NÃO faz push nem force-push. Termina após B3.
set -euo pipefail

REPO_URL="https://github.com/smpsandro1239/Aldeias_Games.git"
BACKUP_DIR="/c/Users/smpsa/backups"
MIRROR="${BACKUP_DIR}/Aldeias_Games_mirror_2026-12-29"
BUNDLE="${BACKUP_DIR}/Aldeias_Games_2026-12-29.bundle"
REWRITE="${BACKUP_DIR}/Aldeias_Games_rewrite_2026-12-29"
LOG="${BACKUP_DIR}/phase3-$(date +%Y%m%d-%H%M%S).log"
EXPECTED_HEAD="ece41bc4f167d827e2e08fe4e4009ddd8902bc19"
SECRET_PREFIX="${PHASE3_SECRET_PREFIX:-$(printf 'YBTEX%s' 'WKH')}"

PATHS=(
  "superadmin-flow.js"
  "totp-adminB.js"
  "totp.js"
  "totp2.js"
  "totp3.js"
  "totp4.js"
  "totp5.js"
  "totp6.js"
  "totp.mjs"
  "gen-totp-otplib.js"
  "gen-totp.js"
  "calc_totp_adminA.js"
  "gen_totp_adminA.js"
  "totp_adminA_code.txt"
  "qa-secret.js"
  "run_ag_qa_029.js"
  "inspect_membros.js"
  "inspect_membros2.js"
  "inspect_membros3.js"
  "inspect_membros4.js"
  "qa-check-users.js"
  "reset-role.js"
  "clarify.js"
  "clarify2.js"
  "create-game-b.js"
  "create-game-payload.js"
  "create-game-superadmin.js"
  "dump-members.js"
  "dump-tfa.js"
  "exec-block31.js"
  "get-adminB.js"
  "qa-block3-info.js"
  "qa-block3-info2.js"
  "qa-dump.js"
)

die() {
  echo "ERRO: $*" >&2
  exit 1
}

command -v git >/dev/null 2>&1 || die "git não encontrado."
command -v tee >/dev/null 2>&1 || die "tee não encontrado."
command -v cygpath >/dev/null 2>&1 || die "cygpath não encontrado; executar em Git Bash."
[[ "${#PATHS[@]}" -eq 34 ]] || die "A lista de caminhos não contém exactamente 34 entradas."
[[ -n "$SECRET_PREFIX" ]] || die "Prefixo de pesquisa vazio."

mkdir -p "$BACKUP_DIR"
exec > >(tee -a "$LOG") 2>&1

echo "Log: $LOG"
echo "=== Phase 3 — preparação sem push ==="
echo "Lista de caminhos: ${#PATHS[@]}"
echo "HEAD esperado (referência inicial): $EXPECTED_HEAD"

# Não apagar automaticamente backups/cópias existentes: evita destruir
# uma recuperação anterior. Se existirem, o utilizador deve inspeccioná-los.
[[ ! -e "$MIRROR" ]] || die "O destino do mirror já existe: $MIRROR. Não será apagado."
[[ ! -e "$BUNDLE" ]] || die "O bundle já existe: $BUNDLE. Não será substituído."
[[ ! -e "$REWRITE" ]] || die "A cópia rewrite já existe: $REWRITE. Não será apagada."

echo "=== [1/6] Backup mirror ==="
REMOTE_HEAD="$(git ls-remote "$REPO_URL" refs/heads/main | awk 'NR==1 {print $1}')"
[[ "$REMOTE_HEAD" =~ ^[0-9a-f]{40}$ ]] || die "Não foi possível determinar o SHA remoto de main."
echo "SHA remoto de main: $REMOTE_HEAD"
if [[ "$REMOTE_HEAD" != "$EXPECTED_HEAD" ]]; then
  echo "AVISO: main avançou desde o SHA de referência. Será usado o SHA remoto actual."
fi

git clone --mirror "$REPO_URL" "$MIRROR"
cd "$MIRROR"

MIRROR_HEAD="$(git rev-parse refs/heads/main)"
[[ "$MIRROR_HEAD" == "$REMOTE_HEAD" ]] || die "O mirror não corresponde ao SHA remoto observado ($REMOTE_HEAD): $MIRROR_HEAD"
TREE_BEFORE="$(git rev-parse 'refs/heads/main^{tree}')"
echo "Mirror main: $MIRROR_HEAD"
echo "Tree antes: $TREE_BEFORE"

echo "--- git fsck --full ---"
git fsck --full

echo "--- Criar e verificar bundle ---"
git bundle create "$BUNDLE" --all
git bundle verify "$BUNDLE"

echo "--- Confirmar os 34 caminhos no histórico do mirror ---"
for path in "${PATHS[@]}"; do
  history="$(git log --all --full-history --oneline -- "$path")"
  if [[ -z "$history" ]]; then
    die "O caminho não foi encontrado no histórico do mirror: $path"
  fi
  printf 'HISTÓRICO OK: %s (%s commits encontrados)\n' "$path" "$(printf '%s\n' "$history" | wc -l | tr -d ' ')"
done

echo "=== [2/6] Criar cópia descartável ==="
git clone --mirror "$MIRROR" "$REWRITE"
cd "$REWRITE"

FILTER_REPO_CMD="$(command -v git-filter-repo || true)"
[[ -n "$FILTER_REPO_CMD" ]] || die "git-filter-repo não está no PATH. Instala-o e volta a executar."
FILTER_REPO_BIN="$(cygpath -aw "$FILTER_REPO_CMD")"
[[ -f "$FILTER_REPO_CMD" ]] || die "Executável git-filter-repo não encontrado: $FILTER_REPO_CMD"
echo "git-filter-repo: $FILTER_REPO_BIN"

PATHS_FILE="${BACKUP_DIR}/phase3-paths-$$.txt"
trap 'rm -f "$PATHS_FILE"' EXIT
printf '%s\n' "${PATHS[@]}" > "$PATHS_FILE"

echo "=== [3/6] Reescrever histórico na cópia descartável ==="
"$FILTER_REPO_BIN" --force --invert-paths --paths-from-file "$(cygpath -aw "$PATHS_FILE")"

# git-filter-repo remove os remotes deliberadamente. Repor origin, sem fetch/push.
git remote remove origin 2>/dev/null || true
git remote add origin "$REPO_URL"
echo "Remote origin reposto: $(git remote get-url origin)"

echo "=== [4/6] Verificações de segredos ==="
echo "Prefixo de pesquisa configurado (valor omitido do log por segurança)."

if ! secret_hits="$(git log --all --full-history --oneline -S"$SECRET_PREFIX" 2>&1)"; then
  echo "$secret_hits"
  die "A pesquisa Git -S falhou."
fi
[[ -z "$secret_hits" ]] || { echo "$secret_hits"; die "A pesquisa Git -S encontrou ocorrências do prefixo."; }
echo "PASS: git log -S sem resultados."

if ! regex_hits="$(git log --all --full-history --oneline -G"$SECRET_PREFIX" 2>&1)"; then
  echo "$regex_hits"
  die "A pesquisa Git -G falhou."
fi
[[ -z "$regex_hits" ]] || { echo "$regex_hits"; die "A pesquisa Git -G encontrou ocorrências do prefixo."; }
echo "PASS: git log -G sem resultados."

echo "--- Pesquisa em cada commit alcançável (git grep) ---"
while IFS= read -r commit; do
  if grep_hits="$(git grep -n -l "$SECRET_PREFIX" "$commit" -- . 2>/dev/null)"; then
    echo "$grep_hits"
    die "git grep encontrou o prefixo no commit $commit."
  else
    grep_status=$?
    [[ "$grep_status" -eq 1 ]] || die "git grep falhou com código $grep_status no commit $commit."
  fi
done < <(git rev-list --all)
echo "PASS: git grep sem ocorrências em todos os commits alcançáveis."

echo "=== [5/6] Verificações de integridade da árvore ==="
TREE_AFTER="$(git rev-parse 'refs/heads/main^{tree}')"
echo "Tree antes:  $TREE_BEFORE"
echo "Tree depois: $TREE_AFTER"
[[ "$TREE_AFTER" == "$TREE_BEFORE" ]] || die "A árvore de main mudou após a reescrita. NÃO publicar."

echo "--- Confirmar ausência dos 34 caminhos em todo o histórico ---"
for path in "${PATHS[@]}"; do
  remaining="$(git log --all --full-history --format='%H' -- "$path")"
  if [[ -n "$remaining" ]]; then
    echo "$remaining"
    die "O caminho continua presente no histórico: $path"
  fi
  echo "PASS: $path"
done

echo "=== [6/6] Paragem obrigatória — revisão humana ==="
echo "RESULTADO: verificações concluídas na cópia descartável."
echo "Mirror: $MIRROR"
echo "Bundle: $BUNDLE"
echo "Rewrite: $REWRITE"
echo "SHA main original: $MIRROR_HEAD"
echo "Tree original: $TREE_BEFORE"
echo "Tree reescrita: $TREE_AFTER"
echo "Caminhos removidos: 34/34"
echo "Não foi executado qualquer push ou force-push."
echo "PARAR AQUI. Rever o log e os resultados antes de autorizar qualquer publicação."
