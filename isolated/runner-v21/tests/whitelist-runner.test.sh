#!/usr/bin/env bash
# Whitelist runner tests — structured tasks, shell rejection, heartbeat.
# No network; git is stubbed. Mirrors the style of runner-state.test.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
REPO="$TMP/repo"
mkdir -p "$REPO/tasks" "$REPO/logs" "$TMP/bin"
# the runner executes files that live inside the repo it manages — copy them in
cp "$ROOT/runner.sh" "$ROOT/execute-task.sh" "$REPO/"
cp -r "$ROOT/task-types" "$REPO/"
chmod +x "$REPO"/*.sh "$REPO"/task-types/*.sh

cat > "$TMP/bin/git" <<'GIT'
#!/usr/bin/env bash
exit 0
GIT
chmod +x "$TMP/bin/git"

# 1) a shell task with a side effect marker — must NEVER run
cat > "$REPO/tasks/evil.sh" <<'EVIL'
#!/usr/bin/env bash
echo pwned > "$TMP/EXECUTED_MARKER"
exit 0
EVIL

# 2) valid structured task
cat > "$REPO/tasks/PROBE-001.json" <<'JSON'
{"task_id": "PROBE-001", "task_type": "readonly_probe", "timeout_seconds": 10}
JSON

# 3) unknown task_type — must be permission_denied
cat > "$REPO/tasks/BAD-TYPE-002.json" <<'JSON'
{"task_id": "BAD-TYPE-002", "task_type": "rm_rf_everything", "params": {}}
JSON

# 4) invalid schema — unknown key + missing task_id handled in unit part below
cat > "$REPO/tasks/BAD-SCHEMA-003.json" <<'JSON'
{"task_id": "BAD-SCHEMA-003", "task_type": "readonly_probe", "evil_extra": true}
JSON

set +e
PATH="$TMP/bin:$PATH" timeout 3 bash "$ROOT/runner.sh" "$REPO" 1 >/dev/null 2>&1
runner_status=$?
set -e
[ "$runner_status" -eq 124 ] || { echo "FAIL: expected timeout exit 124, got $runner_status"; exit 1; }

# --- assertions ---
# shell task quarantined, never executed
[ -f "$REPO/failed/evil.sh" ] || { echo "FAIL: evil.sh not quarantined"; exit 1; }
[ ! -e "$REPO/done/evil.sh" ]
[ ! -e "$TMP/EXECUTED_MARKER" ] || { echo "FAIL: shell task WAS executed (side-effect marker exists)"; exit 1; }
python3 -c "
import json
r = json.load(open('$REPO/logs/receipts/evil.json'))
assert r['error_code'] == 'permission_denied', r
print('PASS: shell task rejected with permission_denied receipt, not executed')"

# valid probe succeeded
[ -f "$REPO/done/PROBE-001.json" ] || { echo "FAIL: PROBE-001 not done"; ls "$REPO"; exit 1; }
python3 -c "
import json
r = json.load(open('$REPO/logs/receipts/PROBE-001.json'))
assert r['status'] == 'succeeded', r
assert r['output_sha256'], r
print('PASS: structured probe succeeded with receipt + sha256')"

# unknown type -> permission_denied
[ -f "$REPO/failed/BAD-TYPE-002.json" ]
python3 -c "
import json
r = json.load(open('$REPO/logs/receipts/BAD-TYPE-002.json'))
assert r['error_code'] == 'permission_denied', r
print('PASS: unknown task_type rejected with permission_denied')"

# schema violation -> schema_invalid
[ -f "$REPO/failed/BAD-SCHEMA-003.json" ]
python3 -c "
import json
r = json.load(open('$REPO/logs/receipts/BAD-SCHEMA-003.json'))
assert r['error_code'] == 'schema_invalid', r
print('PASS: unknown key rejected with schema_invalid')"

# heartbeat stream exists and is well-formed
python3 -c "
import json
events = [json.loads(l) for l in open('$REPO/logs/heartbeat.jsonl') if l.strip()]
assert len(events) >= 1, 'no heartbeat events'
e = events[-1]
assert e['kind'] == 'heartbeat'
assert e['instance_id'] and e['process_started_at'] and e['last_poll_at']
assert set(e['queue']) == {'pending', 'done', 'failed'}
assert 'current_task_id' in e and 'last_error_code' in e
print(f'PASS: heartbeat.jsonl has {len(events)} well-formed append-only events')"

echo 'ALL WHITELIST RUNNER TESTS PASSED'
