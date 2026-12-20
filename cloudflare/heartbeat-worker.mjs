// Cloudflare Worker: authenticated, append-only heartbeat collector.
// Bind HEARTBEAT_LEDGER to HeartbeatLedger and set HEARTBEAT_TOKEN as a secret.
function authorized(request, env) {
  const expected = env.HEARTBEAT_TOKEN || "";
  const supplied = request.headers.get("authorization") || "";
  const prefix = "Bearer ";
  if (!expected || !supplied.startsWith(prefix)) return false;
  const actual = supplied.slice(prefix.length);
  let mismatch = actual.length ^ expected.length;
  const n = Math.max(actual.length, expected.length);
  for (let i = 0; i < n; i++) mismatch |= (actual.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return mismatch === 0;
}

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function validTimestamp(value) {
  return typeof value === "string" && ISO_WITH_OFFSET.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validEvent(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.kind !== "heartbeat") return false;
  if (typeof value.instance_id !== "string" ||
      value.instance_id.length < 1 || value.instance_id.length > 128 ||
      !/^[A-Za-z0-9._:-]+$/.test(value.instance_id)) return false;
  if (!validTimestamp(value.heartbeat_at)) return false;
  for (const field of ["process_started_at", "last_poll_at"]) {
    if (value[field] !== undefined && !validTimestamp(value[field])) return false;
  }
  if (!value.queue || typeof value.queue !== "object" || Array.isArray(value.queue)) return false;
  if (value.queue_counts_available !== undefined &&
      typeof value.queue_counts_available !== "boolean") return false;
  const queueCountsAvailable = value.queue_counts_available !== false;
  let hasUnavailableQueueCount = false;
  for (const field of ["pending", "done", "failed"]) {
    if (value.queue[field] === null) {
      hasUnavailableQueueCount = true;
      if (queueCountsAvailable) return false;
      continue;
    }
    if (!Number.isSafeInteger(value.queue[field]) || value.queue[field] < 0 || value.queue[field] > 1000000000) return false;
  }
  if (!queueCountsAvailable &&
      (!hasUnavailableQueueCount || value.last_error_code !== "queue_count_unavailable")) return false;
  if (value.current_task_id !== undefined &&
      (typeof value.current_task_id !== "string" || value.current_task_id.length > 128)) return false;
  if (value.last_error_code !== undefined &&
      (typeof value.last_error_code !== "string" || value.last_error_code.length > 128)) return false;
  return true;
}

async function readLimitedBody(request, limit) {
  if (!request.body) return { tooLarge: false, text: "" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return { tooLarge: true, text: "" };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { tooLarge: false, text: new TextDecoder().decode(bytes) };
}

export class HeartbeatLedger {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/append") {
      const event = await request.json();
      if (!validEvent(event)) return Response.json({ error: "invalid_heartbeat_event" }, { status: 400 });
      const epoch = String(Date.parse(event.heartbeat_at)).padStart(13, "0");
      const key = "event:" + epoch + ":" + encodeURIComponent(event.instance_id);
      const inserted = await this.state.storage.transaction(async (transaction) => {
        const existing = await transaction.get(key);
        if (existing) return false;
        await transaction.put(key, event);
        return true;
      });
      if (!inserted) return Response.json({ accepted: true, duplicate: true }, { status: 200 });
      return Response.json({ accepted: true, duplicate: false }, { status: 201 });
    }
    if (request.method === "GET" && url.pathname === "/status") {
      const entries = await this.state.storage.list({ prefix: "event:", reverse: true, limit: 100 });
      return Response.json({ events: Array.from(entries.values()) });
    }
    return new Response("not_found", { status: 404 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/heartbeat" && url.pathname !== "/status") {
      return new Response("not_found", { status: 404 });
    }
    if (!authorized(request, env)) return new Response("unauthorized", { status: 401 });
    const id = env.HEARTBEAT_LEDGER.idFromName("global-heartbeat-ledger");
    const stub = env.HEARTBEAT_LEDGER.get(id);
    if (url.pathname === "/heartbeat") {
      if (request.method !== "POST") return new Response("method_not_allowed", { status: 405 });
      const declaredLength = Number(request.headers.get("content-length") || 0);
      if (Number.isFinite(declaredLength) && declaredLength > 16384) {
        return new Response("payload_too_large", { status: 413 });
      }
      const body = await readLimitedBody(request, 16384);
      if (body.tooLarge) return new Response("payload_too_large", { status: 413 });
      const raw = body.text;
      let event;
      try { event = JSON.parse(raw); } catch { return new Response("invalid_json", { status: 400 }); }
      if (!validEvent(event)) return new Response("invalid_heartbeat_event", { status: 400 });
      return stub.fetch("https://ledger.internal/append", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event)
      });
    }
    if (request.method !== "GET") return new Response("method_not_allowed", { status: 405 });
    return stub.fetch("https://ledger.internal/status");
  }
};
