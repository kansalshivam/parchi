import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { DEPARTMENTS } from "../../shared/departments.js";

// All database access goes through this module (D-04: node:sqlite is a release candidate, so it is wrapped once).
export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_hi TEXT NOT NULL, room TEXT NOT NULL, sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending','verified','rejected','emergency')),
  lang TEXT NOT NULL,
  speaker TEXT NOT NULL DEFAULT 'self',
  fields_json TEXT NOT NULL,
  confidence_json TEXT NOT NULL DEFAULT '{}',
  clerk_to_ask_json TEXT NOT NULL DEFAULT '[]',
  department_id TEXT,
  red_flag TEXT,
  transcript_json TEXT NOT NULL DEFAULT '[]',
  reject_reason TEXT,
  started_at INTEGER,
  finished_at INTEGER,
  created_at INTEGER NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS drafts_status ON drafts(status, created_at);
CREATE TABLE IF NOT EXISTS encounters (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL UNIQUE REFERENCES drafts(id),
  day TEXT NOT NULL,
  token INTEGER NOT NULL,
  department_id TEXT NOT NULL REFERENCES departments(id),
  status TEXT NOT NULL CHECK (status IN ('waiting','called','done')),
  patient_json TEXT NOT NULL,
  verified_at INTEGER NOT NULL,
  called_at INTEGER,
  demo INTEGER NOT NULL DEFAULT 0,
  UNIQUE (day, token)
);
CREATE INDEX IF NOT EXISTS encounters_queue ON encounters(day, department_id, status, token);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  at INTEGER NOT NULL
);
`;

export function openDb(file: string): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  migrate(db);
  seedDepartments(db);
  return db;
}

/** Numbered, additive migrations (user_version). v2: consent time (C-01) and "asked for the clerk" (K13). v3: kiosk suggestion. */
function migrate(db: DB) {
  let v = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (v < 1) v = 1;
  if (v < 2) {
    const cols = (db.prepare("PRAGMA table_info(drafts)").all() as Array<{ name: string }>).map((c) => c.name);
    if (!cols.includes("consent_at")) db.exec("ALTER TABLE drafts ADD COLUMN consent_at INTEGER");
    if (!cols.includes("help_requested")) db.exec("ALTER TABLE drafts ADD COLUMN help_requested INTEGER NOT NULL DEFAULT 0");
    v = 2;
  }
  if (v < 3) {
    // v3: the kiosk's own department suggestion, kept when the clerk changes it (wrong-department rate, Round 1 promise)
    const cols = (db.prepare("PRAGMA table_info(drafts)").all() as Array<{ name: string }>).map((c) => c.name);
    if (!cols.includes("suggested_department_id")) db.exec("ALTER TABLE drafts ADD COLUMN suggested_department_id TEXT");
    v = 3;
  }
  db.exec(`PRAGMA user_version = ${v};`);
}

function seedDepartments(db: DB) {
  const up = db.prepare(
    "INSERT INTO departments (id, name_en, name_hi, room, sort) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET name_en = excluded.name_en, name_hi = excluded.name_hi, room = excluded.room, sort = excluded.sort",
  );
  DEPARTMENTS.forEach((d, i) => up.run(d.id, d.en, d.hi, d.room, i));
}

/** Run `fn` inside BEGIN IMMEDIATE so concurrent writers are serialised (token ordering, D-08). */
export function immediate<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Today's date in Asia/Kolkata as YYYY-MM-DD. */
export function kolkataDay(at = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function appendEvent(db: DB, type: string, payload: unknown, at = Date.now()): number {
  const r = db.prepare("INSERT INTO events (type, payload_json, at) VALUES (?, ?, ?)").run(type, JSON.stringify(payload), at);
  return Number(r.lastInsertRowid);
}
