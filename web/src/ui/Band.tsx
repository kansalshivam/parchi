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
export function ModeBadge({ voice }: { voice?: "browser" | "sarvam" | "test" }) {
  const cfg = useConfig();
  if (!cfg) return null;
  if (voice === "test") return <span className="pill">Test voice</span>;
  const sarvam = voice ? voice === "sarvam" : cfg.stt === "sarvam";
  return (
    <span className="pill" title={sarvam ? "Speech by Sarvam (server key set)" : "Speech by the browser (no key needed)"}>
      <span className={sarvam ? "dot ok" : "dot"} aria-hidden="true" />
      {sarvam ? "Sarvam आवाज़" : cfg.stt === "sarvam" ? "Chrome आवाज़ (Sarvam बंद)" : "Chrome आवाज़"}
    </span>
  );
}
