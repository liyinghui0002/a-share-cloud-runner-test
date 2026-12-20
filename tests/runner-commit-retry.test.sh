#!/usr/bin/env bash
# v2 protocol: structured JSON task; asserts the failed commit is retried and
# the task runs exactly once (idempotent), with remote state catching up.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
REPO="$TMP/repo"
REMOTE="$TMP/remote.git"
BIN="$TMP/bin"
REAL_GIT="$(command -v git)"
mkdir -p "$REPO/tasks" "$BIN"
git init --bare -q "$REMOTE"
git init -q "$REPO"
git -C "$REPO" config user.name "Runner Test"
git -C "$REPO" config user.email "runner-test@example.invalid"
git -C "$REPO" checkout -q -b main
mkdir -p "$REPO/tasks" "$REPO/done" "$REPO/failed" "$REPO/logs"
cp "$ROOT/runner.sh" "$ROOT/execute-task.sh" "$REPO/"
cp -r "$ROOT/task-types" "$REPO/"
chmod +x "$REPO"/*.sh "$REPO"/task-types/*.sh
touch "$REPO/.seed"
git -C "$REPO" add .
git -C "$REPO" commit -qm "seed"
git -C "$REPO" remote add origin "$REMOTE"
git -C "$REPO" push -q -u origin main
cat > "$BIN/git" <<'GIT'
#!/usr/bin/env bash
set -euo pipefail
REAL_GIT="$RUNNER_TEST_REAL_GIT"
if [[ "${1:-}" == "commit" ]]; then
  COUNT_FILE="$RUNNER_TEST_TMP/commit-count"
  COUNT=0
  [[ -f "$COUNT_FILE" ]] && COUNT="$(cat "$COUNT_FILE")"
  COUNT=$((COUNT + 1))
  printf '%s' "$COUNT" > "$COUNT_FILE"
  if [[ "$COUNT" -eq 1 ]]; then
    echo "simulated transient commit failure" >&2
    exit 1
  fi
fi
exec "$REAL_GIT" "$@"
GIT
chmod +x "$BIN/git"
cat > "$REPO/tasks/once.json" <<'JSON'
{"task_id": "once", "task_type": "readonly_probe", "timeout_seconds": 10}
JSON
set +e
PATH="$BIN:$PATH" RUNNER_TEST_REAL_GIT="$REAL_GIT" RUNNER_TEST_TMP="$TMP" timeout 8 bash "$REPO/runner.sh" "$REPO" 1 >/dev/null 2>&1
runner_status=$?
set -e
[ "$runner_status" -eq 124 ] || { echo "expected timeout exit 124, got $runner_status"; exit 1; }
[ -f "$REPO/done/once.json" ]
[ ! -e "$REPO/tasks/once.json" ]
# executed exactly once: a single execution header in the task log
[ "$(grep -c '^=== task_id=once ' "$REPO/logs/once.log")" -eq 1 ]
python3 -c "
import json
r = json.load(open('$REPO/logs/receipts/once.json'))
assert r['status'] == 'succeeded', r"
[ "$(git -C "$REPO" rev-parse HEAD)" = "$(git --git-dir="$REMOTE" rev-parse refs/heads/main)" ]
git --git-dir="$REMOTE" cat-file -e "refs/heads/main:done/once.json"
echo 'PASS: failed commit is retried next cycle; task runs once; remote state catches up'
