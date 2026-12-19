# Q08 pool lifecycle and scheduled-runtime shadow replay trigger

Validate isolated branch `gpt/q08-pool-continue-lifecycle-20261219`: explicit append-only pool continuation events plus deterministic `run_due()` dispatch replay through five strategies, Candidate-T and Position-T. Read-only source checkout; fixture-only market data; notifications suppressed; no live providers, production schedules, broker actions, or Cloudflare deployment.

Retry after focused test harness import-path correction; no business code change.

Retry #2: corrected scanner module patch target and removed non-existent runtime ResearchJournal attribute patch; deterministic test harness only.

Retry #3: aligned Position-T fixture with the confirmed_at/sellable_quantity/cost_basis schema already used by the joint mainline integration test; added diagnostic assertion exposing the selection sub-pipeline failure payload.

Retry #4: corrected fixture contract: empty Eastmoney flow lookup is a mapping (not a list), matching build_tiered_research_watchlist's code-keyed flow map.

Retry #5: strategy pipeline returns aggregate counters; native per-strategy decisions are asserted from the persisted capital-consensus watchlist artifact, matching the runtime's actual output contract.

Retry #6: fix candidate-pool continuation idempotency so evidence already recorded earlier in the active lifecycle remains a no-op after downgrade; revalidate exact Q08 branch HEAD.
