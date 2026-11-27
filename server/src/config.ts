// Runtime configuration. Every value has a safe default so the app starts with no .env at all.
export const config = {
  // `npm run dev` passes --dev: the API stays on 8090 behind Vite's proxy even if PORT is set for Vite.
  port: process.argv.includes("--dev") ? 8090 : Number(process.env.PORT ?? 8090),
  dataDir: process.env.DATA_DIR ?? "data",
  sarvamKey: (process.env.SARVAM_API_KEY ?? "").trim(),
  /** registrations per minute per device (threat model: flooding); a real kiosk needs ~2 */
  draftsPerMinute: Number(process.env.DRAFTS_PER_MINUTE ?? 30),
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
  return {
    stt: sarvam ? "sarvam" : "browser",
    tts: sarvam ? "sarvam" : "browser",
    llm: sarvam,
    hospital: config.hospital,
  } as const;
}
