import { parseRegistration, parseSingleField, hasSymptom, missingFields, EMPTY_FIELDS, type Fields, type FieldName } from "./parser.js";
import { redFlags, type RedFlag } from "./redflags.js";
import { suggestDepartment } from "./routing.js";
import { matchVillage, villageName, type Village } from "./villages.js";
import { yesNo, type Lang, type PromptId } from "./prompts.js";
import { fold } from "./hindi-numbers.js";
import { normalize } from "./normalize.js";

// The kiosk conversation as a pure reducer (LLD 08_lld_kiosk_state_machine, D-07).
// No I/O here: the React hook speaks the prompt, listens, and dispatches what it heard.

export type Step =
  | "idle" | "language" | "consent" | "danger" | "intro" | "followup" | "readback" | "fix"
  | "village" | "department" | "sending" | "waiting" | "done" | "emergency" | "help" | "declined";

export interface KioskState {
  step: Step;
  lang: Lang;
  fields: Fields;
  confidence: Partial<Record<FieldName, number>>;
  clerkToAsk: FieldName[];
  speaker: "self" | "family";
  transcript: string[];
  attempts: number; // attempts on the current question
  silences: number;
  field?: FieldName; // the field a follow-up is asking about
  villageChoices?: Village[];
  departmentId?: string;
  redFlag?: RedFlag;
  token?: number;
  room?: string;
  prompt: { id: PromptId; vars?: Record<string, string | number>; rephrase?: boolean };
  startedAt: number | null;
  finishedAt: number | null;
  /** when the patient agreed to the consent line (C-01) */
  consentAt: number | null;
}

export type KioskEvent =
  | { type: "START"; at: number }
  | { type: "HEARD"; text: string }
  | { type: "CHOOSE"; value: string } // touch choice: language, yes/no, village, gender
  | { type: "SILENCE" }
  | { type: "PROMPT_DONE" } // used by steps that move on by themselves (department)
  | { type: "TYPED"; fields: Partial<Fields> } // "type instead" form
  | { type: "SENT" }
  | { type: "TOKEN"; token: number; room: string }
  | { type: "HELP" }
  | { type: "LANG"; lang: Lang } // header toggle: switch language mid-conversation
  | { type: "RESET" };

export interface MachineContext { villages: Village[]; now: () => number }

export const initialState = (): KioskState => ({
  step: "idle", lang: "hi", fields: { ...EMPTY_FIELDS }, confidence: {}, clerkToAsk: [], speaker: "self",
  transcript: [], attempts: 0, silences: 0, prompt: { id: "welcome" }, startedAt: null, finishedAt: null, consentAt: null,
});

/** Steps where the kiosk listens after speaking. */
export const LISTENING_STEPS: Step[] = ["language", "consent", "danger", "intro", "followup", "readback", "fix", "village"];

const MAX_ATTEMPTS = 3;

const ask = (s: KioskState, patch: Partial<KioskState>): KioskState => ({ ...s, attempts: 0, silences: 0, ...patch });

/** Decide what to ask next once fields change. */
function next(s: KioskState, _ctx: MachineContext): KioskState {
  const missing = missingFields(s.fields).filter((f) => !s.clerkToAsk.includes(f));
  if (missing.length) {
    const field = missing[0];
    return ask(s, { step: "followup", field, prompt: { id: `ask_${field}` as PromptId } });
  }
  if (!s.fields.gender && !s.clerkToAsk.includes("gender")) {
    return ask(s, { step: "followup", field: "gender", prompt: { id: "ask_gender" } });
  }
  return ask(s, { step: "readback", field: undefined, prompt: { id: "isRight" } });
}

function afterReadback(s: KioskState, ctx: MachineContext): KioskState {
  // confirm the village against the district list before routing
  if (s.fields.village && ctx.villages.length && !s.villageChoices) {
    const m = matchVillage(s.fields.village, ctx.villages);
    if (m.decision === "accept" && m.best) {
      const v = villageName(m.best, s.lang);
      s = { ...s, fields: { ...s.fields, village: v, district: s.fields.district || m.best.district }, confidence: { ...s.confidence, village: 0.95 } };
    } else if (m.decision === "ask" && m.alternatives.length >= 2) {
      const [a, b] = m.alternatives;
      return ask(s, { step: "village", villageChoices: m.alternatives, prompt: { id: "villageWhich", vars: { a: placeName(a, s.lang, b), b: placeName(b, s.lang, a) } } });
    } else {
      s = { ...s, confidence: { ...s.confidence, village: Math.min(s.confidence.village ?? 0.5, 0.5) } }; // clerk will check
    }
  }
  const dept = suggestDepartment(s.fields.complaint, s.fields.age);
  return ask(s, { step: "department", departmentId: dept.id, prompt: { id: "department" }, finishedAt: ctx.now() });
}

function failAttempt(s: KioskState): KioskState {
  const attempts = s.attempts + 1;
  if (attempts >= MAX_ATTEMPTS && s.step === "followup" && s.field) {
    return { ...s, attempts, clerkToAsk: [...s.clerkToAsk, s.field], prompt: { id: "clerkWillAsk" } };
  }
  if (attempts >= MAX_ATTEMPTS) return { ...s, attempts, step: "help", prompt: { id: "help" } };
  const rephrase = attempts === 2 && s.step === "followup" && s.field ? (`rephrase_${s.field}` as PromptId) : null;
  return { ...s, attempts, prompt: rephrase ? { id: rephrase, rephrase: true } : { id: "sorry" } };
}

const FIELD_WORDS: Array<[FieldName, string[]]> = [
  ["name", ["naam", "नाम", "name"]],
  ["age", ["umar", "umra", "umr", "उम्र", "उमर", "आयु", "aayu", "age", "saal", "साल"]],
  ["village", ["gaon", "गांव", "गाँव", "village", "gram", "ग्राम"]],
  ["district", ["zila", "jila", "जिला", "ज़िला", "district"]],
  ["phone", ["phone", "फोन", "mobile", "मोबाइल", "number", "नंबर"]],
  ["complaint", ["takleef", "तकलीफ", "तकलीफ़", "problem", "dikkat", "दिक्कत", "dard", "दर्द", "bimari", "beemari", "बीमारी", "बिमारी", "shikayat", "शिकायत", "pareshani", "परेशानी", "complaint", "illness", "disease"]],
];

// Words that only say "I want to change it" ("bimari badalni hai", "change the age"), with no new value.
const CHANGE_WORDS = new Set(["change", "badal", "badlo", "badalna", "badalni", "badalne", "badliye", "बदल", "बदलो", "बदलना", "बदलनी", "बदलने", "बदलिए",
  "sahi", "सही", "theek", "thik", "ठीक", "galat", "गलत", "karna", "करना", "karni", "करनी", "karo", "करो", "kariye", "करिए", "hai", "है", "chahta", "चाहता",
  "chahti", "चाहती", "chahiye", "चाहिए", "want", "to", "i", "the", "my", "mera", "मेरा", "meri", "मेरी", "mere", "मेरे", "mujhe", "मुझे", "please", "wrong", "fix", "correct",
  "edit", "update", "nahi", "नहीं", "नही", "no", "नो", "ko", "को", "dobara", "दोबारा", "phir", "फिर", "se", "से", "is", "it", "of", "ka", "का", "ki", "की", "ke", "के", "aur", "और",
  "ji", "जी", "wala", "वाला", "wali", "वाली", "hoon", "हूं", "hu", "chahunga", "चाहूंगा", "chahungi", "चाहूंगी", "batana", "बताना", "badalwana", "बदलवाना", "dena", "देना",
  "aapne", "आपने", "suna", "सुना", "likha", "लिखा", "wrongly", "please", "hai.", "a", "want", "would", "like"].map((w) => fold(normalize(w))));

/** "nahi, bimari badalni hai" / "change the age": the field to ask again (no new value given). */
export function fieldToChange(text: string): FieldName | null {
  const words = fold(normalize(text)).split(" ").filter(Boolean);
  for (const [field, cues] of FIELD_WORDS) {
    const folded = cues.map((c) => fold(normalize(c)));
    if (!words.some((w) => folded.includes(w))) continue;
    const rest = words.filter((w) => !folded.includes(w) && !CHANGE_WORDS.has(w));
    if (!rest.length) return field;
  }
  return null;
}

const EMPTY_VALUE: Record<FieldName, unknown> = { name: "", age: null, gender: "", village: "", district: "", phone: "", complaint: "", duration: "" };
/** Clear one field and ask for it again; once answered, the kiosk reads everything back again. */
const askAgain = (s: KioskState, field: FieldName): KioskState => ask(s, {
  step: "followup", field, fields: { ...s.fields, [field]: EMPTY_VALUE[field] }, clerkToAsk: s.clerkToAsk.filter((f) => f !== field),
  villageChoices: field === "village" ? undefined : s.villageChoices, prompt: { id: `ask_${field}` as PromptId },
});

/** "naam Kamla nahi, Komal" / "umar 65" / "गांव बरहज नहीं भटनी" → { field, value } */
export function parseCorrection(text: string): { field: FieldName; patch: Partial<Fields> } | null {
  const n = fold(normalize(text));
  const words = n.split(" ");
  for (const [field, cues] of FIELD_WORDS) {
    const idx = words.findIndex((w) => cues.map(fold).includes(w));
    if (idx < 0) continue;
    let tail = words.slice(idx + 1);
    const neg = tail.findIndex((w) => w === "nahi" || w === fold("नहीं") || w === "not" || w === "nahin");
    if (neg >= 0) tail = tail.slice(neg + 1); // "X nahi, Y" → keep Y
    const value = tail.filter((w) => !["hai", fold("है"), "ji", fold("जी"), "is"].includes(w)).join(" ");
    if (!value) continue;
    // re-use original casing/script for names and villages
    const original = text.split(/\s+/).slice(-tail.length).join(" ").replace(/[,.।]/g, "").replace(/\s*(hai|है|ji|जी)\s*$/i, "").trim();
    const patch = parseSingleField(field, field === "age" || field === "phone" ? value : original || value);
    if (Object.keys(patch).length) return { field, patch };
  }
  return null;
}

function detectLang(text: string): Lang | null {
  const n = fold(normalize(text));
  if (/hindi|हिंदी|हिन्दी|hindustani/.test(n)) return "hi";
  if (/english|अंग्रेजी|angrezi|इंग्लिश/.test(n)) return "en";
  return null;
}

/** "भलुअनी (बरहज)" when two choices share a name: the tehsil tells them apart. */
export function placeName(v: Village, lang: Lang, other?: Village): string {
  const n = villageName(v, lang);
  return other && villageName(other, lang) === n && v.tehsil ? `${n} (${v.tehsil})` : n;
}

export function reduce(s: KioskState, e: KioskEvent, ctx: MachineContext): KioskState {
  switch (e.type) {
    case "RESET":
      return initialState();
    case "HELP":
      return { ...s, step: "help", prompt: { id: "help" } };
    case "START":
      return { ...initialState(), step: "language", prompt: { id: "chooseLang" }, startedAt: e.at };
    case "SENT":
      return { ...s, step: "waiting", prompt: { id: "sent" } };
    case "TOKEN":
      return { ...s, step: "done", token: e.token, room: e.room, prompt: { id: "token", vars: { name: s.fields.name, token: e.token, room: e.room } } };
    case "LANG":
      return { ...s, lang: e.lang };
    case "TYPED": {
      // Typing counts as consent (the form shows the consent line). Danger signs are checked here too.
      const fields = { ...s.fields, ...e.fields };
      const base: KioskState = { ...s, fields, startedAt: s.startedAt ?? ctx.now(), consentAt: s.consentAt ?? ctx.now(), confidence: { ...s.confidence, ...Object.fromEntries(Object.keys(e.fields).map((k) => [k, 1])) } };
      const flag = redFlags(fields.complaint);
      if (flag) return { ...base, step: "emergency", redFlag: flag, prompt: { id: "emergency" }, finishedAt: ctx.now() };
      return next(base, ctx);
    }
    case "PROMPT_DONE":
      if (s.step === "department") return { ...s, step: "sending" };
      if (s.prompt.id === "clerkWillAsk") return next(s, ctx);
      return s;
    case "SILENCE": {
      if (!LISTENING_STEPS.includes(s.step)) return s;
      if (s.silences >= 1) return initialState(); // re-prompted once already: clear data and go back to start
      return { ...s, silences: s.silences + 1 };
    }
    case "CHOOSE":
      return onAnswer(s, e.value, ctx, true);
    case "HEARD":
      return onAnswer(s, e.text, ctx, false);
  }
}

function onAnswer(s0: KioskState, text: string, ctx: MachineContext, touched: boolean): KioskState {
  const s: KioskState = { ...s0, silences: 0, transcript: touched ? s0.transcript : [...s0.transcript, text].slice(-30) };
  // Safety first: any danger sign in anything said, at any listening step.
  if (!touched && LISTENING_STEPS.includes(s.step)) {
    const flag = redFlags(text);
    if (flag) return { ...s, step: "emergency", redFlag: flag, prompt: { id: "emergency" }, finishedAt: ctx.now() };
  }
  switch (s.step) {
    case "language": {
      const lang = touched ? (text as Lang) : detectLang(text);
      if (lang === "hi" || lang === "en") return ask(s, { lang, step: "consent", prompt: { id: "consent" } });
      return failAttempt(s);
    }
    case "consent": {
      const yn = touched ? text === "yes" : yesNo(text);
      if (yn === true) return ask(s, { step: "danger", prompt: { id: "danger" }, consentAt: ctx.now() });
      if (yn === false) return { ...s, step: "declined", prompt: { id: "consentNo" } };
      return failAttempt(s);
    }
    case "danger": {
      const yn = touched ? text === "yes" : yesNo(text);
      if (yn === true) {
        // "haan" to the danger question without a named sign still goes to Emergency: safer to over-send.
        return { ...s, step: "emergency", redFlag: { id: "reported", phrase: text, label: { hi: "ज़रूरी तकलीफ़ बताई", en: "Reported an urgent problem" } }, prompt: { id: "emergency" }, finishedAt: ctx.now() };
      }
      if (yn === false) return ask(s, { step: "intro", prompt: { id: "intro" } });
      // they described something non-urgent instead: keep it as the complaint and continue
      const parsed = parseRegistration(text, ctx.villages);
      if (parsed.fields.complaint && hasSymptom(parsed.fields.complaint)) return next({ ...s, fields: { ...s.fields, complaint: parsed.fields.complaint, duration: parsed.fields.duration || s.fields.duration } }, ctx);
      return failAttempt(s);
    }
    case "intro": {
      const r = parseRegistration(text, ctx.villages);
      const got = (Object.keys(r.fields) as FieldName[]).filter((k) => (k === "age" ? r.fields.age !== null : !!r.fields[k]));
      if (!got.length) return failAttempt(s);
      const fields = { ...s.fields };
      const confidence = { ...s.confidence };
      for (const k of got) { (fields as any)[k] = r.fields[k]; confidence[k] = r.confidence[k]; }
      return next({ ...s, fields, confidence, speaker: r.speaker === "family" ? "family" : s.speaker }, ctx);
    }
    case "followup": {
      const field = s.field!;
      if (field === "gender" && touched) return next({ ...s, fields: { ...s.fields, gender: text === "F" ? "F" : "M" }, confidence: { ...s.confidence, gender: 1 } }, ctx);
      const patch = parseSingleField(field, text);
      if (!Object.keys(patch).length) {
        const f = failAttempt(s);
        return f.prompt.id === "clerkWillAsk" ? f : f;
      }
      return next({ ...s, fields: { ...s.fields, ...patch }, confidence: { ...s.confidence, [field]: 0.8 } }, ctx);
    }
    case "readback": {
      const yn = touched ? text === "yes" : yesNo(text);
      const again = touched ? null : fieldToChange(text);
      if (again) return askAgain(s, again);
      const corr = touched ? null : parseCorrection(text);
      if (corr) return ask(s, { fields: { ...s.fields, ...corr.patch }, confidence: { ...s.confidence, [corr.field]: 0.85 }, prompt: { id: "isRight" } });
      if (yn === true) return afterReadback(s, ctx);
      if (yn === false) return ask(s, { step: "fix", prompt: { id: "fixWhich" } });
      return failAttempt(s);
    }
    case "fix": {
      const again = fieldToChange(text);
      if (again) return askAgain(s, again);
      const corr = parseCorrection(text);
      if (corr) return ask(s, { step: "readback", fields: { ...s.fields, ...corr.patch }, confidence: { ...s.confidence, [corr.field]: 0.85 }, prompt: { id: "isRight" } });
      if (yesNo(text) === true) return afterReadback(s, ctx);
      return failAttempt(s);
    }
    case "village": {
      const choices = s.villageChoices ?? [];
      const n = fold(normalize(text));
      let pick: Village | undefined;
      if (touched) pick = text.startsWith("#") ? choices[Number(text.slice(1))] : choices.find((v) => v.en === text);
      // (?=\s|$), not \b: JavaScript's \b does not see Devanagari letters as word characters
      else if (/^(1|ek|एक|pehla|pahla|पहला|पहले|first)(?=\s|$)/.test(n)) pick = choices[0];
      else if (/^(2|do|दो|doosra|dusra|दूसरा|दूसरे|second)(?=\s|$)/.test(n)) pick = choices[1];
      else pick = matchVillage(text, choices).decision === "accept" ? matchVillage(text, choices).best ?? undefined : undefined;
      if (touched && text === "other") return ask(s, { step: "followup", field: "village", villageChoices: [], fields: { ...s.fields, village: "" }, prompt: { id: "ask_village" } });
      if (pick) {
        const v = villageName(pick, s.lang);
        return afterReadback({ ...s, fields: { ...s.fields, village: v, district: pick.district }, confidence: { ...s.confidence, village: 1 }, villageChoices: [pick] }, ctx);
      }
      return failAttempt(s);
    }
    default:
      return s;
  }
}
