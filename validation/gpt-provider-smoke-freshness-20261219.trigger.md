# Validation-only trigger for gpt/provider-smoke-freshness-metadata-20261219.
# Runs provider-contract tests and full deterministic regression; does not call live providers.

# Retry after adding Beijing-time session preflight; weekend/holiday skips must not be reported as provider degradation.
# Source branch: gpt/provider-smoke-freshness-metadata-20261219.

# Retry 2026-12-19 19:34 Asia/Shanghai: revalidate exact current branch HEAD 2af93336274a9eab0ab4c09ea1f151e5dd5be347 after the session-preflight update. After-hours run must skip live provider calls; execute provider-contract, runtime-smoke, full deterministic suite and recovery diagnostics only.
