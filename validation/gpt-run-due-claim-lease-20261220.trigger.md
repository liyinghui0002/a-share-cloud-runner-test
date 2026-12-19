# GPT run_due claim lease validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/run-due-claim-lease-20261220
expected_source_sha: e1cd44a144dc5cecf4f66a64e8db7bbf2cef66a0
mode: validation-only
scope: claim lease concurrency + expiry + stale-owner fencing tests, full deterministic suite, recovery-preflight, unit-check, self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

retry_revision: 2
