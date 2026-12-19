# GPT scheduled retry idempotency validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/retry-ledger-lock-hardening-20261219
expected_source_sha: 3b8c9b117bb251e51ffa60ad027d43af75f9f828
mode: validation-only
scope: focused retry/idempotency tests + full deterministic suite + recovery-preflight + unit-check + self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

retry_revision: 3
