# GPT isolated full-day replay validation trigger
trigger_revision: 3
source_repo: liyinghui0002/a-share-independent-system
source_ref: gpt/run-due-fixture-replay-bridge-20261219
expected_source_sha: 1c8cb145865519cd72fae79c092a5c83a020712f
mode: validation-only
scope: tests/test_validation_replay.py + complete deterministic suite + recovery-preflight + unit-check + self-check
network: disabled by test harness; no live provider calls
production_schedule: disabled
notifications: disabled
broker_or_trade_actions: forbidden

revision: 3
