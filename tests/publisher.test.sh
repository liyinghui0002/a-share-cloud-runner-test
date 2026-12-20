#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"
cat > "$TMP/bin/curl" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$CURL_ARGS_FILE"
exit "${CURL_EXIT_CODE:-0}"
MOCK
chmod +x "$TMP/bin/curl"
printf '%s\n' '{"kind":"heartbeat","instance_id":"test","heartbeat_at":"2026-12-19T00:00:00Z","queue":{"pending":0,"done":0,"failed":0}}' > "$TMP/event.json"
export PATH="$TMP/bin:$PATH" CURL_ARGS_FILE="$TMP/args"
HEARTBEAT_URL="https://collector.example/heartbeat" HEARTBEAT_TOKEN="never-log-this" bash "$ROOT/scripts/publish-heartbeat.sh" "$TMP/event.json"
grep -Fx -- "--request" "$TMP/args" >/dev/null
grep -Fx -- "POST" "$TMP/args" >/dev/null
grep -Fx -- "Authorization: Bearer never-log-this" "$TMP/args" >/dev/null
grep -Fx -- "https://collector.example/heartbeat" "$TMP/args" >/dev/null
if HEARTBEAT_URL="http://collector.example/heartbeat" bash "$ROOT/scripts/publish-heartbeat.sh" "$TMP/event.json" 2>/dev/null; then
  echo "HTTP endpoint was not rejected" >&2; exit 1
fi
if HEARTBEAT_URL="https://collector.example/heartbeat" CURL_EXIT_CODE=28 bash "$ROOT/scripts/publish-heartbeat.sh" "$TMP/event.json" >/dev/null 2>&1; then
  echo "curl failure was not propagated" >&2; exit 1
fi
test -s "$TMP/event.json"
echo "publisher tests passed"

# A configured remote endpoint must never silently send without its bearer token.
: > "$TMP/args"
if HEARTBEAT_URL="https://collector.example/heartbeat" HEARTBEAT_TOKEN="" bash "$ROOT/scripts/publish-heartbeat.sh" "$TMP/event.json" >/dev/null 2>&1; then
  echo "missing heartbeat token was not rejected" >&2; exit 1
fi
test ! -s "$TMP/args"
