import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/index.js";
import { openDb } from "../src/db.js";

let server: Server;
let base = "";
let app: ReturnType<typeof createApp>;

before(async () => {
  app = createApp(openDb(":memory:"), { draftsPerMinute: 10_000 });
  await new Promise<void>((ok) => { server = app.listen(0, ok); });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
after(() => { app.locals.hub.close(); server.close(); });

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const draft = (over: Record<string, unknown> = {}) => ({
  clientId: randomUUID(), lang: "hi",
  fields: { name: "कमला देवी", age: 62, gender: "F", village: "बरहज", district: "देवरिया", complaint: "पेट में दर्द और उल्टी", duration: "3 दिन" },
  transcript: ["मेरा नाम कमला देवी है उम्र 62 साल"], startedAt: Date.now() - 40_000, finishedAt: Date.now(), ...over,
});

test("health and config (no key → browser voice)", async () => {
  assert.deepEqual(await (await fetch(base + "/api/health")).json(), { ok: true });
  const c = await (await fetch(base + "/api/config")).json();
  assert.equal(c.stt, "browser");
  assert.ok(!JSON.stringify(c).toLowerCase().includes("key"), "config must not expose key material");
});

test("create draft → 201, replay same clientId → 200 same id (idempotent)", async () => {
  const d = draft();
  const a = await post("/api/drafts", d);
  assert.equal(a.status, 201);
  const b = await post("/api/drafts", d);
  assert.equal(b.status, 200);
  assert.equal((await a.json()).id, (await b.json()).id);
});

test("server suggests a department when the kiosk sends none", async () => {
  const r = await (await post("/api/drafts", draft({ fields: { name: "Mohan", age: 70, complaint: "घुटने में दर्द" } }))).json();
  assert.equal(r.departmentId, "ortho");
});

test("validation errors are typed", async () => {
  const r = await post("/api/drafts", draft({ fields: { name: "x", age: 300 } }));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, "VALIDATION");
  const p = await post("/api/drafts", draft({ fields: { name: "x", phone: "12345" } }));
  assert.equal((await p.json()).code, "VALIDATION");
});

test("forged draft that hides a danger sign is still flagged by the server", async () => {
  const r = await (await post("/api/drafts", draft({ fields: { name: "Ram", complaint: "thoda dard" }, transcript: ["mere seene mein dard ho raha hai"] }))).json();
  assert.equal(r.status, "emergency");
  assert.equal(r.redFlag.id, "chest");
  const list = await (await fetch(base + "/api/drafts")).json();
  assert.equal(list[0].status, "emergency", "emergencies are listed first for the clerk");
});

test("100 concurrent verifications → tokens strictly sequential, no duplicates or gaps (KR5)", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 100; i++) ids.push((await (await post("/api/drafts", draft({ fields: { name: `P${i}`, complaint: "bukhar" } }))).json()).id);
  const encs = await Promise.all(ids.map(async (id) => (await post(`/api/drafts/${id}/verify`, {})).json()));
  const tokens = encs.map((e) => e.token).sort((a, b) => a - b);
  const first = tokens[0];
  assert.deepEqual(tokens, Array.from({ length: 100 }, (_, i) => first + i));
  assert.equal(new Set(tokens).size, 100);
});

test("reprint returns the same token; reject after verify is refused", async () => {
  const id = (await (await post("/api/drafts", draft())).json()).id;
  const a = await (await post(`/api/drafts/${id}/verify`, {})).json();
  const b = await (await post(`/api/drafts/${id}/verify`, {})).json();
  assert.equal(a.token, b.token);
  const rej = await post(`/api/drafts/${id}/reject`, { reason: "duplicate" });
  assert.equal(rej.status, 409);
});

test("verify needs a name", async () => {
  const id = (await (await post("/api/drafts", draft({ fields: { complaint: "bukhar" } }))).json()).id;
  const r = await post(`/api/drafts/${id}/verify`, {});
  assert.equal((await r.json()).code, "VALIDATION");
});

test("clerk edit then call next in the queue", async () => {
  const id = (await (await post("/api/drafts", draft({ fields: { name: "Seema", complaint: "daant mein dard" } }))).json()).id;
  const patched = await (await fetch(`${base}/api/drafts/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fields: { name: "सीमा" }, departmentId: "dental" }) })).json();
  assert.equal(patched.fields.name, "सीमा");
  const enc = await (await post(`/api/drafts/${id}/verify`, {})).json();
  const called = await (await post("/api/queue/dental/next", {})).json();
  assert.equal(called.token, enc.token);
  const q = await (await fetch(base + "/api/queue")).json();
  assert.equal(q.find((x: any) => x.departmentId === "dental").nowCalling, enc.token);
});

test("SSE sends a snapshot then live events", async () => {
  const ctrl = new AbortController();
  const res = await fetch(base + "/api/events", { signal: ctrl.signal });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = "";
  const until = async (needle: string) => {
    const t0 = Date.now();
    while (!text.includes(needle) && Date.now() - t0 < 3000) text += dec.decode((await reader.read()).value);
  };
  await until("event: snapshot");
  assert.ok(text.includes("event: snapshot"));
  await post("/api/drafts", draft());
  await until("event: draft.created");
  assert.ok(text.includes("event: draft.created"));
  ctrl.abort();
});

test("voice proxies answer KEY_NOT_SET without a Sarvam key; unknown API route is typed 404", async () => {
  const r = await post("/api/voice/tts", { text: "नमस्ते", lang: "hi" });
  assert.equal(r.status, 501);
  assert.equal((await r.json()).code, "KEY_NOT_SET");
  const n = await fetch(base + "/api/nope");
  assert.equal((await n.json()).code, "NOT_FOUND");
});

test("rate limit returns a typed 429", async () => {
  const small = createApp(openDb(":memory:"), { draftsPerMinute: 2 });
  const srv = await new Promise<Server>((ok) => { const s = small.listen(0, () => ok(s)); });
  const port = (srv.address() as any).port;
  const send = () => fetch(`http://127.0.0.1:${port}/api/drafts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft()) });
  await send(); await send();
  const third = await send();
  assert.equal(third.status, 429);
  assert.equal((await third.json()).code, "RATE_LIMITED");
  small.locals.hub.close(); srv.close();
});

test("stats count today's registrations and emergencies", async () => {
  const s = await (await fetch(base + "/api/stats")).json();
  assert.ok(s.registrations >= 100);
  assert.ok(s.emergencies >= 1);
  assert.equal(s.byDepartment.length, 10);
});

test("demo seed: tokens, a called patient, pending and one emergency; runs once per day", async () => {
  const { openDb } = await import("../src/db.js");
  const { Registry } = await import("../src/service.js");
  const { seedDemo } = await import("../src/seed.js");
  const db = openDb(":memory:");
  const reg = new Registry(db);
  const n = seedDemo(db, reg);
  assert.ok(n >= 12);
  assert.equal(seedDemo(db, reg), 0);
  const open = reg.openDrafts();
  assert.equal(open[0].status, "emergency");
  assert.ok(open.every((d) => d.demo));
  assert.ok(reg.queue().some((q) => q.nowCalling));
  // next day on a server that stayed up: yesterday's open demo rows are closed and today's are seeded again
  db.exec("UPDATE drafts SET created_at = created_at - 86400000");
  assert.ok(seedDemo(db, reg) >= 12, "seeds again on a new day");
  const today = reg.openDrafts();
  assert.equal(today.length, open.length, "only today's open demo rows are on the clerk list");
  assert.ok(today.every((d) => Date.now() - d.createdAt < 86400000));
});
