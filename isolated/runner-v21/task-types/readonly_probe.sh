#!/usr/bin/env bash
# task-type: readonly_probe — zero-side-effect environment probe.
# stdin: {"task_id","task_type","params",...}; arg1: repo_root
# Writes nothing except stdout. Reads only: env, uname, repo HEAD, free disk.
set -euo pipefail
REPO="${1:?repo_root}"
echo "instance: host=$(hostname) pid=$$"
echo "started: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo "uname: $(uname -srmo)"
echo "runner_head: $(git -C "$REPO" rev-parse HEAD 2>/dev/null || echo unknown)"
echo "runner_branch: $(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
echo "disk_free_kb: $(df -Pk "$REPO" 2>/dev/null | awk 'NR==2{print $4}')"
echo "probe: no side effects — read-only environment snapshot complete"
