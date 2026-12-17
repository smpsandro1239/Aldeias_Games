#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 <database-url> <expected-positive-users> <seed-name>" >&2
  exit 2
fi

database_url="$1"
expected="$2"
seed_name="$3"

mismatch=$(psql "$database_url" -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT u.id, u."saldoCents", COALESCE(SUM(t."valorCents"), 0) AS ledger
FROM users u
LEFT JOIN transacoes t
  ON t."userId" = u.id AND t.tipo = 'saldo_inicial'
GROUP BY u.id, u."saldoCents"
HAVING u."saldoCents" <> COALESCE(SUM(t."valorCents"), 0)
ORDER BY u.id;
SQL
)

if [ -n "$mismatch" ]; then
  echo "$seed_name: ledger mismatch:"
  echo "$mismatch"
  exit 1
fi

positive_users=$(psql "$database_url" -At -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM users WHERE "saldoCents" > 0')
ledger_entries=$(psql "$database_url" -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM transacoes WHERE tipo = 'saldo_inicial'")

echo "$seed_name: users=$positive_users; ledger_entries=$ledger_entries; mismatch=0"
test "$positive_users" = "$expected"
test "$ledger_entries" = "$expected"
