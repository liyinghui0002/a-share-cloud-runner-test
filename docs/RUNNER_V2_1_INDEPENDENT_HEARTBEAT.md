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


## Current integration checkpoint — 2026-12-19
- Runner v2.1 code is integrated into `main` by PR #10 (merge commit `36b2e7f6b17cd65f0d9757feb94039e3055f1127`). The merge preserves the 300-second configurable slow-link pull recovery and SSH-over-443 option from the preceding mainline.
- Exact-source mirror validation passed on public Hosted Runner Run `50487074745`; source SHA `269433862f9c26cc4becba1e393d060bb38b1262`; eight implementation/test file blob SHAs matched the private source exactly; publisher, outbox recovery, Bash syntax and Worker tests passed (10/10 Worker tests).
- A read-only Cloudflare inventory on public runner Runs `50487901209` and `50488012332` confirmed the existing Cloudflare API token is active and account ID format is valid. Current resource counts: Workers **0**, D1 **0**.
- The public runner repository does **not** have a `HEARTBEAT_TOKEN` Actions secret. This does not prove whether the private `cloudops-control` repository has one. No token value is stored in this repository or exposed in logs.
- Manual deployment workflow added: `.github/workflows/deploy-heartbeat-collector.yml`. It requires an explicit `confirm_production_deploy=true`, Cloudflare edit-capable `CF_API_TOKEN`, `CF_ACCOUNT_ID`, and a `HEARTBEAT_TOKEN` secret of at least 32 characters. It deploys the Worker/SQLite Durable Object and sets the token as a Cloudflare secret; it does not create D1.
- The same `HEARTBEAT_TOKEN` must also be configured in the CloudOps Runner service environment, with `HEARTBEAT_URL=https://<worker-host>/heartbeat`. The current tool connection cannot dispatch this manual workflow or write GitHub Actions secrets, and cannot alter the remote cloud computer's service environment.
- Until a deployment receipt exists and a real remote heartbeat is read back from the authenticated `/status` endpoint, remote independent heartbeat remains **not active**. The Runner has not been restarted or switched; `MY-TASK-002` remains untouched.


## Superseding integration update — Cloud Vault D1 heartbeat and read-only task intake (2026-12-19)
- The earlier mainline checkpoint above records the standalone Worker/DO fallback and remains historical. The preferred shared path is now the already-integrated Cloud Vault D1 Worker, avoiding a second collector service.
- When `CLOUD_VAULT_BASE_URL` is configured, heartbeat JSONL and outbox live under gitignored `.cloudops-local/`; they are not committed/pushed with the task queue. The default cadence is 60 seconds.
- `scripts/publish-cloud-vault-heartbeat.py` signs `POST /v1/heartbeat` with the dedicated agent HMAC identity, then signs `GET /v1/events/{event_id}` and verifies the canonical record hash before the outbox event is removed.
- Required environment: `CLOUD_VAULT_BASE_URL`, `CLOUD_VAULT_AGENT_ID`, `CLOUD_VAULT_AGENT_SECRET`. The secret must be provisioned as a platform secret and never placed in Git/logs.
- Legacy standalone collector mode remains optional via `HEARTBEAT_URL` + `HEARTBEAT_TOKEN`; it is not the preferred path. Without any remote endpoint, the Runner preserves the Git-visible `logs/heartbeat.jsonl` fallback and defaults to 300 seconds, avoiding a fivefold increase in Git push traffic on slow links.
- A failed send leaves the event in `.cloudops-local/heartbeat-outbox/`; retry interval defaults to 60 seconds. Events are removed only after authenticated remote readback is verified.

### Cloud Vault read-only task intake
- When `CLOUD_VAULT_BASE_URL`, `CLOUD_VAULT_AGENT_ID`, and `CLOUD_VAULT_AGENT_SECRET` are provisioned, the Runner polls the shared D1 queue every 60 seconds for only `readonly_probe`, `log_summary`, and `repo_readonly_audit` under `runtime_adapters` scope.
- It transforms structured inputs into the existing `execute-task.sh` schema and fixed `task-types/*.sh` executors. No task-supplied shell, script, patch, or repository-write payload is accepted.
- `repo_readonly_audit` additionally requires an exact `required_source_sha` matching the local checkout; when Git pull fails, stale-source audits are rejected while host-local read-only probes/log summaries may still proceed.
- Completion/failure is posted through the Cloud Vault lease API, then task status and append-only event history are independently read back. Lease tokens stay in process memory and are never logged.
- The CloudOps identity needs only `runtime_adapters` and `agent_identity_heartbeat`; it must not receive `task_dispatch`. Task creation remains a separate master-brain dispatcher identity.

### Slow-link compatibility
- This rebase retains current main's 300-second `CLOUDOPS_PULL_TIMEOUT_SECONDS` default, disables Git low-speed abort, and supports optional trusted SSH transport pinned to `ssh.github.com:443`.
- The local heartbeat/outbox is deliberately excluded from Git synchronization when an HTTPS endpoint is configured. This prevents a 60-second heartbeat cadence from causing a 60-second Git commit/push cycle.
- If the remote endpoint is unavailable, the outbox persists locally and task execution still follows the existing Git pull/push fail-closed safety gate.

### Activation boundary
- The Cloud Vault task runtime and the three fixed read-only task types are integrated in `ai-cloud-workstation/main`.
- This Runner PR adds the client/poller adapter only. It does not configure CloudOps agent credentials, deploy the Cloudflare Worker/D1, or switch the remote cloud computer.
- Until a deployment receipt and independent remote heartbeat/task receipt are read back, CloudOps remains `not active`; `MY-TASK-002` remains untouched and is not duplicated into the new queue.

 
### Runner process identity continuity
- The parent `runner.sh` exports its stable per-process `CLOUDOPS_RUNNER_INSTANCE_ID` and `CLOUDOPS_RUNNER_PROCESS_STARTED_AT` to short-lived Cloud Vault poller subprocesses.
- Poller heartbeats reuse those values rather than resetting process start time on every poll; the event's queue counts are read from the local `tasks/`, `done/`, and `failed/` directories instead of being hard-coded to zero.
- If the poller is run standalone without parent metadata, it uses a validated fallback identity and current time. No credentials are included in the heartbeat event.

 
### Queue count read failures are explicit, never false zeroes
- A genuinely missing local `tasks/`, `done/`, or `failed/` directory is reported as an empty count (0).
- A permission or I/O error produces a null count, `queue_counts_available=false`, `queue_counts_scope=local_git_queue`, and sanitized `last_error_code=queue_count_unavailable`.
- The Worker accepts null queue values only when the explicit availability flag and error code agree. Legacy clients with integer counts remain compatible.
- The preferred Cloud Vault D1 publisher now preserves these explicit null counts and the availability/scope flags inside the authenticated heartbeat `detail` JSON. It rejects unmarked nulls and inconsistent availability metadata before sending; this keeps the D1 path consistent with the standalone collector schema.
- This prevents unreadable directories from being misreported as an empty queue.


## Independent A-share workflow schedule sync audit — 2026-12-21

- The public runner repository default branch is `main`; the independent A-share workflows and their `on.schedule` definitions are present on that branch, and GitHub reports the workflows as `active`.
- The Actions API currently shows 34 `schedule` runs, but the latest is the legacy `ashare-runtime.yml` run at 2026-12-21T02:24:30Z. No schedule-triggered run is yet recorded for the newly split independent business workflows. Their `active` state must not be mistaken for successful scheduled execution.
- A-share workflows remain independently scheduled; this audit does not restore central dispatch, add shared dependencies, or change any business cron.
- This documentation-only commit is a default-branch activity intended to prompt GitHub Actions schedule synchronization. It changes no runtime code, source pin, secret, task queue, business workflow, or production data.
- Validation still required: observe a real `schedule` event for each independent workflow, then verify its terminal job and business receipt/data freshness. GitHub documents that scheduled runs can be delayed or dropped under load, and that schedule only runs from the default branch. Reference: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows.
