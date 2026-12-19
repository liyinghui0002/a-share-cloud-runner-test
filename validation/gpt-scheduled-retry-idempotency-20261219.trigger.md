# GPT scheduled retry idempotency validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/retryable-scheduled-task-idempotency-20261219
expected_source_sha: f0e20f21abc686480e731e3c3c0cdec043c9b026
mode: validation-only
scope: focused retry/idempotency tests + full deterministic suite + recovery-preflight + unit-check + self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden
