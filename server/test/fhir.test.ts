import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/index.js";
import { openDb } from "../src/db.js";

// FHIR R4-shaped export (SESSION 4 item 4): shape, references, value sets, no empty values.
let server: Server;
let base = "";
let app: ReturnType<typeof createApp>;
before(async () => {
  app = createApp(openDb(":memory:"), { draftsPerMinute: 10_000 });
  await new Promise<void>((ok) => { server = app.listen(0, ok); });
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
after(() => { app.locals.hub.close(); server.close(); });

const post = (p: string, b: unknown) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
async function verified(over: Record<string, unknown> = {}) {
  const d = await (await post("/api/drafts", {
    clientId: randomUUID(), lang: "hi",
    fields: { name: "कमला देवी", age: 62, gender: "F", village: "पथरदेवा", district: "Deoria", phone: "9876543210", complaint: "पेट में दर्द और उल्टी", duration: "3 दिन" },
    ...over,
  })).json();
  return (await post(`/api/drafts/${d.id}/verify`, {})).json();
}
function emptyPaths(v: unknown, path = "$"): string[] {
  if (v === undefined || v === null || v === "") return [path];
  if (Array.isArray(v)) return v.length ? v.flatMap((x, i) => emptyPaths(x, `${path}[${i}]`)) : [path];
  if (typeof v === "object") { const e = Object.entries(v as object); return e.length ? e.flatMap(([k, x]) => emptyPaths(x, `${path}.${k}`)) : [path]; }
  return [];
}

test("FHIR export: a Bundle of Organization + Patient + Encounter from the stored record", async () => {
  const enc = await verified();
  const res = await fetch(`${base}/api/encounters/${enc.id}/fhir`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/fhir\+json/);
  const b = await res.json();
  assert.equal(b.resourceType, "Bundle");
  assert.equal(b.type, "collection");
  assert.deepEqual(b.entry.map((e: any) => e.resource.resourceType), ["Organization", "Patient", "Encounter"]);
  const urls = new Set(b.entry.map((e: any) => e.fullUrl));
  assert.equal(urls.size, 3, "fullUrls are unique");
  const [org, pat, en] = b.entry.map((e: any) => e.resource);
  // every reference points at an entry in the same bundle
  for (const ref of [pat.managingOrganization.reference, en.subject.reference, en.serviceProvider.reference]) assert.ok(urls.has(ref), ref);
  assert.equal(org.name, "District Hospital, Deoria");
  assert.equal(pat.name[0].text, "कमला देवी");
  assert.equal(pat.gender, "female");
  assert.equal(pat.telecom[0].value, "+919876543210");
  assert.equal(pat.extension[0].valueAge.value, 62);
  assert.equal(pat.extension[0].valueAge.code, "a");
  assert.equal(pat.birthDate, undefined, "no invented birth date");
  assert.equal(pat.communication[0].language.coding[0].code, "hi");
  assert.equal(en.status, "arrived");
  assert.equal(en.class.code, "AMB");
  assert.equal(en.identifier[0].value, String(enc.token));
  assert.match(en.identifier[0].system, /^urn:parchi:opd-token:\d{4}-\d{2}-\d{2}$/);
  assert.equal(en.period.start, new Date(en.period.start).toISOString());
  assert.equal(en.serviceType.text, "General Medicine");
  assert.match(en.reasonCode[0].text, /पेट में दर्द/);
  assert.deepEqual(emptyPaths(b), [], "FHIR forbids empty values");
});

test("FHIR export: status follows the queue, unknown values are left out, demo is tagged", async () => {
  const enc = await verified({ demo: true, fields: { name: "राम", age: null, gender: "", complaint: "बुखार" } });
  const get = async () => (await fetch(`${base}/api/encounters/${enc.id}/fhir`)).json();
  assert.equal((await get()).entry[2].resource.status, "arrived");
  for (let i = 0; i < 5 && (await get()).entry[2].resource.status === "arrived"; i++) await post(`/api/queue/${enc.departmentId}/next`, {});
  assert.equal((await get()).entry[2].resource.status, "in-progress");
  await post(`/api/queue/${enc.departmentId}/next`, {});
  const b = await get();
  assert.equal(b.entry[2].resource.status, "finished");
  const [, pat, en] = b.entry.map((e: any) => e.resource);
  assert.equal(pat.gender, "unknown");
  assert.equal(pat.extension, undefined);
  assert.equal(pat.telecom, undefined);
  assert.equal(pat.meta.tag[0].code, "demo");
  assert.deepEqual(emptyPaths(b), []);
});

test("FHIR export: download header and 404 for an unknown encounter", async () => {
  const enc = await verified();
  const r = await fetch(`${base}/api/encounters/${enc.id}/fhir?download`);
  assert.match(r.headers.get("content-disposition") ?? "", /attachment; filename="parchi-.*\.fhir\.json"/);
  assert.equal((await fetch(`${base}/api/encounters/nope/fhir`)).status, 404);
});
