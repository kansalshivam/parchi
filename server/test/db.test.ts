import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, kolkataDay, immediate, appendEvent } from "../src/db.js";
import { DEPARTMENTS } from "../../shared/departments.js";

test("schema and departments are created on open", () => {
  const db = openDb(":memory:");
  const n = db.prepare("SELECT COUNT(*) AS n FROM departments").get() as { n: number };
  assert.equal(n.n, DEPARTMENTS.length);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r: any) => r.name);
  for (const t of ["drafts", "encounters", "events"]) assert.ok(tables.includes(t), t);
});

test("reopening does not duplicate departments", () => {
  const db = openDb(":memory:");
  db.exec("DELETE FROM departments WHERE id = 'dental'");
  const n = db.prepare("SELECT COUNT(*) AS n FROM departments").get() as { n: number };
  assert.equal(n.n, DEPARTMENTS.length - 1);
});

test("kolkataDay uses Asia/Kolkata, not UTC", () => {
  // 2026-11-27 20:00 UTC is already 28 Nov 01:30 in India
  assert.equal(kolkataDay(Date.UTC(2026, 10, 27, 20, 0)), "2026-11-28");
  assert.equal(kolkataDay(Date.UTC(2026, 10, 27, 10, 0)), "2026-11-27");
});

test("immediate rolls back on error", () => {
  const db = openDb(":memory:");
  assert.throws(() =>
    immediate(db, () => {
      appendEvent(db, "x", {});
      throw new Error("boom");
    }),
  );
  const n = db.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number };
  assert.equal(n.n, 0);
});
