import { useEffect, useRef, type ReactNode } from "react";
import type { KioskView } from "./useKiosk";
import * as I from "../ui/icons";

// Judge demo (SESSION 4 item 1): the real kiosk flow with a scripted patient, and the real clerk screen beside
// it. Clearly labelled as a demo; the voice is the browser's real speech (or captions only, sound off).

/** One English line per step, for judges who do not read Hindi. */
function caption(v: KioskView): string {
  const s = v.state;
  switch (s.step) {
    case "language": return "1. Kamla Devi, 62, walks up and taps Speak. She chooses Hindi by voice.";
    case "consent": return "2. The kiosk asks for consent; her yes is logged with the time.";
    case "danger": return "3. Danger signs are asked first (fixed rules, not AI). She says no.";
    case "intro": case "followup": return "4. She says it all in one sentence. The slip fills in as she speaks.";
    case "readback": case "fix": return s.fields.name === "कमल देवी"
      ? "5. The kiosk reads it back. It heard 'Kamal' instead of 'Kamla'; she corrects only the name, by voice."
      : "6. Name fixed. The kiosk reads it back again and she says yes.";
    case "village": return "7. Two places sound alike (official LGD list). She picks the first by voice.";
    case "department": return "8. A department is suggested (only a suggestion, never a diagnosis).";
    case "sending": case "waiting": return "9. The draft is at the clerk's counter (the clerk screen). The clerk checks and prints the token.";
    case "done": return "10. The token is spoken here, printed by the clerk and shown on the queue board. Demo over: try it with your own voice in Chrome.";
    default: return "The scripted patient is using the real kiosk.";
  }
}

export function DemoStage({ v, children }: { v: KioskView; children: ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const send = (e: Event) => frame.current?.contentWindow?.postMessage({ type: "parchi-demo-draft", id: (e as CustomEvent<string>).detail }, location.origin);
    window.addEventListener("parchi-demo-draft", send);
    return () => window.removeEventListener("parchi-demo-draft", send);
  }, []);
  return (
    <div className="demo-stage">
      <div className="demo-bar" role="region" aria-label="Demo">
        <span className="demo-tag">डेमो · DEMO</span>
        <p aria-live="polite"><b lang="en">Scripted voice, not a real patient.</b> <span lang="en">{caption(v)}</span></p>
        <div className="demo-actions">
          <button type="button" className="pill" aria-pressed={v.muted} onClick={() => v.setMuted(!v.muted)}>
            {v.muted ? <I.Mute size={22} /> : <I.SpeakerIc size={22} />}<span lang="en">{v.muted ? "Sound off" : "Sound on"}</span>
          </button>
          <button type="button" className="pill" onClick={() => v.dispatch({ type: "RESET" })}><I.Close size={22} /><span lang="en">Stop demo</span></button>
        </div>
      </div>
      <div className="demo-panels">
        <div className="demo-kiosk">{children}</div>
        <aside className="demo-clerk" aria-label="Clerk counter (live)">
          <p className="demo-label">क्लर्क काउंटर, लाइव / <span lang="en">Clerk counter, live: the same draft arrives here</span></p>
          <iframe ref={frame} src="/clerk?demo=1" title="Clerk counter" />
        </aside>
      </div>
    </div>
  );
}
