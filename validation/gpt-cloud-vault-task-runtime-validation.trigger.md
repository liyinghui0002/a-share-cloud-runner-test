# One-shot exact-SHA validation request

- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/ready-contract-mainline-port-20261224`
- Expected source SHA: `d3934df7bbd3922ebf6803d3a26cf8eb1d1acef9`
- Scope: read-only syntax, complete Cloud Vault Worker/client tests, and governance tests.
- No deployment, no live API requests, no source writes.

- Follow-up scope: execute the canonical task-index CLI audit on the same exact source SHA.

- Main-sync follow-up: validate merge commit `d3934df7bbd3922ebf6803d3a26cf8eb1d1acef9` after non-force mainline sync.

- Regression follow-up: validate current-snapshot-derived task-index counts at `d3934df7bbd3922ebf6803d3a26cf8eb1d1acef9`.

- Final sync follow-up: validate latest-main merge commit `d3934df7bbd3922ebf6803d3a26cf8eb1d1acef9`.

- Recheck request: 2026-12-24T07:xxZ — rerun the existing trusted-main exact-SHA workflow against the pinned source SHA above; read-only only.

- Mainline-port validation request: 2026-12-24T07:18Z; exact SHA d3934df7bbd3922ebf6803d3a26cf8eb1d1acef9; read-only validation only.
