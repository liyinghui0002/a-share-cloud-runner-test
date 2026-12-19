# Validation-only trigger for gpt/provider-smoke-freshness-metadata-20261219.
# Runs provider-contract tests and full deterministic regression; does not call live providers.

# Retry after adding Beijing-time session preflight; weekend/holiday skips must not be reported as provider degradation.
# Source branch: gpt/provider-smoke-freshness-metadata-20261219.
