#!/usr/bin/env bash
# task-type: log_summary — read-only summary of existing runner logs.
# stdin: task JSON; arg1: repo_root
set -euo pipefail
REPO="${1:?repo_root}"
LOGS="$REPO/logs"
echo "log inventory:"
for f in "$LOGS"/*.log; do
  [ -e "$f" ] || continue
  echo "  $(basename "$f"): $(wc -l < "$f") lines, last=$(tail -1 "$f" | cut -c1-80)"
done
echo "receipt count: $(ls "$LOGS/receipts" 2>/dev/null | wc -l)"
echo "summary complete (read-only)"
