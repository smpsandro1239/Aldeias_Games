#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

log(){ printf '[backup] %s\n' "$*" >&2; }
fail(){ log "FAIL: $*"; exit 1; }
cleanup(){ [[ -n "${WORK_DIR:-}" && -d "$WORK_DIR" ]] && rm -rf "$WORK_DIR"; }
trap cleanup EXIT

required=(DATABASE_URL_UNPOOLED AGE_PUBLIC_KEY R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET HC_PING_URL GITHUB_RUN_ID)
for name in "${required[@]}"; do [[ -n "${!name:-}" ]] || fail "missing required environment variable: $name"; done
for bin in pg_dump psql age aws jq sha256sum node gzip stat cmp curl; do command -v "$bin" >/dev/null 2>&1 || fail "required executable missing: $bin"; done

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=auto AWS_EC2_METADATA_DISABLED=true
ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
awsr2(){ aws --endpoint-url "$ENDPOINT" --no-cli-pager "$@"; }

WORK_DIR="$(mktemp -d)"
DATE_UTC="$(date -u +%F)"
STAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
RUN_ID="$GITHUB_RUN_ID"
STAGING="backups/staging/$RUN_ID"
DAILY="backups/daily/$DATE_UTC"
DUMP="$WORK_DIR/database.dump"
FILES=()
TABLES=(participacoes transacoes audit_logs vencedores_sorteio EstornoExcepcional users aldeias jogos)
declare -A COUNTS=() EXPORT_COUNTS=() EXPORT_TIMES=()

log "Checking PostgreSQL connectivity and critical physical tables"
psql "$DATABASE_URL_UNPOOLED" -X -v ON_ERROR_STOP=1 -Atc 'SELECT 1' >/dev/null
for table in "${TABLES[@]}"; do
  exists="$(psql "$DATABASE_URL_UNPOOLED" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name = '$table'")"
  [[ "$exists" == "1" ]] || fail "critical physical table missing: $table"
done

# Deliberately approximate: captured immediately before pg_dump, not from its MVCC snapshot.
COUNTS_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
for table in "${TABLES[@]}"; do
  COUNTS["$table"]="$(psql "$DATABASE_URL_UNPOOLED" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM public.\"$table\"")"
done

log "Creating primary custom-format pg_dump"
pg_dump "$DATABASE_URL_UNPOOLED" --format=custom --no-owner --no-acl --file="$DUMP"
[[ -s "$DUMP" ]] || fail "pg_dump produced an empty file"
age -r "$AGE_PUBLIC_KEY" -o "$WORK_DIR/database.dump.age" "$DUMP"
rm -f "$DUMP"
FILES+=("database.dump.age")

log "Creating auxiliary CSV.gz exports"
for table in "${TABLES[@]}"; do
  safe="$table"
  csv="$WORK_DIR/$safe.csv"
  # Identifiers are a fixed allow-list; EstornoExcepcional is intentionally quoted.
  psql "$DATABASE_URL_UNPOOLED" -X -v ON_ERROR_STOP=1 -c "\\copy (SELECT * FROM public.\"$table\") TO '$csv' WITH (FORMAT csv, HEADER true)"
  gzip -n "$csv"
  age -r "$AGE_PUBLIC_KEY" -o "$WORK_DIR/$safe.csv.gz.age" "$csv.gz"
  rm -f "$csv.gz"
  EXPORT_COUNTS["$table"]="$(psql "$DATABASE_URL_UNPOOLED" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM public.\"$table\"")"
  EXPORT_TIMES["$table"]="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  FILES+=("$safe.csv.gz.age")
done

# SHA-256 is calculated over ciphertext, never over plaintext or provider ETags.
for file in "${FILES[@]}"; do
  (cd "$WORK_DIR" && sha256sum "$file" > "$file.sha256")
done
UPLOAD_FILES=()
for file in "${FILES[@]}"; do UPLOAD_FILES+=("$file" "$file.sha256"); done

files_json='[]'
for file in "${FILES[@]}"; do
  role=auxiliary
  [[ "$file" == database.dump.age ]] && role=primary
  size="$(stat -c '%s' "$WORK_DIR/$file")"
  hash="$(cut -d' ' -f1 "$WORK_DIR/$file.sha256")"
  files_json="$(jq -c --arg name "$file" --arg role "$role" --argjson size "$size" --arg sha "$hash" '. + [{name:$name,role:$role,size_bytes:$size,sha256:$sha}]' <<<"$files_json")"
done

counts_json='{}'
export_counts_json='{}'
export_times_json='{}'
for table in "${TABLES[@]}"; do
  counts_json="$(jq -c --arg t "$table" --argjson n "${COUNTS[$table]}" '. + {($t):$n}' <<<"$counts_json")"
  export_counts_json="$(jq -c --arg t "$table" --argjson n "${EXPORT_COUNTS[$table]}" '. + {($t):$n}' <<<"$export_counts_json")"
  export_times_json="$(jq -c --arg t "$table" --arg v "${EXPORT_TIMES[$table]}" '. + {($t):$v}' <<<"$export_times_json")"
done
manifest="$WORK_DIR/manifest.json"
jq -n --arg version "1.2" --arg date "$DATE_UTC" --arg run "$RUN_ID" --arg created "$STAMP" --arg countsAt "$COUNTS_AT" --argjson counts "$counts_json" --argjson exportCounts "$export_counts_json" --argjson exportTimes "$export_times_json" --argjson files "$files_json" '{
  manifest_version:$version,backup_date_utc:$date,github_run_id:$run,created_at:$created,
  dump_table_counts:$counts,dump_table_counts_approximate:true,dump_table_counts_pre_dump:true,
  dump_table_counts_captured_at:$countsAt,
  dump_table_counts_semantic:"approx_pre_dump_not_consistent_with_dump",
  export_table_counts:$exportCounts,export_table_counts_captured_at:$exportTimes,files:$files
}' > "$manifest"

log "Uploading staging objects"
for file in "${UPLOAD_FILES[@]}"; do awsr2 s3 cp "$WORK_DIR/$file" "s3://$R2_BUCKET/$STAGING/$file" --only-show-errors; done
# Verify every uploaded ciphertext by downloading and hashing the downloaded bytes.
VERIFY="$WORK_DIR/verify"; mkdir -p "$VERIFY"
for file in "${UPLOAD_FILES[@]}"; do
  awsr2 s3 cp "s3://$R2_BUCKET/$STAGING/$file" "$VERIFY/$file" --only-show-errors
  cmp -s "$WORK_DIR/$file" "$VERIFY/$file" || fail "staging byte verification failed: $file"
  if [[ "$file" == *.age ]]; then
    expected_sha="$(cut -d' ' -f1 "$WORK_DIR/$file.sha256")"
    downloaded_sha="$(sha256sum "$VERIFY/$file" | cut -d' ' -f1)"
    [[ "$downloaded_sha" == "$expected_sha" ]] || fail "staging SHA-256 mismatch: $file"
  fi
done
log "Staging verification PASS"

# Daily publication: objects first, manifest last as the logical commit marker.
for file in "${UPLOAD_FILES[@]}"; do awsr2 s3 cp "$WORK_DIR/$file" "s3://$R2_BUCKET/$DAILY/$file" --only-show-errors; done
for file in "${UPLOAD_FILES[@]}"; do
  awsr2 s3 cp "s3://$R2_BUCKET/$DAILY/$file" "$VERIFY/daily-$file" --only-show-errors
  cmp -s "$WORK_DIR/$file" "$VERIFY/daily-$file" || fail "daily byte verification failed: $file"
  if [[ "$file" == *.age ]]; then
    expected_sha="$(cut -d' ' -f1 "$WORK_DIR/$file.sha256")"
    downloaded_sha="$(sha256sum "$VERIFY/daily-$file" | cut -d' ' -f1)"
    [[ "$downloaded_sha" == "$expected_sha" ]] || fail "daily SHA-256 mismatch: $file"
  fi
done
awsr2 s3 cp "$manifest" "s3://$R2_BUCKET/$DAILY/manifest.json" --only-show-errors
awsr2 s3 cp "s3://$R2_BUCKET/$DAILY/manifest.json" "$VERIFY/manifest.json" --only-show-errors
cmp -s "$manifest" "$VERIFY/manifest.json" || fail "daily manifest verification failed"
jq -e '.manifest_version == "1.2" and (.files|length) > 0' "$VERIFY/manifest.json" >/dev/null || fail "daily manifest unreadable or invalid"
log "Daily backup verified and manifest committed"

# Prune only after today's verified manifest exists. Only date folders with a readable
# manifest count as valid backups. Keep the last valid backup as an additional hard guard.
LIST="$WORK_DIR/objects.txt"
awsr2 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix backups/daily/ --query 'Contents[].Key' --output text > "$LIST"
mapfile -t MANIFEST_KEYS < <(tr '\t' '\n' < "$LIST" | grep -E '^backups/daily/[0-9]{4}-[0-9]{2}-[0-9]{2}/manifest\.json$' | sort -u)
VALID_DATES=()
for key in "${MANIFEST_KEYS[@]}"; do
  date_part="$(cut -d/ -f3 <<<"$key")"
  if awsr2 s3 cp "s3://$R2_BUCKET/$key" "$WORK_DIR/check-$date_part.json" --only-show-errors >/dev/null 2>&1 &&
     jq -e '.manifest_version == "1.2" and (.files|length)>0' "$WORK_DIR/check-$date_part.json" >/dev/null 2>&1; then
    VALID_DATES+=("$date_part")
  fi
done
[[ "${#VALID_DATES[@]}" -gt 0 ]] || fail "no valid completed daily backup found; refusing prune"
[[ " ${VALID_DATES[*]} " == *" $DATE_UTC "* ]] || fail "today's verified backup is absent; refusing prune"
mapfile -t RETAINED < <(node --input-type=module -e 'import {computeGfsRetention} from "./scripts/backup/gfs-retention.mjs"; const dates=process.argv.slice(1,-1); console.log(computeGfsRetention(dates,process.argv.at(-1)).join("\n"))' "${VALID_DATES[@]}" "$DATE_UTC")
valid_json="$(printf '%s\n' "${VALID_DATES[@]}" | jq -Rsc 'split("\n")[:-1]')"
retained_json="$(printf '%s\n' "${RETAINED[@]}" | jq -Rsc 'split("\n")[:-1]')"
mapfile -t DELETE_DATES < <(node --input-type=module -e 'import {planGfsPrune} from "./scripts/backup/gfs-prune-plan.mjs"; console.log(planGfsPrune(JSON.parse(process.argv[1]),JSON.parse(process.argv[2]),{today:process.argv[3],todayBackupVerified:true}).join("\n"))' "$valid_json" "$retained_json" "$DATE_UTC")
for d in "${DELETE_DATES[@]}"; do
  [[ -z "$d" ]] && continue
  log "GFS prune: deleting expired completed backup date $d"
  while IFS= read -r key; do [[ -n "$key" ]] && awsr2 s3 rm "s3://$R2_BUCKET/$key" --only-show-errors; done < <(tr '\t' '\n' < "$LIST" | grep -E "^backups/daily/$d/")
done

# Staging is retained for audit/diagnostics; no prune is attempted on staging.
curl --fail --silent --show-error "$HC_PING_URL" >/dev/null
log "SUCCESS run=$RUN_ID date=$DATE_UTC"
