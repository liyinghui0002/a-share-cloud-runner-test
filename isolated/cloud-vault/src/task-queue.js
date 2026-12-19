const TASK_TYPES = new Set(["research", "code_review", "test", "documentation", "data_analysis", "integration_check", "heartbeat", "readonly_probe", "log_summary", "repo_readonly_audit"]);
const TASK_MODULES = new Set([
  "ai_learning_core", "agent_identity_heartbeat", "network_intake_sync",
  "selection_leader", "selection_catch_up", "selection_legacy_revival",
  "selection_latent_setup", "selection_market_ecology", "position_t",
  "candidate_t", "market_data_providers", "company_history_risk",
  "observation_pools", "composite_review", "notification_delivery",
  "runtime_adapters", "market_context", "business_integration",
]);
const SECRET_KEY = /(?:api[_-]?(?:key|token)|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|authorization|private[_-]?key)/i;
const EXECUTABLE_KEY = /^(?:command|shell|script|patch|file_content|repository_path|workflow_dispatch|raw_code)$/i;
const PRIVATE_DATA_KEY = /^(?:holdings?(?:_.*)?|positions?(?:_.*)?|portfolio(?:_.*)?|broker(?:_.*)?|orders?(?:_.*)?|account(?:_id|_number|_name)?|phone|email|address|passport|personal[_-]?id|bank[_-]?account)$/i;
const MAX_INPUT_BYTES = 16 * 1024;
const MAX_RESULT_BYTES = 16 * 1024;

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
function rejectUnsafe(value) {
  if (Array.isArray(value)) { value.forEach(rejectUnsafe); return; }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) throw new TaskError(400, "secret-like field is not accepted");
    if (PRIVATE_DATA_KEY.test(key)) throw new TaskError(400, "private personal, broker, or holdings fields are not accepted");
    if (EXECUTABLE_KEY.test(key)) throw new TaskError(400, "executable or repository-mutation fields are not accepted");
    rejectUnsafe(child);
  }
  const text = canonical(value);
  if (/\bBearer\s+\S{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}\b|-----BEGIN .*PRIVATE KEY-----/i.test(text)) {
    throw new TaskError(400, "secret-like value is not accepted");
  }
}
export class TaskError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function requireModule(credential, moduleId) {
  if (!TASK_MODULES.has(moduleId)) throw new TaskError(400, "unregistered task module");
  if (!credential.modules.has(moduleId)) throw new TaskError(403, "agent is not authorized for this task module");
}
function event(taskId, actor, eventType, detail = {}) {
  return {
    event_id: crypto.randomUUID(), task_id: taskId, actor_agent_id: actor,
    event_type: eventType, occurred_at: new Date().toISOString(), detail_json: canonical(detail),
  };
}
function publicTask(row) {
  if (!row) return null;
  return {
    task_id: row.task_id, idempotency_key: row.idempotency_key, created_by: row.created_by, target_agent_id: row.target_agent_id || null,
    module_id: row.module_id, task_type: row.task_type, input: JSON.parse(row.input_json),
    status: row.status, priority: row.priority, attempt_count: row.attempt_count,
    max_attempts: row.max_attempts, scheduled_at: row.scheduled_at,
    lease_expires_at: row.lease_expires_at, leased_by: row.leased_by || null,
    result: row.result_json ? JSON.parse(row.result_json) : null,
    error_code: row.error_code || null, created_at: row.created_at, updated_at: row.updated_at,
  };
}
export async function createTask(db, agentId, credential, payload) {
  if (credential.accessClass !== "internal_service" || !credential.modules.has("task_dispatch")) {
    throw new TaskError(403, "task creation requires internal task_dispatch scope");
  }
  const allowed = new Set(["module_id", "task_type", "input", "idempotency_key", "target_agent_id", "priority", "max_attempts", "scheduled_at"]);
  if (!payload || Object.keys(payload).some((key) => !allowed.has(key))) throw new TaskError(400, "unsupported task fields");
  const moduleId = payload.module_id;
  requireModule(credential, moduleId);
  if (!TASK_TYPES.has(payload.task_type)) throw new TaskError(400, "unsupported task_type");
  if (!payload.input || Array.isArray(payload.input) || typeof payload.input !== "object") throw new TaskError(400, "input must be a JSON object");
  rejectUnsafe(payload.input);
  const inputJson = canonical(payload.input);
  if (new TextEncoder().encode(inputJson).byteLength > MAX_INPUT_BYTES) throw new TaskError(413, "task input exceeds 16 KiB");
  if (typeof payload.idempotency_key !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(payload.idempotency_key)) {
    throw new TaskError(400, "idempotency_key must be a stable safe identifier");
  }
  const target = payload.target_agent_id || "";
  if (target && (typeof target !== "string" || target.length > 128)) throw new TaskError(400, "invalid target_agent_id");
  const priority = payload.priority ?? 0;
  const maxAttempts = payload.max_attempts ?? 3;
  if (!Number.isInteger(priority) || priority < -10 || priority > 10) throw new TaskError(400, "priority must be between -10 and 10");
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) throw new TaskError(400, "max_attempts must be between 1 and 5");
  const scheduledAt = payload.scheduled_at ?? Math.floor(Date.now() / 1000);
  if (!Number.isInteger(scheduledAt) || scheduledAt < 0) throw new TaskError(400, "scheduled_at must be Unix seconds");
  const inputHash = await digest(canonical({ module_id: moduleId, task_type: payload.task_type, input: payload.input,
    target_agent_id: target, priority, max_attempts: maxAttempts, scheduled_at: payload.scheduled_at ?? null }));
  const existing = await db.prepare("SELECT * FROM cloud_tasks WHERE idempotency_key = ?").bind(payload.idempotency_key).first();
  if (existing) {
    if (existing.created_by !== agentId || existing.input_hash !== inputHash || existing.module_id !== moduleId) {
      throw new TaskError(409, "idempotency key conflicts with an existing task");
    }
    return { status: "duplicate", task: publicTask(existing), business_gate: false };
  }
  const taskId = `task-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const item = event(taskId, agentId, "created", { task_type: payload.task_type, module_id: moduleId });
  await db.batch([
    db.prepare(`INSERT INTO cloud_tasks
      (task_id, idempotency_key, created_by, target_agent_id, module_id, task_type, input_json,
       input_hash, status, priority, attempt_count, max_attempts, scheduled_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?, ?)`)
      .bind(taskId, payload.idempotency_key, agentId, target, moduleId, payload.task_type, inputJson,
        inputHash, priority, maxAttempts, scheduledAt, now, now),
    db.prepare(`INSERT INTO cloud_task_events
      (event_id, task_id, actor_agent_id, event_type, occurred_at, detail_json)
      VALUES (?, ?, ?, ?, ?, ?)`).bind(item.event_id, item.task_id, item.actor_agent_id,
        item.event_type, item.occurred_at, item.detail_json),
  ]);
  const row = await db.prepare("SELECT * FROM cloud_tasks WHERE task_id = ?").bind(taskId).first();
  if (!row || row.status !== "queued" || row.input_hash !== inputHash) throw new TaskError(500, "task create readback failed");
  return { status: "queued", task: publicTask(row), business_gate: false };
}
export async function claimTask(db, agentId, credential, payload = {}) {
  const allowedClaimFields = new Set(["module_id", "lease_seconds", "task_types"]);
  if (Object.keys(payload).some((key) => !allowedClaimFields.has(key))) throw new TaskError(400, "unsupported task claim fields");
  const moduleId = payload.module_id;
  requireModule(credential, moduleId);
  const leaseSeconds = payload.lease_seconds ?? 300;
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 900) throw new TaskError(400, "lease_seconds must be 30..900");
  let taskTypes = null;
  if (payload.task_types !== undefined) {
    if (!Array.isArray(payload.task_types) || !payload.task_types.length ||
        payload.task_types.some((type) => typeof type !== "string" || !TASK_TYPES.has(type))) {
      throw new TaskError(400, "task_types must be a non-empty list of registered task types");
    }
    taskTypes = [...new Set(payload.task_types)];
  }
  const typeFilter = taskTypes ? `AND task_type IN (${taskTypes.map(() => "?").join(",")})` : "";
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare(`SELECT * FROM cloud_tasks
    WHERE module_id = ? AND (target_agent_id = '' OR target_agent_id = ?)
      AND scheduled_at <= ? AND attempt_count < max_attempts ${typeFilter}
      AND (status IN ('queued', 'retry_wait') OR (status = 'leased' AND lease_expires_at <= ?))
    ORDER BY priority DESC, created_at ASC LIMIT 1`).bind(moduleId, agentId, now, ...(taskTypes || []), now).first();
  if (!row) return { status: "empty", task: null, business_gate: false };
  const leaseToken = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  const leaseHash = await digest(leaseToken);
  const expires = now + leaseSeconds;
  const updatedAt = new Date().toISOString();
  const item = event(row.task_id, agentId, "claimed", { lease_expires_at: expires });
  const transition = await db.batch([
    db.prepare(`UPDATE cloud_tasks SET status = 'leased', attempt_count = attempt_count + 1,
        lease_expires_at = ?, lease_token_hash = ?, leased_by = ?, updated_at = ?
      WHERE task_id = ? AND attempt_count < max_attempts
        AND (status IN ('queued', 'retry_wait') OR (status = 'leased' AND lease_expires_at <= ?))`)
      .bind(expires, leaseHash, agentId, updatedAt, row.task_id, now),
    db.prepare(`INSERT INTO cloud_task_events
      (event_id, task_id, actor_agent_id, event_type, occurred_at, detail_json)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
        SELECT 1 FROM cloud_tasks WHERE task_id = ? AND status = 'leased'
          AND leased_by = ? AND lease_token_hash = ?
      )`).bind(item.event_id, item.task_id, item.actor_agent_id, item.event_type,
        item.occurred_at, item.detail_json, row.task_id, agentId, leaseHash),
  ]);
  if (Number(transition[0]?.meta?.changes || 0) !== 1) return { status: "empty", task: null, business_gate: false };
  if (Number(transition[1]?.meta?.changes || 0) !== 1) throw new TaskError(503, "task lease audit event was not committed");
  const claimed = await db.prepare("SELECT * FROM cloud_tasks WHERE task_id = ?").bind(row.task_id).first();
  return { status: "claimed", task: publicTask(claimed), lease_token: leaseToken, business_gate: false };
}
async function finishTask(db, agentId, credential, taskId, payload, succeeded) {
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(taskId)) throw new TaskError(400, "invalid task_id");
  const allowed = succeeded ? new Set(["lease_token", "result"]) : new Set(["lease_token", "error_code", "retry_after_seconds"]);
  if (!payload || Object.keys(payload).some((key) => !allowed.has(key))) throw new TaskError(400, "unsupported task completion fields");
  const row = await db.prepare("SELECT * FROM cloud_tasks WHERE task_id = ?").bind(taskId).first();
  if (!row) throw new TaskError(404, "task not found");
  requireModule(credential, row.module_id);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (row.status !== "leased" || row.leased_by !== agentId ||
      !Number.isInteger(row.lease_expires_at) || row.lease_expires_at <= nowSeconds ||
      typeof payload.lease_token !== "string" ||
      await digest(payload.lease_token) !== row.lease_token_hash) throw new TaskError(409, "task lease is invalid, expired, or owned by another agent");
  let resultJson = "";
  let errorCode = "";
  let nextStatus = "succeeded";
  let nextScheduled = row.scheduled_at;
  if (succeeded) {
    if (!payload.result || Array.isArray(payload.result) || typeof payload.result !== "object") throw new TaskError(400, "result must be a JSON object");
    rejectUnsafe(payload.result);
    resultJson = canonical(payload.result);
    if (new TextEncoder().encode(resultJson).byteLength > MAX_RESULT_BYTES) throw new TaskError(413, "task result exceeds 16 KiB");
  } else {
    if (typeof payload.error_code !== "string" || !/^[A-Z0-9_]{2,64}$/.test(payload.error_code)) throw new TaskError(400, "error_code must be a sanitized code");
    errorCode = payload.error_code;
    if (row.attempt_count >= row.max_attempts) nextStatus = "dead_letter";
    else {
      nextStatus = "retry_wait";
      const retry = payload.retry_after_seconds ?? Math.min(30 * (2 ** (row.attempt_count - 1)), 3600);
      if (!Number.isInteger(retry) || retry < 5 || retry > 3600) throw new TaskError(400, "retry_after_seconds must be 5..3600");
      nextScheduled = Math.floor(Date.now() / 1000) + retry;
    }
  }
  const nowIso = new Date().toISOString();
  const item = event(taskId, agentId, succeeded ? "succeeded" : nextStatus === "dead_letter" ? "dead_lettered" : "retried",
    succeeded ? { result_hash: await digest(resultJson) } : { error_code: errorCode, next_status: nextStatus });
  const transition = await db.batch([
    db.prepare(`UPDATE cloud_tasks SET status = ?, scheduled_at = ?, lease_expires_at = NULL,
        lease_token_hash = '', leased_by = '', result_json = ?, error_code = ?, updated_at = ?
      WHERE task_id = ? AND status = 'leased' AND leased_by = ? AND lease_token_hash = ? AND lease_expires_at > ?`)
      .bind(nextStatus, nextScheduled, resultJson, errorCode, nowIso, taskId, agentId, row.lease_token_hash, nowSeconds),
    db.prepare(`INSERT INTO cloud_task_events
      (event_id, task_id, actor_agent_id, event_type, occurred_at, detail_json)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
        SELECT 1 FROM cloud_tasks WHERE task_id = ? AND status = ? AND updated_at = ?
      )`).bind(item.event_id, item.task_id, item.actor_agent_id, item.event_type,
        item.occurred_at, item.detail_json, taskId, nextStatus, nowIso),
  ]);
  if (Number(transition[0]?.meta?.changes || 0) !== 1) throw new TaskError(409, "task state changed before acknowledgement");
  if (Number(transition[1]?.meta?.changes || 0) !== 1) throw new TaskError(503, "task acknowledgement audit event was not committed");
  const finalRow = await db.prepare("SELECT * FROM cloud_tasks WHERE task_id = ?").bind(taskId).first();
  return { status: nextStatus, task: publicTask(finalRow), business_gate: false };
}
export async function completeTask(db, agentId, credential, taskId, payload) {
  return finishTask(db, agentId, credential, taskId, payload, true);
}
export async function failTask(db, agentId, credential, taskId, payload) {
  return finishTask(db, agentId, credential, taskId, payload, false);
}
async function readableTask(db, agentId, credential, taskId) {
  const row = await db.prepare("SELECT * FROM cloud_tasks WHERE task_id = ?").bind(taskId).first();
  if (!row) throw new TaskError(404, "task not found");
  const owner = credential.accessClass === "internal_service" && credential.modules.has("task_dispatch");
  const participated = await db.prepare(`SELECT 1 AS found FROM cloud_task_events
    WHERE task_id = ? AND actor_agent_id = ? AND event_type = 'claimed' LIMIT 1`)
    .bind(taskId, agentId).first();
  if (!owner && row.created_by !== agentId && row.target_agent_id !== agentId &&
      row.leased_by !== agentId && !participated) throw new TaskError(404, "task not found");
  if (!owner) requireModule(credential, row.module_id);
  return row;
}
export async function getTask(db, agentId, credential, taskId) {
  const row = await readableTask(db, agentId, credential, taskId);
  return { task: publicTask(row), business_gate: false };
}
export async function getTaskEvents(db, agentId, credential, taskId) {
  await readableTask(db, agentId, credential, taskId);
  const rows = await db.prepare(`SELECT event_id, task_id, actor_agent_id, event_type, occurred_at, detail_json
    FROM cloud_task_events WHERE task_id = ? ORDER BY rowid ASC`).bind(taskId).all();
  return {
    task_id: taskId,
    events: (rows.results || []).map((row) => ({
      event_id: row.event_id, actor_agent_id: row.actor_agent_id,
      event_type: row.event_type, occurred_at: row.occurred_at, detail: JSON.parse(row.detail_json || "{}"),
    })),
    business_gate: false,
  };
}
export async function reapExpiredTasks(db) {
  const now = Math.floor(Date.now() / 1000);
  const rows = await db.prepare(`SELECT task_id, attempt_count FROM cloud_tasks
    WHERE status = 'leased' AND lease_expires_at <= ? AND attempt_count >= max_attempts LIMIT 50`).bind(now).all();
  let reaped = 0;
  for (const row of rows.results || []) {
    const updatedAt = new Date().toISOString();
    const item = event(row.task_id, "cloud-vault", "dead_lettered", { reason: "lease_expired_max_attempts" });
    const transition = await db.batch([
      db.prepare(`UPDATE cloud_tasks SET status = 'dead_letter', lease_expires_at = NULL,
        lease_token_hash = '', leased_by = '', error_code = 'LEASE_EXHAUSTED', updated_at = ?
        WHERE task_id = ? AND status = 'leased' AND lease_expires_at <= ? AND attempt_count >= max_attempts`)
        .bind(updatedAt, row.task_id, now),
      db.prepare(`INSERT INTO cloud_task_events
        (event_id, task_id, actor_agent_id, event_type, occurred_at, detail_json)
        SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
          SELECT 1 FROM cloud_tasks WHERE task_id = ? AND status = 'dead_letter'
            AND error_code = 'LEASE_EXHAUSTED' AND updated_at = ?
        )`).bind(item.event_id, item.task_id, item.actor_agent_id, item.event_type,
          item.occurred_at, item.detail_json, row.task_id, updatedAt),
    ]);
    if (Number(transition[0]?.meta?.changes || 0) === 1) {
      if (Number(transition[1]?.meta?.changes || 0) !== 1) throw new TaskError(503, "expired lease audit event was not committed");
      reaped += 1;
    }
  }
  return reaped;
}

const AI_AGENT_ID = "cloud-vault-ai";
const AI_TASK_TYPES = ["research", "data_analysis", "documentation", "integration_check"];
const AI_DAILY_TASK_LIMIT = 10;

function extractModelText(output) {
  if (typeof output === "string") return output;
  if (typeof output?.response === "string") return output.response;
  if (typeof output?.choices?.[0]?.message?.content === "string") return output.choices[0].message.content;
  if (typeof output?.result?.response === "string") return output.result.response;
  return "";
}
function validateAiResult(value) {
  if (!value || Array.isArray(value) || typeof value !== "object" ||
      typeof value.summary !== "string" ||
      !Array.isArray(value.findings) || !Array.isArray(value.evidence_gaps) ||
      !Array.isArray(value.conflicts) || !Array.isArray(value.follow_up_tasks)) {
    throw new TaskError(502, "AI result did not match the required research JSON schema");
  }
  return {
    summary: value.summary.slice(0, 4000),
    findings: value.findings.slice(0, 20),
    evidence_gaps: value.evidence_gaps.slice(0, 20),
    conflicts: value.conflicts.slice(0, 20),
    follow_up_tasks: value.follow_up_tasks.slice(0, 20),
    limitations: typeof value.limitations === "string" ? value.limitations.slice(0, 2000) : "Model output is advisory and based only on supplied task input.",
    advisory_only: true,
    strategy_score_mutation: false,
    trade_actionable: false,
  };
}
export async function processOneAiTask(env) {
  if (!env.AI || typeof env.AI.run !== "function") return { status: "ai_binding_unavailable" };
  const utcDayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const dailyUsage = await env.DB.prepare(`SELECT COUNT(*) AS attempts FROM cloud_task_events
    WHERE actor_agent_id = ? AND event_type = 'claimed' AND occurred_at >= ?`)
    .bind(AI_AGENT_ID, utcDayStart).first();
  if (Number(dailyUsage?.attempts || 0) >= AI_DAILY_TASK_LIMIT) {
    return { status: "daily_limit", attempts: Number(dailyUsage.attempts), limit: AI_DAILY_TASK_LIMIT };
  }
  const candidate = await env.DB.prepare(`SELECT module_id FROM cloud_tasks
    WHERE task_type IN ('research', 'data_analysis', 'documentation', 'integration_check')
      AND (target_agent_id = '' OR target_agent_id = ?)
      AND scheduled_at <= ? AND attempt_count < max_attempts
      AND status IN ('queued', 'retry_wait')
    ORDER BY priority DESC, created_at ASC LIMIT 1`)
    .bind(AI_AGENT_ID, Math.floor(Date.now() / 1000)).first();
  if (!candidate) return { status: "empty" };
  const credential = { accessClass: "internal_service", modules: new Set([candidate.module_id]) };
  const lease = await claimTask(env.DB, AI_AGENT_ID, credential, {
    module_id: candidate.module_id, lease_seconds: 120, task_types: AI_TASK_TYPES,
  });
  if (lease.status !== "claimed") return { status: "empty" };
  try {
    const modelOutput = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        { role: "system", content: "You are an isolated research analyst. Analyze only the supplied task input. Do not claim to have searched external sources. Distinguish facts from inference and unknowns. Never make buy/sell recommendations, never alter strategy scores or candidate eligibility, and never emit executable code or commands. Return only a JSON object with string summary, arrays findings, evidence_gaps, conflicts, follow_up_tasks, and optional string limitations." },
        { role: "user", content: canonical({ task_type: lease.task.task_type, module_id: lease.task.module_id, input: lease.task.input }) },
      ],
      max_completion_tokens: 1200,
      reasoning_effort: "low",
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: "json_object" },
      temperature: 0.2,
    });
    const text = extractModelText(modelOutput);
    if (!text) throw new TaskError(502, "AI provider returned empty final content");
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new TaskError(502, "AI provider returned invalid JSON"); }
    const result = validateAiResult(parsed);
    return await completeTask(env.DB, AI_AGENT_ID, credential, lease.task.task_id, {
      lease_token: lease.lease_token, result,
    });
  } catch (error) {
    const code = error instanceof TaskError && error.message.includes("empty final") ? "AI_EMPTY_RESPONSE" :
      error instanceof TaskError && error.message.includes("invalid JSON") ? "AI_INVALID_JSON" :
      "AI_PROVIDER_ERROR";
    return await failTask(env.DB, AI_AGENT_ID, credential, lease.task.task_id, {
      lease_token: lease.lease_token, error_code: code,
    });
  }
}
