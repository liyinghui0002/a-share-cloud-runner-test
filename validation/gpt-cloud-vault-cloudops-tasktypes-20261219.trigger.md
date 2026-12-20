Exact-source validation request for CloudOps Runner v2.1 heartbeat identity and Cloud Vault poller integration.
Source repository: liyinghui0002/cloudops-control
Source branch: gpt/cloudops-heartbeat-process-identity-20261220
Expected source SHA: 70ef09c74f16dc6a2b14a33f2cb99953bcf16e73
Coverage: Runner syntax/single-instance, publisher/outbox contracts, standalone heartbeat Worker, Cloud Vault heartbeat publisher including unavailable queue counts, read-only task poller and exact task receipt readback.
Mode: read-only private checkout using the existing deploy key; no Cloudflare deployment, no secret mutation, no production task dispatch.
