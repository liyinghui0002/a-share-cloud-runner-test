#!/usr/bin/env bash
# public log_summary — summarize only counts and safe file names; never echo log content.
set -euo pipefail
REPO="${1:?repo_root}"
LOGS="$REPO/logs"
echo "log_summary=ok"
for f in "$LOGS"/*.log; do
  [ -e "$f" ] || continue
  echo "log_file=$(basename "$f") lines=$(wc -l < "$f")"
done
echo "receipt_count=$(find "$LOGS/receipts" -maxdepth 1 -type f -name '*.json' 2>/dev/null | wc -l)"
echo "completed_at=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
