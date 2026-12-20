#!/usr/bin/env bash
# task-type: repo_readonly_audit — read-only file listing/inspection inside the runner repo only.
# stdin: task JSON (params.subdir optional); arg1: repo_root
# MUST NOT: modify files, access anything outside repo root, read secret-like files.
set -euo pipefail
REPO="${1:?repo_root}"
SUBDIR="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("params",{}).get("subdir",""))')"
[ -n "$SUBDIR" ] || SUBDIR="."
# reject traversal outside repo
case "$SUBDIR" in
  ../*|.*/../*|/*) echo "denied: subdir must be relative and inside repo"; exit 1 ;;
esac
TARGET="$REPO/$SUBDIR"
[ -d "$TARGET" ] || { echo "no such dir: $SUBDIR"; exit 1; }
echo "audit of $SUBDIR (read-only, max 50 entries):"
git -C "$REPO" ls-files -- "$SUBDIR" | head -50 || true
echo "audit complete (read-only)"
