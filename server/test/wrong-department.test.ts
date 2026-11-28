import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openDb } from "../src/db.js";
import { Registry } from "../src/service.js";
import { seedDemo } from "../src/seed.js";

// Wrong-department rate on the dashboard (SESSION 4 item 5; promised in Round 1).
const draft = (complaint: string, departmentId?: string) => ({
  clientId: randomUUID(), lang: "hi", departmentId,
  fields: { name: "टेस्ट", age: 40, gender: "F" as const, village: "भटनी", complaint },
});

test("kiosk suggestion is kept; clerk changes are counted only for printed tokens", () => {
  const db = openDb(":memory:");
  const reg = new Registry(db);
  assert.deepEqual(reg.stats().departmentChanged, { changed: 0, of: 0, rate: null }, "nothing printed: no rate, not 0%");

  const a = reg.createDraft(draft("पेट में दर्द", "medicine")).draft;
  assert.equal(a.suggestedDepartmentId, "medicine");
  reg.verify(a.id);
  assert.deepEqual(reg.stats().departmentChanged, { changed: 0, of: 1, rate: 0 });

  const b = reg.createDraft(draft("कमर दर्द", "medicine")).draft;
  const b2 = reg.update(b.id, { departmentId: "ortho" });
  assert.equal(b2.departmentId, "ortho");
  assert.equal(b2.suggestedDepartmentId, "medicine", "the kiosk's suggestion is not overwritten by the clerk");
  assert.deepEqual(reg.stats().departmentChanged, { changed: 0, of: 1, rate: 0 }, "not printed yet: not counted");
  reg.verify(b.id);
  assert.deepEqual(reg.stats().departmentChanged, { changed: 1, of: 2, rate: 0.5 });

  // changed and changed back = the kiosk was right
  const c = reg.createDraft(draft("बुखार", "medicine")).draft;
  reg.update(c.id, { departmentId: "ent" });
  reg.update(c.id, { departmentId: "medicine" });
  reg.verify(c.id);
  assert.deepEqual(reg.stats().departmentChanged, { changed: 1, of: 3, rate: 1 / 3 });

  // rejected drafts never count
  const d = reg.createDraft(draft("खांसी", "medicine")).draft;
  reg.update(d.id, { departmentId: "ent" });
  reg.reject(d.id, "left");
  assert.equal(reg.stats().departmentChanged.of, 3);
});

test("when the kiosk sends no department, the server's own suggestion is what is kept", () => {
  const reg = new Registry(openDb(":memory:"));
  const a = reg.createDraft(draft("घुटने में दर्द")).draft;
  assert.equal(a.suggestedDepartmentId, a.departmentId);
});

test("migration v3 adds the column; demo seed shows one clerk correction (labelled demo)", () => {
  const db = openDb(":memory:");
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 3);
  const reg = new Registry(db);
  seedDemo(db, reg);
  const s = reg.stats().departmentChanged;
  assert.equal(s.changed, 1);
  assert.equal(s.of, 10);
});
