import { test } from "node:test";
import assert from "node:assert/strict";
import { addToOutbox, flushOutbox, loadOutbox, MAX_AGE_MS, MAX_ITEMS, OUTBOX_KEY, type KV } from "../outbox.js";

function mem(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}
const offline = Object.assign(new Error("Failed to fetch"), { code: "INTERNAL" });

test("outbox keeps a draft once per clientId (newest body wins)", () => {
  const kv = mem();
  addToOutbox(kv, "a1", { n: 1 }, 1000);
  addToOutbox(kv, "a1", { n: 2 }, 2000);
  const items = loadOutbox(kv, 3000);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].body, { n: 2 });
});

test("flush sends with the same body, removes what arrived, and clears storage when empty", async () => {
  const kv = mem();
  addToOutbox(kv, "a1", { clientId: "a1" }, 1000);
  addToOutbox(kv, "b2", { clientId: "b2" }, 1001);
  const seen: unknown[] = [];
  const r = await flushOutbox(kv, async (b: unknown) => { seen.push(b); return { id: "d-" + (b as any).clientId }; }, 2000);
  assert.deepEqual(seen, [{ clientId: "a1" }, { clientId: "b2" }]);
  assert.deepEqual(r.sent, [{ clientId: "a1", id: "d-a1" }, { clientId: "b2", id: "d-b2" }]);
  assert.equal(r.left, 0);
  assert.equal(kv.data.has(OUTBOX_KEY), false, "no personal data left behind");
});

test("network failure keeps everything, counts the try, stops early", async () => {
  const kv = mem();
  addToOutbox(kv, "a1", {}, 1000);
  addToOutbox(kv, "b2", {}, 1001);
  let calls = 0;
  const r = await flushOutbox(kv, async () => { calls++; throw offline; }, 2000);
  assert.equal(calls, 1);
  assert.equal(r.left, 2);
  assert.equal(loadOutbox(kv, 2000)[0].tries, 1);
});

test("a draft the server refuses (validation) is dropped, not retried forever", async () => {
  const kv = mem();
  addToOutbox(kv, "bad", { bad: true }, 1000);
  addToOutbox(kv, "ok", {}, 1001);
  const r = await flushOutbox(kv, async (b: unknown) => {
    if ((b as any).bad) throw Object.assign(new Error("Age"), { code: "VALIDATION" });
    return { id: "x" };
  }, 2000);
  assert.deepEqual(r.dropped, ["bad"]);
  assert.equal(r.sent.length, 1);
  assert.equal(r.left, 0);
});

test("old and broken entries are dropped; size is capped", () => {
  const kv = mem();
  kv.setItem(OUTBOX_KEY, "not json");
  assert.deepEqual(loadOutbox(kv), []);
  addToOutbox(kv, "old", {}, 0);
  assert.equal(loadOutbox(kv, MAX_AGE_MS + 1).length, 0);
  for (let i = 0; i < MAX_ITEMS + 5; i++) addToOutbox(kv, "c" + i, {}, 10 + i);
  const items = loadOutbox(kv, 100);
  assert.equal(items.length, MAX_ITEMS);
  assert.equal(items[0].clientId, "c5");
});
