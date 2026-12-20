#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
TMP="$(mktemp -d)"
FIRST_PID=""
cleanup() {
  if [[ -n "${FIRST_PID:-}" ]]; then
    kill "$FIRST_PID" 2>/dev/null || true
    wait "$FIRST_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

REPO="$TMP/repo"
ALIAS="$TMP/repo-alias"
BIN="$TMP/bin"
LOCKS="$TMP/locks"
MARKER="$TMP/task-marker"
mkdir -p "$REPO/tasks" "$REPO/logs" "$BIN" "$LOCKS"
ln -s "$REPO" "$ALIAS"

# Stub Git transport/state operations; no network or real repository is touched.
cat > "$BIN/git" <<'GIT'
#!/usr/bin/env bash
case "${1:-}" in
  diff)
    if [[ "${2:-}" == "--cached" && "${3:-}" == "--name-only" ]]; then exit 0; fi
    if [[ "${2:-}" == "--cached" && "${3:-}" == "--quiet" ]]; then exit 0; fi
    exit 0
    ;;
  *) exit 0 ;;
esac
GIT
chmod +x "$BIN/git"

# A structured task is used; execute-task.sh is a deterministic slow fixture.
cat > "$REPO/tasks/SLOW-LOCK-001.json" <<'JSON'
{"task_id":"SLOW-LOCK-001","task_type":"readonly_probe","params":{}}
JSON
cat > "$REPO/execute-task.sh" <<'TASK'
#!/usr/bin/env bash
set -euo pipefail
echo started >> "$RUNNER_TEST_MARKER"
sleep 2
echo done >> "$RUNNER_TEST_MARKER"
exit 0
TASK
chmod +x "$REPO/execute-task.sh"

PATH="$BIN:$PATH" CLOUDOPS_LOCK_DIR="$LOCKS" RUNNER_TEST_MARKER="$MARKER" \
  bash "$ROOT/runner.sh" "$REPO" 1 >"$TMP/first.log" 2>&1 &
FIRST_PID=$!

for _ in $(seq 1 50); do
  if grep -q '^started$' "$MARKER" 2>/dev/null; then break; fi
  sleep 0.1
done
grep -q '^started$' "$MARKER"

# Same checkout through a symlink must resolve to the same lock key.
set +e
PATH="$BIN:$PATH" CLOUDOPS_LOCK_DIR="$LOCKS" RUNNER_TEST_MARKER="$MARKER" \
  timeout 1 bash "$ROOT/runner.sh" "$ALIAS" 1 >"$TMP/second.log" 2>&1
SECOND_STATUS=$?
set -e
[ "$SECOND_STATUS" -eq 0 ] || {
  echo "second runner should exit cleanly on held lock; got $SECOND_STATUS"
  cat "$TMP/second.log"
  exit 1
}

for _ in $(seq 1 50); do
  if grep -q '^done$' "$MARKER" 2>/dev/null; then break; fi
  sleep 0.1
done
grep -q '^done$' "$MARKER"

kill "$FIRST_PID" 2>/dev/null || true
wait "$FIRST_PID" 2>/dev/null || true
FIRST_PID=""

[ "$(grep -c '^started$' "$MARKER")" -eq 1 ]
[ "$(grep -c '^done$' "$MARKER")" -eq 1 ]
grep -q 'another runner instance already holds the local checkout lock' "$TMP/second.log"
echo 'PASS: symlink aliases cannot start a second runner for the same checkout'
