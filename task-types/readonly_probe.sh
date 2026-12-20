#!/usr/bin/env bash
# public readonly_probe — public-safe, non-identifying environment receipt.
# Never prints hostnames, PIDs, disk details, environment variables or credentials.
set -euo pipefail
REPO="${1:?repo_root}"
echo "probe=ok"
echo "runner_commit=$(git -C "$REPO" rev-parse HEAD 2>/dev/null || echo unknown)"
echo "runner_branch=$(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
echo "completed_at=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
