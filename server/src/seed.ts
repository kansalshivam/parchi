import { randomUUID } from "node:crypto";
import type { Registry } from "./service.js";
import type { DB } from "./db.js";
import { kolkataDay } from "./db.js";

// Demo data (flag demo=1) so the board and dashboard are not empty in a demo. Never mixed up with real
// registrations: every row carries demo=1 and the clerk list shows "demo". Turn off with SEED_DEMO=0.
// Kiosk times below are made-up demo values, not measurements.

const PEOPLE: Array<{ name: string; age: number; gender: "F" | "M"; village: string; complaint: string; duration: string; dept: string; secs: number; lang: string; ask?: string[]; clerkDept?: string }> = [
  { name: "कमला देवी", age: 62, gender: "F", village: "सलेमपुर", complaint: "पेट दर्द, उल्टी", duration: "3 दिन", dept: "medicine", secs: 74, lang: "hi" },
  { name: "रामप्रसाद यादव", age: 58, gender: "M", village: "भटनी", complaint: "घुटने में दर्द", duration: "2 महीने", dept: "ortho", secs: 81, lang: "hi" },
  { name: "सुनीता", age: 27, gender: "F", village: "बरहज", complaint: "माहवारी में दर्द", duration: "1 हफ्ता", dept: "gynae", secs: 66, lang: "hi" },
  { name: "Anil Kumar", age: 45, gender: "M", village: "Rudrapur", complaint: "fever and cough", duration: "4 days", dept: "medicine", secs: 52, lang: "en" },
  { name: "गुड़िया", age: 6, gender: "F", village: "लार", complaint: "बच्चे को बुखार", duration: "2 दिन", dept: "paeds", secs: 90, lang: "hi" },
  { name: "मोहम्मद इरफ़ान", age: 39, gender: "M", village: "पथरदेवा", complaint: "कान में दर्द", duration: "5 दिन", dept: "ent", secs: 70, lang: "hi" },
  { name: "शांति देवी", age: 71, gender: "F", village: "बनकटा", complaint: "चक्कर और कमज़ोरी", duration: "1 हफ्ता", dept: "medicine", secs: 118, lang: "hi", ask: ["village"] },
  { name: "राजेश", age: 33, gender: "M", village: "गौरी बाजार", complaint: "हाथ में घाव", duration: "3 दिन", dept: "surgery", secs: 63, lang: "hi" },
  { name: "फूलमती", age: 55, gender: "F", village: "मदनपुर", complaint: "कमर दर्द", duration: "1 महीना", dept: "medicine", clerkDept: "ortho", secs: 85, lang: "hi" }, // demo of the clerk correcting the kiosk
  { name: "Priya Singh", age: 24, gender: "F", village: "Salempur", complaint: "headache", duration: "2 days", dept: "medicine", secs: 47, lang: "en" },
];
const PENDING: typeof PEOPLE = [
  { name: "सरोज", age: 48, gender: "F", village: "भलुअनी", complaint: "शुगर की दवा", duration: "", dept: "medicine", secs: 77, lang: "hi" },
  { name: "हरिशंकर", age: 64, gender: "M", village: "बैतालपुर", complaint: "सीने में दर्द", duration: "आज सुबह से", dept: "medicine", secs: 31, lang: "hi" },
  { name: "दीनानाथ", age: 67, gender: "M", village: "", complaint: "सांस फूलना नहीं, खांसी", duration: "10 दिन", dept: "medicine", secs: 131, lang: "hi", ask: ["village"] },
];

/** Keep demo data present every day on a server that stays up for days (e.g. a kept-awake free host). */
export function keepDemoSeeded(db: DB, reg: Registry, everyMs = 60 * 60 * 1000) {
  const t = setInterval(() => { try { seedDemo(db, reg); } catch (e) { console.error("demo seed failed", e); } }, everyMs);
  t.unref();
  return t;
}

export function seedDemo(db: DB, reg: Registry, at = Date.now()) {
  const day = kolkataDay(at);
  const dayStart = new Date(`${day}T00:00:00+05:30`).getTime();
  const has = db.prepare("SELECT COUNT(*) AS n FROM drafts WHERE created_at >= ?").get(dayStart) as { n: number };
  if (has.n > 0) return 0;
  // a new day on a long-running server: close yesterday's unfinished demo rows so the clerk list shows only today's
  db.prepare("UPDATE drafts SET status = 'rejected', reject_reason = 'demo data from an earlier day' WHERE demo = 1 AND status IN ('pending', 'emergency') AND created_at < ?").run(dayStart);
  let n = 0;
  const make = (p: (typeof PEOPLE)[number], i: number) => {
    const startedAt = at - (PEOPLE.length + PENDING.length - i) * 4 * 60_000;
    const { draft } = reg.createDraft({
      clientId: randomUUID(), lang: p.lang, demo: true,
      fields: { name: p.name, age: p.age, gender: p.gender, village: p.village, district: p.village ? "Deoria" : "", complaint: p.complaint, duration: p.duration },
      confidence: { name: 0.9, age: 0.9, village: p.ask?.includes("village") ? 0.4 : 0.9, complaint: 0.9 }, clerkToAsk: p.ask ?? [],
      departmentId: p.dept, transcript: [], startedAt, finishedAt: startedAt + p.secs * 1000,
    });
    n++;
    return draft;
  };
  PEOPLE.forEach((p, i) => {
    const d = make(p, i);
    if (p.clerkDept) reg.update(d.id, { departmentId: p.clerkDept });
    reg.verify(d.id, at);
  });
  for (const dept of ["medicine", "ortho"]) reg.callNext(dept, at);
  PENDING.forEach((p, i) => make(p, PEOPLE.length + i));
  return n;
}
