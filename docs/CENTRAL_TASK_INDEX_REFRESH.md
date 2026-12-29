# Central task-index public-runner refresh

## Architecture

The private central repository remains the authority for task cards and governance. The public `a-share-cloud-runner-test` repository provides the scheduled execution plane because the private central Actions runner has repeatedly failed before runner assignment.

The workflow runs every 15 minutes and supports a manual preview. Its feature branch also has a push-only exact-source validation job that reuses the existing read-only `GPT_CLOUD_VAULT_DEPLOY_KEY`; it does not modify the shared `governance-exact-ref-validation.yml` workflow or `validation/request.txt` used by other open validation PRs. It checks out the private central repository using a short-lived read token, refreshes:
1. GitHub Issues into parked task cards (`active-task-index.json`);
2. Pull request metadata and Actions run activity into a separate `operational-activity.json`;
3. sanitized xiaoyi notification outbox receipt counts by status/channel/day, without message content, recipients, message IDs or provider responses. Provider `accepted` is not proof of device receipt;
4. generate the managed summary block in `TASK_SYSTEM_PROGRESS_BOARD.md` for preview only; writeback is deferred while Draft PR #191 owns that shared file.

It never converts PRs or workflow runs into task cards. It never interprets a successful workflow as proof of report generation, notification acceptance or device delivery.

## Required GitHub Apps and encrypted secrets

Create two dedicated GitHub Apps. Store each App's Client ID as a repository variable (not the numeric App ID). Preferred authentication is OIDC workload federation using the current v3 token action; a private-key secret is an optional fallback only. Do not reuse the ChatGPT Codex connector installation: its platform token is not exposed as an Actions secret and cannot be used as one.

### Read-only inventory App

Install only on these repositories:
- `liyinghui0002/ai-cloud-workstation`
- `liyinghui0002/cloudops-control`
- `liyinghui0002/a-share-cloud-runner-test`
- `liyinghui0002/xiaoyi-astock`

Grant only:
- Contents: read
- Issues: read
- Pull requests: read
- Actions: read

Add repository variable `TASK_INDEX_READ_APP_CLIENT_ID` to `a-share-cloud-runner-test`. Preferred authentication is GitHub App OIDC federation: create a workload-federation policy for this App that trusts only this repository, the protected `main` ref and `.github/workflows/central-task-index-refresh.yml`. If OIDC federation is unavailable, add `TASK_INDEX_READ_APP_PRIVATE_KEY` as an encrypted repository secret instead.

### Central-only writeback App

Install only on `liyinghui0002/ai-cloud-workstation`.

Grant only:
- Contents: read and write

Do not grant Issues, Pull requests, Actions, Administration, Workflows, Secrets or bypass permissions.

Add repository variable `TASK_INDEX_WRITE_APP_CLIENT_ID` to `a-share-cloud-runner-test`. Preferred authentication is GitHub App OIDC federation with a policy trusting only this repository, protected `main` ref and this workflow. If OIDC federation is unavailable, add `TASK_INDEX_WRITE_APP_PRIVATE_KEY` as an encrypted repository secret instead.

Also add repository variable `TASK_INDEX_REFRESH_ENABLED=true` only after both Apps, their scoped installations and their OIDC policies or private-key fallbacks are verified. The refresh job is skipped unless this variable is exactly `true`; merging the workflow alone cannot start polling or writeback.

With OIDC federation, no private key secret is needed. If using the fallback, never paste the private key into chat or commit it to a repository. The workflow mints short-lived installation tokens.

## Activation and validation

1. Merge the public-runner PR after reviewing its diff. This only adds a scheduled executor; it does not change A-share business schedules or notification behavior.
2. Create/install the two Apps with the exact repository and permission scopes above.
3. Add the two App Client ID repository variables in Settings → Secrets and variables → Actions → Variables. If using private-key fallback, add only the relevant private key(s) under Secrets.
4. Add repository variable `TASK_INDEX_REFRESH_ENABLED=true` in Settings → Secrets and variables → Actions → Variables. Keep it unset until the Apps, installations and authentication path are ready.
5. After the public-runner PR is merged, open Actions → `central-task-index-public-refresh` → Run workflow from `main`. Set `central_ref` to `fix/central-task-index-multi-source-20261230`; keep `dry_run=true` first. This keeps the OIDC trust policy scoped to the protected public-runner `main` branch while testing the central candidate. Inspect the uploaded preview artifact.
6. After preview and exact-HEAD tests pass, run manually with `dry_run=false` to test the writeback. The scheduled 15-minute run will then be the normal writer.

The workflow uses no `pull_request_target`, no force push, no branch-protection bypass and no broad PAT. The board summary remains preview-only until PR #191 is resolved; the index and activity sidecar are the only files written back. A protected `main` branch may reject the write; if so, the workflow fails closed and the last known-good index remains intact.

## Completeness and freshness

- `github_inventory_complete=true` means every configured repository was scanned for Issues, PRs and Actions runs within the defined 30-day Actions window.
- `inventory_complete=false` remains mandatory until Cloud Vault D1, host-local queues, other connected-app stores and actual device-delivery confirmation are integrated; sanitized xiaoyi outbox receipt metadata is already covered separately.
- A successful no-change scan persists a freshness heartbeat at most every 30 minutes, avoiding a commit every 15 minutes.
- If a source scan, pagination, validation or writeback fails, no partial index is committed; the next scheduled run retries. GitHub Actions failure state is the current alert surface; a separate external push-alert sink is not configured by this change.

## Fallback paths

- Public runner schedule: primary, every 15 minutes.
- Public runner `workflow_dispatch`: manual dry-run by default; explicit `dry_run=false` enables central writeback.
- Private central `workflow_dispatch`: retained as manual fallback only.
- GitHub API reads can be retried on the next scheduled cycle. A failed scan never overwrites the last known-good snapshot.
