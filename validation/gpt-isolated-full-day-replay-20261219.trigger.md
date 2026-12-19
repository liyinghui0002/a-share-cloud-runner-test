# GPT isolated full-day replay validation trigger
trigger_revision: 2
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/isolated-full-day-replay-sandbox-20261219
expected_source_sha: 9b4d19ff7128d60023045c2e7d933c9cda24f3f9
mode: validation-only
scope: tests/test_validation_replay.py + complete deterministic suite + recovery-preflight + unit-check + self-check
network: disabled by test harness; no live provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden
