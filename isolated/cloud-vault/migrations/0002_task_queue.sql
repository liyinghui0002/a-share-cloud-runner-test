CREATE TABLE IF NOT EXISTS cloud_tasks (
  task_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  target_agent_id TEXT NOT NULL DEFAULT '',
  module_id TEXT NOT NULL,
  task_type TEXT NOT NULL,
  input_json TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'leased', 'retry_wait', 'succeeded', 'dead_letter', 'cancelled')),
  priority INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  scheduled_at INTEGER NOT NULL,
  lease_expires_at INTEGER,
  lease_token_hash TEXT NOT NULL DEFAULT '',
  leased_by TEXT NOT NULL DEFAULT '',
  result_json TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cloud_tasks_claim
  ON cloud_tasks(module_id, status, scheduled_at, priority DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_cloud_tasks_lease
  ON cloud_tasks(status, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_cloud_tasks_creator
  ON cloud_tasks(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cloud_tasks_target
  ON cloud_tasks(target_agent_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS cloud_task_events (
  event_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  actor_agent_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('created', 'claimed', 'retried', 'succeeded', 'failed', 'dead_lettered')),
  occurred_at TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY(task_id) REFERENCES cloud_tasks(task_id)
);
CREATE INDEX IF NOT EXISTS idx_cloud_task_events_task_time
  ON cloud_task_events(task_id, occurred_at);
