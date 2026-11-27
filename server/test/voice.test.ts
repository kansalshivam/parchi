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

// Wispr Flow (optional premium STT), with Wispr replaced by a stub.
function wav16k(samples = 1600) {
  const b = Buffer.alloc(44 + samples * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + samples * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(samples * 2, 40);
  return b;
}

test("Wispr: 501 KEY_NOT_SET without a key", async () => {
  const s = await serve({ wisprKey: "" });
  try {
    const r = await fetch(`${s.base}/voice/wispr?lang=hi`, { method: "POST", headers: { "content-type": "audio/wav" }, body: new Uint8Array(wav16k()) });
    assert.equal(r.status, 501);
    assert.equal((await r.json()).code, "KEY_NOT_SET");
  } finally { s.close(); }
});

test("Wispr: sends base64 16 kHz WAV with bearer key, language and village dictionary; returns text", async () => {
  let seen: any = null;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, auth: new Headers(init.headers).get("authorization"), body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ id: "x", text: "मेरा नाम कमला है", detected_language: "hi", total_time: 300, generated_tokens: 5 }), { status: 200 });
  }) as unknown as typeof fetch;
  const s = await serve({ wisprKey: "fl-test", fetchImpl });
  try {
    const r = await fetch(`${s.base}/voice/wispr?lang=hi`, { method: "POST", headers: { "content-type": "audio/wav" }, body: new Uint8Array(wav16k()) });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { text: "मेरा नाम कमला है", lang: "hi" });
    assert.equal(seen.url, "https://platform-api.wisprflow.ai/api/v1/dash/api");
    assert.equal(seen.auth, "Bearer fl-test");
    assert.deepEqual(seen.body.language, ["hi"]);
    assert.equal(Buffer.from(seen.body.audio, "base64").toString("ascii", 0, 4), "RIFF");
    assert.ok(seen.body.context.dictionary_context.includes("Barhaj"));
    const bad = await fetch(`${s.base}/voice/wispr?lang=hi`, { method: "POST", headers: { "content-type": "audio/webm" }, body: new Uint8Array(500) });
    assert.equal(bad.status, 400);
  } finally { s.close(); }
});

test("Wispr: upstream error maps to STT_FAILED", async () => {
  const fetchImpl = (async () => new Response(JSON.stringify({ detail: "Error running inference" }), { status: 500 })) as unknown as typeof fetch;
  const s = await serve({ wisprKey: "fl-test", fetchImpl });
  try {
    const r = await fetch(`${s.base}/voice/wispr`, { method: "POST", headers: { "content-type": "audio/wav" }, body: new Uint8Array(wav16k()) });
    assert.equal(r.status, 502);
    assert.equal((await r.json()).code, "STT_FAILED");
  } finally { s.close(); }
});

test("more languages (K2): translate route and STT translate mode", async () => {
  const calls: any[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/translate")) { const b = JSON.parse(String(init.body)); calls.push(b); return new Response(JSON.stringify({ translated_text: "வணக்கம்", source_language_code: "en-IN" }), { status: 200 }); }
    const f = init.body as FormData; calls.push({ mode: f.get("mode"), lang: f.get("language_code") });
    return new Response(JSON.stringify({ transcript: "My name is Murugan, age 54, chest pain", language_code: "ta-IN" }), { status: 200 });
  }) as unknown as typeof fetch;
  const s = await serve({ sarvamKey: "k1", fetchImpl });
  const tr = (text: string, target: string) => fetch(`${s.base}/voice/translate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, target }) });
  try {
    const a = await (await tr("Namaste.", "ta-IN")).json();
    assert.equal(a.text, "வணக்கம்");
    assert.equal((await (await tr("Namaste.", "ta-IN")).json()).cached, true);
    assert.equal(calls[0].target_language_code, "ta-IN");
    assert.equal(calls[0].source_language_code, "en-IN");
    assert.equal(calls[0].model, "mayura:v1");
    assert.equal((await tr("x", "xx-IN")).status, 400);
    const r = await fetch(`${s.base}/voice/stt?lang=ta-IN&mode=translate`, { method: "POST", headers: { "content-type": "audio/webm" }, body: new Uint8Array(4000) });
    assert.equal((await r.json()).text, "My name is Murugan, age 54, chest pain");
    assert.deepEqual(calls.at(-1), { mode: "translate", lang: "ta-IN" });
  } finally { s.close(); }
});
