import test from "node:test";
import assert from "node:assert/strict";
import worker, { HeartbeatLedger } from "../cloudflare/heartbeat-worker.mjs";

function memoryState() {
  const map = new Map();
  let transactionTail = Promise.resolve();
  return { storage: {
    async get(k) { return map.get(k); },
    async put(k,v) { map.set(k,v); },
    async transaction(callback) {
      let release;
      const previous = transactionTail;
      transactionTail = new Promise(resolve => { release = resolve; });
      await previous;
      try {
        return await callback({
          get: async k => map.get(k),
          put: async (k,v) => { map.set(k,v); }
        });
      } finally { release(); }
    },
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


test("concurrent duplicate heartbeats are atomically idempotent", async()=>{
  const env=envFor(memoryState());
  const req=()=>new Request("https://collector/heartbeat",{method:"POST",headers:{authorization:"Bearer test-secret"},body:JSON.stringify(event)});
  const responses=await Promise.all(Array.from({length:12},()=>worker.fetch(req(),env)));
  assert.equal(responses.filter(r=>r.status===201).length,1);
  assert.equal(responses.filter(r=>r.status===200).length,11);
});

test("status ordering is global across agents by heartbeat time", async()=>{
  const env=envFor(memoryState());
  const events=[
    {...event,instance_id:"agent-a",heartbeat_at:"2026-12-19T08:00:00.000Z"},
    {...event,instance_id:"agent-b",heartbeat_at:"2026-12-19T08:02:00.000Z"},
    {...event,instance_id:"agent-a",heartbeat_at:"2026-12-19T08:01:00.000Z"}
  ];
  for(const item of events){
    await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",headers:{authorization:"Bearer test-secret"},body:JSON.stringify(item)}),env);
  }
  const status=await worker.fetch(new Request("https://collector/status",{headers:{authorization:"Bearer test-secret"}}),env);
  const rows=(await status.json()).events;
  assert.deepEqual(rows.map(x=>x.heartbeat_at),[
    "2026-12-19T08:02:00.000Z",
    "2026-12-19T08:01:00.000Z",
    "2026-12-19T08:00:00.000Z"
  ]);
});

test("rejects negative queue counts and timestamps without timezone", async()=>{
  const env=envFor(memoryState());
  const auth={authorization:"Bearer test-secret"};
  const negative={...event,queue:{pending:-1,done:0,failed:0}};
  const noZone={...event,heartbeat_at:"2026-12-19T08:00:00"};
  const a=await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",headers:auth,body:JSON.stringify(negative)}),env);
  const b=await worker.fetch(new Request("https://collector/heartbeat",{method:"POST",headers:auth,body:JSON.stringify(noZone)}),env);
  assert.equal(a.status,400);
  assert.equal(b.status,400);
});

test("streaming body without Content-Length is capped before full buffering", async()=>{
  const env=envFor(memoryState());
  const stream=new ReadableStream({
    start(controller){
      controller.enqueue(new TextEncoder().encode(" ".repeat(17000)));
      controller.close();
    }
  });
  const req=new Request("https://collector/heartbeat",{
    method:"POST",
    headers:{authorization:"Bearer test-secret"},
    body:stream,
    duplex:"half"
  });
  const response=await worker.fetch(req,env);
  assert.equal(response.status,413);
});


test("accepts Python microsecond ISO timestamps with timezone offset", async()=>{
  const env=envFor(memoryState());
  const micro={...event,heartbeat_at:"2026-12-19T08:00:00.123456+00:00"};
  const response=await worker.fetch(new Request("https://collector/heartbeat",{
    method:"POST",
    headers:{authorization:"Bearer test-secret"},
    body:JSON.stringify(micro)
  }),env);
  assert.equal(response.status,201);
});


test("rejects oversized identifiers and unreasonable queue counts", async()=>{
  const env=envFor(memoryState());
  const auth={authorization:"Bearer test-secret"};
  const invalid=[
    {...event,instance_id:"x".repeat(129)},
    {...event,current_task_id:"x".repeat(129)},
    {...event,last_error_code:"x".repeat(129)},
    {...event,queue:{pending:1000000001,done:0,failed:0}}
  ];
  for(const item of invalid){
    const response=await worker.fetch(new Request("https://collector/heartbeat",{
      method:"POST",headers:auth,body:JSON.stringify(item)
    }),env);
    assert.equal(response.status,400);
  }
});

 
test("accepts explicitly unavailable local queue counts with sanitized error code", async()=>{
  const env=envFor(memoryState());
  const unavailable={
    ...event,
    queue:{pending:1,done:null,failed:0},
    queue_counts_available:false,
    queue_counts_scope:"local_git_queue",
    last_error_code:"queue_count_unavailable"
  };
  const response=await worker.fetch(new Request("https://collector/heartbeat",{
    method:"POST",
    headers:{authorization:"Bearer test-secret"},
    body:JSON.stringify(unavailable)
  }),env);
  assert.equal(response.status,201);
});
test("rejects null queue counts unless explicitly marked unavailable", async()=>{
  const env=envFor(memoryState());
  const invalid={...event,queue:{pending:1,done:null,failed:0}};
  const response=await worker.fetch(new Request("https://collector/heartbeat",{
    method:"POST",
    headers:{authorization:"Bearer test-secret"},
    body:JSON.stringify(invalid)
  }),env);
  assert.equal(response.status,400);
});

test("rejects unavailable queue flag when all queue counts are numeric", async()=>{
  const env=envFor(memoryState());
  const invalid={
    ...event,
    queue_counts_available:false,
    queue_counts_scope:"local_git_queue",
    last_error_code:"queue_count_unavailable"
  };
  const response=await worker.fetch(new Request("https://collector/heartbeat",{
    method:"POST",
    headers:{authorization:"Bearer test-secret"},
    body:JSON.stringify(invalid)
  }),env);
  assert.equal(response.status,400);
});
