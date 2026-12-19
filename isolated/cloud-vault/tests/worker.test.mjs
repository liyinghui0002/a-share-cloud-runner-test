import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { signRequest } from '../src/index.js';

class LocalStatement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new LocalStatement(this.db, this.sql, values); }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes || 0) } };
  }
  async first() { return this.db.prepare(this.sql).get(...this.values) || null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
}

class LocalD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    for (const migration of ["0001_init.sql", "0002_task_queue.sql"]) {
      this.sqlite.exec(readFileSync(new URL(`../migrations/${migration}`, import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new LocalStatement(this.sqlite, sql); }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}

const secret = 'local-test-secret-with-more-than-thirty-two-bytes';
const modules = ['ai_learning_core', 'agent_identity_heartbeat', 'network_intake_sync'];
function makeEnv() {
  return {
    DB: new LocalD1(),
    SOLUTION_BOX_AGENT_KEYS: JSON.stringify({ 'agent-test': { secret, display_name: '豆包', modules } }),
  };
}

let nonceCounter = 0;
function nextNonce() {
  nonceCounter += 1;
  return `nonce-test-${String(nonceCounter).padStart(12, '0')}`;
}

async function signedRequest(env, method, path, payload, nonce = nextNonce(), timestamp = String(Math.floor(Date.now() / 1000))) {
  const body = payload === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(payload));
  const signature = await signRequest(secret, method, path, timestamp, nonce, body);
  const headers = {
    'X-AI-Agent': 'agent-test',
    'X-AI-Timestamp': timestamp,
    'X-AI-Nonce': nonce,
    'X-AI-Signature': signature,
  };
  const init = { method, headers };
  if (method === 'POST') {
    init.body = body;
    headers['Content-Type'] = 'application/json';
  }
  return new Request(`https://vault.test${path}`, init);
}

async function signedRequestAs(env, agentId, agentSecret, method, path, payload) {
  const nonce = nextNonce();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = payload === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(payload));
  const signature = await signRequest(agentSecret, method, path, timestamp, nonce, body);
  const headers = {
    'X-AI-Agent': agentId, 'X-AI-Timestamp': timestamp, 'X-AI-Nonce': nonce, 'X-AI-Signature': signature,
  };
  const init = { method, headers };
  if (method === 'POST') { init.body = body; headers['Content-Type'] = 'application/json'; }
  return new Request(`https://vault.test${path}`, init);
}

function sampleEvent(overrides = {}) {
  return {
    module_id: 'ai_learning_core',
    agent_id: 'agent-test',
    event_type: 'success',
    summary: 'local vault acceptance event',
    occurred_at: '2026-12-17T20:00:00+08:00',
    provider: 'test-provider',
    model_id: 'test-model',
    session_id: 'session-001',
    evidence_level: 'reported',
    idempotency_key: 'stable-local-event-001',
    ...overrides,
  };
}


test('registered agent display name is returned by handshake and cannot be spoofed by an event', async () => {
  const env = makeEnv();
  try {
    const handshake = await worker.fetch(await signedRequest(env, 'GET', '/v1/handshake'), env);
    assert.equal(handshake.status, 200);
    assert.equal((await handshake.json()).agent_name, '豆包');

    const spoof = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      agent_name: '小艺', idempotency_key: 'spoofed-agent-name-001',
    })), env);
    assert.equal(spoof.status, 403);
    assert.match((await spoof.json()).error, /registered identity/);

    const valid = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      idempotency_key: 'registered-agent-name-001',
    })), env);
    assert.equal(valid.status, 201);
    const receipt = await valid.json();
    const readback = await worker.fetch(await signedRequest(env, 'GET', receipt.remote_readback_path), env);
    assert.equal((await readback.json()).record.agent_name, '豆包');

    // A second agent may share the intake module but must not read the first
    // agent's inbox record by guessing or receiving its event ID.
    const secondSecret = 'second-local-test-secret-with-more-than-thirty-two-bytes';
    env.SOLUTION_BOX_AGENT_KEYS = JSON.stringify({
      'agent-test': { secret, display_name: '豆包', modules },
      'agent-second': { secret: secondSecret, display_name: '小艺', modules },
    });
    const secondNonce = nextNonce();
    const secondTimestamp = String(Math.floor(Date.now() / 1000));
    const secondSignature = await signRequest(
      secondSecret, 'GET', receipt.remote_readback_path, secondTimestamp,
      secondNonce, new Uint8Array(),
    );
    const secondRequest = new Request(`https://vault.test${receipt.remote_readback_path}`, {
      method: 'GET',
      headers: {
        'X-AI-Agent': 'agent-second',
        'X-AI-Timestamp': secondTimestamp,
        'X-AI-Nonce': secondNonce,
        'X-AI-Signature': secondSignature,
      },
    });
    const crossAgentReadback = await worker.fetch(secondRequest, env);
    assert.equal(crossAgentReadback.status, 404);
    assert.match((await crossAgentReadback.json()).error, /event not found/);
  } finally { env.DB.close(); }
});

test('health is stale until the scheduled service heartbeat has run', async () => {
  const env = makeEnv();
  try {
    const before = await worker.fetch(new Request('https://vault.test/healthz'), env);
    assert.equal(before.status, 503);
    await worker.scheduled({ scheduledTime: Date.now(), cron: '* * * * *' }, env);
    const after = await worker.fetch(new Request('https://vault.test/healthz'), env);
    assert.equal(after.status, 200);
    const body = await after.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.business_gate, false);
    assert.equal(body.ai_executor_configured, false);
    assert.ok(body.last_service_heartbeat_at);
  } finally { env.DB.close(); }
});

test('scheduled heartbeat is idempotent for the same scheduled invocation', async () => {
  const env = makeEnv();
  try {
    const controller = { scheduledTime: Date.parse('2026-12-17T12:01:00.000Z'), cron: '* * * * *' };
    await worker.scheduled(controller, env);
    await worker.scheduled(controller, env);
    const rows = env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM service_heartbeat_events').get();
    assert.equal(rows.n, 1);
  } finally { env.DB.close(); }
});

test('event POST and separate authenticated GET verify the same record hash', async () => {
  const env = makeEnv();
  try {
    const post = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent()), env);
    assert.equal(post.status, 201);
    const receipt = await post.json();
    assert.equal(receipt.status, 'appended');
    assert.equal(receipt.sync_state, 'readback_verified');
    assert.equal(env.DB.sqlite.prepare('SELECT sync_state FROM solution_box_index WHERE event_id = ?').get(receipt.event_id).sync_state, 'readback_verified');
    assert.equal(receipt.remote_readback_required, true);

    const get = await worker.fetch(await signedRequest(env, 'GET', receipt.remote_readback_path), env);
    assert.equal(get.status, 200);
    const readback = await get.json();
    assert.equal(readback.readback_verified, true);
    assert.equal(readback.event_id, receipt.event_id);
    assert.equal(readback.canonical_record_hash, receipt.canonical_record_hash);
    assert.equal(readback.record.summary, 'local vault acceptance event');
    assert.equal(readback.record.agent_name, '豆包');
  } finally { env.DB.close(); }
});

test('same event retry with a fresh nonce is idempotent and does not add a second row', async () => {
  const env = makeEnv();
  try {
    const payload = sampleEvent();
    const first = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', payload), env);
    assert.equal(first.status, 201);
    const firstReceipt = await first.json();
    const retry = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', payload), env);
    assert.equal(retry.status, 200);
    const retryReceipt = await retry.json();
    assert.equal(retryReceipt.status, 'duplicate');
    assert.equal(retryReceipt.event_id, firstReceipt.event_id);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 1);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_index').get().n, 1);
  } finally { env.DB.close(); }
});

test('replayed nonce is rejected', async () => {
  const env = makeEnv();
  try {
    const payload = sampleEvent();
    const timestamp = String(Math.floor(Date.now() / 1000));
    const first = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', payload, 'nonce-replay-test-0001', timestamp), env);
    assert.equal(first.status, 201);
    const replay = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', payload, 'nonce-replay-test-0001', timestamp), env);
    assert.equal(replay.status, 409);
  } finally { env.DB.close(); }
});

test('prototype properties are not accepted as registered modules', async () => {
  const env = makeEnv();
  try {
    const invalidEvent = await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      module_id: 'constructor', idempotency_key: 'prototype-module-event',
    }));
    const response = await worker.fetch(invalidEvent, env);
    assert.equal(response.status, 400);

    env.SOLUTION_BOX_AGENT_KEYS = JSON.stringify({
      'agent-test': { secret, modules: ['agent_identity_heartbeat', 'toString'] },
    });
    const handshake = await worker.fetch(
      await signedRequest(env, 'GET', '/v1/handshake'), env,
    );
    assert.equal(handshake.status, 503);
  } finally { env.DB.close(); }
});


test('external collaborator credentials cannot be provisioned with business-module access', async () => {
  const env = makeEnv();
  try {
    env.SOLUTION_BOX_AGENT_KEYS = JSON.stringify({
      'agent-test': { secret, display_name: '豆包', modules: ['agent_identity_heartbeat', 'selection_leader'] },
    });
    const response = await worker.fetch(await signedRequest(env, 'GET', '/v1/handshake'), env);
    assert.equal(response.status, 503);
    // Keep configuration-validation details normalized for unauthenticated callers.
    assert.match((await response.json()).error, /agent authentication is not configured/);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 0);
  } finally { env.DB.close(); }
});


test('external learning intake rejects repository paths, code patches and arbitrary file payloads', async () => {
  const env = makeEnv();
  try {
    const request = await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      repository_path: 'src/strategy.py',
      patch: 'replace strategy logic',
      file_content: 'malicious code',
      idempotency_key: 'no-code-write-001',
    }));
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /only structured append-only learning records/);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 0);
  } finally { env.DB.close(); }
});

test('agent cannot write outside its module allowlist', async () => {
  const env = makeEnv();
  try {
    const request = await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      module_id: 'selection_leader', idempotency_key: 'out-of-scope-001',
    }));
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /not authorized/);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 0);
  } finally { env.DB.close(); }
});

test('heartbeat is isolated, idempotent and never a business gate', async () => {
  const env = makeEnv();
  try {
    const payload = {
      session_id: 'session-agent-test', provider: 'test-provider', model_id: 'test-model',
      status: 'working', current_commit: 'abcdef0123456789',
      heartbeat_id: 'heartbeat-20261217T120000Z', occurred_at: '2026-12-17T20:00:00+08:00',
    };
    const first = await worker.fetch(await signedRequest(env, 'POST', '/v1/heartbeat', payload), env);
    assert.equal(first.status, 201);
    const firstBody = await first.json();
    assert.equal(firstBody.business_gate, false);
    const retry = await worker.fetch(await signedRequest(env, 'POST', '/v1/heartbeat', payload), env);
    assert.equal(retry.status, 200);
    assert.equal((await retry.json()).status, 'duplicate');
    assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM solution_box_records WHERE module_id='agent_identity_heartbeat'").get().n, 1);
    assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM solution_box_records WHERE module_id='selection_leader'").get().n, 0);
  } finally { env.DB.close(); }
});

test('startup handshake returns scoped modules and last heartbeat', async () => {
  const env = makeEnv();
  try {
    const payload = {
      session_id: 'session-agent-test', status: 'online', heartbeat_id: 'heartbeat-handshake-001',
      occurred_at: '2026-12-17T20:00:00+08:00',
    };
    await worker.fetch(await signedRequest(env, 'POST', '/v1/heartbeat', payload), env);
    const response = await worker.fetch(await signedRequest(env, 'GET', '/v1/handshake'), env);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.agent_id, 'agent-test');
    assert.equal(result.business_gate, false);
    assert.ok(result.allowed_modules.includes('agent_identity_heartbeat'));
    assert.equal(result.latest_agent_heartbeat.session_id, 'session-agent-test');
  } finally { env.DB.close(); }
});

test('invalid signature and stale timestamp are rejected', async () => {
  const env = makeEnv();
  try {
    const request = await signedRequest(env, 'POST', '/v1/events', sampleEvent());
    const badHeaders = new Headers(request.headers);
    badHeaders.set('X-AI-Signature', '0'.repeat(64));
    const bad = new Request(request.url, { method: 'POST', headers: badHeaders, body: await request.clone().arrayBuffer() });
    assert.equal((await worker.fetch(bad, env)).status, 401);
    const stale = await signedRequest(env, 'POST', '/v1/events', sampleEvent({ idempotency_key: 'stale-event' }),
      nextNonce(), String(Math.floor(Date.now() / 1000) - 1000));
    assert.equal((await worker.fetch(stale, env)).status, 401);
  } finally { env.DB.close(); }
});

test('tampered stored record fails remote hash verification', async () => {
  const env = makeEnv();
  try {
    const post = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent()), env);
    const receipt = await post.json();
    env.DB.sqlite.prepare("UPDATE solution_box_records SET record_json = replace(record_json, 'acceptance', 'tampered') WHERE event_id = ?")
      .run(receipt.event_id);
    const readback = await worker.fetch(await signedRequest(env, 'GET', receipt.remote_readback_path), env);
    assert.equal(readback.status, 500);
    assert.match((await readback.json()).error, /hash mismatch/);
  } finally { env.DB.close(); }
});

test('oversized payload and unknown route are rejected', async () => {
  const env = makeEnv();
  try {
    const huge = 'x'.repeat(64 * 1024 + 1);
    const response = await worker.fetch(new Request('https://vault.test/v1/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': String(huge.length) }, body: huge,
    }), env);
    assert.equal(response.status, 413);
    assert.equal((await worker.fetch(new Request('https://vault.test/unknown'), env)).status, 404);
  } finally { env.DB.close(); }
});

test('event and central index writes roll back together if the second write fails', async () => {
  const env = makeEnv();
  try {
    env.DB.batch = async (statements) => {
      env.DB.sqlite.exec('BEGIN');
      try {
        await statements[0].run();
        throw new Error('simulated central-index write failure');
      } catch (error) {
        env.DB.sqlite.exec('ROLLBACK');
        throw error;
      }
    };
    const response = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent()), env);
    assert.equal(response.status, 500);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 0);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_index').get().n, 0);
  } finally { env.DB.close(); }
});

test('event IDs are globally unique across independent boxes', async () => {
  const env = makeEnv();
  try {
    const first = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({ event_id: 'global-event-0001' })), env);
    assert.equal(first.status, 201);
    const second = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      module_id: 'network_intake_sync', event_id: 'global-event-0001', idempotency_key: 'another-module-key',
    })), env);
    assert.equal(second.status, 409);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 1);
  } finally { env.DB.close(); }
});

test('credential field names and labeled API tokens are rejected before archive', async () => {
  const env = makeEnv();
  try {
    const fieldName = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      api_token: 'not-a-recognized-token-format',
      idempotency_key: 'credential-field-name-case',
    })), env);
    assert.equal(fieldName.status, 400);

    const labeled = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      context: 'CF_API_TOKEN=not-a-recognized-token-format',
      idempotency_key: 'credential-assignment-case',
    })), env);
    assert.equal(labeled.status, 400);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 0);
  } finally { env.DB.close(); }
});

test('secret-like payload content is rejected before archive', async () => {
  const env = makeEnv();
  try {
    const response = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      context: 'Bearer abcdefghijklmnopqrstuvwxyz0123456789',
      idempotency_key: 'secret-rejection-case',
    })), env);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /secret-like/);
    assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM solution_box_records').get().n, 0);
  } finally { env.DB.close(); }
});


test('handshake publishes the versioned AI learning bootstrap manifest without creating a business gate', async () => {
  const env = makeEnv();
  try {
    const response = await worker.fetch(await signedRequest(env, 'GET', '/v1/handshake'), env);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.bootstrap_required, true);
    assert.equal(result.learning_access, true);
    assert.equal(result.bootstrap_manifest.manifest_version, '2026-12-19.29');
    assert.equal(result.bootstrap_manifest.ref, '9fdc4e88f8931db434a4584bdd5a6e0b02f7b85f');
    assert.equal(result.bootstrap_manifest.repository, 'liyinghui0002/ai-cloud-workstation');
    assert.equal(result.bootstrap_manifest.reference_client.path, 'cloud-vault/client/agent-bootstrap.mjs');
    assert.match(result.bootstrap_manifest.reference_client.blob_sha, /^[a-f0-9]{40}$/);
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'AI_WORK_METHOD.md' && /^[a-f0-9]{40}$/.test(doc.blob_sha)));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'cloud-vault/AI_AGENT_BOOTSTRAP.md' && /^[a-f0-9]{40}$/.test(doc.blob_sha)));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'cloud-vault/AI_AGENT_BOOTSTRAP.md' && doc.blob_sha === '3d694a00ce0efdbee00fb03cbc9919f2f56d1198'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'IDLE_INTERVAL_AUTONOMY_LOOP.md' && doc.blob_sha === '85ce94124f27af9a1c634ba2d4c0ec6ab490afb0'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'ERROR_BOX.md' && /^[a-f0-9]{40}$/.test(doc.blob_sha)));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'cloud-vault/TASK_RUNTIME.md' && doc.blob_sha === 'f3604f8cdd66cc8174061aa089cfb3e7d072904e'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'MULTI_PLATFORM_CAMPAIGN_BOARD.md' && doc.blob_sha === 'dd43c458b5b6468c477913defc55eda654131502'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'MASTER_BRAIN_DELEGATION_PROTOCOL.md' && doc.blob_sha === 'cb4b895140028c06da7d9fe6a097ec43883694f7'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'ERROR_BOX.md' && doc.blob_sha === '83ef57916afbcc57f5cd6625ea6e873575457076'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'FAILURE_INDEX.md' && doc.blob_sha === 'a6c8bfdf5e899dbad662eb0cefec419769672f83'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'SUCCESS_CASES.md' && doc.blob_sha === '3d1f419ac15823b220023f2f9918d39be8df9e15'));
    assert.ok(result.bootstrap_manifest.required_documents.some((doc) =>
      doc.path === 'AI_WORK_METHOD.md' && doc.blob_sha === '42fdac98db755e7968b028537e1df891d31b15cd'));
    assert.ok(result.bootstrap_manifest.startup_sequence.includes('verify_each_document_blob_sha'));
    assert.equal(result.bootstrap_manifest.heartbeat_policy.recommended_interval_seconds, 300);
    assert.equal(result.bootstrap_manifest.heartbeat_policy.dormant_agent_wakeup_supported, false);
    assert.deepEqual(result.bootstrap_manifest.heartbeat_policy.status_values, ['online', 'idle', 'working', 'stopping']);
    assert.equal(result.bootstrap_manifest.non_interference.business_gate, false);
    assert.equal(result.bootstrap_manifest.non_interference.may_gate_a_share_selection_or_t_trading, false);
    assert.equal(result.business_gate, false);
  } finally { env.DB.close(); }
});


test('authenticated task routes enforce dispatcher and worker identities end-to-end', async () => {
  const env = makeEnv();
  const dispatcherSecret = 'dispatcher-test-secret-with-more-than-thirty-two-bytes';
  const workerSecret = 'worker-test-secret-with-more-than-thirty-two-bytes';
  env.SOLUTION_BOX_AGENT_KEYS = JSON.stringify({
    'agent-test': { secret, display_name: '豆包', modules },
    'agent-dispatch': { secret: dispatcherSecret, display_name: 'GPT Dispatcher',
      access_class: 'internal_service', modules: ['task_dispatch', 'selection_leader'] },
    'agent-worker': { secret: workerSecret, display_name: 'Worker A',
      access_class: 'internal_service', modules: ['selection_leader'] },
  });
  try {
    const payload = {
      module_id: 'selection_leader', task_type: 'research',
      input: { topic: 'capital-attitude evidence gaps', as_of: '2026-12-19' },
      idempotency_key: 'route-task-idempotency-001',
    };
    const deniedExternal = await worker.fetch(
      await signedRequest(env, 'POST', '/v1/tasks', payload), env,
    );
    assert.equal(deniedExternal.status, 403);

    const created = await worker.fetch(await signedRequestAs(
      env, 'agent-dispatch', dispatcherSecret, 'POST', '/v1/tasks', payload,
    ), env);
    assert.equal(created.status, 201);
    const receipt = await created.json();
    assert.equal(receipt.status, 'queued');
    assert.equal(receipt.task.idempotency_key, payload.idempotency_key);

    const claimed = await worker.fetch(await signedRequestAs(
      env, 'agent-worker', workerSecret, 'POST', '/v1/tasks/claim',
      { module_id: 'selection_leader', lease_seconds: 60 },
    ), env);
    assert.equal(claimed.status, 200);
    const lease = await claimed.json();
    assert.equal(lease.status, 'claimed');

    const completed = await worker.fetch(await signedRequestAs(
      env, 'agent-worker', workerSecret, 'POST', `/v1/tasks/${lease.task.task_id}/complete`,
      { lease_token: lease.lease_token, result: { summary: 'review completed' } },
    ), env);
    assert.equal(completed.status, 200);
    assert.equal((await completed.json()).status, 'succeeded');

    const status = await worker.fetch(await signedRequestAs(
      env, 'agent-dispatch', dispatcherSecret, 'GET', `/v1/tasks/${receipt.task.task_id}`,
    ), env);
    assert.equal(status.status, 200);
    assert.equal((await status.json()).task.status, 'succeeded');

    const workerReadback = await worker.fetch(await signedRequestAs(
      env, 'agent-worker', workerSecret, 'GET', `/v1/tasks/${receipt.task.task_id}`,
    ), env);
    assert.equal(workerReadback.status, 200);
    assert.equal((await workerReadback.json()).task.status, 'succeeded');

    const eventReadback = await worker.fetch(await signedRequestAs(
      env, 'agent-worker', workerSecret, 'GET', `/v1/tasks/${receipt.task.task_id}/events`,
    ), env);
    assert.equal(eventReadback.status, 200);
    assert.deepEqual((await eventReadback.json()).events.map((event) => event.event_type),
      ['created', 'claimed', 'succeeded']);

    const forbiddenClaim = await worker.fetch(await signedRequest(
      env, 'POST', '/v1/tasks/claim', { module_id: 'selection_leader' },
    ), env);
    assert.equal(forbiddenClaim.status, 403);
  } finally { env.DB.close(); }
});


test('cross-agent heartbeat observer is read-only and requires internal registry scope', async () => {
  const env = makeEnv();
  try {
    const denied = await worker.fetch(await signedRequest(env, 'GET', '/v1/agents/heartbeats'), env);
    assert.equal(denied.status, 403);

    const secondSecret = 'cloudops2-local-test-secret-with-more-than-thirty-two-bytes';
    env.SOLUTION_BOX_AGENT_KEYS = JSON.stringify({
      'agent-test': { secret, display_name: '豆包', modules: [...modules, 'agent_registry_read'], access_class: 'internal_service' },
      'cloudops2': { secret: secondSecret, display_name: 'CloudOps2', modules: ['agent_identity_heartbeat'] },
    });
    const now = new Date().toISOString();
    const heartbeat = (session_id, heartbeat_id) => ({
      session_id, provider: 'test-runner', model_id: 'runner', model_version: '1',
      status: 'idle', occurred_at: now, heartbeat_id,
    });
    const first = await worker.fetch(await signedRequestAs(env, 'agent-test', secret, 'POST', '/v1/heartbeat',
      heartbeat('session-gpt', 'heartbeat-gpt-001')), env);
    const second = await worker.fetch(await signedRequestAs(env, 'cloudops2', secondSecret, 'POST', '/v1/heartbeat',
      heartbeat('session-cloudops2', 'heartbeat-cloudops2-001')), env);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);

    const response = await worker.fetch(await signedRequest(env, 'GET', '/v1/agents/heartbeats'), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.read_only, true);
    assert.equal(body.returned_count, 2);
    assert.deepEqual(body.agents.map(item => item.agent_id).sort(), ['agent-test', 'cloudops2']);
    assert.ok(body.agents.every(item => item.received_at && item.occurred_at && item.freshness === 'fresh'));
    assert.ok(body.agents.every(item => !Object.hasOwn(item, 'detail')));
  } finally { env.DB.close(); }
});

test('read-only agent registry scope cannot be used to append learning events', async () => {
  const env = makeEnv();
  try {
    env.SOLUTION_BOX_AGENT_KEYS = JSON.stringify({
      'agent-test': { secret, display_name: '豆包', modules: [...modules, 'agent_registry_read'], access_class: 'internal_service' },
    });
    const response = await worker.fetch(await signedRequest(env, 'POST', '/v1/events', sampleEvent({
      module_id: 'agent_registry_read', idempotency_key: 'read-only-scope-write-attempt',
    })), env);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /unregistered module_id/);
  } finally { env.DB.close(); }
});
