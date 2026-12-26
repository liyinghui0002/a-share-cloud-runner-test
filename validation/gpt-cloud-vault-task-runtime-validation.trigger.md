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


## 2026-12-25 exact PR146 current-main sync validation
- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/ready-contract-mainline-port-20261224`
- Expected source SHA: `f38d04d2446f418368bc7d4b0d41d01449e1a8ec`
- Compare at request: 18 ahead / 0 behind; merge base e812ee9ad26a3cd2d24e69f4f7953522b8e47dcb.
- Scope: exact checkout, Node 22 syntax, complete Cloud Vault Worker/queue/client tests, governance tests, canonical task-index CLI and SSH cleanup.
- Mode: public trusted-main read-only validation only; no D1/Worker deployment, no production API call, no task dispatch or live claim.


## 2026-12-25 final PR146 latest-main receipt sync validation
- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/ready-contract-mainline-port-20261224`
- Expected source SHA: `a91f98d2000f70e6cd5da1fa633a87dd618bdc0f`
- Scope: exact checkout, Node 22 syntax, complete Cloud Vault Worker/queue/client tests, governance tests, canonical task-index CLI and SSH cleanup.
- Mode: public trusted-main read-only validation only; no D1/Worker deployment, no production API call, no task dispatch or live claim.


## 2026-12-25 17:15 +08｜PR152 current-main exact-SHA read-only validation request
- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/pr151-current-main-refresh-20261225-0902`
- Expected source SHA: `637524febeeb5c453134239739af515ddaf1e36f`
- Scope: exact checkout, Node 22 syntax, complete Cloud Vault Worker/queue/client tests, governance tests, canonical task-index CLI, SSH cleanup.
- Mode: public trusted-main read-only validation only; no D1/Worker deployment, no production API call, no task dispatch or live claim.


## 2026-12-26 09:08 +08｜PR152 current-head sandbox regression validation
- Private source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/pr151-current-main-refresh-20261225-0902`
- Expected source SHA: `b787420096306c6ed9d7554ecbd745e7088c9f33`
- Scope: exact read-only checkout; Node 22 syntax; full Cloud Vault Worker/task/client tests; governance tests; canonical task-index audit; SSH cleanup.
- Mode: public runner validation only; no D1/Worker deployment, no production API call, no task dispatch or live claim.
