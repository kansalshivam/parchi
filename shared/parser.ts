import { findNumbers, extractPhone, parseNumberAt, fold } from "./hindi-numbers.js";
import { normalize, tidyName } from "./normalize.js";
import { DEPARTMENTS } from "./departments.js";

// Rule-based understanding of one spoken registration answer (D-05, D-07).
// Works offline in the browser and is re-run on the server. It never guesses a diagnosis.

export type Gender = "F" | "M" | "";
export interface Fields {
  name: string;
  age: number | null;
  gender: Gender;
  village: string;
  district: string;
  phone: string;
  complaint: string;
  duration: string;
}
export type FieldName = keyof Fields;
export interface ParseResult {
  fields: Fields;
  /** 0..1 per field: 0.9 found by an explicit cue ("naam", "umar"), 0.6 inferred, 0 missing */
  confidence: Record<FieldName, number>;
  speaker: "self" | "family";
}

export const EMPTY_FIELDS: Fields = { name: "", age: null, gender: "", village: "", district: "", phone: "", complaint: "", duration: "" };

// ---- word lists (folded form: no nukta, anusvara instead of chandrabindu) ----
const W = (...xs: string[]) => new Set(xs.map(fold));
const NAME_CUE = W("naam", "नाम", "name");
const AGE_CUE = W("umar", "umra", "उमर", "उम्र", "age", "aayu", "आयु", "umr");
const YEARS = W("saal", "sal", "साल", "varsh", "वर्ष", "years", "year", "baras", "बरस", "yrs");
const VILLAGE_CUE = W("gaon", "gaanv", "gav", "गांव", "गाव", "gram", "ग्राम", "village", "mohalla", "मोहल्ला", "basti", "बस्ती");
const DISTRICT_CUE = W("zila", "jila", "jilla", "जिला", "जिल्ला", "district", "distt");
const COMPLAINT_CUE = W("takleef", "taklif", "तकलीफ", "problem", "dikkat", "दिक्कत", "pareshani", "परेशानी", "bimari", "बीमारी", "शिकायत", "shikayat");
const DURATION_UNIT: Record<string, string> = { din: "दिन", दिन: "दिन", days: "दिन", day: "दिन", hafte: "हफ्ते", हफ्ते: "हफ्ते", hafta: "हफ्ता", हफ्ता: "हफ्ता", week: "हफ्ते", weeks: "हफ्ते", mahine: "महीने", महीने: "महीने", mahina: "महीना", महीना: "महीना", month: "महीने", months: "महीने" };
const DURATION_UNITS = new Set(Object.keys(DURATION_UNIT).map(fold));
// Words that end a captured name/village/district.
const STOP = W(
  "hai", "है", "hain", "हैं", "hu", "hun", "hoon", "हूं", "हूँ", "aur", "और", "and", "se", "से", "ka", "का", "ki", "की", "ke", "के", "mein", "में", "me",
  "mera", "मेरा", "meri", "मेरी", "mere", "मेरे", "my", "is", "from", "umar", "उम्र", "age", "saal", "साल", "gaon", "गांव", "zila", "जिला", "district",
  "phone", "फोन", "mobile", "मोबाइल", "number", "नंबर", "takleef", "तकलीफ", "problem", "dikkat", "दिक्कत", "naam", "नाम", "village", "years", "year",
  "ji", "जी", "wala", "वाला", "wali", "वाली", "rehne", "रहने", "rahti", "रहती", "rahta", "रहता",
  "main", "मैं", "i", "unko", "उनको", "unhe", "उन्हें", "unki", "उनकी", "mujhe", "मुझे", "muje", "ko", "को", "since", "have", "has", "the",
);
// Symptom and body-part words end a captured name/village (from the department table + common body words).
const SYMPTOM = new Set<string>([
  ...DEPARTMENTS.flatMap((d) => d.words).filter((w) => !w.includes(" ")).map(fold),
  ...["dard", "दर्द", "pain", "sir", "सिर", "pet", "पेट", "haath", "हाथ", "pair", "पैर", "seena", "सीना", "seene", "सीने", "saans", "सांस",
    "आंख", "aankh", "kamar", "कमर", "bukhar", "बुखार", "khoon", "खून", "chot", "चोट", "sujan", "सूजन", "jalan", "जलन", "safed", "सफेद",
    "headache", "fever", "cough", "problem", "chakkar", "चक्कर", "kam", "कम"].map(fold),
]);
const FILLER_TAIL = W("hai", "है", "hain", "हैं", "ho", "हो", "rahi", "रही", "raha", "रहा", "rahe", "रहे", "gaya", "गया", "gayi", "गई", "hua", "हुआ", "hui", "हुई", "ji", "जी", "please");
const FEMALE = W("devi", "देवी", "kumari", "कुमारी", "bai", "बाई", "begum", "बेगम", "ben", "बेन", "bano", "बानो", "khatoon", "खातून", "mahila", "महिला", "female", "aurat", "औरत", "ladki", "लड़की", "woman", "lady", "stri", "स्त्री");
const MALE = W("singh", "सिंह", "kumar", "कुमार", "lal", "लाल", "prasad", "प्रसाद", "nath", "नाथ", "purush", "पुरुष", "male", "aadmi", "आदमी", "ladka", "लड़का", "khan", "खान", "yadav", "यादव", "man", "gents", "mard", "मर्द");
const FAMILY_F = ["meri maa", "मेरी मां", "मेरी माँ", "meri mummy", "मेरी मम्मी", "meri patni", "मेरी पत्नी", "meri wife", "meri beti", "मेरी बेटी", "meri dadi", "मेरी दादी", "meri nani", "मेरी नानी", "my mother", "my wife", "my daughter"];
const FAMILY_M = ["mere papa", "मेरे पापा", "mere pita", "मेरे पिता", "pitaji", "पिताजी", "mere pati", "मेरे पति", "mera beta", "मेरा बेटा", "mere dada", "मेरे दादा", "mere nana", "मेरे नाना", "my father", "my husband", "my son"];

interface Tok { raw: string; f: string; i: number }

function tokens(text: string): Tok[] {
  return text
    .replace(/[,.!?।॥|;:"“”‘’()]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((raw, i) => ({ raw, f: fold(normalize(raw)), i }));
}

/** Capture up to `max` tokens after position `start`, stopping at stop words and numbers. */
function grab(ts: Tok[], start: number, max = 3): Tok[] {
  const out: Tok[] = [];
  for (let k = start; k < ts.length && out.length < max; k++) {
    const t = ts[k];
    if (STOP.has(t.f) || SYMPTOM.has(t.f) || /^\d/.test(t.f) || parseNumberAt([t.raw], 0)) {
      if (out.length === 0 && (t.f === fold("hai") || t.f === fold("है") || t.f === "is" || t.f === fold("ji"))) continue; // "naam hai Kamla"
      break;
    }
    out.push(t);
  }
  return out;
}

/** Capture up to `max` tokens before position `end` (for "Barhaj gaon se", "Deoria zila"). */
function grabBefore(ts: Tok[], end: number, max = 2): Tok[] {
  const out: Tok[] = [];
  for (let k = end - 1; k >= 0 && out.length < max; k--) {
    const t = ts[k];
    if (STOP.has(t.f) || SYMPTOM.has(t.f) || /^\d/.test(t.f)) break;
    out.unshift(t);
  }
  return out;
}

const join = (xs: Tok[]) => xs.map((t) => t.raw).join(" ");

export function parseRegistration(text: string): ParseResult {
  const ts = tokens(text);
  const n = normalize(text);
  const fields: Fields = { ...EMPTY_FIELDS };
  const confidence = Object.fromEntries(Object.keys(EMPTY_FIELDS).map((k) => [k, 0])) as Record<FieldName, number>;
  const used = new Set<number>(); // token indexes consumed by a field

  const mark = (xs: Tok[]) => xs.forEach((t) => used.add(t.i));

  // speaker and relation-based gender
  let speaker: "self" | "family" = "self";
  if (FAMILY_F.some((p) => n.includes(normalize(p)))) { speaker = "family"; fields.gender = "F"; confidence.gender = 0.9; }
  else if (FAMILY_M.some((p) => n.includes(normalize(p)))) { speaker = "family"; fields.gender = "M"; confidence.gender = 0.9; }

  // phone (10 digits starting 6-9)
  const phone = extractPhone(text);
  if (phone) { fields.phone = phone; confidence.phone = 0.9; }

  // duration: "<number> din se", "kal se"
  for (let k = 0; k < ts.length; k++) {
    const hit = parseNumberAt(ts.map((t) => t.raw), k);
    if (hit && ts[k + hit.used] && DURATION_UNITS.has(ts[k + hit.used].f)) {
      const unit = DURATION_UNIT[Object.keys(DURATION_UNIT).find((u) => fold(u) === ts[k + hit.used].f)!];
      fields.duration = `${hit.value} ${unit}`;
      confidence.duration = 0.9;
      for (let j = k; j <= k + hit.used; j++) used.add(j);
      if (ts[k + hit.used + 1] && (ts[k + hit.used + 1].f === "se" || ts[k + hit.used + 1].f === fold("से"))) used.add(k + hit.used + 1);
      break;
    }
  }
  if (!fields.duration && /(^| )(kal se|कल से|since yesterday)( |$)/.test(n)) { fields.duration = "1 दिन"; confidence.duration = 0.6; }

  // name
  for (let k = 0; k < ts.length; k++) {
    if (NAME_CUE.has(ts[k].f)) {
      const got = grab(ts, k + 1, 3);
      if (got.length) { fields.name = tidyName(join(got)); confidence.name = 0.9; mark(got); used.add(k); break; }
    }
  }

  // age: number after an age cue, or number followed by "saal"
  for (let k = 0; k < ts.length && fields.age === null; k++) {
    if (AGE_CUE.has(ts[k].f)) {
      for (let j = k + 1; j <= k + 3 && j < ts.length; j++) {
        const hit = parseNumberAt(ts.map((t) => t.raw), j);
        if (hit) { if (hit.value <= 110) { fields.age = hit.value; confidence.age = 0.9; for (let q = j; q < j + hit.used; q++) used.add(q); } break; }
      }
      used.add(k);
    }
  }
  if (fields.age === null) {
    for (let k = 0; k < ts.length; k++) {
      const hit = parseNumberAt(ts.map((t) => t.raw), k);
      if (hit && ts[k + hit.used] && YEARS.has(ts[k + hit.used].f) && hit.value <= 110) {
        fields.age = hit.value; confidence.age = 0.8;
        for (let q = k; q <= k + hit.used; q++) used.add(q);
        break;
      }
    }
  }

  // village: "gaon Barhaj" or "Barhaj gaon se"
  for (let k = 0; k < ts.length; k++) {
    if (VILLAGE_CUE.has(ts[k].f)) {
      let got = grab(ts, k + 1, 3);
      if (!got.length) got = grabBefore(ts, k, 2);
      if (got.length) { fields.village = tidyName(join(got)); confidence.village = 0.9; mark(got); used.add(k); break; }
    }
  }
  // district: "zila Deoria" or "Deoria zila"
  for (let k = 0; k < ts.length; k++) {
    if (DISTRICT_CUE.has(ts[k].f)) {
      let got = grab(ts, k + 1, 2);
      if (!got.length) got = grabBefore(ts, k, 2);
      if (got.length) { fields.district = tidyName(join(got)); confidence.district = 0.9; mark(got); used.add(k); break; }
    }
  }

  // gender from the name or words like "mahila"
  if (!fields.gender) {
    const words = ts.map((t) => t.f);
    if (words.some((w) => FEMALE.has(w))) { fields.gender = "F"; confidence.gender = 0.7; }
    else if (words.some((w) => MALE.has(w))) { fields.gender = "M"; confidence.gender = 0.6; }
  }

  // complaint: after a cue word, else the longest unused stretch that is not filler
  let cplx: Tok[] = [];
  const cue = ts.findIndex((t) => COMPLAINT_CUE.has(t.f));
  const rest = (from: number) => ts.slice(from).filter((t) => !used.has(t.i));
  if (cue >= 0) {
    cplx = rest(cue + 1).filter((t) => !FILLER_TAIL.has(t.f) || t.f === fold("ho"));
    if (cplx.length && (cplx[0].f === fold("hai") || cplx[0].f === fold("है") || cplx[0].f === "is")) cplx = cplx.slice(1);
    if (!cplx.length) {
      // "unko safed pani ki dikkat hai": the complaint comes before the cue word
      const before: Tok[] = [];
      for (let k = cue - 1; k >= 0 && !used.has(k); k--) before.unshift(ts[k]);
      cplx = before;
    }
  } else {
    // longest run of unused tokens
    // the unused stretch with the most symptom words wins; length breaks ties
    const score = (xs: Tok[]) => xs.filter((t) => SYMPTOM.has(t.f)).length * 10 + xs.length;
    let best: Tok[] = [], cur: Tok[] = [];
    for (const t of ts) {
      if (used.has(t.i) || NAME_CUE.has(t.f) || AGE_CUE.has(t.f)) { if (score(cur) > score(best)) best = cur; cur = []; }
      else cur.push(t);
    }
    if (score(cur) > score(best)) best = cur;
    cplx = best;
  }
  // trim leading glue words and trailing filler ("ho rahi hai")
  const LEAD = W("aur", "और", "and", "mujhe", "मुझे", "unko", "उनको", "unhe", "उन्हें", "inko", "isko", "hai", "है", "se", "से", "ko", "को", "i", "have");
  while (cplx.length && LEAD.has(cplx[0].f)) cplx = cplx.slice(1);
  while (cplx.length && FILLER_TAIL.has(cplx[cplx.length - 1].f)) cplx = cplx.slice(0, -1);
  const complaint = join(cplx).trim();
  if (complaint && cplx.length >= 1 && !findNumbers(complaint).length || (complaint && cplx.length >= 2)) {
    fields.complaint = complaint;
    confidence.complaint = cue >= 0 ? 0.9 : 0.6;
  }

  return { fields, confidence, speaker };
}

/** Required fields that are still empty, in the order the kiosk should ask for them. */
export function missingFields(f: Fields): FieldName[] {
  const order: FieldName[] = ["name", "age", "village", "complaint"];
  return order.filter((k) => (k === "age" ? f.age === null : !f[k]));
}

/** Merge a follow-up answer for one field into existing fields (the kiosk asks one field at a time). */
export function parseSingleField(field: FieldName, text: string): Partial<Fields> {
  const t = text.trim();
  if (!t) return {};
  switch (field) {
    case "age": {
      const nums = findNumbers(t).filter((x) => x > 0 && x <= 110);
      return nums.length ? { age: nums[0] } : {};
    }
    case "phone": {
      const p = extractPhone(t);
      return p ? { phone: p } : {};
    }
    case "gender": {
      const words = tokens(t).map((x) => x.f);
      if (words.some((w) => FEMALE.has(w))) return { gender: "F" };
      if (words.some((w) => MALE.has(w))) return { gender: "M" };
      return {};
    }
    default: {
      // the whole answer, minus a leading cue ("naam Kamla", "gaon Barhaj hai")
      const full = parseRegistration(t).fields;
      if (full[field]) return { [field]: full[field] } as Partial<Fields>;
      const ts = tokens(t).filter((x) => !STOP.has(x.f) && !FILLER_TAIL.has(x.f));
      const v = join(ts);
      return v ? ({ [field]: field === "complaint" ? v : tidyName(v) } as Partial<Fields>) : {};
    }
  }
}
