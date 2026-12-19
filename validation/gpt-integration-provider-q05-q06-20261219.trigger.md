# Provider/Q05/Q06 integration validation trigger

Read-only validation of `liyinghui0002/a-share-independent-system` branch `gpt/integration-provider-q05-q06-20261219`.

Exact private source SHA: `d6eaadb1542d1973f25b993d15ce281de1ac0662`.

Run focused provider source-time, Q05 strategy-pool/relation evidence, and Q06 company-history retry/cursor tests; then run the full deterministic suite, recovery-preflight, unit-check and self-check.

Validation-only: no live provider smoke, no production schedule, no notification, no cache mutation, no trade action, no source-trust promotion. Existing read-only Deploy Key only.

Expanded integration Retry #2: include independently validated data-acquisition broker, optional Cloud Vault outbox/task client, sealed market-role publisher helper and Q01 session-worker tests. These remain opt-in/helper-only; no provider call sites are rewired, no source-trust grant is made, no live Cloud Vault request is sent, and no schedule/notification/trade action is enabled.
Exact private source SHA: `b78bd90f67e09aacf31ccc1d4ef62597bb9536eb`.

Retry #3: the expanded focused publisher test found that PR #7's reviewed/grantable source-trust fixtures lacked newly mandatory field_semantics, time_semantics and delay_profile. The production validation rule is intentionally unchanged; only test fixtures now provide explicit fixture-only metadata. Exact private source SHA: `4319b35b93755dff658207ef0bc1c4b8e8a7fbfd`.

Retry #4: removed the legacy PR #8 rotation test from the combined candidate. It imports the helper _finalize_company_history_refresh_cursor, which was superseded by PR #15's newer retry/cursor design. The replacement Q06 tests (test_company_history_retry_queue.py and test_tracked_company_symbols.py) remain in the focused suite. No production code was relaxed or reverted.
Exact private source SHA: `bc742535829ce1d03903b5b83453111fec1ae235`.

# Extend exact-head integration with the full run_due selection→Candidate-T→Position-T shadow replay test.

# Retry exact integration HEAD after correcting the workflow's push-event source SHA pin.

# Retry exact integration HEAD after relation availability fixture aligned to observation time.

# Retry Q08 shadow replay without coupling its fixture to the separately validated Q05 relation schema.

# Retry: add coverage bounds to injected official-calendar metadata for actual run_due dispatch.

# Retry: selection job uses zero-minute catch-up to avoid re-running in the 10:00 T slot.

# Retry: T slot moved to 10:05, outside the scheduler's default five-minute catch-up window after 09:55 selection.

# Retry: ResearchJournal.decisions() returns validated dictionaries; replay assertions now read strategy keys from the returned record shape.

# Retry: read pool history across all canonical symbols so exchange-suffixed held-position events are included.

# Exact-head replay: expose held Position-T pool journal errors for diagnosis; source SHA 9c2e41b64981d6e111078a7e89d76ad1a66c2245.

# Retry: add explicit readback assertion that Position-T held-pool membership writes did not fail silently.

# exact integration revalidation revision 2
# source_ref: gpt/full-mainline-runtime-integration-20261219
# expected_source_sha: 00343f39a4f64ed76935b2896bab8ed77058607d

# exact-head integration revalidation revision 3; runtime calendar tests use no-op fixture sleep
# expected_source_sha: 65d1e0d696a1cf809cd98ef52730583ec1795680

# focused-pattern audit: all test files exist exactly once; revision 4

# Q08 full-business-day replay exact-head validation revision 5
# source_ref: gpt/q08-full-business-day-shadow-replay-20261219
# expected_source_sha: 342bd4555354a1c7c9d83d16362e85126e11852b

# Q08 fault-injection follow-up revision 6
# expected_source_sha: 1c63b50c40ba51b115251c92928622d4e9c19fa8
