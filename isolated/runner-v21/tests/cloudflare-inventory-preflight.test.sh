#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
SCRIPT="$ROOT/templates/cloudflare-readonly-inventory.sh"

set +e
env -i PATH="$PATH" bash "$SCRIPT" >"$TMP/no-token.log" 2>&1
no_token=$?
env -i PATH="$PATH" CF_API_TOKEN=placeholder bash "$SCRIPT" >"$TMP/no-account.log" 2>&1
no_account=$?
set -e

[ "$no_token" -eq 2 ] || { echo "expected missing-token exit 2, got $no_token"; exit 1; }
[ "$no_account" -eq 2 ] || { echo "expected missing-account exit 2, got $no_account"; exit 1; }
grep -q 'CREDENTIAL_STATUS=missing_token' "$TMP/no-token.log"
grep -q 'CREDENTIAL_STATUS=token_present_account_id_missing' "$TMP/no-account.log"
echo 'PASS: missing token/account produce non-zero status without network access'
