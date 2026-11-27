import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/index.js";
import { openDb } from "../src/db.js";

// T040: the Sarvam proxy, with Sarvam replaced by a stub (no key, no network, no credit used).
async function serve(opts: Parameters<typeof createApp>[1]) {
  const app = createApp(openDb(":memory:"), opts);
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  return { base, close: () => { app.locals.hub.close(); server.close(); } };
}

test("voice routes answer 501 KEY_NOT_SET without a key", async () => {
  const s = await serve({ sarvamKey: "" });
  try {
    const r = await fetch(`${s.base}/voice/tts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "नमस्ते", lang: "hi" }) });
    assert.equal(r.status, 501);
    assert.equal((await r.json()).code, "KEY_NOT_SET");
    const r2 = await fetch(`${s.base}/voice/stt?lang=hi`, { method: "POST", headers: { "content-type": "audio/webm" }, body: new Uint8Array(500) });
    assert.equal(r2.status, 501);
  } finally { s.close(); }
});

test("STT forwards saaras:v4 codemix with village keyterms and returns the transcript", async () => {
  let seen: { url: string; key: string | null; form: FormData } | null = null;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, key: new Headers(init.headers).get("api-subscription-key"), form: init.body as FormData };
    return new Response(JSON.stringify({ request_id: "x", transcript: " मेरा नाम कमला है ", language_code: "hi-IN" }), { status: 200 });
  }) as unknown as typeof fetch;
  const s = await serve({ sarvamKey: "k1", fetchImpl });
  try {
    const r = await fetch(`${s.base}/voice/stt?lang=hi`, { method: "POST", headers: { "content-type": "audio/webm;codecs=opus" }, body: new Uint8Array(4000) });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { text: "मेरा नाम कमला है", lang: "hi-IN" });
    assert.equal(seen!.url, "https://api.sarvam.ai/speech-to-text");
    assert.equal(seen!.key, "k1");
    assert.equal(seen!.form.get("model"), "saaras:v4");
    assert.equal(seen!.form.get("mode"), "codemix");
    assert.equal(seen!.form.get("language_code"), "hi-IN");
    const terms = JSON.parse(String(seen!.form.get("keyterms")));
    assert.ok(terms.includes("Barhaj") && terms.length <= 50);
  } finally { s.close(); }
});

test("TTS returns base64 audio, caches repeated lines, maps upstream errors", async () => {
  let calls = 0;
  let fail = false;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    calls++;
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, "bulbul:v3");
    assert.equal(body.speaker, "shubh");
    if (fail) return new Response(JSON.stringify({ error: { message: "bad speaker", code: "x" } }), { status: 400 });
    return new Response(JSON.stringify({ request_id: "y", audios: ["UklGRg=="] }), { status: 200 });
  }) as unknown as typeof fetch;
  const s = await serve({ sarvamKey: "k1", fetchImpl });
  const post = (text: string) => fetch(`${s.base}/voice/tts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, lang: "hi" }) });
  try {
    const a = await (await post("सही है?")).json();
    const b = await (await post("सही है?")).json();
    assert.equal(a.audio, "UklGRg==");
    assert.equal(b.cached, true);
    assert.equal(calls, 1);
    fail = true;
    const r = await post("नया वाक्य");
    assert.equal(r.status, 502);
    assert.equal((await r.json()).code, "TTS_FAILED");
  } finally { s.close(); }
});

test("daily Sarvam cap stops spending", async () => {
  const fetchImpl = (async () => new Response(JSON.stringify({ audios: ["UklGRg=="] }), { status: 200 })) as unknown as typeof fetch;
  const s = await serve({ sarvamKey: "k1", fetchImpl, sarvamDailyCap: 1 });
  const post = (text: string) => fetch(`${s.base}/voice/tts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, lang: "hi" }) });
  try {
    assert.equal((await post("एक")).status, 200);
    assert.equal((await post("दो")).status, 429);
  } finally { s.close(); }
});
