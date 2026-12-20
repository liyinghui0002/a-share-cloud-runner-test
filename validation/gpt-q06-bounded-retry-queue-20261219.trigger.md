# Validation-only trigger for exact Q06 retry branch SHA b13eb0232a4c8c784ddec8379490a9cecbdd9a3a.
# Tests cursor v1 compatibility, due retry priority, exponential backoff, corruption safety and heartbeat persistence.

# Exact private source HEAD after correcting corrupt-cursor preservation expectation: d2f12be3387395f534b5f8823df1fd2ef48cd7f2.

# Retry on latest corrupt-cursor preservation test SHA.

# Retry on latest retry-error redaction exact HEAD.

# Exact private source HEAD after retry-error redaction regex escaping fix: d7df348a497371b59a4a9028a1647a0aac711700.

# Final exact-HEAD run includes timezone-aware retry ordering test.

# Exact private source HEAD includes timezone-aware instant ordering regression: 3f116543eef46bdc84db19e8e4c4bff197946f5d.


## 2026-12-20 validation request
Run the existing exact-ref Q06 bounded company-history retry validation now. Required source ref: `gpt/q06-bounded-retry-queue-20261219`; expected SHA: `3f116543eef46bdc84db19e8e4c4bff197946f5d`. Validation-only, fixture/deterministic tests, no live market calls or production side effects.
