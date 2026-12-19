# Parallel A-share branch integration validation

Validate the combined isolated branch `gpt/parallel-branches-integration-validation-20261219`. It combines only independently tested source/test files from the data broker (PR #3), session worker acceptance (PR #4), Cloud Vault outbox (PR #5), sealed Q05 role publisher (PR #7) and Q06 company-history retry queue (PR #8). Read-only source checkout; deterministic full suite and diagnostics only. No live provider smoke, schedule, ledger, notification, Cloudflare resource or trading action.
