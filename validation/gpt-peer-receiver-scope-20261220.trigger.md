# Exact-source peer receive-only permission validation
source_repo: liyinghui0002/ai-cloud-workstation
source_ref: gpt/peer-receiver-scope-fix-20261220
expected_source_sha: 4e617068265bdcd4ad3030d519b60a681b070c43
mode: validation-only
scope: Node 22 syntax check, all Cloud Vault client/Worker tests, all governance tests
network: no production endpoint calls; SQLite/in-memory test environment only
production_resources: untouched
peer_credentials: not provisioned
notifications: disabled
brokerage: forbidden

retry_revision: 2
