import { randomUUID } from "node:crypto";
import { immediate, kolkataDay, type DB } from "./db.js";
import { AppError } from "./errors.js";
import { redFlags } from "../../shared/redflags.js";
import { suggestDepartment } from "../../shared/routing.js";
import { departmentById, DEPARTMENTS } from "../../shared/departments.js";
import { config } from "./config.js";
import type { Fields } from "../../shared/parser.js";

// Business rules for drafts, tokens and the queue. The server never trusts the kiosk (D-07, threat model):
// it validates every field, re-runs the red-flag rules and assigns tokens itself.

export interface DraftInput {
  clientId: string;
  lang: string;
  speaker?: "self" | "family";
  fields: Partial<Fields>;
  confidence?: Record<string, number>;
  clerkToAsk?: string[];
  departmentId?: string;
  transcript?: string[];
  startedAt?: number;
  finishedAt?: number;
  demo?: boolean;
  /** when the patient said yes to the consent line (C-01); typed forms count as consent at submit */
  consentAt?: number;
  /** the kiosk gave up and called the clerk (K13) */
  helpRequested?: boolean;
}

const LIMITS = { name: 80, village: 80, district: 60, complaint: 300, duration: 40 } as const;

function str(v: unknown, max: number, field: string): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new AppError("VALIDATION", `${field} must be text.`);
  const s = v.replace(/[\u0000-\u001f]/g, " ").trim();
  if (s.length > max) throw new AppError("VALIDATION", `${field} is longer than ${max} characters.`);
  return s;
}

export function cleanFields(f: Partial<Fields> = {}): Fields {
  const age = f.age === undefined || f.age === null ? null : Number(f.age);
  if (age !== null && (!Number.isInteger(age) || age < 0 || age > 110)) throw new AppError("VALIDATION", "Age must be a whole number from 0 to 110.");
  const phone = str(f.phone, 10, "Phone");
  if (phone && !/^[6-9]\d{9}$/.test(phone)) throw new AppError("VALIDATION", "Phone must be a 10-digit mobile number.");
  const gender = f.gender ?? "";
  if (!["F", "M", ""].includes(gender)) throw new AppError("VALIDATION", "Gender must be F, M or empty.");
  return {
    name: str(f.name, LIMITS.name, "Name"),
    age,
    gender,
    village: str(f.village, LIMITS.village, "Village"),
    district: str(f.district, LIMITS.district, "District"),
    phone,
    complaint: str(f.complaint, LIMITS.complaint, "Problem"),
    duration: str(f.duration, LIMITS.duration, "Duration"),
  };
}

export function rowToDraft(r: any) {
  return {
    id: r.id, clientId: r.client_id, status: r.status, lang: r.lang, speaker: r.speaker,
    fields: JSON.parse(r.fields_json), confidence: JSON.parse(r.confidence_json), clerkToAsk: JSON.parse(r.clerk_to_ask_json),
    departmentId: r.department_id, redFlag: r.red_flag ? JSON.parse(r.red_flag) : null, transcript: JSON.parse(r.transcript_json),
    rejectReason: r.reject_reason, startedAt: r.started_at, finishedAt: r.finished_at, createdAt: r.created_at, demo: !!r.demo,
    consentAt: r.consent_at ?? null, helpRequested: !!r.help_requested, suggestedDepartmentId: r.suggested_department_id ?? null,
    token: r.token ?? null, room: r.department_id ? departmentById(r.department_id).room : null,
  };
}
export type Draft = ReturnType<typeof rowToDraft>;

export class Registry {
  constructor(private db: DB) {}

  createDraft(input: DraftInput): { draft: Draft; created: boolean } {
    if (!input || typeof input.clientId !== "string" || !/^[0-9a-f-]{8,64}$/i.test(input.clientId)) throw new AppError("VALIDATION", "clientId is required.");
    const existing = this.db.prepare("SELECT * FROM drafts WHERE client_id = ?").get(input.clientId);
    if (existing) return { draft: this.withToken(existing), created: false }; // idempotent replay

    const fields = cleanFields(input.fields);
    const transcript = (input.transcript ?? []).slice(0, 30).map((t, i) => str(t, 500, `Transcript line ${i + 1}`));
    // Re-check danger signs over everything the patient said, not only what the kiosk extracted.
    const flag = redFlags([fields.complaint, ...transcript].join(" "));
    const dept = input.departmentId && DEPARTMENTS.some((d) => d.id === input.departmentId)
      ? input.departmentId : suggestDepartment(fields.complaint, fields.age).id;
    const id = randomUUID();
    const now = Date.now();
    this.db.prepare(
      `INSERT INTO drafts (id, client_id, status, lang, speaker, fields_json, confidence_json, clerk_to_ask_json, department_id, red_flag, transcript_json, started_at, finished_at, created_at, demo, consent_at, help_requested, suggested_department_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, input.clientId, flag ? "emergency" : "pending", str(input.lang, 10, "Language") || "hi", input.speaker === "family" ? "family" : "self",
      JSON.stringify(fields), JSON.stringify(input.confidence ?? {}), JSON.stringify((input.clerkToAsk ?? []).slice(0, 10)),
      dept, flag ? JSON.stringify(flag) : null, JSON.stringify(transcript), input.startedAt ?? null, input.finishedAt ?? now, now, input.demo ? 1 : 0,
      Number.isFinite(input.consentAt) ? Number(input.consentAt) : null, input.helpRequested ? 1 : 0, dept,
    );
    return { draft: this.get(id), created: true };
  }

  get(id: string): Draft {
    const r = this.db.prepare("SELECT * FROM drafts WHERE id = ?").get(id);
    if (!r) throw new AppError("NOT_FOUND", "No such registration.");
    return this.withToken(r);
  }

  private withToken(r: any): Draft {
    const e = this.db.prepare("SELECT token FROM encounters WHERE draft_id = ?").get(r.id) as { token: number } | undefined;
    return rowToDraft({ ...r, token: e?.token ?? null });
  }

  /** Drafts the clerk should see: emergencies first, then patients who asked for the clerk, then oldest pending. */
  openDrafts(): Draft[] {
    const rows = this.db.prepare(
      "SELECT * FROM drafts WHERE status IN ('pending','emergency') ORDER BY CASE WHEN status = 'emergency' THEN 0 WHEN help_requested = 1 THEN 1 ELSE 2 END, created_at",
    ).all();
    return rows.map((r) => this.withToken(r));
  }

  update(id: string, patch: { fields?: Partial<Fields>; departmentId?: string }): Draft {
    const d = this.get(id);
    if (d.status === "verified" || d.status === "rejected") throw new AppError("CONFLICT", "This registration is already closed.");
    const fields = patch.fields ? cleanFields({ ...d.fields, ...patch.fields }) : d.fields;
    const dept = patch.departmentId ?? d.departmentId;
    if (!DEPARTMENTS.some((x) => x.id === dept)) throw new AppError("VALIDATION", "Unknown department.");
    this.db.prepare("UPDATE drafts SET fields_json = ?, department_id = ? WHERE id = ?").run(JSON.stringify(fields), dept, id);
    return this.get(id);
  }

  reject(id: string, reason: string): Draft {
    const d = this.get(id);
    if (d.status === "verified") throw new AppError("CONFLICT", "This registration already has a token.");
    const why = str(reason, 200, "Reason");
    if (!why) throw new AppError("VALIDATION", "Give a reason for rejecting.");
    this.db.prepare("UPDATE drafts SET status = 'rejected', reject_reason = ? WHERE id = ?").run(why, id);
    return this.get(id);
  }

  /** Verify and assign the next token for today (D-08). Re-verifying returns the same token (reprint). */
  verify(id: string, at = Date.now()) {
    return immediate(this.db, () => {
      const d = this.db.prepare("SELECT * FROM drafts WHERE id = ?").get(id) as any;
      if (!d) throw new AppError("NOT_FOUND", "No such registration.");
      const prior = this.db.prepare("SELECT * FROM encounters WHERE draft_id = ?").get(id) as any;
      if (prior) return { encounter: this.encounter(prior), created: false };
      if (d.status === "rejected") throw new AppError("CONFLICT", "This registration was rejected.");
      const fields = JSON.parse(d.fields_json) as Fields;
      if (!fields.name) throw new AppError("VALIDATION", "Name is needed before printing.");
      const day = kolkataDay(at);
      const next = (this.db.prepare("SELECT COALESCE(MAX(token), 0) + 1 AS t FROM encounters WHERE day = ?").get(day) as { t: number }).t;
      const eid = randomUUID();
      const patient = {
        resourceType: "Bundle",
        patient: { name: fields.name, gender: fields.gender === "F" ? "female" : fields.gender === "M" ? "male" : "unknown", age: fields.age, address: { village: fields.village, district: fields.district }, telecom: fields.phone || undefined },
        encounter: { class: "AMB", reasonText: fields.complaint, duration: fields.duration, serviceType: d.department_id, period: { start: new Date(at).toISOString() } },
      };
      this.db.prepare(
        "INSERT INTO encounters (id, draft_id, day, token, department_id, status, patient_json, verified_at, demo) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, ?)",
      ).run(eid, id, day, next, d.department_id, JSON.stringify(patient), at, d.demo);
      this.db.prepare("UPDATE drafts SET status = 'verified' WHERE id = ?").run(id);
      return { encounter: this.encounter(this.db.prepare("SELECT * FROM encounters WHERE id = ?").get(eid)), created: true };
    });
  }

  private encounter(e: any) {
    const dep = departmentById(e.department_id);
    return { id: e.id, draftId: e.draft_id, day: e.day, token: e.token, departmentId: e.department_id, department: { en: dep.en, hi: dep.hi }, room: dep.room, status: e.status, verifiedAt: e.verified_at, calledAt: e.called_at, patient: JSON.parse(e.patient_json) };
  }

  /** The stored encounter + its draft, for the FHIR export (fhir.ts). */
  exportInput(encounterId: string) {
    const e = this.db.prepare("SELECT * FROM encounters WHERE id = ?").get(encounterId) as any;
    if (!e) throw new AppError("NOT_FOUND", "No such encounter.");
    const d = this.get(e.draft_id);
    return {
      encounter: { id: e.id, day: e.day, token: e.token, departmentId: e.department_id, status: e.status, verifiedAt: e.verified_at, calledAt: e.called_at ?? null, demo: !!e.demo },
      draft: { id: d.id, lang: d.lang, fields: d.fields, redFlag: d.redFlag },
    };
  }

  /** Call the next waiting token in one department; the previous called one is marked done. */
  callNext(departmentId: string, at = Date.now()) {
    if (!DEPARTMENTS.some((d) => d.id === departmentId)) throw new AppError("NOT_FOUND", "Unknown department.");
    return immediate(this.db, () => {
      const day = kolkataDay(at);
      this.db.prepare("UPDATE encounters SET status = 'done' WHERE day = ? AND department_id = ? AND status = 'called'").run(day, departmentId);
      const e = this.db.prepare("SELECT * FROM encounters WHERE day = ? AND department_id = ? AND status = 'waiting' ORDER BY token LIMIT 1").get(day, departmentId) as any;
      if (!e) return null;
      this.db.prepare("UPDATE encounters SET status = 'called', called_at = ? WHERE id = ?").run(at, e.id);
      return this.encounter({ ...e, status: "called", called_at: at });
    });
  }

  queue(at = Date.now()) {
    const day = kolkataDay(at);
    return DEPARTMENTS.map((d) => {
      const called = this.db.prepare("SELECT token FROM encounters WHERE day = ? AND department_id = ? AND status = 'called' ORDER BY called_at DESC LIMIT 1").get(day, d.id) as { token: number } | undefined;
      const next = this.db.prepare("SELECT token FROM encounters WHERE day = ? AND department_id = ? AND status = 'waiting' ORDER BY token LIMIT 3").all(day, d.id).map((r: any) => r.token as number);
      const waiting = (this.db.prepare("SELECT COUNT(*) AS n FROM encounters WHERE day = ? AND department_id = ? AND status = 'waiting'").get(day, d.id) as { n: number }).n;
      return { departmentId: d.id, en: d.en, hi: d.hi, room: d.room, nowCalling: called?.token ?? null, next, waiting };
    });
  }

  stats(at = Date.now()) {
    const day = kolkataDay(at);
    const start = new Date(`${day}T00:00:00+05:30`).getTime();
    const drafts = this.db.prepare("SELECT * FROM drafts WHERE created_at >= ?").all(start) as any[];
    const durations = drafts.filter((d) => d.started_at && d.finished_at).map((d) => (d.finished_at - d.started_at) / 1000).sort((a, b) => a - b);
    const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;
    const byDept = this.queue(at).map((q) => ({
      departmentId: q.departmentId, en: q.en, hi: q.hi, waiting: q.waiting,
      registered: (this.db.prepare("SELECT COUNT(*) AS n FROM encounters WHERE day = ? AND department_id = ?").get(day, q.departmentId) as { n: number }).n,
    }));
    const langs: Record<string, number> = {};
    for (const d of drafts) langs[d.lang] = (langs[d.lang] ?? 0) + 1;
    const clerkToAsk = drafts.filter((d) => JSON.parse(d.clerk_to_ask_json).length > 0).length;
    // Wrong-department rate: of today's printed tokens, how many went to a department other than the kiosk's suggestion
    const checked = this.db.prepare(
      `SELECT e.department_id AS final, d.suggested_department_id AS suggested FROM encounters e JOIN drafts d ON d.id = e.draft_id
       WHERE e.day = ? AND d.suggested_department_id IS NOT NULL`,
    ).all(day) as Array<{ final: string; suggested: string }>;
    const changed = checked.filter((c) => c.final !== c.suggested).length;
    const avgWaiting = byDept.reduce((s, x) => s + x.waiting, 0) / byDept.length;
    const busiest = [...byDept].sort((a, b) => b.waiting - a.waiting)[0];
    const suggestion = busiest && avgWaiting > 0 && busiest.waiting >= 2 * avgWaiting && busiest.waiting >= 5
      ? { departmentId: busiest.departmentId, ratio: Math.round((busiest.waiting / avgWaiting) * 10) / 10 } : null;
    return {
      day, registrations: drafts.length, emergencies: drafts.filter((d) => d.status === "emergency" || d.red_flag).length,
      medianKioskSeconds: median, counterBaselineSeconds: config.counterBaselineSeconds, clerkToAskRate: drafts.length ? clerkToAsk / drafts.length : 0,
      departmentChanged: { changed, of: checked.length, rate: checked.length ? changed / checked.length : null }, languages: langs, byDepartment: byDept, suggestion,
    };
  }
}
