import { AppError } from "./errors.js";

// Sarvam proxy (T040, D-05). The key stays on the server; the browser sends audio or text here.
// API checked against docs.sarvam.ai on 27 Nov 2026:
//   STT  POST https://api.sarvam.ai/speech-to-text  multipart: file, model=saaras:v4, mode=codemix, language_code, keyterms (JSON, ≤50 × ≤64 chars)
//        → { transcript, language_code }   (REST is meant for clips under 30 s; WebM accepted)
//   TTS  POST https://api.sarvam.ai/text-to-speech  JSON: text (≤2500), language_code, model, speaker, pace (0.5–2)
//        → { audios: [base64 WAV] }        (speakers belong to one model; bulbul:v3 + "shubh" is the documented pair)

// SARVAM_BASE_URL only for tests (a local stand-in) or a hospital's own proxy; the default is Sarvam itself.
const BASE = (process.env.SARVAM_BASE_URL ?? "https://api.sarvam.ai").replace(/\/$/, "");

export interface SarvamOptions {
  key: string;
  ttsModel?: string;
  ttsSpeaker?: string;
  fetchImpl?: typeof fetch;
}

async function fail(res: Response, code: "STT_FAILED" | "TTS_FAILED"): Promise<never> {
  let msg = `Sarvam answered ${res.status}`;
  try { const b = (await res.json()) as any; if (b?.error?.message) msg += `: ${String(b.error.message).slice(0, 200)}`; } catch { /* not JSON */ }
  throw new AppError(res.status === 429 ? "RATE_LIMITED" : code, msg);
}

/** "hi" / "en" / a full Sarvam code like "ta-IN" → the code Sarvam expects. */
export function sarvamCode(lang: string, fallback = "hi-IN") {
  if (lang === "en") return "en-IN";
  if (lang === "hi") return "hi-IN";
  return /^(bn|gu|kn|ml|mr|od|pa|ta|te|hi|en)-IN$/.test(lang) ? lang : fallback;
}

export async function sarvamStt(o: SarvamOptions, audio: Buffer, mime: string, lang: string, keyterms: string[], mode: "codemix" | "translate" = "codemix") {
  const form = new FormData();
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : mime.includes("mp4") ? "m4a" : "webm";
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/webm" }), `clip.${ext}`);
  form.append("model", "saaras:v4");
  // translate: Tamil, Bengali… speech comes back as English, which the rule parser and danger rules understand
  form.append("mode", mode);
  form.append("language_code", sarvamCode(lang, "unknown"));
  const terms = [...new Set(keyterms.map((t) => t.trim()).filter((t) => t && t.length <= 64))].slice(0, 50);
  if (terms.length) form.append("keyterms", JSON.stringify(terms));
  const res = await (o.fetchImpl ?? fetch)(`${BASE}/speech-to-text`, { method: "POST", headers: { "api-subscription-key": o.key }, body: form, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) await fail(res, "STT_FAILED");
  const body = (await res.json()) as { transcript?: string; language_code?: string | null };
  return { text: String(body.transcript ?? "").trim(), lang: body.language_code ?? null };
}

export async function sarvamTts(o: SarvamOptions, text: string, lang: string) {
  const res = await (o.fetchImpl ?? fetch)(`${BASE}/text-to-speech`, {
    method: "POST",
    headers: { "api-subscription-key": o.key, "content-type": "application/json" },
    body: JSON.stringify({ text, language_code: sarvamCode(lang), model: o.ttsModel ?? "bulbul:v3", speaker: o.ttsSpeaker ?? "shubh", pace: 0.9 }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) await fail(res, "TTS_FAILED");
  const body = (await res.json()) as { audios?: string[] };
  const audio = body.audios?.[0];
  if (!audio) throw new AppError("TTS_FAILED", "Sarvam returned no audio.");
  return audio; // base64 WAV
}

/** English kiosk line → the patient's language (mayura:v1, formal, female speaker to match the kiosk's voice). */
export async function sarvamTranslate(o: SarvamOptions, text: string, target: string) {
  const res = await (o.fetchImpl ?? fetch)(`${BASE}/translate`, {
    method: "POST",
    headers: { "api-subscription-key": o.key, "content-type": "application/json" },
    body: JSON.stringify({ input: text, source_language_code: "en-IN", target_language_code: sarvamCode(target, "en-IN"), model: "mayura:v1", mode: "formal", speaker_gender: "Female", numerals_format: "international" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) await fail(res, "TTS_FAILED");
  const body = (await res.json()) as { translated_text?: string };
  if (!body.translated_text) throw new AppError("TTS_FAILED", "Sarvam returned no translation.");
  return body.translated_text;
}

/** Fixed prompts repeat all day: keep their audio so each line is paid for once (bounded, in memory). */
export class TtsCache {
  private m = new Map<string, string>();
  constructor(private max = 300) {}
  get(k: string) { return this.m.get(k); }
  set(k: string, v: string) { if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value!); this.m.set(k, v); }
}

/** Daily spend guard: a stuck kiosk or a script cannot burn the credit (threat model: credit burn). */
export class DailyCap {
  private day = "";
  private n = 0;
  constructor(private max: number) {}
  take(today: string) { if (today !== this.day) { this.day = today; this.n = 0; } if (this.n >= this.max) return false; this.n++; return true; }
}
