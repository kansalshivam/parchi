import type { ReactNode } from "react";
import { useConfig } from "../lib/api";

/** The hospital sign at the top of every screen: Hindi above, English below (DESIGN.md subject 3). */
export function Band({ hi, en, right }: { hi: string; en?: string; right?: ReactNode }) {
  const cfg = useConfig();
  const hospital = cfg?.hospital.en ?? "District Hospital, Deoria";
  return (
    <header className="band">
      <div className="seal" aria-hidden="true">जि.अ.</div>
      <h1>{hi}<span lang="en">{en ? `${en}, ${hospital}` : hospital}</span></h1>
      <div className="right">{right}</div>
    </header>
  );
}

/** Which voice the kiosk is using, so a judge or the clerk can see it at a glance. */
export function ModeBadge({ voice }: { voice?: "browser" | "sarvam" | "wispr" | "test" | "demo" }) {
  const cfg = useConfig();
  if (!cfg) return null;
  if (voice === "test") return <span className="pill">Test voice</span>;
  if (voice === "demo") return <span className="pill" title="Judge demo: scripted patient, no microphone">डेमो आवाज़ · Demo voice</span>;
  const now = voice ?? cfg.stt;
  const label = now === "wispr" ? "Wispr Flow आवाज़" : now === "sarvam" ? "Sarvam आवाज़" : cfg.stt !== "browser" ? "Chrome आवाज़ (बैकअप)" : "Chrome आवाज़";
  const title = now === "wispr" ? "Listening by Wispr Flow (premium, server key set)" : now === "sarvam" ? "Speech by Sarvam (server key set)" : "Speech by the browser: free, no key needed";
  return (
    <span className="pill" title={title}>
      <span className={now !== "browser" ? "dot ok" : "dot"} aria-hidden="true" />
      {label}
    </span>
  );
}
