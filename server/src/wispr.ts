import { AppError } from "./errors.js";

// Wispr Flow Voice Interface API (optional premium speech-to-text). Key stays on the server.
// Checked against api-docs.wisprflow.ai on 28 Nov 2026 (rest_api_transcribe.md, openAPI/rest_api_v2.yaml):
//   POST https://platform-api.wisprflow.ai/api/v1/dash/api   Authorization: Bearer <key>
//   JSON { audio: base64 16 kHz PCM16 WAV (≤ 25 MB / 6 min), language: [ISO 639-1], context: { app, dictionary_context } }
//   → { id, text, detected_language, total_time, generated_tokens };  errors { detail }
// Not confirmed in the docs: Hindi ("hi") in the supported list; the docs promise 100+ languages and autodetect.

// WISPR_BASE_URL only for tests (a local stand-in) or a proxy; the default is Wispr itself.
const URL_TRANSCRIBE = `${(process.env.WISPR_BASE_URL ?? "https://platform-api.wisprflow.ai").replace(/\/$/, "")}/api/v1/dash/api`;

export async function wisprStt(o: { key: string; fetchImpl?: typeof fetch }, wav: Buffer, lang: string, dictionary: string[]) {
  if (wav.length > 25_000_000) throw new AppError("VALIDATION", "Audio is too long for Wispr (25 MB).");
  const res = await (o.fetchImpl ?? fetch)(URL_TRANSCRIBE, {
    method: "POST",
    headers: { authorization: `Bearer ${o.key}`, "content-type": "application/json" },
    body: JSON.stringify({
      audio: wav.toString("base64"),
      language: lang === "en" ? ["en"] : lang === "hi" ? ["hi"] : [],
      context: { app: { name: "Parchi OPD kiosk", type: "other" }, dictionary_context: dictionary.slice(0, 100) },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    let msg = `Wispr answered ${res.status}`;
    try { const b = (await res.json()) as any; if (b?.detail) msg += `: ${String(b.detail).slice(0, 200)}`; } catch { /* not JSON */ }
    throw new AppError(res.status === 429 ? "RATE_LIMITED" : "STT_FAILED", msg);
  }
  const body = (await res.json()) as { text?: string; detected_language?: string | null };
  return { text: String(body.text ?? "").trim(), lang: body.detected_language ?? null };
}

/** Wispr wants 16 kHz mono PCM16 WAV; check the header so a wrong upload fails here, not at Wispr. */
export function isPcm16Wav16k(b: Buffer) {
  return b.length > 44 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WAVE"
    && b.readUInt16LE(20) === 1 && b.readUInt32LE(24) === 16000 && b.readUInt16LE(34) === 16;
}
