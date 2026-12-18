# Cloud Vault task runtime validation trigger

Revalidation includes the end-to-end authenticated REST task routes added after the first successful run. Private source ref: `feat/cloud-vault-task-runtime-20261219`. Tests run the complete Worker/SQLite suite and governance suite. No Cloudflare resources are deployed or mutated.


Second-stage revalidation adds a bounded built-in Workers AI executor to the scheduled Worker path; task inputs remain structured, output advisory-only, and no resource deployment is performed.


Final bootstrap-manifest pin validation: source branch now includes the task runtime document SHA and the updated versioned startup manifest. Verify the handshake returns the pinned ref and task runtime document SHA.


Third-stage validation includes the scoped task client methods (claim/lease/complete/fail with final readback), worker readback authorization after lease release, and the final immutable bootstrap manifest pin.


Fourth-stage validation: task state transitions and their append-only audit events now commit atomically; tests verify rollback on audit-write failure and stable idempotency fixture time.


Final exact-source validation: atomic queue/audit commits, active task client, AI executor, health field, and final bootstrap manifest/deployment-scope pins. The source checkout SHA must match the latest Cloud Vault branch commit.


Privacy-hardening revalidation: Worker rejects private holdings/positions/broker/order/personal-contact payload fields before task persistence; the final bootstrap manifest pins the updated task runtime document SHA.


Final event-history revalidation: new authenticated GET task-events endpoint exposes append-only created/claimed/succeeded transitions only to the task creator, target, prior lease owner or dispatcher. Reference client verifies task scope and reads the lifecycle ledger. Manifest pins the updated task-runtime/bootstrap/client blobs.


Final hardening revalidation: bounded Workers AI daily attempts, default-schedule idempotency, privacy-field detector precision, and complete task event-history route/client tests.


Final documentation pin validation: TASK_RUNTIME now records hosted acceptance Run 50409782545 / Job 155533007178 (40/40 + 11/11), and explicitly states Cloudflare deployment is not executed. Bootstrap manifest pins this final status document SHA.


Additional client-contract tests now cover module-scope denial, claim readback verification, and completion result hash/readback. The runner executes all Worker test files.


Third-stage revalidation adds the scoped owner-dispatcher createTask client, idempotent duplicate handling, and a public idempotency-key readback field. The full Worker/client/SQLite suite must pass on the exact new source SHA.
