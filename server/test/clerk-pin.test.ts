import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/index.js";
import { openDb } from "../src/db.js";

// Optional CLERK_PIN (SESSION 4 item 6): clerk routes and patient details need the PIN; kiosk, board, dashboard stay open.
const PIN = "4826";
let server: Server;
let base = "";
let app: ReturnType<typeof createApp>;
before(async () => {
  app = createApp(openDb(":memory:"), { draftsPerMinute: 10_000, clerkPin: PIN });
  await new Promise<void>((ok) => { server = app.listen(0, ok); });
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
after(() => { app.locals.hub.close(); server.close(); });

const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const newDraft = (name = "कमला देवी") => ({ clientId: randomUUID(), lang: "hi", fields: { name, age: 62, gender: "F", village: "भटनी", complaint: "पेट दर्द" } });

/** Read an SSE stream until `until` matches the text so far (or time runs out). */
async function sse(headers: Record<string, string>, act: () => Promise<unknown>, until: RegExp, ms = 3000) {
  const ctl = new AbortController();
  const res = await fetch(base + "/api/events", { headers, signal: ctl.signal });
  const reader = res.body!.getReader();
  let text = "";
  const dec = new TextDecoder();
  const read = (async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const r = await Promise.race([reader.read(), new Promise<null>((ok) => setTimeout(() => ok(null), 200))]);
      if (r && !r.done) text += dec.decode(r.value);
      if (until.test(text)) break;
    }
  })();
  await new Promise((ok) => setTimeout(ok, 150));
  await act();
  await read;
  ctl.abort();
  return text;
}

test("PIN set: config says so; kiosk, board and dashboard stay open", async () => {
  assert.equal((await (await fetch(base + "/api/config")).json()).clerkPin, true);
  assert.equal((await req("POST", "/api/drafts", newDraft())).status, 201, "the kiosk never needs the PIN");
  assert.equal((await fetch(base + "/api/queue")).status, 200);
  assert.equal((await fetch(base + "/api/stats")).status, 200);
  assert.deepEqual(await (await fetch(base + "/api/clerk/me")).json(), { clerk: false, pin: true });
});

test("PIN set: every clerk route answers 401 PIN_REQUIRED without it", async () => {
  const d = await (await req("POST", "/api/drafts", newDraft())).json();
  const calls: Array<[string, string, unknown?]> = [
    ["GET", "/api/drafts"], ["GET", `/api/drafts/${d.id}`], ["GET", `/api/drafts/${d.id}/audio/0`],
    ["PATCH", `/api/drafts/${d.id}`, { fields: { name: "x" } }], ["POST", `/api/drafts/${d.id}/verify`, {}],
    ["POST", `/api/drafts/${d.id}/reject`, { reason: "x" }], ["POST", "/api/queue/medicine/next", {}], ["GET", "/api/encounters/x/fhir"],
  ];
  for (const [m, p, b] of calls) {
    const r = await req(m, p, b);
    assert.equal(r.status, 401, `${m} ${p}`);
    assert.equal((await r.json()).code, "PIN_REQUIRED");
  }
  // wrong header is refused too; the right one works (scripts)
  assert.equal((await req("GET", "/api/drafts", undefined, { "x-clerk-pin": "0000" })).status, 401);
  assert.equal((await req("GET", "/api/drafts", undefined, { "x-clerk-pin": PIN })).status, 200);
});

test("login: wrong PIN refused; right PIN sets an HttpOnly cookie (not the PIN itself) that opens the counter; logout closes it", async () => {
  assert.equal((await req("POST", "/api/clerk/login", { pin: "1111" })).status, 401);
  const ok = await req("POST", "/api/clerk/login", { pin: PIN });
  assert.equal(ok.status, 200);
  const set = ok.headers.get("set-cookie") ?? "";
  assert.match(set, /^parchi_clerk=[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200/);
  assert.ok(!set.includes(PIN), "the cookie never carries the PIN");
  const cookie = set.split(";")[0];
  assert.equal((await req("GET", "/api/drafts", undefined, { cookie })).status, 200);
  assert.deepEqual(await (await req("GET", "/api/clerk/me", undefined, { cookie })).json(), { clerk: true, pin: true });
  const d = await (await req("POST", "/api/drafts", newDraft())).json();
  const v = await req("POST", `/api/drafts/${d.id}/verify`, {}, { cookie });
  assert.equal(v.status, 200);
  const enc = await v.json();
  assert.equal((await req("GET", `/api/encounters/${enc.id}/fhir`, undefined, { cookie })).status, 200);
  assert.match((await req("POST", "/api/clerk/logout", {})).headers.get("set-cookie") ?? "", /parchi_clerk=; .*Max-Age=0/);
  assert.equal((await req("GET", "/api/drafts", undefined, { cookie: "parchi_clerk=forged" })).status, 401);
});

test("live feed: without the PIN no patient details (no drafts, token calls without names); the clerk gets everything", async () => {
  const name = "गोपनीय नाम";
  const pub = await sse({}, async () => {
    const d = await (await req("POST", "/api/drafts", newDraft(name))).json();
    await req("POST", `/api/drafts/${d.id}/verify`, {}, { "x-clerk-pin": PIN });
  }, /event: token\.assigned/);
  assert.match(pub, /event: snapshot\ndata: \{"drafts":\[\]/);
  assert.match(pub, /event: token\.assigned/, "the kiosk still hears its token");
  assert.match(pub, /event: queue\.updated/);
  assert.ok(!pub.includes(name), "no patient name reaches a public stream");
  assert.ok(!pub.includes("draft.created"));

  const priv = await sse({ "x-clerk-pin": PIN }, () => req("POST", "/api/drafts", newDraft(name)), /event: draft\.created/);
  assert.match(priv, /event: draft\.created/);
  assert.ok(priv.includes(name));
});

test("login is rate limited (a PIN cannot be guessed quickly)", async () => {
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await req("POST", "/api/clerk/login", { pin: "9" + i })).status;
  assert.equal(last, 429);
});
