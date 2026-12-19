# Runner v2.1 — independent heartbeat and durable outbox

## Scope and safety

This implementation lives on the isolated branch `gpt/runner-v2-1-independent-heartbeat`. It does not modify `main`, start/stop a Runner, consume queue tasks, change task receipts, or deploy services.

## Runner changes

- Heartbeat events are appended locally to `logs/heartbeat.jsonl`.
- The default heartbeat interval is 60 seconds (configurable with `HEARTBEAT_INTERVAL_SECONDS`).
- Before delivery, each event is copied to `logs/heartbeat-outbox/`; the outbox is durable across process restarts.
- `scripts/publish-heartbeat.sh` POSTs one event to `HEARTBEAT_URL` over HTTPS. Optional `HEARTBEAT_TOKEN` is read only from the process environment.
- A failed send leaves the event in the outbox. Retry interval defaults to 60 seconds and is configurable with `HEARTBEAT_RETRY_INTERVAL_SECONDS`.
- Events are removed from the outbox only after a successful 2xx response. The collector deduplicates by `instance_id + heartbeat_at`.
- No endpoint configured means local-only mode. Do not describe that as an independent remote heartbeat.

## Collector implementation

Cloudflare Worker source: `cloudflare/heartbeat-worker.mjs`.
Wrangler config: `cloudflare/wrangler.toml`.

The Worker:
- accepts authenticated POST `/heartbeat`;
- accepts authenticated GET `/status`;
- requires a Bearer token stored as a Cloudflare secret;
- validates heartbeat fields and limits payloads to 16 KiB;
- stores events in a Durable Object ledger and treats repeated event IDs idempotently;
- does not execute task payloads or modify task queues.

Deployment (not performed here):
1. From the repository root, install/use Wrangler and run `wrangler deploy --config cloudflare/wrangler.toml`.
2. Set the collector secret with `wrangler secret put HEARTBEAT_TOKEN --config cloudflare/wrangler.toml`.
3. Configure the Runner service environment with `HEARTBEAT_URL=https://<worker-host>/heartbeat` and the same `HEARTBEAT_TOKEN`.
4. Configure the read-only monitor to GET `https://<worker-host>/status` with the same Bearer token.
5. Verify a test event appears in status before changing the production Runner.

Do not commit the Worker URL or token. No Worker deployment or secret change is authorized/performed by this PR.

## Validation added

- Bash syntax checks for Runner/helper/test scripts.
- Publisher contract tests for HTTPS-only, POST method, environment-only Bearer token, failure propagation, and local retention.
- Runner outbox regression test: success removes event; collector outage retains event; recovery flushes it.
- Node tests for Worker authentication, schema validation, payload limit, append-only storage, duplicate handling, and status retrieval.

## Remaining boundary

This PR repairs the code path but is not yet a live deployment. The Git task queue still depends on successful Git synchronization; task claiming remains paused on pull failure to avoid stale/duplicate execution. The A-share business repository and production Runner remain untouched.
