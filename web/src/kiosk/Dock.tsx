import type { Lang } from "../../../shared/prompts";
import type { KioskView } from "./useKiosk";
import { t } from "./lang";
import * as I from "../ui/icons";

// ---------------------------------------------------------------- dock: speak, clerk, fast paths
export function Dock({ v, onType, onAbha }: { v: KioskView; onType: () => void; onAbha: () => void }) {
  const L = v.state.lang;
  const listening = v.listening;
  const bars = [0.35, 0.7, 1, 0.75, 0.5, 0.9, 0.4];
  const label = listening ? t(L, "सुन रही हूँ…", "Listening…") : v.speaking ? t(L, "बोल रही हूँ…", "Speaking…") : t(L, "बोलिए", "Speak");
  const sub = listening ? t(L, "बोलकर रुकें, या छूकर बंद करें", "Pause when done, or tap to stop") : v.speaking ? t(L, "सुनिए, फिर बोलिए", "Listen, then speak") : t(L, "छूकर सवाल फिर सुनें", "Tap to hear the question again");
  return (
    <div className="dock">
      <button type="button" className={v.speaking ? "speak speaking" : "speak"} aria-label={label} onClick={() => (listening ? v.finish() : v.repeat())}>
        <span className="mic">{v.speaking ? <I.SpeakerIc size={46} /> : <I.Mic size={46} />}</span>
        <span><b>{label}</b><span className="sub">{sub}</span></span>
        <span className="level" aria-hidden="true">
          {bars.map((w, i) => <i key={i} style={{ height: `${10 + Math.round((listening ? v.level : 0) * 54 * w)}px` }} />)}
        </span>
      </button>
      <HelpButton lang={L} onHelp={() => v.dispatch({ type: "HELP" })} />
      <FastPaths lang={L} onType={onType} onAbha={onAbha} />
    </div>
  );
}

/** "Clerk ji" help: the same bottom-right place on every kiosk screen (PRD K1). */
export function HelpButton({ lang: L, onHelp }: { lang: Lang; onHelp: () => void }) {
  return (
    <button type="button" className="help" onClick={onHelp}>
      <I.Clerk size={40} />{t(L, "क्लर्क जी", "Clerk")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Ask the clerk", "क्लर्क जी")}</span>
    </button>
  );
}

export function FastPaths({ lang: L, onType, onAbha }: { lang: Lang; onType: () => void; onAbha: () => void }) {
  return (
    <div className="fast">
      <button type="button" onClick={onType}><I.Keyboard size={32} />{t(L, "लिखकर भरें", "Type instead")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Type instead", "लिखकर भरें")}</span></button>
      <button type="button" onClick={onAbha}><I.Qr size={32} />{t(L, "ABHA ऐप से QR स्कैन", "ABHA app? Scan QR")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Have ABHA? Scan & Share", "ABHA है? स्कैन करें")}</span></button>
    </div>
  );
}
