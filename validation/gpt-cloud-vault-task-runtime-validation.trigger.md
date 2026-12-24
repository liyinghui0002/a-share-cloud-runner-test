# One-shot exact-SHA validation request

- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/task-index-explicit-ready-contract-20261224`
- Expected source SHA: `1174ed274d35c04a8516b268b126f578e6da6f19`
- Scope: read-only syntax, complete Cloud Vault Worker/client tests, and governance tests.
- No deployment, no live API requests, no source writes.

- Follow-up scope: execute the canonical task-index CLI audit on the same exact source SHA.

- Main-sync follow-up: validate merge commit `1174ed274d35c04a8516b268b126f578e6da6f19` after non-force mainline sync.

- Regression follow-up: validate current-snapshot-derived task-index counts at `1174ed274d35c04a8516b268b126f578e6da6f19`.

- Final sync follow-up: validate latest-main merge commit `1174ed274d35c04a8516b268b126f578e6da6f19`.

- Recheck request: 2026-12-24T07:xxZ — rerun the existing trusted-main exact-SHA workflow against the pinned source SHA above; read-only only.
