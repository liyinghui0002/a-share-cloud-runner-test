# Data acquisition broker validation trigger

Validate private branch `gpt/data-acquisition-broker-prototype-20261219` with the existing read-only source key. Run deterministic process-local broker tests only. No live provider calls, shared ledger mutation, schedule activation, notification or secret use.


Additional tests now cover bounded LRU eviction and the maximum snapshot byte limit; re-run exact current private branch HEAD.


Further broker hardening binds snapshot IDs to source request identity (preventing identical payloads from different providers from collapsing) and rejects non-finite TTL/fractional cache limits. Re-run exact branch HEAD.
