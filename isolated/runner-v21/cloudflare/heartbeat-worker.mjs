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

function validEvent(value) {
  return value && value.kind === "heartbeat" &&
    typeof value.instance_id === "string" && value.instance_id.length > 0 &&
    typeof value.heartbeat_at === "string" && Number.isFinite(Date.parse(value.heartbeat_at)) &&
    value.queue && Number.isInteger(value.queue.pending) &&
    Number.isInteger(value.queue.done) && Number.isInteger(value.queue.failed);
}

export class HeartbeatLedger {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/append") {
      const event = await request.json();
      if (!validEvent(event)) return Response.json({ error: "invalid_heartbeat_event" }, { status: 400 });
      const key = "event:" + encodeURIComponent(event.instance_id) + ":" + encodeURIComponent(event.heartbeat_at);
      const existing = await this.state.storage.get(key);
      if (existing) return Response.json({ accepted: true, duplicate: true }, { status: 200 });
      await this.state.storage.put(key, event);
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
      if (declaredLength > 16384) return new Response("payload_too_large", { status: 413 });
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 16384) return new Response("payload_too_large", { status: 413 });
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
