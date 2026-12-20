#!/usr/bin/env bash
# Publish one already-persisted JSONL heartbeat event to the independent collector.
# Exit nonzero on delivery failure; caller must retain the local event/outbox.
set -euo pipefail
event_file="${1:?usage: publish-heartbeat.sh <json-event-file>}"
if [ -n "${CLOUD_VAULT_BASE_URL:-}" ]; then
  script_dir="$(cd "$(dirname "$0")" && pwd)"
  exec python3 "$script_dir/publish-cloud-vault-heartbeat.py" "$event_file"
fi
url="${HEARTBEAT_URL:-}"
[ -n "$url" ] || exit 0
case "$url" in
  https://*) ;;
  *) echo "HEARTBEAT_URL must use HTTPS" >&2; exit 2 ;;
esac
[ -s "$event_file" ] || { echo "heartbeat event file is empty" >&2; exit 3; }
token="${HEARTBEAT_TOKEN:-}"
[ -n "$token" ] || { echo "HEARTBEAT_TOKEN is required when HEARTBEAT_URL is set" >&2; exit 4; }
headers=(-H "Content-Type: application/json" -H "Authorization: Bearer $token")
# Do not print request headers, URL, response body, or token to logs.
curl -fsS --connect-timeout 3 --max-time 5 --request POST "${headers[@]}" \
  --data-binary "@$event_file" "$url" >/dev/null
