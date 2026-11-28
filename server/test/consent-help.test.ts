import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openDb } from "../src/db.js";
import { Registry } from "../src/service.js";

test("consent time is logged (C-01) and 'asked for the clerk' drafts come right after emergencies (K13)", () => {
  const db = openDb(":memory:");
  const reg = new Registry(db);
  const a = reg.createDraft({ clientId: randomUUID(), lang: "hi", fields: { name: "पहला", complaint: "बुखार" }, consentAt: 1234 }).draft;
  const b = reg.createDraft({ clientId: randomUUID(), lang: "hi", fields: { name: "" }, helpRequested: true }).draft;
  const c = reg.createDraft({ clientId: randomUUID(), lang: "hi", fields: { name: "दर्द", complaint: "सीने में दर्द" } }).draft;
  assert.equal(a.consentAt, 1234);
  assert.equal(b.helpRequested, true);
  assert.deepEqual(reg.openDrafts().map((d) => d.id), [c.id, b.id, a.id]);
  assert.equal((db.prepare("PRAGMA user_version").get() as any).user_version, 3); // v3 added the kiosk suggestion column
});
