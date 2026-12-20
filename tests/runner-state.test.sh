#!/usr/bin/env bash
# v2 protocol port of runner-state.test.sh:
# exit 0 -> done; nonzero exit -> failed; exit codes preserved; no auto-retry.
# The "failing" task is an audit of a non-existent subdir (whitelisted type,
# naturally nonzero) — no shell task is ever executed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
REPO="$TMP/repo"
BIN="$TMP/bin"
mkdir -p "$REPO/tasks" "$BIN"
cp "$ROOT/runner.sh" "$ROOT/execute-task.sh" "$REPO/"
cp -r "$ROOT/task-types" "$REPO/"
chmod +x "$REPO"/*.sh "$REPO"/task-types/*.sh
cat > "$BIN/git" <<'GIT'
#!/usr/bin/env bash
exit 0
GIT
chmod +x "$BIN/git"
cat > "$REPO/tasks/ok.json" <<'JSON'
{"task_id": "ok", "task_type": "readonly_probe", "timeout_seconds": 10}
JSON
cat > "$REPO/tasks/fail.json" <<'JSON'
{"task_id": "fail", "task_type": "repo_readonly_audit", "params": {"subdir": "no_such_dir_xyz"}, "timeout_seconds": 10}
JSON
set +e
PATH="$BIN:$PATH" timeout 4 bash "$REPO/runner.sh" "$REPO" 1 >/dev/null 2>&1
runner_status=$?
set -e
[ "$runner_status" -eq 124 ] || { echo "expected timeout exit 124, got $runner_status"; exit 1; }
[ -f "$REPO/done/ok.json" ]
[ ! -e "$REPO/failed/ok.json" ]
[ -f "$REPO/failed/fail.json" ]
[ ! -e "$REPO/done/fail.json" ]
grep -q 'exit=0' "$REPO/logs/ok.log"
grep -q 'no such dir' "$REPO/logs/fail.log"
python3 -c "
import json
ok = json.load(open('$REPO/logs/receipts/ok.json'))
fail = json.load(open('$REPO/logs/receipts/fail.json'))
assert ok['status'] == 'succeeded' and ok['exit_code'] == 0, ok
assert fail['status'] == 'failed' and fail['exit_code'] != 0, fail
print('receipts preserve exit semantics')"
echo 'PASS: exit 0 -> done; nonzero exit -> failed; exit codes preserved; no auto-retry'
