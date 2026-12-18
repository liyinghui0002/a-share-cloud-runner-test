# Isolated validation trigger

Validate private branch `gpt/optional-cloud-vault-outbox-20261219` with the existing read-only A-share deploy key. Run the full deterministic Python suite and framework diagnostics. No live provider smoke, production runtime, shared ledger mutation, holdings secret or notification secret is used.


Second increment adds a hash-verified snapshot readback method for the optional delivery adapter; revalidate the exact updated private branch HEAD.


Recovery increment after the first hosted run found two edge cases: plural privacy keys and terminal delivery receipt comparison. Both are corrected and covered by regression tests; re-run exact current branch HEAD.


Third recovery increment fixes irregular plural forms (`patches`, `addresses`) in recursive sensitive-field detection and expands the regression matrix. Re-run full suite on exact current branch HEAD.


Fourth increment adds an opt-in Python HMAC task client: it submits an already-collected snapshot to the scoped Cloud Vault dispatcher, independently reads the task back, recomputes the snapshot content hash, and only then acknowledges the local outbox. Tests use a mocked transport; no live Cloud Vault request is sent. Re-run the full suite on the exact current source branch.


Fifth increment strengthens sensitive-field normalization to cover camelCase names (userHoldings, brokerAccount, apiKey, patchContent) and corrects regex backreferences. Re-run full suite on the exact updated source.


Sixth increment verifies the target_agent_id on independent remote task readback before acknowledging the local outbox; a mismatched target must remain retry_pending. Re-run full deterministic suite on the exact updated private source branch HEAD.
