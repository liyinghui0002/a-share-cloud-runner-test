# Bootstrap campaign board validation

Validate branch `gpt/bootstrap-campaign-board-20261219`: Cloud Vault handshake manifest must include the multi-platform campaign board, point to current main documentation, and publish accurate Git blob SHAs. Read-only source checkout; no Cloudflare deployment or live endpoint.

Retry after fixing Git blob SHA validator to hash the actual NUL-delimited Git object header; initial failure was validator escaping, not manifest data.
