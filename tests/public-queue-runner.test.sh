#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
RUNNER_PID=""
cleanup() {
  if [ -n "$RUNNER_PID" ]; then kill "$RUNNER_PID" 2>/dev/null || true; wait "$RUNNER_PID" 2>/dev/null || true; fi
  rm -rf "$TMP"
}
trap cleanup EXIT

REMOTE="$TMP/remote.git"
SEED="$TMP/seed"
CHECKOUT="$TMP/checkout"
VERIFY="$TMP/verify"
TASK_ID="GPT-PUBLIC-QUEUE-PROBE-20261220-001"

git init --bare "$REMOTE" >/dev/null
git --git-dir="$REMOTE" symbolic-ref HEAD refs/heads/main
git init -b main "$SEED" >/dev/null
git -C "$SEED" config user.name "Public Queue Test"
git -C "$SEED" config user.email "public-queue-test@example.invalid"
mkdir -p "$SEED/tasks" "$SEED/done" "$SEED/failed" "$SEED/logs/receipts"
cp "$ROOT/runner.sh" "$ROOT/execute-task.sh" "$SEED/"
cp -R "$ROOT/task-types" "$SEED/task-types"
cp -R "$ROOT/scripts" "$SEED/scripts"
cp "$ROOT/tasks/$TASK_ID.json" "$SEED/tasks/$TASK_ID.json"
git -C "$SEED" add .
git -C "$SEED" commit -qm "seed public queue runtime and probe task"
git -C "$SEED" remote add origin "$REMOTE"
git -C "$SEED" push -u origin main >/dev/null

git clone "$REMOTE" "$CHECKOUT" >/dev/null 2>&1
git -C "$CHECKOUT" config user.name "Public Queue Runner Test"
git -C "$CHECKOUT" config user.email "public-queue-runner@example.invalid"
bash "$CHECKOUT/runner.sh" "$CHECKOUT" 1 >"$TMP/runner.log" 2>&1 &
RUNNER_PID=$!

# Wait for the remote bare repository to contain the terminal task state and receipt.
REMOTE_OK=0
for _ in $(seq 1 40); do
  TREE="$(git --git-dir="$REMOTE" ls-tree -r --name-only refs/heads/main)"
  if printf '%s\n' "$TREE" | grep -qx "done/$TASK_ID.json" \
    && printf '%s\n' "$TREE" | grep -qx "logs/receipts/$TASK_ID.json" \
    && printf '%s\n' "$TREE" | grep -qx "logs/$TASK_ID.log"; then
    REMOTE_OK=1
    break
  fi
  sleep 1
done
if [ "$REMOTE_OK" != "1" ]; then
  cat "$TMP/runner.log"
  echo "public queue runner did not publish terminal receipt to remote" >&2
  exit 1
fi

kill "$RUNNER_PID" 2>/dev/null || true
wait "$RUNNER_PID" 2>/dev/null || true
RUNNER_PID=""
git clone "$REMOTE" "$VERIFY" >/dev/null 2>&1
python3 - "$VERIFY" "$TASK_ID" <<'PY'
import json, pathlib, sys
root=pathlib.Path(sys.argv[1]); task_id=sys.argv[2]
receipt=json.loads((root/"logs"/"receipts"/f"{task_id}.json").read_text())
assert receipt["task_id"]==task_id,receipt
assert receipt["task_type"]=="public_queue_probe",receipt
assert receipt["status"]=="succeeded",receipt
assert receipt["exit_code"]==0,receipt
assert len(receipt["output_sha256"])==64,receipt
assert (root/"done"/f"{task_id}.json").exists()
assert not (root/"tasks"/f"{task_id}.json").exists()
log=(root/"logs"/f"{task_id}.log").read_text()
assert "public_queue_probe=ok" in log,log
for forbidden in ("host=","pid=","disk_free","SECRET","TOKEN"):
    assert forbidden not in log,forbidden
print("public queue end-to-end claim/execute/commit/receipt: PASS")
print("public queue output privacy contract: PASS")
PY
