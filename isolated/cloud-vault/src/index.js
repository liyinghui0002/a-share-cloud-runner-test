import { TaskError, createTask, claimTask, completeTask, failTask, getTask, reapExpiredTasks, processOneAiTask, getTaskEvents } from "./task-queue.js";

const PROTOCOL_VERSION = "1";
const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_CLOCK_SKEW_SECONDS = 300;
const EVENT_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const EVENT_TYPES = new Set([
  "failure", "success", "near_miss", "proposal", "open_question",
  "external_research", "decision", "supersedes", "sync_receipt",
]);
const EVIDENCE_LEVELS = new Set([
  "verified", "partially_verified", "reported", "inferred", "unverified",
]);

// Registry contains routing metadata only. Business logic remains in its owning project.
const READ_ONLY_SCOPES = new Set(["agent_registry_read"]);

const MODULE_PROJECTS = Object.freeze({
  ai_learning_core: "ai_learning",
  agent_identity_heartbeat: "ai_learning",
  agent_registry_read: "ai_learning",
  task_dispatch: "ai_learning",
  network_intake_sync: "ai_learning",
  selection_leader: "ashare_joint",
  selection_catch_up: "ashare_joint",
  selection_legacy_revival: "ashare_joint",
  selection_latent_setup: "ashare_joint",
  selection_market_ecology: "ashare_joint",
  position_t: "ashare_joint",
  candidate_t: "ashare_joint",
  market_data_providers: "ashare_joint",
  company_history_risk: "ashare_joint",
  observation_pools: "ashare_joint",
  composite_review: "ashare_joint",
  notification_delivery: "ashare_joint",
  runtime_adapters: "ashare_joint",
  market_context: "ashare_joint",
  business_integration: "ashare_joint",

});

const AI_BOOTSTRAP_MANIFEST = Object.freeze({
  manifest_version: "2026-12-19.29",
  repository: "liyinghui0002/ai-cloud-workstation",
  ref: "9fdc4e88f8931db434a4584bdd5a6e0b02f7b85f",
  required_documents: Object.freeze([
    { path: "AI_WORK_METHOD.md", blob_sha: "42fdac98db755e7968b028537e1df891d31b15cd", purpose: "cross-AI rapid closed-loop execution and silent result-only delivery method" },
    { path: "MASTER_BRAIN_DELEGATION_PROTOCOL.md", blob_sha: "cb4b895140028c06da7d9fe6a097ec43883694f7", purpose: "two-level master-brain/platform-executor decomposition, active acknowledgements, dependency isolation and dynamic follow-on dispatch" },
    { path: "cloud-vault/AI_AGENT_BOOTSTRAP.md", blob_sha: "3d694a00ce0efdbee00fb03cbc9919f2f56d1198", purpose: "startup handshake, document readback, identity attribution and strict external-agent permission boundary" },
    { path: "IDLE_INTERVAL_AUTONOMY_LOOP.md", blob_sha: "85ce94124f27af9a1c634ba2d4c0ec6ab490afb0", purpose: "idle-interval task selection, local decomposition, authenticated cross-platform fan-out, heartbeat and append-only receipts; protocol status remains partially implemented until real adapters pass" },
    { path: "AI_SELF_GOVERNANCE.md", blob_sha: "8112a762d7ffdadcf0c55f88f62c3d389950d851", purpose: "history-first recovery and anti-repeat governance" },
    { path: "USER_GLOBAL_RULES.md", blob_sha: "c5c980de721dec51442f5c3dc64647366e9afd79", purpose: "user-wide constraints, silent execution, and authorization boundaries" },
    { path: "RECOVERY_SYSTEM.md", blob_sha: "36eec42e6313b6d7d31f1ea4cdb0fd98e85533cb", purpose: "general difficulty recovery workflow" },
    { path: "RECOVERY_COMMANDS.md", blob_sha: "96125087c25bfe31ccfe98bda00b38d4d8f33bcf", purpose: "reusable recovery commands and verified routes" },
    { path: "ERROR_BOX.md", blob_sha: "83ef57916afbcc57f5cd6625ea6e873575457076", purpose: "incident evidence and corrective actions" },
    { path: "FAILURE_INDEX.md", blob_sha: "a6c8bfdf5e899dbad662eb0cefec419769672f83", purpose: "failure lookup and recurrence index" },
    { path: "SUCCESS_CASES.md", blob_sha: "3d1f419ac15823b220023f2f9918d39be8df9e15", purpose: "verified reusable success recipes" },
    { path: "governance/STATUS.md", blob_sha: "82ccac519b8a5a0fd16e130c5cb77661b9743440", purpose: "automation coverage and known integration limits" },
    { path: "cloud-vault/TASK_RUNTIME.md", blob_sha: "f3604f8cdd66cc8174061aa089cfb3e7d072904e", purpose: "task dispatch, leases, retry/dead-letter and built-in advisory AI executor boundaries" },
    { path: "MULTI_PLATFORM_CAMPAIGN_BOARD.md", blob_sha: "dd43c458b5b6468c477913defc55eda654131502", purpose: "current multi-platform workstream priorities, ownership, blockers, evidence and next actions; A-share joint system remains P0" }
  ]),
  reference_client: Object.freeze({ path: "cloud-vault/client/agent-bootstrap.mjs", blob_sha: "103ecfeb0447fd986d7bb0fb6d4c159cdf531d3e", purpose: "Node.js reference adapter for document SHA verification, scoped task leasing, task event history and learning-event readback" }),
  startup_sequence: Object.freeze([
    "authenticate_and_handshake",
    "read_each_required_document_from_authorized_source",
    "verify_each_document_blob_sha",
    "compare_current_task_with_user_rules_and_recent_incidents",
    "send_agent_heartbeat",
    "execute_only_within_granted_scope"
  ]),
  heartbeat_policy: Object.freeze({
    on_session_start: true,
    on_task_start: true,
    on_task_end: true,
    on_failure_or_blocker: true,
    recommended_interval_seconds: 300,
    status_values: Object.freeze(["online", "idle", "working", "stopping"]),
    stale_after_seconds: 900,
    dormant_agent_wakeup_supported: false
  }),
  learning_policy: Object.freeze({
    verified_success_requires_independent_evidence: true,
    failures_must_preserve_original_evidence: true,
    unverified_lessons_must_not_be_promoted: true,
    append_only_history: true,
    business_logic_must_remain_in_owning_project: true
  }),
  non_interference: Object.freeze({
    business_gate: false,
    may_gate_a_share_selection_or_t_trading: false,
    may_change_strategy_scores_or_trade_actions: false,
    heartbeat_is_observability_only: true
  })
});

const SECRET_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\b[A-Z0-9_]*(?:API[_-]?TOKEN|API[_-]?KEY|ACCESS[_-]?TOKEN|REFRESH[_-]?TOKEN|CLIENT[_-]?SECRET|PASSWORD|AUTHORIZATION)\s*[:=]\s*\S+/i,
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function sha256Bytes(value) {
  return hex(await crypto.subtle.digest("SHA-256", value));
}

function stableRecord(record) {
  const stable = { ...record };
  delete stable.received_at;
  return stable;
}

function hasSensitiveFieldName(value) {
  if (Array.isArray(value)) return value.some(hasSensitiveFieldName);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, child]) =>
    /(?:api[_-]?(?:key|token)|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|authorization|private[_-]?key)/i.test(key) ||
    hasSensitiveFieldName(child));
}

function hasSecretLikeValue(value) {
  const text = canonical(value);
  return hasSensitiveFieldName(value) || SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

function isZonedTimestamp(value) {
  return typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && !Number.isNaN(Date.parse(value));
}

function safeEqualHex(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export async function canonicalRequest(method, path, timestamp, nonce, body) {
  const bodyHash = await sha256Bytes(body);
  return [method.toUpperCase(), path, timestamp, nonce, bodyHash].join("\n");
}

async function requestCanonicalBytes(method, path, timestamp, nonce, body) {
  return new TextEncoder().encode(await canonicalRequest(method, path, timestamp, nonce, body));
}

export async function signRequest(secret, method, path, timestamp, nonce, body = new Uint8Array()) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key,
    await requestCanonicalBytes(method, path, timestamp, nonce, body)));
}

function loadCredentials(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("SOLUTION_BOX_AGENT_KEYS secret is required");
  let payload;
  try { payload = JSON.parse(raw); } catch { throw new Error("SOLUTION_BOX_AGENT_KEYS must be valid JSON"); }
  if (!payload || Array.isArray(payload) || typeof payload !== "object" || !Object.keys(payload).length) {
    throw new Error("SOLUTION_BOX_AGENT_KEYS must be a non-empty object");
  }
  const credentials = new Map();
  for (const [agentId, item] of Object.entries(payload)) {
    if (!agentId.trim() || !item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("invalid agent credential entry");
    }
    if (typeof item.secret !== "string" || item.secret.length < 32) {
      throw new Error(`agent key for ${agentId} must be at least 32 characters`);
    }
    if (!Array.isArray(item.modules) || !item.modules.length ||
        item.modules.some((module) => typeof module !== "string" || !Object.hasOwn(MODULE_PROJECTS, module))) {
      throw new Error(`agent ${agentId} has an invalid module allowlist`);
    }
    const displayName = typeof item.display_name === "string" && item.display_name.trim() ? item.display_name.trim().slice(0, 80) : agentId;
    const accessClass = item.access_class || "external_collaborator";
    if (!new Set(["external_collaborator", "internal_service"]).has(accessClass)) throw new Error(`agent ${agentId} has an invalid access_class`);
    const externalModules = new Set(["ai_learning_core", "agent_identity_heartbeat", "network_intake_sync"]);
    if (accessClass === "external_collaborator" && item.modules.some((module) => !externalModules.has(module))) {
      throw new Error(`external collaborator ${agentId} may only access isolated intake modules`);
    }
    credentials.set(agentId, { secret: item.secret, displayName, accessClass, modules: new Set(item.modules) });
  }
  return credentials;
}

async function authenticate(request, body, env) {
  let credentials;
  try { credentials = loadCredentials(env.SOLUTION_BOX_AGENT_KEYS); }
  catch { throw new HttpError(503, "agent authentication is not configured"); }
  const agentId = request.headers.get("X-AI-Agent") || "";
  const timestamp = request.headers.get("X-AI-Timestamp") || "";
  const nonce = request.headers.get("X-AI-Nonce") || "";
  const signature = request.headers.get("X-AI-Signature") || "";
  const credential = credentials.get(agentId);
  if (!credential) throw new HttpError(401, "unknown agent identity");
  if (!/^\d{1,12}$/.test(timestamp) || !NONCE_RE.test(nonce)) {
    throw new HttpError(401, "invalid authentication timestamp or nonce");
  }
  const skew = Number(env.CLOCK_SKEW_SECONDS || DEFAULT_CLOCK_SKEW_SECONDS);
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > skew) {
    throw new HttpError(401, "request timestamp outside allowed clock window");
  }
  const expected = await signRequest(credential.secret, request.method, new URL(request.url).pathname,
    timestamp, nonce, body);
  if (!safeEqualHex(expected, signature.toLowerCase())) {
    throw new HttpError(401, "request signature verification failed");
  }
  return { agentId, credential, nonce };
}

async function consumeNonce(db, agentId, nonce) {
  try {
    await db.prepare(
      "INSERT INTO used_nonces (agent_id, nonce, used_at) VALUES (?, ?, ?)",
    ).bind(agentId, nonce, Math.floor(Date.now() / 1000)).run();
  } catch {
    const existing = await db.prepare(
      "SELECT 1 AS found FROM used_nonces WHERE agent_id = ? AND nonce = ? LIMIT 1",
    ).bind(agentId, nonce).first();
    if (existing) throw new HttpError(409, "replayed request nonce");
    throw new HttpError(503, "nonce ledger unavailable");
  }
}

async function readJsonBody(request) {
  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_BODY_BYTES) throw new HttpError(413, "request body exceeds configured limit");
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength > MAX_BODY_BYTES) throw new HttpError(413, "request body exceeds configured limit");
  let payload;
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)); }
  catch { throw new HttpError(400, "request body must be valid UTF-8 JSON"); }
  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    throw new HttpError(400, "request body must be a JSON object");
  }
  return { body, payload };
}

async function validateEvent(payload, agentId, credential) {
  const allowedFields = new Set(["schema_version", "module_id", "project_id", "agent_id", "agent_name", "event_id", "idempotency_key", "event_type", "evidence_level", "summary", "occurred_at", "received_at", "provider", "model_id", "model_version", "session_id", "expected", "observed", "context", "root_cause", "lesson", "prevention", "next_action", "actions_attempted", "evidence_refs", "related_event_ids", "incident_ids", "learning_case_ids", "supersedes", "limitations", "risk_notes"]);
  if (Object.keys(payload).some((key) => !allowedFields.has(key))) throw new HttpError(400, "event contains unsupported fields; only structured append-only learning records are accepted");
  const event = { ...payload };
  if (event.agent_id !== agentId) throw new HttpError(403, "event agent_id does not match authenticated identity");
  if (typeof event.module_id !== "string" || !Object.hasOwn(MODULE_PROJECTS, event.module_id) || READ_ONLY_SCOPES.has(event.module_id)) {
    throw new HttpError(400, `unregistered module_id: ${event.module_id}`);
  }
  const projectId = MODULE_PROJECTS[event.module_id];
  if (event.project_id && event.project_id !== projectId) throw new HttpError(400, "project_id does not match the registered module owner");
  event.project_id = projectId;
  // The vault owner provisions this label; never trust an agent-supplied display identity.
  if (event.agent_name !== undefined && event.agent_name !== credential.displayName) {
    throw new HttpError(403, "event agent_name does not match registered identity");
  }
  event.agent_name = credential.displayName;
  if (!EVENT_TYPES.has(event.event_type)) throw new HttpError(400, "unsupported event_type");
  if (!EVIDENCE_LEVELS.has(event.evidence_level || "unverified")) throw new HttpError(400, "unsupported evidence_level");
  event.evidence_level ||= "unverified";
  if (typeof event.summary !== "string" || !event.summary.trim()) throw new HttpError(400, "summary is required");
  if (typeof event.agent_id !== "string" || !event.agent_id.trim()) throw new HttpError(400, "agent_id is required");
  event.schema_version ||= "1.0";
  if (event.schema_version !== "1.0") throw new HttpError(400, "unsupported schema_version");
  event.occurred_at ||= new Date().toISOString();
  if (!isZonedTimestamp(event.occurred_at)) throw new HttpError(400, "occurred_at must be timezone-aware ISO-8601");
  event.received_at = new Date().toISOString();
  for (const field of ["provider", "model_id", "model_version", "session_id", "agent_name", "expected", "observed",
    "context", "root_cause", "lesson", "prevention", "next_action"]) {
    if (event[field] === undefined) event[field] = "";
    if (typeof event[field] !== "string") throw new HttpError(400, `${field} must be a string`);
  }
  for (const field of ["actions_attempted", "evidence_refs", "related_event_ids", "incident_ids",
    "learning_case_ids", "supersedes", "limitations", "risk_notes"]) {
    if (event[field] === undefined) event[field] = [];
    if (!Array.isArray(event[field]) || event[field].some((value) => typeof value !== "string" || !value.trim())) {
      throw new HttpError(400, `${field} must contain non-empty strings`);
    }
  }
  if (hasSecretLikeValue(event)) throw new HttpError(400, "secret-like value detected; redact before archiving");
  if (event.idempotency_key !== undefined && typeof event.idempotency_key !== "string") {
    throw new HttpError(400, "idempotency_key must be a string");
  }
  if (!event.idempotency_key) {
    const identity = { ...event };
    delete identity.event_id;
    delete identity.idempotency_key;
    delete identity.received_at;
    event.idempotency_key = await sha256(canonical(identity));
  }
  if (typeof event.idempotency_key !== "string" || !event.idempotency_key.trim()) {
    throw new HttpError(400, "idempotency_key must be a non-empty string");
  }
  event.event_id ||= `evt-${(await sha256(event.idempotency_key)).slice(0, 24)}`;
  if (typeof event.event_id !== "string" || !EVENT_ID_RE.test(event.event_id)) {
    throw new HttpError(400, "event_id must contain only safe identifier characters");
  }
  return event;
}

async function appendEvent(db, event) {
  const stable = stableRecord(event);
  const recordHash = await sha256(canonical(stable));
  const recordJson = canonical(event);
  const batchResults = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO solution_box_records
      (module_id, event_id, idempotency_key, project_id, agent_id, session_id,
       occurred_at, received_at, event_type, evidence_level, record_json, record_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(event.module_id, event.event_id, event.idempotency_key, event.project_id,
        event.agent_id, event.session_id || "", event.occurred_at, event.received_at,
        event.event_type, event.evidence_level, recordJson, recordHash),
    db.prepare(`INSERT OR IGNORE INTO solution_box_index
      (event_id, module_id, project_id, box_id, agent_id, session_id, occurred_at,
       received_at, evidence_level, event_type, canonical_record_hash, sync_state)
      SELECT event_id, module_id, project_id, module_id, agent_id, session_id, occurred_at,
       received_at, evidence_level, event_type, record_hash, 'received'
      FROM solution_box_records WHERE module_id = ? AND event_id = ? AND record_hash = ?`)
      .bind(event.module_id, event.event_id, recordHash),
  ]);
  let existing = await db.prepare("SELECT * FROM solution_box_records WHERE event_id = ? LIMIT 1")
    .bind(event.event_id).first();
  if (!existing) {
    existing = await db.prepare("SELECT * FROM solution_box_records WHERE module_id = ? AND idempotency_key = ? LIMIT 1")
      .bind(event.module_id, event.idempotency_key).first();
  }
  if (!existing) throw new HttpError(500, "solution-box append readback missing event");
  if (existing.module_id !== event.module_id || existing.record_hash !== recordHash) {
    throw new HttpError(409, "conflicting duplicate event or idempotency key");
  }
  const index = await db.prepare("SELECT * FROM solution_box_index WHERE event_id = ?")
    .bind(existing.event_id).first();
  if (!index || index.canonical_record_hash !== recordHash || index.module_id !== event.module_id) {
    throw new HttpError(500, "central solution-box index readback mismatch");
  }
  await db.prepare(`UPDATE solution_box_index SET sync_state = 'readback_verified'
    WHERE event_id = ? AND canonical_record_hash = ?`).bind(existing.event_id, recordHash).run();
  const verifiedIndex = await db.prepare("SELECT sync_state FROM solution_box_index WHERE event_id = ?")
    .bind(existing.event_id).first();
  if (verifiedIndex?.sync_state !== "readback_verified") {
    throw new HttpError(503, "central index verification receipt is not durable yet");
  }
  return {
    status: batchResults?.[0]?.meta?.changes === 1 ? "appended" : "duplicate",
    event_id: existing.event_id,
    module_id: event.module_id,
    sync_state: "readback_verified",
    canonical_record_hash: recordHash,
    remote_readback_path: `/v1/events/${encodeURIComponent(existing.event_id)}`,
    remote_readback_required: true,
  };
}

async function getEvent(db, eventId, credential, agentId) {
  const index = await db.prepare("SELECT * FROM solution_box_index WHERE event_id = ?")
    .bind(eventId).first();
  if (!index) throw new HttpError(404, "event not found");
  if (!credential.modules.has(index.module_id)) throw new HttpError(403, "agent is not authorized to read this module");
  // Shared module scope is not shared inbox access: each agent may read only its own records.
  if (index.agent_id !== agentId) throw new HttpError(404, "event not found");
  if (index.sync_state !== "readback_verified") throw new HttpError(503, "event has not completed remote readback verification");
  const row = await db.prepare("SELECT * FROM solution_box_records WHERE module_id = ? AND event_id = ?")
    .bind(index.module_id, eventId).first();
  if (!row) throw new HttpError(500, "index points to a missing solution-box record");
  let record;
  try { record = JSON.parse(row.record_json); } catch { throw new HttpError(500, "stored event JSON is malformed"); }
  const calculatedHash = await sha256(canonical(stableRecord(record)));
  if (calculatedHash !== row.record_hash || calculatedHash !== index.canonical_record_hash) {
    throw new HttpError(500, "remote readback hash mismatch");
  }
  return {
    event_id: eventId,
    module_id: index.module_id,
    record,
    canonical_record_hash: calculatedHash,
    readback_verified: true,
    protocol_version: PROTOCOL_VERSION,
  };
}

async function handleHeartbeat(db, payload, agentId, credential) {
  const allowed = new Set(["session_id", "provider", "model_id", "model_version", "status",
    "current_commit", "detail", "occurred_at", "heartbeat_id"]);
  if (Object.keys(payload).some((key) => !allowed.has(key))) throw new HttpError(400, "heartbeat contains unsupported fields");
  const status = payload.status || "online";
  if (!new Set(["online", "idle", "working", "stopping"]).has(status)) throw new HttpError(400, "unsupported heartbeat status");
  for (const field of ["provider", "model_id", "model_version", "detail", "occurred_at", "current_commit"]) {
    if (payload[field] !== undefined && typeof payload[field] !== "string") throw new HttpError(400, `heartbeat ${field} must be a string`);
  }
  const sessionId = payload.session_id;
  if (typeof sessionId !== "string" || !sessionId.trim()) throw new HttpError(400, "heartbeat session_id is required");
  const heartbeatId = payload.heartbeat_id;
  if (typeof heartbeatId !== "string" || !EVENT_ID_RE.test(heartbeatId)) throw new HttpError(400, "heartbeat_id is required and must contain only safe identifier characters");
  if (!isZonedTimestamp(payload.occurred_at)) throw new HttpError(400, "occurred_at is required and must be timezone-aware ISO-8601");
  const commit = payload.current_commit || "";
  if (commit && !/^[0-9a-f]{7,40}$/.test(commit)) throw new HttpError(400, "current_commit must be a hexadecimal Git SHA");
  if (!credential.modules.has("agent_identity_heartbeat")) throw new HttpError(403, "agent is not authorized to submit heartbeat");
  const event = {
    module_id: "agent_identity_heartbeat",
    agent_id: agentId,
    agent_name: credential.displayName,
    provider: payload.provider || "unknown",
    model_id: payload.model_id || "",
    model_version: payload.model_version || "",
    session_id: sessionId,
    event_type: "sync_receipt",
    summary: `Agent heartbeat: ${status}`,
    occurred_at: payload.occurred_at,
    context: JSON.stringify({ status, current_commit: commit, detail: payload.detail || "" }),
    evidence_level: "reported",
    idempotency_key: `heartbeat:${agentId}:${sessionId}:${heartbeatId}`,
  };
  const validated = await validateEvent(event, agentId, credential);
  const receipt = await appendEvent(db, validated);
  return { ...receipt, protocol_version: PROTOCOL_VERSION, business_gate: false };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleFetch(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "GET" && path === "/healthz") {
    try {
      const latest = await env.DB.prepare(`SELECT occurred_at FROM service_heartbeat_events
        ORDER BY occurred_at DESC LIMIT 1`).first();
      const ageSeconds = latest ? Math.max(0, Math.floor(Date.now() / 1000 - Date.parse(latest.occurred_at) / 1000)) : null;
      return jsonResponse({ status: latest && ageSeconds <= 180 ? "ok" : "starting_or_stale",
        service: "gpt-cloud-vault", protocol_version: PROTOCOL_VERSION,
        last_service_heartbeat_at: latest?.occurred_at || null, heartbeat_age_seconds: ageSeconds,
        ai_executor_configured: Boolean(env.AI && typeof env.AI.run === "function"),
        business_gate: false }, latest && ageSeconds <= 180 ? 200 : 503);
    } catch {
      return jsonResponse({ status: "unavailable", service: "gpt-cloud-vault", business_gate: false }, 503);
    }
  }
  if (!new Set(["GET", "POST"]).has(request.method)) return jsonResponse({ error: "method not allowed" }, 405);
  if (!(path === "/v1/events" || path === "/v1/heartbeat" || path === "/v1/handshake" || path === "/v1/agents/heartbeats" || path.startsWith("/v1/events/") || path === "/v1/tasks" || path === "/v1/tasks/claim" || path.startsWith("/v1/tasks/"))) {
    return jsonResponse({ error: "route not found" }, 404);
  }
  try {
    let body = new Uint8Array();
    let payload = null;
    if (request.method === "POST") ({ body, payload } = await readJsonBody(request));
    else if (Number(request.headers.get("Content-Length") || 0) > 0) throw new HttpError(400, "GET requests must not include a body");
    const { agentId, credential, nonce } = await authenticate(request, body, env);
    await consumeNonce(env.DB, agentId, nonce);

    if (request.method === "POST" && path === "/v1/events") {
      const event = await validateEvent(payload, agentId, credential);
      if (!credential.modules.has(event.module_id)) throw new HttpError(403, "agent is not authorized for this module");
      const receipt = await appendEvent(env.DB, event);
      return jsonResponse({ ...receipt, protocol_version: PROTOCOL_VERSION }, receipt.status === "appended" ? 201 : 200);
    }
    if (request.method === "POST" && path === "/v1/heartbeat") {
      const receipt = await handleHeartbeat(env.DB, payload, agentId, credential);
      return jsonResponse(receipt, receipt.status === "appended" ? 201 : 200);
    }
    if (request.method === "POST" && path === "/v1/tasks") {
      const receipt = await createTask(env.DB, agentId, credential, payload);
      return jsonResponse(receipt, receipt.status === "queued" ? 201 : 200);
    }
    if (request.method === "POST" && path === "/v1/tasks/claim") return jsonResponse(await claimTask(env.DB, agentId, credential, payload));
    const taskMatch = path.match(new RegExp("^/v1/tasks/([A-Za-z0-9._:-]{1,128})(?:/(complete|fail|events))?$"));
    if (taskMatch && request.method === "GET" && taskMatch[2] === "events") return jsonResponse(await getTaskEvents(env.DB, agentId, credential, taskMatch[1]));
    if (taskMatch && request.method === "GET" && !taskMatch[2]) return jsonResponse(await getTask(env.DB, agentId, credential, taskMatch[1]));
    if (taskMatch && request.method === "POST" && taskMatch[2] === "complete") return jsonResponse(await completeTask(env.DB, agentId, credential, taskMatch[1], payload));
    if (taskMatch && request.method === "POST" && taskMatch[2] === "fail") return jsonResponse(await failTask(env.DB, agentId, credential, taskMatch[1], payload));
    if (request.method === "GET" && path.startsWith("/v1/events/")) {
      let eventId;
      try { eventId = decodeURIComponent(path.slice("/v1/events/".length)); }
      catch { throw new HttpError(400, "invalid event_id"); }
      if (!EVENT_ID_RE.test(eventId)) throw new HttpError(400, "invalid event_id");
      return jsonResponse(await getEvent(env.DB, eventId, credential, agentId));
    }
    if (request.method === "GET" && path === "/v1/agents/heartbeats") {
      if (credential.accessClass !== "internal_service" || !credential.modules.has("agent_registry_read")) {
        throw new HttpError(403, "agent registry read scope required");
      }
      const requestedLimit = Number(url.searchParams.get("limit") || 100);
      if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 200) {
        throw new HttpError(400, "limit must be an integer from 1 to 200");
      }
      const result = await env.DB.prepare(`SELECT agent_id, record_json, received_at FROM (
        SELECT agent_id, record_json, received_at,
          ROW_NUMBER() OVER (PARTITION BY agent_id ORDER BY received_at DESC) AS agent_rank
        FROM solution_box_records WHERE module_id = 'agent_identity_heartbeat'
      ) WHERE agent_rank = 1 ORDER BY received_at DESC LIMIT ?`).bind(requestedLimit).all();
      const now = Date.now();
      const latestByAgent = new Map();
      for (const row of result.results || []) {
        let record;
        try { record = JSON.parse(row.record_json); } catch { continue; }
        if (latestByAgent.has(row.agent_id)) continue;
        let context = {};
        try { context = JSON.parse(record.context || "{}"); } catch { context = {}; }
        const occurredMs = Date.parse(record.occurred_at);
        const receivedMs = Date.parse(record.received_at);
        const heartbeatAge = Number.isFinite(occurredMs) ? Math.max(0, Math.floor((now - occurredMs) / 1000)) : null;
        const receiptAge = Number.isFinite(receivedMs) ? Math.max(0, Math.floor((now - receivedMs) / 1000)) : null;
        const clockDelta = Number.isFinite(occurredMs) && Number.isFinite(receivedMs)
          ? Math.round((receivedMs - occurredMs) / 1000) : null;
        const freshness = clockDelta !== null && Math.abs(clockDelta) > 120 ? "clock_skew"
          : receiptAge !== null && receiptAge <= 180 && heartbeatAge !== null && heartbeatAge <= 180 ? "fresh"
          : "stale";
        latestByAgent.set(row.agent_id, {
          agent_id: row.agent_id,
          agent_name: record.agent_name,
          session_id: record.session_id,
          provider: record.provider,
          model_id: record.model_id,
          model_version: record.model_version,
          status: typeof context.status === "string" ? context.status : "unknown",
          occurred_at: record.occurred_at,
          received_at: record.received_at,
          heartbeat_age_seconds: heartbeatAge,
          receipt_age_seconds: receiptAge,
          clock_delta_seconds: clockDelta,
          freshness,
        });
      }
      return jsonResponse({
        server_time: new Date(now).toISOString(),
        read_only: true,
        returned_count: latestByAgent.size,
        limit: requestedLimit,
        agents: [...latestByAgent.values()],
      });
    }
    if (request.method === "GET" && path === "/v1/handshake") {
      if (!credential.modules.has("agent_identity_heartbeat")) throw new HttpError(403, "agent is not authorized for handshake");
      const latest = await env.DB.prepare(`SELECT r.record_json, i.canonical_record_hash
        FROM solution_box_records r JOIN solution_box_index i ON i.event_id = r.event_id
        WHERE r.module_id = 'agent_identity_heartbeat' AND r.agent_id = ? AND i.sync_state = 'readback_verified'
        ORDER BY r.occurred_at DESC LIMIT 1`).bind(agentId).first();
      let latestHeartbeat = null;
      if (latest) {
        latestHeartbeat = JSON.parse(latest.record_json);
        const hash = await sha256(canonical(stableRecord(latestHeartbeat)));
        if (hash !== latest.canonical_record_hash) throw new HttpError(500, "heartbeat readback hash mismatch");
      }
      const service = await env.DB.prepare(`SELECT occurred_at FROM service_heartbeat_events
        ORDER BY occurred_at DESC LIMIT 1`).first();
      return jsonResponse({ protocol_version: PROTOCOL_VERSION, server_time: new Date().toISOString(),
        agent_id: agentId, agent_name: credential.displayName, allowed_modules: [...credential.modules].sort(),
        latest_agent_heartbeat: latestHeartbeat, service_heartbeat_at: service?.occurred_at || null,
        bootstrap_required: true, bootstrap_manifest: AI_BOOTSTRAP_MANIFEST,
        learning_access: credential.modules.has("ai_learning_core"),
        business_gate: false });
    }
    throw new HttpError(404, "route not found");
  } catch (error) {
    if (error instanceof HttpError || error instanceof TaskError) return jsonResponse({ error: error.message, business_gate: false }, error.status);
    return jsonResponse({ error: "internal vault error", business_gate: false }, 500);
  }
}

export default {
  fetch: handleFetch,
  async scheduled(controller, env) {
    const scheduledAt = new Date(controller.scheduledTime || Date.now()).toISOString();
    const cron = String(controller.cron || "unknown");
    const heartbeatId = `svc-${await sha256(`${scheduledAt}:${cron}`).then((value) => value.slice(0, 24))}`;
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO service_heartbeat_events
        (heartbeat_id, occurred_at, cron, status) VALUES (?, ?, ?, 'ok')`)
        .bind(heartbeatId, scheduledAt, cron),
      env.DB.prepare("DELETE FROM used_nonces WHERE used_at < ?")
        .bind(Math.floor(Date.now() / 1000) - 7 * 86400),
    ]);
    await reapExpiredTasks(env.DB);
    await processOneAiTask(env);
  },
};
