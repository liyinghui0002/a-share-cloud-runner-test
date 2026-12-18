# Data acquisition broker validation trigger

Validate private branch `gpt/data-acquisition-broker-prototype-20261219` with the existing read-only source key. Run deterministic process-local broker tests only. No live provider calls, shared ledger mutation, schedule activation, notification or secret use.


Additional tests now cover bounded LRU eviction and the maximum snapshot byte limit; re-run exact current private branch HEAD.
