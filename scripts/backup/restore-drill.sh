#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

WORK_DIR=""
RESULT=FAIL
FAILED_STEP=initialization
REASON="restore drill did not complete"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
DURATION=0
DUMP_USED=""
MANIFEST_USED=""
DUMP_SHA=""
COUNTS_OK=false
FK_OK=false
REPORT="restore-drill-report.json"
cleanup(){ [[ -n "$WORK_DIR" && -d "$WORK_DIR" ]] && rm -rf "$WORK_DIR"; }
finish(){
  local finished elapsed
  finished="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  elapsed=$(( $(date -u +%s) - START_EPOCH ))
  jq -n --arg date "$(date -u +%F)" --arg run "${GITHUB_RUN_ID:-manual}" --arg result "$RESULT" \
    --arg step "$FAILED_STEP" --arg reason "$REASON" --arg dump "$DUMP_USED" --arg manifest "$MANIFEST_USED" \
    --arg sha "$DUMP_SHA" --arg started "$STARTED_AT" --arg finished "$finished" \
    --argjson duration "$elapsed" --argjson counts "$COUNTS_OK" --argjson fk "$FK_OK" \
    '{date_utc:$date,run_id:$run,result:$result,failed_step:$step,failure_reason:$reason,dump_used:$dump,manifest_used:$manifest,dump_sha256:$sha,restore_duration_seconds:$duration,table_counts_verified:$counts,referential_integrity_ok:$fk,started_at:$started,finished_at:$finished}' > "$REPORT"
  if [[ "$RESULT" == PASS ]]; then
    [[ -n "${HC_DRILL_PING_URL:-}" ]] && curl --fail --silent --show-error "$HC_DRILL_PING_URL" >/dev/null || true
  else
    [[ -n "${HC_DRILL_PING_URL:-}" ]] && curl --fail --silent --show-error "${HC_DRILL_PING_URL%/}/fail" >/dev/null || true
  fi
  cleanup
}
on_exit(){
  local status=$?
  if [[ $status -ne 0 && "$RESULT" != PASS ]]; then
    REASON="${REASON:-command failed with exit $status}"
    [[ "$FAILED_STEP" == initialization ]] && FAILED_STEP="command (exit $status)"
  fi
  finish
  exit "$status"
}
START_EPOCH="$(date -u +%s)"
trap on_exit EXIT

fail(){ FAILED_STEP="$1"; REASON="$2"; log "FAIL [$FAILED_STEP]: $REASON"; exit 1; }
log(){ printf '[restore-drill] %s\n' "$*" >&2; }

required=(R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET AGE_PRIVATE_KEY GITHUB_RUN_ID RESTORE_DATABASE_URL HC_DRILL_PING_URL)
for name in "${required[@]}"; do [[ -n "${!name:-}" ]] || fail preconditions "missing required environment variable: $name"; done
for bin in aws age pg_restore psql jq sha256sum curl; do command -v "$bin" >/dev/null 2>&1 || fail preconditions "required executable missing: $bin"; done
export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto AWS_EC2_METADATA_DISABLED=true
ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
awsr2(){ aws --endpoint-url "$ENDPOINT" --no-cli-pager "$@"; }
WORK_DIR="$(mktemp -d)"
KEY_FILE="$WORK_DIR/age-private-key"
chmod 700 "$WORK_DIR"
printf '%s\n' "$AGE_PRIVATE_KEY" > "$KEY_FILE"
chmod 600 "$KEY_FILE"
unset AGE_PRIVATE_KEY

FAILED_STEP=discover-backup
awsr2 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix backups/daily/ --query 'Contents[].Key' --output text > "$WORK_DIR/keys.txt"
mapfile -t MANIFESTS < <(tr '\t' '\n' < "$WORK_DIR/keys.txt" | grep -E '^backups/daily/[0-9]{4}-[0-9]{2}-[0-9]{2}/manifest\.json$' | sort -r)
[[ "${#MANIFESTS[@]}" -gt 0 ]] || fail discover-backup "no daily manifest found"
MANIFEST_KEY=""
for candidate in "${MANIFESTS[@]}"; do
  if awsr2 s3 cp "s3://$R2_BUCKET/$candidate" "$WORK_DIR/candidate.json" --only-show-errors >/dev/null 2>&1 &&
     jq -e '.manifest_version == "1.2"
       and (.files|type=="array")
       and any(.files[]; .name=="database.dump.age" and .role=="primary"
         and (.sha256|type=="string") and (.sha256|test("^[a-f0-9]{64}$"))
         and (.size_bytes|type=="number") and (.size_bytes>0))
       and (.dump_table_counts|type=="object")
       and (.dump_table_counts_approximate|type=="boolean")
       and (.dump_table_counts_pre_dump==true)
       and (.dump_table_counts_semantic=="approx_pre_dump_not_consistent_with_dump" or .dump_table_counts_approximate==false)
       and (.export_table_counts|type=="object")
       and (.export_table_counts_captured_at|type=="object")' "$WORK_DIR/candidate.json" >/dev/null 2>&1; then
    MANIFEST_KEY="$candidate"; cp "$WORK_DIR/candidate.json" "$WORK_DIR/manifest.json"; break
  fi
done
[[ -n "$MANIFEST_KEY" ]] || fail discover-backup "no readable v1.2 manifest found"
MANIFEST_USED="$MANIFEST_KEY"
DATE_DIR="${MANIFEST_KEY%/manifest.json}"

FAILED_STEP=precheck
mapfile -t ENCRYPTED_FILES < <(jq -r '.files[] | select(.name|endswith(".age")) | .name' "$WORK_DIR/manifest.json")
[[ "${#ENCRYPTED_FILES[@]}" -gt 0 ]] || fail precheck "manifest has no encrypted files"
for name in "${ENCRYPTED_FILES[@]}"; do
  expected="$(jq -r --arg n "$name" '.files[] | select(.name==$n) | .sha256' "$WORK_DIR/manifest.json")"
  [[ "$expected" =~ ^[a-f0-9]{64}$ ]] || fail precheck "manifest SHA-256 missing/invalid for $name"
  awsr2 s3 cp "s3://$R2_BUCKET/$DATE_DIR/$name" "$WORK_DIR/$name" --only-show-errors || fail precheck "missing backup object $name"
  expected_size="$(jq -r --arg n "$name" '.files[] | select(.name==$n) | .size_bytes' "$WORK_DIR/manifest.json")"
  actual_size="$(stat -c '%s' "$WORK_DIR/$name")"
  [[ "$actual_size" == "$expected_size" ]] || fail precheck "size mismatch for $name"
  actual="$(sha256sum "$WORK_DIR/$name" | cut -d' ' -f1)"
  [[ "$actual" == "$expected" ]] || fail precheck "SHA-256 mismatch for $name"
done
DUMP_USED="database.dump.age"
DUMP_SHA="$(jq -r '.files[] | select(.name=="database.dump.age") | .sha256' "$WORK_DIR/manifest.json")"
[[ -s "$WORK_DIR/database.dump.age" ]] || fail precheck "primary dump missing"

FAILED_STEP=decrypt
age -d -i "$KEY_FILE" -o "$WORK_DIR/database.dump" "$WORK_DIR/database.dump.age" || fail decrypt "age decryption failed"
rm -f "$KEY_FILE"
pg_restore --list "$WORK_DIR/database.dump" >/dev/null || fail decrypt "pg_restore cannot read decrypted dump"

FAILED_STEP=restore
pg_restore --exit-on-error --no-owner --no-privileges --clean --if-exists --dbname="$RESTORE_DATABASE_URL" "$WORK_DIR/database.dump" || fail restore "pg_restore failed against ephemeral PostgreSQL 16"

FAILED_STEP=validate-tables
TABLES=(participacoes transacoes audit_logs vencedores_sorteio EstornoExcepcional users aldeias jogos)
for table in "${TABLES[@]}"; do
  exists="$(psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name='$table'")"
  [[ "$exists" == 1 ]] || fail validate-tables "critical table missing after restore: $table"
  count="$(psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM public.\"$table\"")"
  jq -e --arg t "$table" '.dump_table_counts[$t] | type=="number" and .>=0' "$WORK_DIR/manifest.json" >/dev/null || fail validate-tables "manifest count missing/invalid for $table"
  expected="$(jq -r --arg t "$table" '.dump_table_counts[$t]' "$WORK_DIR/manifest.json")"
  approximate="$(jq -r '.dump_table_counts_approximate' "$WORK_DIR/manifest.json")"
  if [[ "$approximate" == false ]]; then
    [[ "$count" == "$expected" ]] || fail validate-tables "count mismatch for $table: expected $expected got $count"
  elif (( expected > 0 )); then
    (( count > 0 )) || fail validate-tables "expected non-empty table after approximate snapshot: $table"
  fi
done
COUNTS_OK=true

FAILED_STEP=referential-integrity
invalid="$(psql "$RESTORE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid JOIN pg_namespace n ON n.oid=r.relnamespace WHERE n.nspname='public' AND c.contype='f' AND NOT c.convalidated")"
[[ "$invalid" == 0 ]] || fail referential-integrity "unvalidated foreign-key constraints found: $invalid"
FK_OK=true
RESULT=PASS
FAILED_STEP=complete
REASON="restore drill passed on ephemeral PostgreSQL 16"
log "PASS: restored backup and validated all eight critical tables and foreign keys"
