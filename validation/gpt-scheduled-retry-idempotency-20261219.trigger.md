# GPT scheduled retry idempotency validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/retryable-scheduled-task-idempotency-20261219
expected_source_sha: dd40bd864234549ff473bf837dd7977acc9b2b54
mode: validation-only
scope: focused retry/idempotency tests + full deterministic suite + recovery-preflight + unit-check + self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

retry_revision: 2
