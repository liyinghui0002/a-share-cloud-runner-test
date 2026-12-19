# GPT ↔ Cloud Vault Heartbeat — acceptance and deployment record

**Status as of 2026-12-18:** REST Worker/D1 adapter implemented in an isolated branch. The public Runner executed the current 16-test suite successfully (Run `50111724543`, Job `154510194118`, source SHA `85dcfbd5891f13c6cf4bcd08b97cafb2844c0753`; 16 passed, 0 failed). Cloudflare deployment, production credentials, live service heartbeat, MCP endpoint compatibility, and direct ChatGPT integration are not completed.

## Separation boundary

- This service belongs to `liyinghui0002/ai-cloud-workstation`.
- It contains shared transport, authentication, heartbeat, event storage, and routing metadata only.
- It does not import, copy, execute, or change A-share strategy code.
- The 18 registered module IDs are routing names for independent logical boxes. A-share business decisions and their native module implementations remain in `a-share-independent-system`.
- The prior Python L2 reference implementation remains untouched on the A-share feature branch `work/strategy-feature-framework-20261216`; its historical test receipts are not reused as proof of this new Worker adapter.
- Heartbeats are observability only. `business_gate` is always false and no business module may depend on heartbeat availability.

## MCP compatibility

The REST `/v1/*` interface is not itself a ChatGPT-compatible MCP server. The separate adapter requirements, protocol versions, authentication boundary, proposed tool surface, and acceptance tests are recorded in [`MCP_COMPATIBILITY.md`](./MCP_COMPATIBILITY.md). No MCP endpoint is implemented yet. Do not describe this Worker as directly connectable to ChatGPT until the MCP endpoint passes protocol and authentication tests.

## Runtime design

1. Cloudflare Worker exposes `GET /healthz`, `GET /v1/handshake`, `POST /v1/events`, `GET /v1/events/{event_id}`, and `POST /v1/heartbeat`.
2. D1 stores module-scoped event records, a central event index, replay nonces, and append-only service heartbeat events.
3. Each agent has its own HMAC-SHA256 secret and explicit module allowlist, stored as the Worker secret `SOLUTION_BOX_AGENT_KEYS`.
4. Each authenticated request signs `METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256(BODY)`. Timestamp skew defaults to ±300 seconds; each nonce is one-use.
5. Event record and index writes run in one D1 batch. The index starts as `received`; only after separate record/index readback and canonical SHA-256 verification is it advanced to `readback_verified`.
6. Event retries reuse the same event/idempotency identity with a fresh nonce. Identical retries return `duplicate`; conflicting content returns 409 and never overwrites the original.
7. `POST /v1/heartbeat` always routes to `agent_identity_heartbeat`. `GET /v1/handshake` returns the agent's allowed modules and latest heartbeat for startup reconciliation.
8. A Cloudflare Cron Trigger (`* * * * *`, UTC) appends a service heartbeat once per minute and prunes nonce records older than seven days. It proves only that the Worker scheduled handler ran; it does not prove GPT is active or wake a dormant GPT session.

## Local and public-runner verification

Cloud Vault Worker/SQLite suite:
- Command: `cd cloud-vault && node --test tests/worker.test.mjs`
- Public Runner Run `50121627389`, Job `154545017594`.
- Result: **16 tests passed, 0 failed**.
- Coverage includes heartbeat freshness/idempotency, authenticated event write/readback and canonical hash, nonce replay rejection, module allowlist/prototype-property rejection, secret-like content rejection, atomic rollback, and business-gate isolation.

Automatic governance suite:
- Command: `node --test governance/tests/*.test.mjs`
- Same Run/Job: **11 tests passed, 0 failed**.
- Covers success/failure/partial event capture, idempotency, secret redaction, append-only history, separate generated error/success archives, and recurrence analysis.

Cross-run archive verification:
- The public workflow restored 9 historical events, merged the current event for a 10-event ledger, and skipped 0 malformed rows.
- Artifact `17147277394` (SHA-256 `3b0c428420f730c53c3fc762db6b481e6ca6f3ccc0d41e64256b9192a4514c51`) contains five files: `outcomes.jsonl`, `AUTO_OUTCOME_INDEX.md`, `LEARNING_REVIEW.md`, `AUTO_ERROR_CASES.md`, and `AUTO_SUCCESS_CASES.md`.
- The generated error/partial archive contains 5 cases; the generated success archive contains 5 cases. The learning report detected two repeated failures and a later success candidate.
- Artifacts are retained for 90 days; the workflow reads at most the latest 25 matching artifacts. This is a rolling history window, not permanent storage.
- The workflow was restored to `workflow_dispatch` only after validation; the one-time marker was deleted and verified absent.

These results prove the code/test and the connected public-runner workflow only. They do not prove Cloudflare production deployment or automatic capture from unrelated repositories and ChatGPT conversations.

## Automated outcome archive and learning boundary

The separate `governance/` module records structured `success` / `failure` / `partial` outcomes with redaction and idempotency, generates separate machine-readable error and success case files, and detects repeated failure/recovery patterns from the rolling artifact history. It deliberately does not infer root cause or overwrite the curated `ERROR_BOX.md` / `SUCCESS_CASES.md`; those require evidence review before promotion. Current integration is limited to this Cloud Vault validation workflow.

## Deployment state — not executed

- No D1 database has been created or modified.
- No Worker has been deployed.
- No production HTTPS endpoint exists.
- No production agent secret has been generated or installed.
- The previously authorized Cloudflare token is read-only and cannot create/deploy Worker or D1 resources. Do not broaden its permissions without explicit approval.
- `wrangler.toml` deliberately contains a placeholder D1 database ID until an approved D1 resource exists.

Deployment acceptance sequence:

1. Explicitly approve creation of one D1 database and one Worker in the existing Cloudflare account.
2. Use a separate narrowly scoped deployment credential (Workers Scripts Edit + D1 Edit for the target account only); never place it in source, chat or logs.
3. Create D1, record its database ID, apply `migrations/0001_init.sql`, and set the Worker secret `SOLUTION_BOX_AGENT_KEYS` with separate random keys and least-privilege module lists.
4. Deploy the Worker with the one-minute Cron Trigger.
5. Verify `/healthz` returns `ok` after a scheduled invocation; verify the Cron event in Cloudflare's event history.
6. Submit a test event and heartbeat using a dedicated test identity; perform separate authenticated GET readback and verify matching event IDs/hashes.
7. Verify replay rejection, duplicate retry, cross-scope denial, tamper detection, and readback after Worker redeployment.
8. Only then mark the service operational and provision the GPT/other-agent production identity.

## ChatGPT connection boundary

A deployed HTTPS endpoint does not itself make ChatGPT call it. The active ChatGPT Free account currently has the connected GitHub integration, which can read/write the private `ai-cloud-workstation` repository during an active session; it does not automatically invoke this Worker API.

Current OpenAI product documentation says:
- custom MCP server connections are available to ChatGPT Business and Enterprise/Edu workspaces, not personal Free accounts; setup is currently web-only, not available in the Android/iOS mobile app;
- ChatGPT Sites is available on Plus/Pro and eligible Business/Enterprise workspaces, not Free; Sites can host an MCP plugin where available;
- Dots (the always-on agent) are available on eligible Plus/Pro and managed workspace plans, not Free.

Therefore this branch prepares the service and its handshake contract, but direct GPT-to-Worker calls and background GPT continuity remain unverified/unavailable on the current Free account. A regular active GPT session can still use the existing GitHub connection for repository readback and event archival; that is not a platform-level automatic startup hook.

## Free-tier sizing reference

Cloudflare's current published limits list Workers Free at 100,000 requests/day and 10 ms CPU per invocation, and D1 Free at 5 million rows read/day, 100,000 rows written/day, and 5 GB total account storage. One service heartbeat per minute plus a small number of agent heartbeats is expected to fit comfortably, but actual row/CPU usage must be measured after deployment. Free-tier limits are enforced and can pause queries/invocations until reset; do not assume unlimited service.

## Source references

- Prior protocol contract: `liyinghui0002/a-share-independent-system/docs/SOLUTION_BOX_HTTP_INTAKE.md` and `docs/SOLUTION_BOX_REGISTRY.md` on branch `work/strategy-feature-framework-20261216` (reference only; no source files changed there in this task).
- Cloudflare D1 batch semantics: https://developers.cloudflare.com/d1/worker-api/d1-database/
- Cloudflare Workers secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare D1 pricing/limits: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers/
- OpenAI custom MCP availability: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- OpenAI ChatGPT Sites availability: https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
- OpenAI Dots availability: https://help.openai.com/en/articles/20001530-getting-started-with-your-dot


## Cross-AI startup bootstrap extension — verified in code/tests, not deployed

- Added `cloud-vault/AI_AGENT_BOOTSTRAP.md` describing the complete client lifecycle: authenticated handshake, required document retrieval, Git blob SHA verification, agent heartbeat, evidence event append, remote readback, and cautious lesson promotion.
- Extended authenticated `GET /v1/handshake` with manifest version `2026-12-18.3`, the canonical document list and exact Git blob SHAs, required startup sequence, heartbeat interval/stale threshold, learning policy, and explicit A-share non-interference flags.
- Added the current `AI_WORK_METHOD.md` startup rule: connected clients must handshake, read and SHA-verify the manifest documents, send lifecycle heartbeats, and append evidence-backed outcomes. If the vault is unavailable, the client continues from locally authorized project records and may sync later; business execution is never gated.
- Public Runner final validation: Run `50111724543`, Job `154861488291`; exact private source SHA `5f1d3578b4bc52d360e8ae76b29df7c7e8b16a67`; Node syntax check passed; **17 tests passed, 0 failed**; SSH cleanup and post-job cleanup passed.
- The new test specifically verifies manifest version, required method/bootstrap document entries, SHA format, startup readback step, heartbeat policy, and that A-share gating is explicitly false.
- This proves the Worker handshake contract and local SQLite behavior on the tested source revision. It does not prove a deployed Cloudflare service, live D1, production agent identities, automatic retrieval by unrelated AI clients, direct ChatGPT connection, or dormant GPT wake-up.
- Deployment and production identity provisioning remain unexecuted and require separate approval. The service Cron heartbeat remains distinct from an AI agent heartbeat.


## Reusable AI bootstrap client — final hosted validation

- Reference adapter: cloud-vault/client/agent-bootstrap.mjs.
- bootstrapAgent() performs signed handshake, reads private required documents through the caller's GitHub Contents:read permission, independently verifies Git blob SHA, returns verified contents in memory and posts an agent heartbeat.
- appendLearningEvent() requires ai_learning_core scope, appends with a stable idempotency key, performs a separate signed GET and verifies the canonical record hash.
- Incomplete GitHub access or stale document hashes are returned as bootstrap_incomplete; an online heartbeat still reports the incomplete state. The client does not claim the agent has learned documents it could not verify.
- Final Public Runner validation: Run 50111724543 / Job 154877136807; exact private source SHA aa77ef0b2f104a65c998193698945f7bae13a95f; Node 22 syntax check passed; **17 tests passed, 0 failed**; SSH cleanup and post-job cleanup passed.
- This is a reusable adapter for an already-active AI runtime. It does not start or wake a dormant GPT, does not train model weights, and does not deploy Cloudflare Worker/D1 or production credentials.


## Periodic active-agent heartbeat sender — final validation

- Added sendAgentHeartbeat() to the reusable Node.js client. An already-running host can call it at session/task transitions and on its own 300-second interval, using only Worker-supported statuses: online, idle, working, stopping.
- bootstrapAgent() uses the same signed sender for its initial online receipt. Invalid status values are rejected before network I/O.
- Final Public Runner validation: Run 50111724543 / Job 154878104092; exact private source SHA 9977a5c9ee7973d2de775fd77b5e7a49ce6880f7; Node 22 syntax check passed; **17 tests passed, 0 failed**; SSH and post-job cleanup passed.
- This reports an active agent runtime only. No timer is installed in ChatGPT itself, no dormant GPT is woken, and no production service is deployed.


## Registered multi-AI identity attribution — implementation under validation

- Added owner-provisioned `display_name` to each `SOLUTION_BOX_AGENT_KEYS` identity (examples: 豆包, 小艺, ChatGPT).
- The authenticated handshake returns the registered `agent_name`; the active reference client exposes it in its bootstrap result.
- The Worker attaches the registered name to heartbeat and learning-event records. It rejects a caller attempting to claim a different registered name.
- `agent_id`, human-readable agent name, provider, model ID and model version remain separate fields. Independent AI/model outputs are stored as attributable evidence, not merged into a false consensus.
- Added tests for handshake name, automatic event attribution and spoof rejection. These tests must pass on the exact source SHA before this increment is accepted.
- This remains an isolated feature branch. No Worker/D1 production deployment, production agent credential creation, MCP endpoint, or public write endpoint has been performed. A public read-only onboarding page is separate from authenticated record submission.


## Security acceptance — external AI cannot modify project programs

- External credentials default to `external_collaborator`.
- Credential loading rejects an external identity if it is granted any business module; only `ai_learning_core`, `agent_identity_heartbeat`, and `network_intake_sync` are permitted.
- The external route surface remains append-only event intake, scoped event readback, handshake and heartbeat; no arbitrary file/repository write route exists.
- A learning record is advisory evidence only. Promotion to code/config/rules requires a separate owner-authorized internal change, review, tests and readback.
- Tests cover rejection of business-module scopes and preserve heartbeat identity attribution.
- No production credentials, Worker/D1 deployment, public write endpoint, or GitHub write grant was created by this branch.


The Worker additionally rejects unknown event fields; the accepted payload is a fixed structured-learning schema, not a general file, patch, repository path, shell command, or code-upload format. No submitted text is executed.

## Per-agent inbox read isolation — code added, hosted test pending

- Security review found that event readback checked only the caller's module allowlist. Two external agents provisioned for the same intake module could therefore read each other's event records if they obtained an event ID.
- getEvent now checks both module authorization and the authenticated agent_id stored on the index row. A cross-agent read returns the same 404 response as an unknown event, avoiding an event-existence oracle.
- Added a regression test where a second registered agent has the same allowed module list but cannot read the first agent's record.
- Exact code/test updates: source commit dc775d2fcb3136329ed9032f227db0a2ab48a337; test commit 08801564d9664c3577b2674afd45b8ceb467b2af.
- Readback of both updated files succeeded. No hosted run/check is attached to the latest PR head yet; this security fix is not accepted until the exact head passes the isolated Cloud Vault suite.
- This change does not grant new permissions, alter A-share strategy code, or deploy Worker/D1.


## Manifest/test synchronization follow-up — 2026-12-18

- Worker manifest advanced to `2026-12-18.11`.
- The previously stale test assertion (`2026-12-18.7`) was corrected and then synchronized to `2026-12-18.11`.
- All 10 required-document blob SHAs plus the reference-client blob SHA were independently read back from this exact branch and matched the manifest before the error archive was appended; the changed `ERROR_BOX.md` digest was then propagated into the manifest.
- Exact writes: error archive commit `0c2f331ae56ddb8f5b1c774445bebe7886cf0760`; Worker manifest commit `2a85fbb3d9632ecd0e53c77598304c9126dd13ee`; test assertion commit `6c9b25ed7febaa9ba68ac3c29ab3205e63376317`.
- Validation boundary: source/test files were read back, but Node tests and the public Runner have not run against the resulting head. The existing public validation workflow is manual-only (`workflow_dispatch`); no dispatch action is available in this connected toolset. No alternate runner or Xiaoyi queue was touched.


## Agent heartbeat receipt verification — implementation added, hosted validation pending

- The reference client `sendAgentHeartbeat()` now performs a separately signed GET of the heartbeat event after POST, verifies the returned canonical record hash and requires `readback_verified=true` before returning success.
- `bootstrapAgent()` inherits this stronger behavior because its initial liveness receipt uses the same sender.
- Added fixture coverage for the POST→authenticated GET sequence and readback result.
- Updated the bootstrap protocol document and manifest version to `2026-12-18.12`; manifest reference-client blob SHA is synchronized to the updated client.
- This closes a client-side evidence gap: previously the Worker internally marked the record readback-verified, but the client trusted the POST response without independently reading the heartbeat back.
- Exact implementation commits: client `5dfd1300ff414da1be6001596fc7fab7d452d10f`; client tests `721e1294b25637fca9c521ed2077ce7e8b1a05c8`; protocol doc `58fc09892c10df9c2649ea3299919dd762c23bfc`; Worker manifest `6ebbc43a915b70c5994103e73611e41c58530593`; manifest test `b060d9ca5314c2eb3280e629ae08a2c0a3d38954`.
- Validation boundary: source and tests have been written, but Node 22 tests and the public Runner have not executed against the latest exact branch head. The PR remains Draft and no Worker/D1 deployment or production heartbeat has been started.

- Added a negative regression case that simulates a mismatched heartbeat readback hash; the client must reject it with `heartbeat_remote_readback_hash_mismatch`. Test commit: `e9c7e353874d77d28377d41cae4a2294ff480199`.


## 2026-12-18 independent follow-up — exact-head validation gap and runner correction

- Re-read private PR #48 and its exact head: `f6642ecd46a853809444b3da566744a02d7b066c`. It remains Draft/Open and is not merged.
- The latest public-runner activity observed during this review was isolated environment probe Run `50212413957`, Job `154859921594`, public runner commit `aeef6d5ef8b5343cd16d74cf8fcc723e65b4bd23`; it completed successfully in approximately five seconds. This is not a Cloud Vault validation and does not prove the private source tests passed. No public-runner jobs were in progress at the time of inspection.
- The exact private head `f6642ecd46a853809444b3da566744a02d7b066c` has no Actions check runs and no commit statuses. Hosted Node 22 validation is still pending.
- Root cause found in the public Runner validation workflow: `.github/workflows/gpt-cloud-vault-validation.yml` ran `node --check src/index.js` and `node --test tests/worker.test.mjs`, but omitted syntax validation and tests for the newly added reference client `cloud-vault/client/agent-bootstrap.mjs` / `tests/agent-bootstrap.test.mjs`. Its default source ref also pointed to the prior heartbeat branch rather than this identity/bootstrap feature branch.
- Corrective action completed on the existing public Runner Draft PR #1 branch `docs/public-ai-collaboration-onboarding-20261218`: updated the manual-only validation workflow to default to `feat/public-ai-onboarding-agent-identity-20261218`, run `node --check client/agent-bootstrap.mjs`, and execute `node --test tests/agent-bootstrap.test.mjs` as a separately reported required test suite. The workflow outcome now treats client-test failure as failure and records the client suite result. No changes were made to public `main`, no workflow was dispatched, and no secret/permission was changed.
- Public Runner workflow correction commit: `0a62928de7cd2ff0d31b19e5610faae5654f9a02`; new workflow blob SHA: `21ef2e6c5eda8904b2aeefc948b2f7e50baa5387`. Exact content was read back after the write. Public PR #1 remains Draft/Open and unmerged.
- Important acceptance boundary: until PR #1 is merged or an equivalent reviewed workflow is available on public `main`, the currently active Actions workflow page still serves the old validator. The improved workflow exists only on the draft branch. Do not claim the new client suite has run in CI. The active manual workflow can still be used for the A-share provider-smoke task, but that is a different workflow and different acceptance scope.
- Next validation sequence: (1) keep both PRs draft; (2) when an authorized manual run is performed, record exact private source SHA and run/job IDs; (3) verify client, Worker/SQLite, and governance suites independently; (4) only after hosted tests pass consider deployment approval. No Worker/D1 deployment, production credential, always-on launcher, or ChatGPT direct integration was created.


- At the first final readback, before this last acceptance-only documentation update, private PR #48 head was `46ed0eb22900b2c2ce4c51924ea2325738a215a4` (Draft/Open, unmerged). This final update changes only this acceptance record, not application code or the bootstrap manifest. The resulting PR head was separately read back after the write. The manifest remains `2026-12-18.12`; all 11 unique required-document/reference-client Git blob SHAs match the branch contents (11/11). The public validation workflow fix remains on public PR #1 head `0a62928de7cd2ff0d31b19e5610faae5654f9a02` (Draft/Open, unmerged).


## 2026-12-18 follow-up — heartbeat identifier robustness

- Code review found that the reference client embedded the caller-provided `session_id` inside `heartbeat_id`, while the Worker restricts event IDs to 1–128 safe identifier characters. A long or path-like but otherwise valid session label could therefore cause a valid heartbeat to be rejected.
- Corrected the client to generate an independent UUID-based heartbeat event ID; the original session ID remains separately recorded. The fake Worker fixture now enforces the production event-ID regex, and the active-session heartbeat test uses a 167-character path-like session label to cover the regression.
- Updated `AI_AGENT_BOOTSTRAP.md`, advanced manifest version to `2026-12-18.13`, and synchronized both the protocol-document SHA and reference-client SHA. Worker manifest test assertion updated to `.13`.
- Exact commits: client `c823c98dd70768814bbb66be40685a633c453481`; client regression test `4d79aaa628b677e5109c777379efe396d06e0928`; protocol doc `ceafb113eb687497560984f06585f4ee3ca85fa1`; manifest and test synchronization follow below after readback.
- Validation boundary: source, test, protocol and manifest changes are written to the isolated feature branch and require exact-head Node 22/public Runner validation. No A-share files, public `main`, Worker/D1 deployment, production credentials or Xiaoyi queue were touched.


## Final readback — heartbeat identifier robustness increment

- Latest private PR #48 head: `e5ec93b7a9b572eb4a20ed4ed9b5ad3450091bab`; PR remains Draft/Open and unmerged.
- Manifest version: `2026-12-18.14`. All 10 required documents plus the reference client were independently fetched from this exact branch and matched their manifest Git blob SHAs (11/11).
- Regression fixture now enforces the Worker event-ID format and exercises a long path-like session label. The client uses an independent UUID heartbeat ID; the session label remains separately recorded.
- The defect and remediation were appended to `ERROR_BOX.md` as `ERR-2026-12-18-CLOUD-VAULT-HEARTBEAT-ID-001` and indexed in `FAILURE_INDEX.md`; both are included in the manifest and their SHAs match.
- Validation boundary: exact-head source/test/docs readback is verified; Node 22 execution, Worker/SQLite suite, governance suite, and public Runner run remain pending. The improved public workflow is still only on public Draft PR #1 and not on public `main`; no manual dispatch was available in the connected GitHub toolset. No production deployment or credentials were created.


## Final readback — validation workflow issue archive

- Private PR #48 latest HEAD: `5875df88bb09b67fb82c1bbd459be126258042c2` (Draft/Open, unmerged).
- Bootstrap manifest: `2026-12-18.15`; all 10 required documents plus reference client match their current branch Git blob SHAs (11/11).
- The two newly recorded issue entries are present in `ERROR_BOX.md` and `FAILURE_INDEX.md`: `ERR-2026-12-18-CLOUD-VAULT-HEARTBEAT-ID-001` and `ERR-2026-12-18-CLOUD-VAULT-VALIDATION-WORKFLOW-002`.
- Worker manifest test assertion is synchronized to `2026-12-18.15`.
- Tests have not been executed on this final HEAD. The public workflow fix remains in Draft PR #1 and not public main; exact-head hosted validation is still pending.



## Cross-agent read-only observer (new isolated proposal, 2026-12-20)

Cloud Vault already stamps `received_at` on HMAC heartbeat events and exposes the caller's own latest heartbeat through `GET /v1/handshake`. It intentionally does not let one ordinary agent inspect another agent's private records. The new `GET /v1/agents/heartbeats?limit=100` route adds a narrowly scoped, read-only view for an explicitly provisioned internal observer identity.

- Required credential: `access_class: internal_service` and module `agent_registry_read`.
- `agent_registry_read` is a permission scope only; it is not an event-writing module. `POST /v1/events` rejects attempts to write to it.
- External collaborator credentials cannot receive this scope.
- Output is minimized: agent ID/name, session, provider/model, status, event time, server receive time, age calculations, clock delta and freshness. It omits free-form detail/context, secrets, task payloads and business data.
- Freshness: `fresh` only when both event and receive ages are within 180 seconds and event-to-receipt clock delta is within ±120 seconds; otherwise `stale` or `clock_skew`.
- Limit is 1–200, default 100. Response includes server_time and read_only=true.
- No credential or production secret is provisioned by this PR. Owner must separately grant this scope to a dedicated observer identity after review.

This is code-level proposal only until exact-HEAD tests pass, PR is accepted, Worker/D1 are deployed and an authorized observer credential is provisioned.