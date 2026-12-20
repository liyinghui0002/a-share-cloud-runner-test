#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/repo/scripts" "$TMP/repo/tasks" "$TMP/repo/done" "$TMP/repo/failed" "$TMP/repo/logs"
cp "$ROOT/scripts/publish-heartbeat.sh" "$TMP/repo/scripts/publish-heartbeat.sh"
cat > "$TMP/bin-curl" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$CURL_ARGS_FILE"
exit "${CURL_EXIT_CODE:-0}"
MOCK
mkdir -p "$TMP/bin"
mv "$TMP/bin-curl" "$TMP/bin/curl"
chmod +x "$TMP/bin/curl"
export PATH="$TMP/bin:$PATH"
export HEARTBEAT_URL="https://collector.example/heartbeat"
export HEARTBEAT_TOKEN="test-only-token"
export CURL_ARGS_FILE="$TMP/curl.args"
set -- "$TMP/repo"
RUNNER_TEST_MODE=1 source "$ROOT/runner.sh"
test "$HEARTBEAT" = "$TMP/repo/.cloudops-local/heartbeat.jsonl"
test "$HEARTBEAT_OUTBOX" = "$TMP/repo/.cloudops-local/heartbeat-outbox"
test "$HEARTBEAT_EVERY" -eq 60
test "$CLOUDOPS_RUNNER_INSTANCE_ID" = "$INSTANCE_ID"
test "$CLOUDOPS_RUNNER_PROCESS_STARTED_AT" = "$PROCESS_STARTED_AT"

# Healthy delivery: event is written locally, sent, then removed from outbox.
LAST_HB_EPOCH=0
LAST_HB_DELIVERY_EPOCH=0
CURL_EXIT_CODE=0
export CURL_EXIT_CODE
append_heartbeat
test "$(wc -l < "$HEARTBEAT")" -eq 1
shopt -s nullglob
queued=("$HEARTBEAT_OUTBOX"/*.json)
test "${#queued[@]}" -eq 0

# Collector outage: local JSONL and durable outbox both retain the event.
LAST_HB_EPOCH=0
LAST_HB_DELIVERY_EPOCH=0
CURL_EXIT_CODE=28
export CURL_EXIT_CODE
append_heartbeat
queued=("$HEARTBEAT_OUTBOX"/*.json)
test "${#queued[@]}" -eq 1
test -s "${queued[0]}"

# Recovery: the same event is retried and removed only after successful POST.
CURL_EXIT_CODE=0
export CURL_EXIT_CODE
LAST_HB_DELIVERY_EPOCH=0
flush_heartbeat_outbox
queued=("$HEARTBEAT_OUTBOX"/*.json)
test "${#queued[@]}" -eq 0
test "$(wc -l < "$HEARTBEAT")" -eq 2
echo "runner heartbeat outbox tests passed"

# Long-running task execution emits busy heartbeats while the task is still active.
cat > "$TMP/repo/execute-task.sh" <<'MOCK'
#!/usr/bin/env bash
sleep 2
exit 0
MOCK
chmod +x "$TMP/repo/execute-task.sh"
HEARTBEAT_EVERY=1
CURRENT_TASK_ID="long-task-fixture"
LAST_HB_EPOCH=0
append_heartbeat 1
run_task_with_heartbeat "$TMP/repo/tasks/long-task-fixture.json" "$TMP/long-task.log"
CURRENT_TASK_ID="none"
append_heartbeat 1
test "$(wc -l < "$HEARTBEAT")" -ge 3
grep -F '"current_task_id": "long-task-fixture"' "$HEARTBEAT" >/dev/null


# Without a remote endpoint, preserve the legacy Git-visible heartbeat at a
# lower write frequency; this avoids increasing Git traffic on slow links.
(
  unset HEARTBEAT_URL HEARTBEAT_TOKEN CLOUD_VAULT_BASE_URL CLOUD_VAULT_AGENT_ID CLOUD_VAULT_AGENT_SECRET
  RUNNER_TEST_MODE=1 source "$ROOT/runner.sh"
  test "$HEARTBEAT" = "$TMP/repo/logs/heartbeat.jsonl"
  test "$HEARTBEAT_EVERY" -eq 300
)
