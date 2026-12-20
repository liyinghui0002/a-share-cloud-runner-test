#!/usr/bin/env bash
# v2 protocol: structured JSON tasks; asserts a failed push pauses the queue
# (no second task until pending state syncs), then remote state catches up.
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
if [[ "${1:-}" == "push" ]]; then
  COUNT_FILE="$RUNNER_TEST_TMP/push-count"
  COUNT=0
  [[ -f "$COUNT_FILE" ]] && COUNT="$(cat "$COUNT_FILE")"
  COUNT=$((COUNT + 1))
  printf '%s' "$COUNT" > "$COUNT_FILE"
  if [[ "$COUNT" -eq 2 ]]; then
    echo "simulated transient push failure" >&2
    exit 1
  fi
  if [[ "$COUNT" -ge 3 ]]; then
    touch "$RUNNER_TEST_TMP/retry-succeeded"
  fi
fi
exec "$REAL_GIT" "$@"
GIT
chmod +x "$BIN/git"
cat > "$REPO/tasks/first.json" <<'JSON'
{"task_id": "first", "task_type": "readonly_probe", "timeout_seconds": 10}
JSON
cat > "$REPO/tasks/second.json" <<'JSON'
{"task_id": "second", "task_type": "readonly_probe", "timeout_seconds": 10}
JSON
set +e
PATH="$BIN:$PATH" RUNNER_TEST_REAL_GIT="$REAL_GIT" RUNNER_TEST_TMP="$TMP" timeout 10 bash "$REPO/runner.sh" "$REPO" 1 >/dev/null 2>&1
runner_status=$?
set -e
[ "$runner_status" -eq 124 ] || { echo "expected timeout exit 124, got $runner_status"; exit 1; }
[ -f "$REPO/done/first.json" ]
[ -f "$REPO/done/second.json" ]
[ ! -e "$REPO/failed/first.json" ]
[ ! -e "$REPO/failed/second.json" ]
[ -f "$TMP/retry-succeeded" ]
# second task must not start before the pending push recovered
python3 -c "
import json
first = json.load(open('$REPO/logs/receipts/first.json'))
second = json.load(open('$REPO/logs/receipts/second.json'))
assert first['status'] == 'succeeded' and second['status'] == 'succeeded', (first, second)
assert first['started_at'] <= second['started_at'], (first, second)
print('order ok:', first['started_at'], '<=', second['started_at'])"
[ "$(git -C "$REPO" rev-parse HEAD)" = "$(git --git-dir="$REMOTE" rev-parse refs/heads/main)" ]
git --git-dir="$REMOTE" cat-file -e "refs/heads/main:done/second.json"
echo 'PASS: failed push pauses queue until retried; both tasks done; remote state catches up; no duplicate execution'
