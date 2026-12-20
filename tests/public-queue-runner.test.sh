#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/task-types" "$TMP/logs/receipts"
cp "$ROOT/execute-task.sh" "$TMP/execute-task.sh"
cp "$ROOT/task-types/public_queue_probe.sh" "$TMP/task-types/public_queue_probe.sh"
git -C "$TMP" init -q
git -C "$TMP" config user.name "Public Queue Test"
git -C "$TMP" config user.email "public-queue-test@example.invalid"
git -C "$TMP" add .
git -C "$TMP" commit -qm "isolated queue test fixture"
TASK="$ROOT/tasks/GPT-PUBLIC-QUEUE-PROBE-20261220-001.json"
bash "$TMP/execute-task.sh" "$TASK" "$TMP"
python3 - "$TMP/logs/receipts/GPT-PUBLIC-QUEUE-PROBE-20261220-001.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
assert r["task_id"]=="GPT-PUBLIC-QUEUE-PROBE-20261220-001"
assert r["task_type"]=="public_queue_probe"
assert r["status"]=="succeeded",r
assert r["exit_code"]==0,r
assert len(r["output_sha256"])==64
print("public queue receipt contract: PASS")
PY
grep -q '^public_queue_probe=ok$' "$TMP/logs/GPT-PUBLIC-QUEUE-PROBE-20261220-001.log"
! grep -Eq 'host=|pid=|disk_free|SECRET|TOKEN' "$TMP/logs/GPT-PUBLIC-QUEUE-PROBE-20261220-001.log"
echo "public queue executor privacy contract: PASS"
