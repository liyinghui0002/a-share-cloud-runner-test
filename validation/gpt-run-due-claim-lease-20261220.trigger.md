# GPT run_due claim lease validation
source_repo: liyinghui0002/a-share-independent-system
source_ref: refs/pull/38/merge
expected_source_sha: 7bd02a919ef2cb2f06087f226560312e41cf142a
mode: validation-only
scope: claim lease concurrency + expiry + stale-owner fencing tests, full deterministic suite, recovery-preflight, unit-check, self-check
network: no live market/provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

retry_revision: 6
