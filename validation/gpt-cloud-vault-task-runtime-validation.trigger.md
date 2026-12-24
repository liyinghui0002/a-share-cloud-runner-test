# One-shot exact-SHA validation request

- Source repository: `liyinghui0002/ai-cloud-workstation`
- Source branch: `gpt/ready-contract-mainline-port-20261224`
- Expected source SHA: `40739a4bcc60c1616e29a0806152d4b432211057`
- Scope: read-only syntax, complete Cloud Vault Worker/client tests, and governance tests.
- No deployment, no live API requests, no source writes.

- Follow-up scope: execute the canonical task-index CLI audit on the same exact source SHA.

- Main-sync follow-up: validate merge commit `40739a4bcc60c1616e29a0806152d4b432211057` after non-force mainline sync.

- Regression follow-up: validate current-snapshot-derived task-index counts at `40739a4bcc60c1616e29a0806152d4b432211057`.

- Final sync follow-up: validate latest-main merge commit `40739a4bcc60c1616e29a0806152d4b432211057`.

- Recheck request: 2026-12-24T07:xxZ — rerun the existing trusted-main exact-SHA workflow against the pinned source SHA above; read-only only.

- Mainline-port validation request: 2026-12-24T07:18Z; exact SHA 40739a4bcc60c1616e29a0806152d4b432211057; read-only validation only.

- Post-main-sync exact-SHA validation: 2026-12-24T07:20Z; source SHA 40739a4bcc60c1616e29a0806152d4b432211057; no deployment or live task execution.
