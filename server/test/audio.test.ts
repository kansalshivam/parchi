import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/index.js";
import { openDb } from "../src/db.js";
import { AudioStore, AUDIO_LIMITS } from "../src/audio.js";

// PRD C2: the clerk can replay what the patient said; audio lives in RAM only and is gone after printing.
const wav = (n = 200) => new Uint8Array(44 + n);

test("audio store: limits and expiry", () => {
  let now = 0;
  const s = new AudioStore(() => now);
  for (let i = 0; i < AUDIO_LIMITS.clipsPerDraft; i++) assert.equal(s.add("d1", { data: Buffer.alloc(100), mime: "audio/wav" }), i);
  assert.equal(s.add("d1", { data: Buffer.alloc(100), mime: "audio/wav" }), null);
  assert.equal(s.add("d2", { data: Buffer.alloc(AUDIO_LIMITS.bytesPerClip + 1), mime: "audio/wav" }), null);
  assert.equal(s.count("d1"), AUDIO_LIMITS.clipsPerDraft);
  now = AUDIO_LIMITS.ttlMs + 1;
  assert.equal(s.count("d1"), 0);
  assert.equal(s.get("d1", 0), null);
  s.close();
});

test("upload, replay, and deletion when the clerk prints", async () => {
  const app = createApp(openDb(":memory:"));
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  try {
    const d = await (await fetch(`${base}/drafts`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId: randomUUID(), lang: "hi", fields: { name: "कमला", age: 62, complaint: "पेट दर्द" } }) })).json();
    const up = await fetch(`${base}/drafts/${d.id}/audio`, { method: "POST", headers: { "content-type": "audio/wav" }, body: wav() });
    assert.equal(up.status, 201);
    assert.equal((await (await fetch(`${base}/drafts/${d.id}`)).json()).audioClips, 1);
    const clip = await fetch(`${base}/drafts/${d.id}/audio/0`);
    assert.equal(clip.status, 200);
    assert.equal(clip.headers.get("cache-control"), "no-store");
    assert.equal((await clip.arrayBuffer()).byteLength, 244);
    await fetch(`${base}/drafts/${d.id}/verify`, { method: "POST" });
    assert.equal((await fetch(`${base}/drafts/${d.id}/audio/0`)).status, 404);
    const late = await fetch(`${base}/drafts/${d.id}/audio`, { method: "POST", headers: { "content-type": "audio/wav" }, body: wav() });
    assert.equal(late.status, 409);
  } finally { app.locals.hub.close(); app.locals.audio.close(); server.close(); }
});
