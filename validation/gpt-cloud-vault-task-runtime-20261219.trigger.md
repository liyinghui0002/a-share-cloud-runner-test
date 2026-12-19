# Cloud Vault task-runtime validation trigger

Read-only checkout of `feat/cloud-vault-task-runtime-20261219`. Run the complete Worker, task queue, client and governance suites. This is a hosted validation only: no Worker/D1 creation, no deployment, no production HMAC key use and no live task dispatch.

Retry #2: validate exact Cloud Vault feature branch after synchronizing latest AI_WORK_METHOD/AI_SELF_GOVERNANCE and pinning their blob SHAs in bootstrap manifest v2026-12-19.20.

Retry #3: updated bootstrap-manifest acceptance assertions to version 2026-12-19.20 and the exact synchronized learning-doc revision.

Retry #4: added the permanent cross-platform master-brain connector contract, least-privilege credential slots, provider-neutral onboarding, task receipt schema and explicit distinction between GitHub read access, cloudops-control shell runner and Cloud Vault task dispatch. Updated manifest blob SHA; validation-only, no deployment or production dispatch.
Exact private source branch: feat/cloud-vault-task-runtime-20261219.

Retry #5: first run found the bootstrap-manifest test still asserted the previous TASK_RUNTIME.md blob SHA and previous manifest version/ref. Updated the manifest to v2026-12-19.21, pinned required documents to the exact commit containing the new connector contract, and aligned assertions. Validation-only; no production task dispatch/deployment.

Retry #6: reconcile PR #52 campaign-board bootstrap requirements into the newer task-runtime branch. The task-runtime branch now includes the current MULTI_PLATFORM_CAMPAIGN_BOARD.md, the bootstrap instructions require it, manifest version is 2026-12-19.22 and pins the exact documentation revision; worker handshake tests assert the board path, blob SHA and pinned ref. Validation-only; no Worker/D1 creation, deployment, production HMAC key use or task dispatch.

# Exact private source HEAD includes manifest v2026-12-19.23 and Beijing session preflight in AI_WORK_METHOD.md.
# AI_WORK_METHOD blob SHA: 6c9c56284984a324b46dfe8f601532f1774f3ceb.
