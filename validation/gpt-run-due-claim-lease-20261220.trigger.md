# GPT run_due claim lease validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/run-due-claim-lease-20261220
expected_source_sha: c788259824fd037fd3d28b823e4313a04eb6bc48
mode: validation-only
scope: claim lease concurrency + expiry + stale-owner fencing tests, full deterministic suite, recovery-preflight, unit-check, self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

retry_revision: 3
