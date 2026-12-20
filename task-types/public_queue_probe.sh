#!/usr/bin/env bash
# public_queue_probe — minimal public-safe proof that the public task queue was consumed.
# Emits no hostname, PID, environment variables, disk details, credentials, or private paths.
set -euo pipefail
REPO="${1:?repo_root}"
TASK_ID="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["task_id"])')"
echo "task_id=$TASK_ID"
echo "task_type=public_queue_probe"
echo "public_queue_probe=ok"
echo "runner_commit=$(git -C "$REPO" rev-parse HEAD)"
echo "completed_at=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
