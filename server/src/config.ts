// Runtime configuration. Every value has a safe default so the app starts with no .env at all.
export const config = {
  // `npm run dev` passes --dev: the API stays on 8090 behind Vite's proxy even if PORT is set for Vite.
  port: process.argv.includes("--dev") ? 8090 : Number(process.env.PORT ?? 8090),
  dataDir: process.env.DATA_DIR ?? "data",
  sarvamKey: (process.env.SARVAM_API_KEY ?? "").trim(),
  /** optional premium speech-to-text by Wispr Flow (Voice Interface API); preferred for listening when set */
  wisprKey: (process.env.WISPR_API_KEY ?? "").trim(),
  /** bulbul:v3 + "shubh" is the documented default pair; a speaker from another model gives a 400 */
  sarvamTtsModel: process.env.SARVAM_TTS_MODEL ?? "bulbul:v3",
  sarvamTtsSpeaker: process.env.SARVAM_TTS_SPEAKER ?? "shubh",
  /** the hospital's own measured seconds per registration at the counter, for the dashboard comparison (PRD D1) */
  counterBaselineSeconds: Number(process.env.COUNTER_BASELINE_SECONDS ?? 0) || null,
  /** Sarvam calls per day across the server (₹100 free credit guard) */
  sarvamDailyCap: Number(process.env.SARVAM_DAILY_CAP ?? 1500),
  /** registrations per minute per device (threat model: flooding); a real kiosk needs ~2 */
  draftsPerMinute: Number(process.env.DRAFTS_PER_MINUTE ?? 30),
  /** optional: when set, the clerk counter and patient details need this PIN (unset = open demo) */
  clerkPin: (process.env.CLERK_PIN ?? "").trim(),
  hospital: {
    en: process.env.HOSPITAL_NAME ?? "District Hospital, Deoria",
    hi: process.env.HOSPITAL_NAME_HI ?? "जिला अस्पताल, देवरिया",
    district: process.env.HOSPITAL_DISTRICT ?? "Deoria",
  },
  /** Asia/Kolkata calendar day, used for daily token numbering (D-08). */
  timeZone: "Asia/Kolkata",
};

/** What the browser is allowed to know about the server's modes. Never includes secrets. */
export function publicConfig() {
  const sarvam = config.sarvamKey.length > 0;
  const wispr = config.wisprKey.length > 0;
  return {
    // free default: the browser; optional paid upgrades: Wispr (listening) and Sarvam (listening + voice)
    stt: wispr ? "wispr" : sarvam ? "sarvam" : "browser",
    tts: sarvam ? "sarvam" : "browser",
    llm: sarvam,
    hospital: config.hospital,
  } as const;
}
