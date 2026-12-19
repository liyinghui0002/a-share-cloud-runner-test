import test from "node:test";
import assert from "node:assert/strict";
import worker, { HeartbeatLedger } from "../cloudflare/heartbeat-worker.mjs";

function memoryState() {
  const map = new Map();
  return { storage: {
    async get(k) { return map.get(k); },
    async put(k,v) { map.set(k,v); },
    async list({prefix="",reverse=false,limit=100}={}) {
      let entries=[...map.entries()].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b));
      if(reverse) entries.reverse();
      return new Map(entries.slice(0,limit));
    }
  }};
}
function envFor(state) {
  const ledger = new HeartbeatLedger(state);
  return { HEARTBEAT_TOKEN:"test-secret", HEARTBEAT_LEDGER:{
    idFromName(name) { return name; },
    get() { return { fetch:(url,init)=>ledger.fetch(new Request(url,init)) }; }
  }};
}
const event={kind:"heartbeat",instance_id:"test-agent",heartbeat_at:"2026-12-19T08:00:00.000Z",queue:{pending:2,done:3,failed:0},last_error_code:"none"};

test("rejects unauthenticated writes", async()=>{
  const res=await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",body:JSON.stringify(event)}),envFor(memoryState()));
  assert.equal(res.status,401);
});
test("accepts authenticated heartbeat and reports duplicate idempotently", async()=>{
  const env=envFor(memoryState());
  const req=()=>new Request("https://collector/heartbeat",{method:"POST",headers:{authorization:"Bearer test-secret"},body:JSON.stringify(event)});
  const first=await worker.fetch(req(),env);
  const second=await worker.fetch(req(),env);
  assert.equal(first.status,201);
  assert.deepEqual(await first.json(),{accepted:true,duplicate:false});
  assert.equal(second.status,200);
  assert.deepEqual(await second.json(),{accepted:true,duplicate:true});
});
test("rejects malformed heartbeat and oversized payload", async()=>{
  const env=envFor(memoryState());
  const auth={authorization:"Bearer test-secret"};
  const bad=await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",headers:auth,body:"{}"}),env);
  assert.equal(bad.status,400);
  const large=await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",headers:auth,body:" ".repeat(17000)}),env);
  assert.equal(large.status,413);
});
test("status endpoint is authenticated and returns append-only events", async()=>{
  const env=envFor(memoryState());
  await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",headers:{authorization:"Bearer test-secret"},body:JSON.stringify(event)}),env);
  const status=await worker.fetch(new Request("https://collector/status",{headers:{authorization:"Bearer test-secret"}}),env);
  assert.equal(status.status,200);
  assert.deepEqual((await status.json()).events,[event]);
});
