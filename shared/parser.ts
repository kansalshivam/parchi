import { findNumbers, extractPhone, parseNumberAt, fold } from "./hindi-numbers.js";
import { normalize, tidyName } from "./normalize.js";
import { DEPARTMENTS } from "./departments.js";
import { matchVillage, type Village } from "./villages.js";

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
const MULTIPLIER_WORDS = W("sau", "सौ", "hazaar", "हजार", "hazar", "rupaye", "रुपये", "rs", "baje", "बजे", "number", "नंबर");
// Words that end a captured name/village/district.
const STOP = W(
  "hai", "है", "hain", "हैं", "hu", "hun", "hoon", "हूं", "हूँ", "aur", "और", "and", "se", "से", "ka", "का", "ki", "की", "ke", "के", "mein", "में", "me",
  "mera", "मेरा", "meri", "मेरी", "mere", "मेरे", "my", "is", "from", "umar", "उम्र", "age", "saal", "साल", "gaon", "गांव", "zila", "जिला", "district",
  "phone", "फोन", "mobile", "मोबाइल", "number", "नंबर", "takleef", "तकलीफ", "problem", "dikkat", "दिक्कत", "naam", "नाम", "village", "years", "year",
  "ji", "जी", "wala", "वाला", "wali", "वाली", "rehne", "रहने", "rahti", "रहती", "rahta", "रहता",
  "main", "मैं", "i", "unko", "उनको", "unhe", "उन्हें", "unki", "उनकी", "mujhe", "मुझे", "muje", "ko", "को", "since", "have", "has", "the",
  "inko", "इनको", "usko", "उसको", "isko", "इसको", "inhe", "इन्हें", "woh", "wo", "वो", "वह", "yeh", "ye", "यह", "ये", "am", "old", "aaya", "आया", "aayi", "आई", "aaye", "आए",
);
for (const set of [NAME_CUE, AGE_CUE, VILLAGE_CUE, DISTRICT_CUE, COMPLAINT_CUE, YEARS]) for (const w of set) STOP.add(w);

// Symptom and body-part words end a captured name/village (from the department table + common body words).
const SYMPTOM = new Set<string>([
  ...DEPARTMENTS.flatMap((d) => d.words).filter((w) => !w.includes(" ")).map(fold),
  ...["dard", "दर्द", "pain", "sir", "सिर", "pet", "पेट", "haath", "हाथ", "pair", "पैर", "seena", "सीना", "seene", "सीने", "saans", "सांस",
    "आंख", "aankh", "kamar", "कमर", "bukhar", "बुखार", "khoon", "खून", "chot", "चोट", "sujan", "सूजन", "jalan", "जलन", "safed", "सफेद",
    "headache", "fever", "cough", "problem", "chakkar", "चक्कर", "kam", "कम", "peshab", "पेशाब", "urine", "pith", "पीठ", "gardan", "गर्दन", "daant", "दांत", "tooth"].map(fold),
]);
const FILLER_TAIL = W("hai", "है", "hain", "हैं", "ho", "हो", "rahi", "रही", "raha", "रहा", "rahe", "रहे", "gaya", "गया", "gayi", "गई", "hua", "हुआ", "hui", "हुई", "ji", "जी", "please");
const FEMALE = W("devi", "देवी", "kumari", "कुमारी", "bai", "बाई", "begum", "बेगम", "ben", "बेन", "bano", "बानो", "khatoon", "खातून", "mahila", "महिला", "female", "aurat", "औरत", "ladki", "लड़की", "woman", "lady", "stri", "स्त्री");
const MALE = W("singh", "सिंह", "kumar", "कुमार", "lal", "लाल", "prasad", "प्रसाद", "nath", "नाथ", "purush", "पुरुष", "male", "aadmi", "आदमी", "ladka", "लड़का", "khan", "खान", "yadav", "यादव", "man", "gents", "mard", "मर्द");
const FAMILY_F = ["meri maa", "मेरी मां", "मेरी माँ", "meri mummy", "मेरी मम्मी", "meri patni", "मेरी पत्नी", "meri wife", "meri beti", "मेरी बेटी", "meri dadi", "मेरी दादी", "meri nani", "मेरी नानी", "my mother", "my wife", "my daughter"];
const FAMILY_M = ["mere papa", "मेरे पापा", "mere pita", "मेरे पिता", "pitaji", "पिताजी", "mere pati", "मेरे पति", "mera beta", "मेरा बेटा", "mere dada", "मेरे दादा", "mere nana", "मेरे नाना", "my father", "my husband", "my son"];

// Someone else is speaking: a possessive followed by a relation ("मेरी मां", "hamari dadi", "mere bete ka"),
// or the name is introduced as "inka/unka naam" (their name).
const POSSESSIVE = W("mera", "मेरा", "meri", "मेरी", "mere", "मेरे", "hamari", "हमारी", "hamara", "हमारा", "hamare", "हमारे", "my", "our");
const REL_F = W("maa", "मां", "मा", "mummy", "मम्मी", "mother", "patni", "पत्नी", "wife", "beti", "बेटी", "daughter", "dadi", "दादी", "nani", "नानी", "behen", "बहन", "sister", "bahu", "बहू", "saas", "सास", "bachchi", "बच्ची");
const REL_M = W("papa", "पापा", "pita", "पिता", "pitaji", "पिताजी", "father", "pati", "पति", "husband", "beta", "बेटा", "bete", "बेटे", "son", "dada", "दादा", "nana", "नाना", "bhai", "भाई", "brother", "sasur", "ससुर");
const REL_ANY = W("bachcha", "बच्चा", "bachche", "बच्चे", "child", "baby");
const THEIR_NAME = W("inka", "इनका", "unka", "उनका", "iska", "इसका", "uska", "उसका");
// Verb agreement gives the gender: "saath saal ka hoon" (m), "65 varsh ki hoon" (f), "aaya hoon" / "aayi hoon".
const AGREE_M = W("ka", "का", "aaya", "आया");
const AGREE_F = W("ki", "की", "aayi", "आई");
const AM = W("hu", "hun", "hoon", "हूं", "हूँ", "hai", "है");
const SELF_I = W("main", "मैं", "mai");
const FROM = W("from");
// Self-correction mid-answer: "21, nahi 22", "Kamla, no, Komal", "sorry, 22". The value after the last one wins.
const CORRECTION = W("nahi", "nahin", "नहीं", "नही", "no", "not", "नो", "sorry", "सॉरी", "matlab", "मतलब", "galat", "गलत");

/** The words after the speaker's last self-correction ("meri umr 21, nahi 22 hai" gives "22 hai"), or null. */
export function afterLastCorrection(text: string): string | null {
  const ts = tokens(text);
  for (let k = ts.length - 2; k >= 0; k--) if (CORRECTION.has(ts[k].f)) return join(ts.slice(k + 1));
  return null;
}

/** True when the text names a symptom or body part (tells "nahi, kuch nahi" apart from a real complaint). */
export function hasSymptom(text: string): boolean {
  return tokens(text).some((t) => SYMPTOM.has(t.f));
}
const SE = W("se", "से");
const CAME = W("aaya", "आया", "aayi", "आई", "aaye", "आए", "hoon", "हूं", "hu", "aate", "आते");

/** brk: the speaker (or recogniser) put a comma or full stop right after this word, so a field ends here. */
interface Tok { raw: string; f: string; i: number; brk?: boolean }

function tokens(text: string): Tok[] {
  const out: Tok[] = [];
  for (const part of text.split(/\s+/)) {
    const brk = /[,.!?।॥|;:]["”’)]*$/.test(part);
    const raw = part.replace(/[,.!?।॥|;:"“”‘’()]/g, " ").trim();
    for (const w of raw.split(/\s+/).filter(Boolean)) out.push({ raw: w, f: fold(normalize(w)), i: out.length });
    if (brk && out.length) out[out.length - 1].brk = true;
  }
  return out;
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
    if (t.brk) break;
  }
  return out;
}

/** Capture up to `max` tokens before position `end` (for "Barhaj gaon se", "Deoria zila"). */
function grabBefore(ts: Tok[], end: number, max = 2): Tok[] {
  const out: Tok[] = [];
  for (let k = end - 1; k >= 0 && out.length < max; k--) {
    const t = ts[k];
    if (STOP.has(t.f) || SYMPTOM.has(t.f) || /^\d/.test(t.f) || (t.brk && out.length)) break;
    out.unshift(t);
  }
  return out;
}

const join = (xs: Tok[]) => xs.map((t) => t.raw).join(" ");

export function parseRegistration(text: string, villages: Village[] = []): ParseResult {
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
  else {
    for (let k = 0; k + 1 < ts.length; k++) {
      if (!POSSESSIVE.has(ts[k].f)) continue;
      const r = ts[k + 1].f;
      const rel = (g: "F" | "M" | "") => { speaker = "family"; if (g) { fields.gender = g; confidence.gender = 0.9; } used.add(k); used.add(k + 1); if (ts[k + 2] && ["ka", "ki", "ke"].map(fold).concat([fold("का"), fold("की"), fold("के")]).includes(ts[k + 2].f)) used.add(k + 2); };
      if (REL_F.has(r)) { rel("F"); break; }
      if (REL_M.has(r)) { rel("M"); break; }
      if (REL_ANY.has(r)) { rel(""); break; }
    }
    if (speaker === "self" && ts.some((t) => THEIR_NAME.has(t.f))) speaker = "family";
    // "papa ka naam", "माँ का नाम": a relation word right before "ka/ki naam"
    for (let k = 0; speaker === "self" && k + 2 < ts.length; k++) {
      if (!NAME_CUE.has(ts[k + 2].f) || !["ka", "ki", "ke", fold("का"), fold("की"), fold("के")].includes(ts[k + 1].f)) continue;
      if (REL_F.has(ts[k].f)) { speaker = "family"; fields.gender = "F"; confidence.gender = 0.9; }
      else if (REL_M.has(ts[k].f)) { speaker = "family"; fields.gender = "M"; confidence.gender = 0.9; }
      else if (REL_ANY.has(ts[k].f)) speaker = "family";
    }
  }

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

  // "main Rekha hoon" / "मैं सुनील हूं" / "I am Deepak"
  if (!fields.name) {
    for (let k = 0; k < ts.length; k++) {
      const english = ts[k].f === "i" && ts[k + 1]?.f === "am";
      if (!SELF_I.has(ts[k].f) && !english) continue;
      const start = k + (english ? 2 : 1);
      const got = grab(ts, start, 3);
      const after = ts[start + got.length];
      if (got.length && (english || (after && AM.has(after.f)))) { fields.name = tidyName(join(got)); confidence.name = 0.8; mark(got); break; }
    }
  }
  // "Ramesh Chand, sixty two, ...": a short first phrase before a comma, with no cue, is probably the name (low confidence: read back + clerk)
  if (!fields.name) {
    const first = text.split(/[,।]/)[0];
    const ft = tokens(first);
    const plain = (t: Tok) => !STOP.has(t.f) && !SYMPTOM.has(t.f) && !/^\d/.test(t.f) && !parseNumberAt([t.raw], 0)
      && !NAME_CUE.has(t.f) && !AGE_CUE.has(t.f) && !VILLAGE_CUE.has(t.f) && !["namaste", fold("नमस्ते"), "ji", fold("जी")].includes(t.f);
    if (first !== text && ft.length >= 1 && ft.length <= 3 && ft.every(plain)) {
      fields.name = tidyName(join(ft)); confidence.name = 0.5; ft.forEach((t) => used.add(t.i));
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

  if (fields.age === null) {
    // a lone number that is not a phone or a duration: probably the age; low confidence so the read-back confirms it
    for (let k = 0; k < ts.length; k++) {
      if (used.has(k)) continue;
      const hit = parseNumberAt(ts.map((t) => t.raw), k);
      if (!hit || hit.value <= 0 || hit.value > 110 || !Number.isInteger(hit.value) || (fields.phone && fields.phone.includes(ts[k].raw))) continue;
      const next = ts[k + hit.used];
      if (next && (DURATION_UNITS.has(next.f) || MULTIPLIER_WORDS.has(next.f))) continue;
      fields.age = hit.value; confidence.age = 0.5;
      for (let q = k; q < k + hit.used; q++) used.add(q);
      break;
    }
  }

  // "umar 21, nahi 22": a correction word right after the age number replaces it
  if (fields.age !== null) {
    const raws = ts.map((t) => t.raw);
    for (let k = 1; k + 1 < ts.length; k++) {
      if (!CORRECTION.has(ts[k].f)) continue;
      const back = YEARS.has(ts[k - 1].f) ? k - 2 : k - 1;
      if (back < 0 || !used.has(back)) continue;
      const prev = parseNumberAt(raws, back);
      const hit = parseNumberAt(raws, k + 1);
      if (prev && prev.value === fields.age && hit && hit.value > 0 && hit.value <= 110) {
        fields.age = hit.value;
        for (let q = k; q <= k + hit.used; q++) used.add(q);
        if (ts[k + 1 + hit.used] && YEARS.has(ts[k + 1 + hit.used].f)) used.add(k + 1 + hit.used);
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
  // "from Rudrapur" / "Bhatni se aaya hoon" / "Salempur se,"
  if (!fields.village) {
    for (let k = 0; k < ts.length && !fields.village; k++) {
      if (FROM.has(ts[k].f)) {
        const got = grab(ts, k + 1, 2);
        if (got.length) { fields.village = tidyName(join(got)); confidence.village = 0.7; mark(got); }
      } else if (SE.has(ts[k].f) && k > 0 && !used.has(k - 1)) {
        const before = grabBefore(ts, k, 2).filter((t) => !used.has(t.i));
        if (!before.length || before.some((t) => DURATION_UNITS.has(t.f) || parseNumberAt([t.raw], 0))) continue;
        const cameNext = !!ts[k + 1] && CAME.has(ts[k + 1].f);
        const commaNext = new RegExp(`(^|\\s)${ts[k].raw}\\s*,`).test(text);
        const v = tidyName(join(before));
        if (cameNext || commaNext || (villages.length && matchVillage(v, villages).decision === "accept")) { fields.village = v; confidence.village = 0.7; mark(before); }
      }
    }
  }
  // still nothing: a name from the district's village list anywhere in the sentence
  if (!fields.village && villages.length) {
    for (let k = 0; k < ts.length && !fields.village; k++) {
      for (const size of [2, 1]) {
        const win = ts.slice(k, k + size);
        if (win.length < size || win.some((t) => used.has(t.i) || STOP.has(t.f) || SYMPTOM.has(t.f))) continue;
        const m = matchVillage(join(win), villages);
        if (m.decision === "accept" && m.score >= 0.9) { fields.village = tidyName(join(win)); confidence.village = 0.8; mark(win); break; }
      }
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
    else {
      // "saath saal ka hoon", "4 saal ka hai", "aayi hoon": verb agreement
      for (let k = 0; k + 1 < words.length; k++) {
        const nextAm = AM.has(words[k + 1]);
        const afterYears = k > 0 && YEARS.has(words[k - 1]);
        const isKaKi = words[k] === fold("ka") || words[k] === fold("का") || words[k] === fold("ki") || words[k] === fold("की");
        if (!(afterYears || (nextAm && !isKaKi))) continue;
        if (AGREE_M.has(words[k])) { fields.gender = "M"; confidence.gender = 0.6; break; }
        if (AGREE_F.has(words[k])) { fields.gender = "F"; confidence.gender = 0.6; break; }
      }
    }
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
  if (!cplx.some((t) => !STOP.has(t.f) && !CORRECTION.has(t.f) && !FILLER_TAIL.has(t.f))) cplx = []; // "mera" or "nahi" alone is not a complaint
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
      const tail = afterLastCorrection(t);
      const after = tail ? findNumbers(tail).filter((x) => x > 0 && x <= 110) : [];
      const nums = after.length ? after : findNumbers(t).filter((x) => x > 0 && x <= 110);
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
      // "Kamla, nahi, Komal": keep what came after the correction (not for complaints: "neend nahi aati")
      const tail = field !== "complaint" ? afterLastCorrection(t) : null;
      if (tail && tail.trim() && tail !== t) { const q = parseSingleField(field, tail); if (Object.keys(q).length) return q; }
      // the whole answer, minus a leading cue ("naam Kamla", "gaon Barhaj hai")
      const full = parseRegistration(t).fields;
      if (full[field]) return { [field]: full[field] } as Partial<Fields>;
      const ts = tokens(t).filter((x) => !STOP.has(x.f) && !FILLER_TAIL.has(x.f));
      const v = join(ts);
      return v ? ({ [field]: field === "complaint" ? v : tidyName(v) } as Partial<Fields>) : {};
    }
  }
}
