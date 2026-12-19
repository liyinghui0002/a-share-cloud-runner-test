CREATE TABLE IF NOT EXISTS used_nonces (
  agent_id TEXT NOT NULL,
  nonce TEXT NOT NULL,
  used_at INTEGER NOT NULL,
  PRIMARY KEY (agent_id, nonce)
);

CREATE INDEX IF NOT EXISTS idx_used_nonces_used_at ON used_nonces (used_at);

CREATE TABLE IF NOT EXISTS solution_box_records (
  module_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  project_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  event_type TEXT NOT NULL,
  evidence_level TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  PRIMARY KEY (module_id, event_id),
  UNIQUE (event_id),
  UNIQUE (module_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_solution_box_records_agent_module_time
  ON solution_box_records (agent_id, module_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS solution_box_index (
  event_id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  box_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  session_id TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  evidence_level TEXT NOT NULL,
  event_type TEXT NOT NULL,
  canonical_record_hash TEXT NOT NULL,
  sync_state TEXT NOT NULL CHECK (sync_state IN ('received', 'routed', 'readback_verified', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_solution_box_index_module_agent_time
  ON solution_box_index (module_id, agent_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS service_heartbeat_events (
  heartbeat_id TEXT PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  cron TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'error'))
);

CREATE INDEX IF NOT EXISTS idx_service_heartbeat_time
  ON service_heartbeat_events (occurred_at DESC);
