# GPT run_due claim lease validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/run-due-claim-lease-rebased-20261220
expected_source_sha: c458a062d161679fb9af7d7ff0fce6affa286ba8
mode: validation-only
scope: claim lease concurrency + expiry + stale-owner fencing tests, full deterministic suite, recovery-preflight, unit-check, self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

retry_revision: 5
