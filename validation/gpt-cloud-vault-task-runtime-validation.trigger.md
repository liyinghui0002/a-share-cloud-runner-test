# One-shot exact-SHA validation request

- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/ready-contract-mainline-port-20261224`
- Expected source SHA: `b65439fe1ba70f73963ddab064ad40a35a2e4f5e`
- Scope: read-only syntax, complete Cloud Vault Worker/client tests, and governance tests.
- No deployment, no live API requests, no source writes.

- Follow-up scope: execute the canonical task-index CLI audit on the same exact source SHA.

- Main-sync follow-up: validate merge commit `b65439fe1ba70f73963ddab064ad40a35a2e4f5e` after non-force mainline sync.

- Regression follow-up: validate current-snapshot-derived task-index counts at `b65439fe1ba70f73963ddab064ad40a35a2e4f5e`.

- Final sync follow-up: validate latest-main merge commit `b65439fe1ba70f73963ddab064ad40a35a2e4f5e`.

- Recheck request: 2026-12-24T07:xxZ — rerun the existing trusted-main exact-SHA workflow against the pinned source SHA above; read-only only.

- Mainline-port validation request: 2026-12-24T07:18Z; exact SHA b65439fe1ba70f73963ddab064ad40a35a2e4f5e; read-only validation only.

- Post-main-sync exact-SHA validation: 2026-12-24T07:20Z; source SHA b65439fe1ba70f73963ddab064ad40a35a2e4f5e; no deployment or live task execution.

- Claim-id promotion regression validation request: 2026-12-24T08:12Z; source SHA `b65439fe1ba70f73963ddab064ad40a35a2e4f5e`; verify the canonical parked-card promotion rejects any existing claim_id; read-only validation only.

- Post-mainline-sync claim-id regression validation request: 2026-12-24T08:20Z; source SHA `b65439fe1ba70f73963ddab064ad40a35a2e4f5e`; verify branch includes latest main plus the claim_id promotion guard; read-only validation only.
