# One-shot exact-SHA validation request

- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/ready-contract-mainline-port-20261224`
- Expected source SHA: `30388e5a7e8b5e9abe4507e795a518afc31ea26a`
- Scope: read-only syntax, complete Cloud Vault Worker/client tests, and governance tests.
- No deployment, no live API requests, no source writes.

- Follow-up scope: execute the canonical task-index CLI audit on the same exact source SHA.

- Main-sync follow-up: validate merge commit `30388e5a7e8b5e9abe4507e795a518afc31ea26a` after non-force mainline sync.

- Regression follow-up: validate current-snapshot-derived task-index counts at `30388e5a7e8b5e9abe4507e795a518afc31ea26a`.

- Final sync follow-up: validate latest-main merge commit `30388e5a7e8b5e9abe4507e795a518afc31ea26a`.

- Recheck request: 2026-12-24T07:xxZ — rerun the existing trusted-main exact-SHA workflow against the pinned source SHA above; read-only only.

- Mainline-port validation request: 2026-12-24T07:18Z; exact SHA 30388e5a7e8b5e9abe4507e795a518afc31ea26a; read-only validation only.

- Post-main-sync exact-SHA validation: 2026-12-24T07:20Z; source SHA 30388e5a7e8b5e9abe4507e795a518afc31ea26a; no deployment or live task execution.

- Claim-id promotion regression validation request: 2026-12-24T08:12Z; source SHA `30388e5a7e8b5e9abe4507e795a518afc31ea26a`; verify the canonical parked-card promotion rejects any existing claim_id; read-only validation only.
