# GPT isolated full-day replay validation trigger
trigger_revision: 2
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/isolated-full-day-replay-sandbox-20261219
expected_source_sha: e055b9602f82d7c1fc8c26caea80a7638a5ac125
mode: validation-only
scope: tests/test_validation_replay.py + complete deterministic suite + recovery-preflight + unit-check + self-check
network: disabled by test harness; no live provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

revision: 2
