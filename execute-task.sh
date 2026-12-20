#!/usr/bin/env bash
# execute-task.sh — validate and run ONE structured task against a fixed whitelist.
# Usage: execute-task.sh <task.json> <repo_root>
# Exit codes: 0=succeeded 1=failed 2=permission_denied 3=schema_invalid 4=dependency_missing
set -uo pipefail

TASK_FILE="${1:?usage: execute-task.sh <task.json> <repo_root>}"
REPO="${2:?usage: execute-task.sh <task.json> <repo_root>}"
LOGS="$REPO/logs"
RECEIPTS="$LOGS/receipts"
mkdir -p "$RECEIPTS"

die_with_receipt() { # rc task_id error_code message
  local rc="$1" task_id="$2" error_code="$3" msg="$4"
  python3 - "$RECEIPTS" "$task_id" "$error_code" "$msg" <<'PY'
import json, sys, datetime
receipts, task_id, error_code, msg = sys.argv[1:5]
receipt = {
    "task_id": task_id,
    "status": "failed",
    "error_code": error_code,
    "message": msg,
    "finished_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
}
with open(f"{receipts}/{task_id}.json", "w") as fh:
    json.dump(receipt, fh, indent=2)
PY
  exit "$rc"
}

command -v python3 >/dev/null 2>&1 || die_with_receipt 4 "UNKNOWN" "dependency_missing" "python3 required"

# --- schema + whitelist validation (single source of truth) ---
VALIDATION="$(python3 - "$TASK_FILE" <<'PY'
import json, sys
ALLOWED_TYPES = ("readonly_probe", "log_summary", "repo_readonly_audit", "public_queue_probe")
ALLOWED_KEYS = {"task_id","task_type","params","timeout_seconds","created_at","idempotency_key"}
try:
    with open(sys.argv[1]) as fh:
        task = json.load(fh)
except Exception as e:
    print(json.dumps({"error": "schema_invalid", "message": f"unparsable JSON: {e}"})); sys.exit(0)
if not isinstance(task, dict) or "task_id" not in task or "task_type" not in task:
    print(json.dumps({"error": "schema_invalid", "message": "task_id and task_type are required"})); sys.exit(0)
extra = set(task) - ALLOWED_KEYS
if extra:
    print(json.dumps({"error": "schema_invalid", "task_id": str(task.get("task_id") or "UNKNOWN"), "message": f"unknown keys: {sorted(extra)}"})); sys.exit(0)
if not isinstance(task.get("task_id"), str) or not task["task_id"]:
    print(json.dumps({"error": "schema_invalid", "message": "task_id must be non-empty string"})); sys.exit(0)
if task["task_type"] not in ALLOWED_TYPES:
    print(json.dumps({"error": "permission_denied", "message": f"task_type '{task['task_type']}' is not whitelisted; allowed: {list(ALLOWED_TYPES)}", "task_id": task["task_id"]})); sys.exit(0)
print(json.dumps({"task_id": task["task_id"], "task_type": task["task_type"], "params": task.get("params", {}), "timeout_seconds": task.get("timeout_seconds", 60)}))
PY
)"

ERROR_CODE="$(printf '%s' "$VALIDATION" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("error",""))')"
if [ -n "$ERROR_CODE" ]; then
  DETAIL="$(printf '%s' "$VALIDATION" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("message",""))')"
  TASK_ID="$(printf '%s' "$VALIDATION" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("task_id","UNKNOWN"))')"
  case "$ERROR_CODE" in
    permission_denied) die_with_receipt 2 "$TASK_ID" "permission_denied" "$DETAIL" ;;
    *) die_with_receipt 3 "$TASK_ID" "schema_invalid" "$DETAIL" ;;
  esac
fi

TASK_ID="$(printf '%s' "$VALIDATION" | python3 -c 'import json,sys; print(json.load(sys.stdin)["task_id"])')"
TASK_TYPE="$(printf '%s' "$VALIDATION" | python3 -c 'import json,sys; print(json.load(sys.stdin)["task_type"])')"
TIMEOUT_S="$(printf '%s' "$VALIDATION" | python3 -c 'import json,sys; print(json.load(sys.stdin)["timeout_seconds"])')"

# --- route to the fixed executor bound to this task_type ---
EXECUTOR="$REPO/task-types/${TASK_TYPE}.sh"
[ -f "$EXECUTOR" ] || die_with_receipt 4 "$TASK_ID" "dependency_missing" "executor for $TASK_TYPE missing"

STARTED_AT="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
LOG_OUT="$LOGS/${TASK_ID}.log"
{
  echo "=== task_id=$TASK_ID type=$TASK_TYPE @ $STARTED_AT ==="
  printf '%s' "$VALIDATION" | timeout -k 5 "$TIMEOUT_S" bash "$EXECUTOR" "$REPO" 2>&1
  rc=$?
  echo "=== exit=$rc @ $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
} > "$LOG_OUT"

FINISHED_AT="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
OUT_SHA="$(sha256sum "$LOG_OUT" 2>/dev/null | cut -d' ' -f1)"
if [ "$rc" -eq 0 ]; then STATUS=succeeded; else STATUS=failed; fi

python3 - "$RECEIPTS" "$TASK_ID" "$STATUS" "$rc" "$STARTED_AT" "$FINISHED_AT" "$LOG_OUT" "$OUT_SHA" "$TASK_TYPE" <<'PY'
import json, sys
receipts, task_id, status, rc, started, finished, log_path, out_sha, ttype = sys.argv[1:10]
receipt = {
    "task_id": task_id,
    "task_type": ttype,
    "status": status,
    "exit_code": int(rc),
    "started_at": started,
    "finished_at": finished,
    "log_ref": log_path.replace(sys.argv[1] + "/..", "logs").split("/repo/")[-1],
    "output_sha256": out_sha,
}
with open(f"{receipts}/{task_id}.json", "w") as fh:
    json.dump(receipt, fh, indent=2)
PY
exit "$rc"
