#!/usr/bin/env bash
# cloudops runner v2 — structured whitelist tasks, read-only heartbeat, shell-free queue.
# Usage: ./runner.sh /path/to/repo [interval_seconds]
#
# Protocol (MP-004/MP-005, 2026-12-19):
#   tasks/*.json  — the ONLY accepted task format. Each task must carry
#                   task_id, task_type (whitelist: readonly_probe, log_summary,
#                   repo_readonly_audit), optional params/timeout_seconds/created_at.
#                   execute-task.sh validates the schema and routes to the fixed
#                   executor in task-types/. Unknown types -> permission_denied.
#   tasks/*.sh    — REJECTED, never executed. Moved to failed/ with a
#                   permission_denied receipt. Dropping a shell file is NOT
#                   authorization to run code anymore.
#   logs/heartbeat.jsonl — appended every poll cycle (read-only observability).
#   logs/receipts/<task_id>.json — per-task receipt (status/exit/timestamps/sha256).
set -uo pipefail

REPO="${1:?usage: runner.sh <repo_path> [interval_seconds]}"
# Resolve symlinks before deriving queue paths or acquiring the same-checkout lock.
REPO="$(cd "$REPO" && pwd -P)"
INTERVAL="${2:-20}"
TASKS="$REPO/tasks"
DONE="$REPO/done"
FAILED="$REPO/failed"
LOGS="$REPO/logs"
RECEIPTS="$LOGS/receipts"
LOCAL_STATE="$REPO/.cloudops-local"
if [ -n "${HEARTBEAT_URL:-}" ] || [ -n "${CLOUD_VAULT_BASE_URL:-}" ]; then
  HEARTBEAT="$LOCAL_STATE/heartbeat.jsonl"
  HEARTBEAT_EVERY="${HEARTBEAT_INTERVAL_SECONDS:-60}"
else
  HEARTBEAT="$LOGS/heartbeat.jsonl"
  HEARTBEAT_EVERY="${HEARTBEAT_INTERVAL_SECONDS:-300}"
fi
HEARTBEAT_OUTBOX="$LOCAL_STATE/heartbeat-outbox"

log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "$TASKS" "$DONE" "$FAILED" "$RECEIPTS" "$HEARTBEAT_OUTBOX"

# Prevent duplicate local processes from polling or executing the same checkout.
# This is a same-host/same-checkout lock, not a distributed lease across hosts.
# Function-loading tests deliberately skip the process lock: they source this
# file more than once in one shell and must not retain/contend on a production lock.
if [ "${RUNNER_TEST_MODE:-0}" != "1" ]; then
  if ! command -v flock >/dev/null 2>&1; then
    log "flock is unavailable; refusing to start without a single-instance guard"
    exit 2
  fi
  LOCK_DIR="${CLOUDOPS_LOCK_DIR:-${TMPDIR:-/tmp}}"
  mkdir -p "$LOCK_DIR"
  LOCK_KEY="$(printf '%s' "$REPO" | sha256sum | cut -c1-16)"
  LOCK_PATH="$LOCK_DIR/cloudops-runner-${UID:-0}-$LOCK_KEY.lock"
  exec 9>"$LOCK_PATH"
  if ! flock -n 9; then
    log "another runner instance already holds the local checkout lock; exiting"
    exit 0
  fi
  log "single-instance lock acquired for this local checkout"
fi

INSTANCE_ID="$(printf '%s-%s-%s' "$(hostname)" "$$" "$(date +%s)" | sha256sum | cut -c1-12)"
PROCESS_STARTED_AT="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
# Child Cloud Vault pollers must publish the parent Runner process identity,
# not invent a fresh process start timestamp for every short-lived poll.
export CLOUDOPS_RUNNER_INSTANCE_ID="$INSTANCE_ID"
export CLOUDOPS_RUNNER_PROCESS_STARTED_AT="$PROCESS_STARTED_AT"
LAST_ERROR_CODE="none"
CURRENT_TASK_ID="none"
LAST_POLL_AT="never"


LAST_HB_EPOCH=0
HEARTBEAT_RETRY_EVERY="${HEARTBEAT_RETRY_INTERVAL_SECONDS:-60}"
LAST_HB_DELIVERY_EPOCH=0

flush_heartbeat_outbox() {
  [ -n "${HEARTBEAT_URL:-}" ] || [ -n "${CLOUD_VAULT_BASE_URL:-}" ] || return 0
  local now file
  now=$(date +%s)
  if [ "$((now - LAST_HB_DELIVERY_EPOCH))" -lt "$HEARTBEAT_RETRY_EVERY" ]; then return 0; fi
  LAST_HB_DELIVERY_EPOCH=$now
  shopt -s nullglob
  local -a pending_events=("$HEARTBEAT_OUTBOX"/*.json)
  for file in "${pending_events[@]}"; do
    if bash "$REPO/scripts/publish-heartbeat.sh" "$file"; then
      rm -f "$file"
    else
      LAST_ERROR_CODE="heartbeat_transport_failed"
      log "heartbeat outbox delivery failed; queued event retained"
      return 1
    fi
  done
  return 0
}

append_heartbeat() {
  # Optional "force" argument is reserved for task-state transitions and
  # periodic liveness while a task is running; normal loop calls stay throttled.
  local force="${1:-0}"
  local now
  now=$(date +%s)
  if [ "$force" != "1" ] && [ "$((now - LAST_HB_EPOCH))" -lt "$HEARTBEAT_EVERY" ]; then
    flush_heartbeat_outbox || true
    return 0
  fi
  LAST_HB_EPOCH=$now
  local pending done_count failed_count
  # nullglob-safe counting: find instead of ls glob (ls with an empty glob
  # degrades to listing the cwd and inflates the count)
  pending=$(find "$TASKS" -maxdepth 1 -type f -name '*.json' 2>/dev/null | wc -l)
  done_count=$(find "$DONE" -maxdepth 1 -type f 2>/dev/null | wc -l)
  failed_count=$(find "$FAILED" -maxdepth 1 -type f 2>/dev/null | wc -l)
  LAST_POLL_AT="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  python3 - "$HEARTBEAT" "$INSTANCE_ID" "$PROCESS_STARTED_AT" "$LAST_POLL_AT" \
    "$pending" "$done_count" "$failed_count" "$CURRENT_TASK_ID" "$LAST_ERROR_CODE" <<'PY'
import json, sys, datetime
(path, iid, pstarted, poll, pending, done, failed, cur, err) = sys.argv[1:11]
event = {
    "kind": "heartbeat",
    "instance_id": iid,
    "process_started_at": pstarted,
    "heartbeat_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "last_poll_at": poll,
    "queue": {"pending": int(pending), "done": int(done), "failed": int(failed)},
    "current_task_id": cur,
    "last_error_code": err,
}
with open(path, "a") as fh:
    fh.write(json.dumps(event) + "\n")
PY
  # Queue each event durably before attempting delivery. Failed sends remain
  # in this append-only outbox and are retried with a bounded interval.
  if [ -n "${HEARTBEAT_URL:-}" ] || [ -n "${CLOUD_VAULT_BASE_URL:-}" ]; then
    local outbox_event
    outbox_event="$HEARTBEAT_OUTBOX/$(date -u '+%Y%m%dT%H%M%S')-$$-$RANDOM.json"
    tail -n 1 "$HEARTBEAT" > "$outbox_event"
    flush_heartbeat_outbox || true
  fi
}

# Reconcile runner-owned files and retry local commits before accepting more work.
# Execute one task while an independent child emits periodic busy heartbeats.
# The child only writes heartbeat/outbox state; it never touches the task queue.
run_task_with_heartbeat() {
  local task_file="$1" log_file="$2"
  # Invoke through bash so GitHub Contents API mirrors with mode 100644 remain runnable.
  bash "$REPO/execute-task.sh" "$task_file" "$REPO" >>"$log_file" 2>&1 &
  local task_pid=$!
  (
    while kill -0 "$task_pid" 2>/dev/null; do
      sleep "$HEARTBEAT_EVERY"
      if kill -0 "$task_pid" 2>/dev/null; then
        append_heartbeat 1
      fi
    done
  ) &
  local heartbeat_pid=$!
  local rc=0
  wait "$task_pid" || rc=$?
  kill "$heartbeat_pid" 2>/dev/null || true
  wait "$heartbeat_pid" 2>/dev/null || true
  return "$rc"
}

sync_pending_state() {
  local message="${1:-runner: reconcile pending task state}"
  local staged_path
  git diff --cached --name-only >"$LOGS/.staged.tmp" 2>/dev/null
  while IFS= read -r staged_path; do
    [ -n "$staged_path" ] || continue
    case "$staged_path" in
      tasks/*|done/*|failed/*|logs/*) ;;
      *) log "unrelated staged change detected ($staged_path); waiting instead of committing it"; return 1 ;;
    esac
  done <"$LOGS/.staged.tmp"
  rm -f "$LOGS/.staged.tmp"

  if ! git add -A tasks "$DONE" "$FAILED" "$LOGS" >/dev/null 2>&1; then
    log "unable to stage runner state; retrying next cycle"
    return 1
  fi
  if ! git diff --cached --quiet -- tasks "$DONE" "$FAILED" "$LOGS"; then
    if ! git commit -qm "$message" >/dev/null 2>&1; then
      log "unable to commit runner state; retrying next cycle"
      return 1
    fi
  fi
  if ! GIT_TERMINAL_PROMPT=0 timeout 60 git push -q origin HEAD 2>>"$LOGS/_git.log"; then
    log "push failed; pending state will be retried before any new task"
    return 1
  fi
  return 0
}

reject_shell_task() { # <task-file-path> — never execute; quarantine + receipt
  local f="$1" name rc
  name="$(basename "$f")"
  python3 - "$RECEIPTS" "${name%.sh}" <<'PY'
import json, sys, datetime
receipts, task_id = sys.argv[1], sys.argv[2]
receipt = {
    "task_id": task_id,
    "status": "failed",
    "error_code": "permission_denied",
    "message": "shell tasks are not executed by runner v2; use structured tasks/*.json with a whitelisted task_type",
    "finished_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
}
with open(f"{receipts}/{task_id}.json", "w") as fh:
    json.dump(receipt, fh, indent=2)
PY
  mv "$f" "$FAILED/$name"
  log "rejected shell task (permission_denied): $name"
}

poll_cloud_vault_once() {
  [ -n "${CLOUD_VAULT_BASE_URL:-}" ] || return 0
  [ -n "${CLOUD_VAULT_AGENT_ID:-}" ] && [ -n "${CLOUD_VAULT_AGENT_SECRET:-}" ] || return 0
  [ -f "$REPO/scripts/cloud-vault-poller.py" ] || return 0
  local now last interval
  now=$(date +%s)
  interval="${CLOUD_VAULT_POLL_INTERVAL_SECONDS:-60}"
  last=0
  [ -s "$LOCAL_STATE/last-vault-poll.epoch" ] && read -r last < "$LOCAL_STATE/last-vault-poll.epoch" || true
  if [[ "$last" =~ ^[0-9]+$ ]] && [ "$((now - last))" -lt "$interval" ]; then return 0; fi
  printf '%s\n' "$now" > "$LOCAL_STATE/last-vault-poll.epoch.tmp"
  mv "$LOCAL_STATE/last-vault-poll.epoch.tmp" "$LOCAL_STATE/last-vault-poll.epoch"
  if ! python3 "$REPO/scripts/cloud-vault-poller.py" "$REPO" >> "$LOGS/cloud-vault-poller.log" 2>&1; then
    log "Cloud Vault poller did not complete; Git task queue remains independent"
  fi
}

# Test seam: source this file with RUNNER_TEST_MODE=1 to load functions
# without entering the production polling loop or touching the task queue.
if [ "${RUNNER_TEST_MODE:-0}" = "1" ]; then
  if [ "${BASH_SOURCE[0]}" != "$0" ]; then return 0; else exit 0; fi
fi

while true; do
  cd "$REPO" || { log "invalid repository path: $REPO"; exit 1; }

  # Publish liveness before any network-dependent git operation. The HTTPS
  # heartbeat path (when configured) is independent from git transport.
  append_heartbeat

  # Sync remote state; a failed pull must not execute stale queued tasks.
  # Preserve the mainline slow-link recovery: 300s default, no low-speed abort,
  # and optional trusted SSH transport pinned to GitHub's port 443.
  PULL_TIMEOUT="${CLOUDOPS_PULL_TIMEOUT_SECONDS:-300}"
  if [[ "${CLOUDOPS_GIT_TRANSPORT:-https}" == "ssh" ]]; then
    PULL_CMD=(git -c url."ssh://git@ssh.github.com:443/".insteadOf="https://github.com/")
  else
    PULL_CMD=(git)
  fi
  if ! timeout "$PULL_TIMEOUT" "${PULL_CMD[@]}" -c http.lowSpeedLimit=0 -c http.lowSpeedTime=30 pull --rebase --autostash -q 2>>"$LOGS/_git.log"; then
    log "git pull failed; retrying next cycle"
    LAST_ERROR_CODE="git_pull_failed"
    poll_cloud_vault_once
    append_heartbeat
    sleep "$INTERVAL"
    continue
  fi

  # Cloud Vault read-only tasks are independent of Git push state. A repo audit
  # additionally requires an exact local source SHA in its task input.
  poll_cloud_vault_once

  # Never start another Git task while an earlier local state/commit is uncommitted or unpushed.
  if ! sync_pending_state; then
    LAST_ERROR_CODE="sync_pending"
    append_heartbeat
    sleep "$INTERVAL"
    continue
  fi

  LAST_ERROR_CODE="none"

  # 1) Quarantine any shell task without executing it.
  shopt -s nullglob
  for f in "$TASKS"/*.sh; do
    reject_shell_task "$f"
    CURRENT_TASK_ID="${f##*/}"
    if ! sync_pending_state "runner: permission_denied (shell task rejected): $(basename "$f")"; then
      log "shell rejection local but not yet synchronized; pausing queue: $(basename "$f")"
      break
    fi
  done

  # 2) Run structured tasks through the whitelist executor.
  for f in "$TASKS"/*.json; do
    name="$(basename "$f")"
    # A task is terminal once recorded in either directory. Manual review is
    # required before moving a failed task back into tasks/ for another run.
    if [ -e "$DONE/$name" ] || [ -e "$FAILED/$name" ]; then
      continue
    fi
    CURRENT_TASK_ID="${name%.json}"
    log "starting structured task: $name"
    append_heartbeat 1
    if run_task_with_heartbeat "$f" "$LOGS/${name%.json}.runner.log"; then
      rc=0; state=succeeded
    else
      rc=$?
      if [ "$rc" -eq 2 ]; then state="rejected (permission_denied)"
      elif [ "$rc" -eq 3 ]; then state="rejected (schema_invalid)"
      elif [ "$rc" -eq 4 ]; then state="rejected (dependency_missing)"
      else state="failed (exit=$rc; manual review required)"; fi
    fi
    # permission_denied / schema_invalid tasks are quarantined, not done.
    if [ "$rc" -eq 0 ]; then
      mv "$f" "$DONE/$name"
    else
      mv "$f" "$FAILED/$name"
      [ "$rc" -le 4 ] || LAST_ERROR_CODE="task_failed_rc_$rc"
    fi

    if ! sync_pending_state "runner v2: $state: $name"; then
      log "$state is local but not yet synchronized; pausing queue until retry succeeds: $name"
      break
    fi
    log "$state: $name"
    CURRENT_TASK_ID="none"
    append_heartbeat 1
  done

  CURRENT_TASK_ID="none"
  append_heartbeat
  sleep "$INTERVAL"
done
