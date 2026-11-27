import { useEffect, useState, type ReactNode } from "react";
import { useKiosk, type KioskView } from "./useKiosk";
import { say, type Lang, type PromptId } from "../../../shared/prompts";
import { departmentById } from "../../../shared/departments";
import type { Fields } from "../../../shared/parser";
import { placeName, type KioskState, type Step } from "../../../shared/kiosk-machine";
import { villageName } from "../../../shared/villages";
import { Band, ModeBadge } from "../ui/Band";
import { t } from "./lang";
import { Slip } from "./Slip";
import { TypeForm, AbhaPanel } from "./Panels";
import { NumberEntry } from "./Keypad";
import { EXTRA_LANGUAGES } from "../../../shared/languages";
import * as I from "../ui/icons";
import "../styles/kiosk.css";

// The kiosk (T023): signage + slip (design/final/kiosk.html). The question is a yellow sign; the parchi
// fills in below it as the patient speaks; the controls sit at hand height. Speak or touch, always both.


// ---------------------------------------------------------------- floor line (stepper)
const FLOOR: Array<{ hi: string; en: string; steps: Step[] }> = [
  { hi: "भाषा", en: "Language", steps: ["language"] },
  { hi: "ज़रूरी तकलीफ़?", en: "Urgent?", steps: ["consent", "danger"] },
  { hi: "आपकी जानकारी", en: "Your details", steps: ["intro", "followup", "readback", "fix", "village"] },
  { hi: "विभाग", en: "Department", steps: ["department"] },
  { hi: "पर्ची", en: "Slip", steps: ["sending", "waiting", "done"] },
];

function Floor({ step, lang }: { step: Step; lang: Lang }) {
  const at = Math.max(0, FLOOR.findIndex((f) => f.steps.includes(step)));
  return (
    <ol className="floor" aria-label={t(lang, "कदम", "Steps")} style={{ ["--progress" as string]: at / 4 }}>
      {FLOOR.map((f, i) => (
        <li key={f.en} className={i < at || step === "done" ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          <i>{(i < at || step === "done") && <I.Tick size={22} />}</i>{t(lang, f.hi, f.en)}
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- the question sign + touch choices
interface Choice { value: string; n?: number; big: string; d?: string; e?: string; wide?: boolean }

function choicesFor(s: KioskState): Choice[] {
  const L = s.lang;
  switch (s.step) {
    case "language":
      return [
        { value: "hi", n: 1, big: "हिंदी", d: "हिंदी में बात करें", e: "Hindi" },
        { value: "en", n: 2, big: "English", d: "अंग्रेज़ी में", e: "Talk in English" },
      ];
    case "consent":
      return [
        { value: "yes", n: 1, big: t(L, "हाँ, ठीक है", "Yes, okay"), e: t(L, "Yes, okay", "हाँ, ठीक है") },
        { value: "no", n: 2, big: t(L, "नहीं", "No"), d: t(L, "काउंटर पर जाऊँगा", "I'll go to the counter"), e: t(L, "No", "नहीं") },
      ];
    case "danger":
      return [
        { value: "no", n: 1, big: t(L, "नहीं", "No"), d: t(L, "ऐसी कोई तकलीफ़ नहीं", "Nothing like that"), e: t(L, "No", "नहीं") },
        { value: "yes", n: 2, big: t(L, "हाँ, ज़रूरी है", "Yes, urgent"), d: t(L, "इमरजेंसी भेजेंगे", "We'll send you to Emergency"), e: t(L, "Yes, urgent", "हाँ, ज़रूरी है") },
      ];
    case "followup":
      if (s.field === "gender")
        return [
          { value: "F", n: 1, big: t(L, "महिला", "Woman"), e: t(L, "Woman", "महिला") },
          { value: "M", n: 2, big: t(L, "पुरुष", "Man"), e: t(L, "Man", "पुरुष") },
        ];
      return [];
    case "readback":
      return [
        { value: "yes", n: 1, big: t(L, "हाँ, सही है", "Yes, right"), e: t(L, "Yes, that's right", "हाँ, सही है") },
        { value: "no", n: 2, big: t(L, "नहीं, बदलना है", "No, change it"), e: t(L, "No, change something", "नहीं, बदलना है") },
      ];
    case "fix":
      return [{ value: "yes", n: 1, big: t(L, "अब सही है", "It's right now"), e: t(L, "Nothing to change", "कुछ नहीं बदलना"), wide: true }];
    case "village": {
      const cs = (s.villageChoices ?? []).slice(0, 2);
      const vs = cs.map((v, i) => {
        const dist = v.district === "Deoria" ? "देवरिया" : v.district === "Gorakhpur" ? "गोरखपुर" : v.district;
        const where = v.tehsil ? t(L, `तहसील ${v.tehsil}, ज़िला ${dist}`, `${v.tehsil} tehsil, ${v.district}`) : t(L, `ज़िला ${dist}`, `${v.district} district`);
        return { value: `#${i}`, n: i + 1, big: villageName(v, L), d: where, e: L === "hi" ? `${v.en}${v.source === "lgd" ? ", LGD" : ""}` : v.hi || v.en };
      });
      return [...vs, { value: "other", n: vs.length + 1, big: t(L, "कोई और गाँव", "Another village"), e: t(L, "Neither, I'll say it again", "दोनों नहीं, फिर से बोलूँगा"), wide: true }];
    }
    default:
      return [];
  }
}

function signTitle(v: KioskView): string {
  const s = v.state;
  if (s.step === "readback") return say("readbackIntro", s.lang) + " " + say("isRight", s.lang);
  if (s.step === "followup" && s.fields.name && s.field !== "name" && s.prompt.id.startsWith("ask_") && s.lang === "hi") return `${s.fields.name} जी, ${v.promptText}`;
  return v.promptText;
}

/** Prompt variables in the other language (village names have both spellings). */
function otherVars(s: KioskState, other: Lang): Record<string, string | number> {
  const vars: Record<string, string | number> = { ...s.prompt.vars };
  const [a, b] = s.villageChoices ?? [];
  if (s.step === "village" && a && b) { vars.a = placeName(a, other, b); vars.b = placeName(b, other, a); }
  return vars;
}

const ERRORS: Record<string, { hi: string; en: string }> = {
  STT_UNSUPPORTED: { hi: "इस ब्राउज़र में आवाज़ से भरना नहीं चलता। Chrome खोलिए, या नीचे छूकर और लिखकर भरिए।", en: "Voice input doesn't work in this browser. Open Chrome, or touch and type below." },
  MIC_DENIED: { hi: "माइक चालू नहीं हो पाया। क्लर्क जी को बुलाइए, या लिखकर भरिए।", en: "The microphone is blocked. Call the clerk, or type instead." },
  STT_FAILED: { hi: "आवाज़ सुनने में दिक्कत आई। बोलिए बटन फिर दबाइए।", en: "Listening failed. Press Speak again." },
};

function Sign({ v, calm, children }: { v: KioskView; calm?: boolean; children?: ReactNode }) {
  const s = v.state;
  const L = s.lang;
  const other: Lang = L === "hi" ? "en" : "hi";
  const id = s.prompt.id as PromptId;
  const choices = choicesFor(s);
  const err = v.error && ERRORS[v.error];
  return (
    <div className={calm ? "sign calm" : "sign"} role="status" aria-live="polite">
      <p className="who"><I.SpeakerIc />{t(L, "पर्ची पूछ रही है", "Parchi is asking")}</p>
      <h2>{signTitle(v)}</h2>
      {!calm && s.step !== "readback" && (
        <p className="hint">
          {choices.length ? t(L, "बोलकर बताइए, या नीचे छूकर चुनिए।", "Say it, or touch one below.") : t(L, "बीप के बाद बोलिए।", "Speak after the beep.")}
          <span lang={other}>{s.step === "language" ? "Say it, or touch one below." : say(id, other, otherVars(s, other))}</span>
        </p>
      )}
      {err && <p className="heard" role="alert"><I.Alert size={22} />{t(L, err.hi, err.en)}</p>}
      {v.interim && !err && <p className="heard">{t(L, "सुना:", "Heard:")} <q>{v.interim}</q></p>}
      {children}
      {s.step === "language" && v.extraLanguagesOn && (
        <div className="morelangs" role="group" aria-label="More languages">
          <span className="e" lang="en">More languages (Sarvam) · अन्य भाषाएँ</span>
          {EXTRA_LANGUAGES.map((x) => <button key={x.code} type="button" className="lang-chip" lang={x.code.slice(0, 2)} onClick={() => v.chooseExtra(x.code)}>{x.native}<small lang="en">{x.en}</small></button>)}
        </div>
      )}
      {choices.length > 0 && (
        <div className="choices">
          {choices.map((c) => (
            <button key={c.value} type="button" className={c.wide ? "choice wide" : "choice"} onClick={() => v.dispatch({ type: "CHOOSE", value: c.value })}>
              {c.n !== undefined && <span className="n num">{c.n}</span>}
              <b>{c.big}</b>
              {c.d && <span className="d">{c.d}</span>}
              {c.e && <span className="e" lang={c.e.match(/[a-z]/i) ? "en" : "hi"}>{c.e}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- dock: speak, clerk, fast paths
function Dock({ v, onType, onAbha }: { v: KioskView; onType: () => void; onAbha: () => void }) {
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
function HelpButton({ lang: L, onHelp }: { lang: Lang; onHelp: () => void }) {
  return (
    <button type="button" className="help" onClick={onHelp}>
      <I.Clerk size={40} />{t(L, "क्लर्क जी", "Clerk")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Ask the clerk", "क्लर्क जी")}</span>
    </button>
  );
}

function FastPaths({ lang: L, onType, onAbha }: { lang: Lang; onType: () => void; onAbha: () => void }) {
  return (
    <div className="fast">
      <button type="button" onClick={onType}><I.Keyboard size={32} />{t(L, "लिखकर भरें", "Type instead")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Type instead", "लिखकर भरें")}</span></button>
      <button type="button" onClick={onAbha}><I.Qr size={32} />{t(L, "ABHA ऐप से QR स्कैन", "ABHA app? Scan QR")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Have ABHA? Scan & Share", "ABHA है? स्कैन करें")}</span></button>
    </div>
  );
}

// ---------------------------------------------------------------- the screen
export default function Kiosk() {
  const v = useKiosk();
  const s = v.state;
  const L = s.lang;
  const [panel, setPanel] = useState<"none" | "type" | "abha">("none");
  useEffect(() => { if (s.step === "idle") setPanel("none"); }, [s.step]);
  useEffect(() => { document.documentElement.lang = L; }, [L]);

  const langToggle = s.step !== "idle" && s.step !== "language" && (
    <button type="button" className="pill" lang={L === "hi" ? "en" : "hi"} onClick={() => v.dispatch({ type: "LANG", lang: L === "hi" ? "en" : "hi" })}>
      <I.Globe size={22} />{L === "hi" ? "English" : "हिंदी"}
    </button>
  );
  const band = <Band hi="ओपीडी पर्ची, बोलकर" en="OPD registration by voice" right={<><ModeBadge voice={v.voice} />{langToggle}</>} />;
  const typed = (f: Partial<Fields>) => { setPanel("none"); v.dispatch({ type: "TYPED", fields: f }); };

  if (panel === "type") return <main className="kiosk">{band}<TypeForm s={s} onDone={typed} onClose={() => setPanel("none")} /></main>;
  if (panel === "abha") return <main className="kiosk">{band}<AbhaPanel lang={L} onClose={() => setPanel("none")} /></main>;

  switch (s.step) {
    case "idle":
      return (
        <main className="kiosk">
          {band}
          <section className="full">
            <button type="button" className="start" onClick={() => v.dispatch({ type: "START", at: Date.now() })} aria-label="बोलिए, पर्ची बनवाइए. Speak to make your slip">
              <I.Mic size={96} /><b>बोलिए</b><span lang="en">Speak</span>
            </button>
            <p>पर्ची बनवाने के लिए छुइए, फिर बोलिए।</p>
            <p className="en" lang="en">Touch to start, then speak. Hindi or English.</p>
            {v.error === "STT_UNSUPPORTED" && <p className="heard" role="alert"><I.Alert size={22} />{ERRORS.STT_UNSUPPORTED.hi}</p>}
          </section>
          <div className="dock idle with-help">
            <FastPaths lang="hi" onType={() => setPanel("type")} onAbha={() => setPanel("abha")} />
            <HelpButton lang="hi" onHelp={() => v.dispatch({ type: "HELP" })} />
          </div>
        </main>
      );
    case "emergency":
      return (
        <main className="kiosk emergency" role="alert">
          {band}
          <section className="full">
            <I.Alert size={120} />
            <p className="big">{t(L, "तुरंत इमरजेंसी जाइए", "Go to Emergency now")}</p>
            <p className="en" lang={L === "hi" ? "en" : "hi"}>{t(L, "Go to Emergency now", "तुरंत इमरजेंसी जाइए")}</p>
            <p>{t(L, "क्लर्क जी को बता दिया है। लाइन में मत रुकिए।", "The clerk has been told. Do not wait in line.")}</p>
            {s.redFlag && <p className="en">{t(L, s.redFlag.label.hi, s.redFlag.label.en)}</p>}
            <button type="button" className="btn" onClick={() => v.dispatch({ type: "RESET" })}>{t(L, "नया मरीज़", "Next patient")}</button>
          </section>
        </main>
      );
    case "help":
    case "declined":
      return (
        <main className="kiosk">
          {band}
          <section className="full">
            <I.Clerk size={120} />
            <h2>{say(s.step === "help" ? "help" : "consentNo", L)}</h2>
            <p className="en" lang={L === "hi" ? "en" : "hi"}>{say(s.step === "help" ? "help" : "consentNo", L === "hi" ? "en" : "hi")}</p>
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => v.dispatch({ type: "START", at: Date.now() })}>{t(L, "फिर से शुरू करें", "Start again")}</button>
              <button type="button" className="btn" onClick={() => v.dispatch({ type: "RESET" })}>{t(L, "बंद करें", "Close")}</button>
            </div>
          </section>
        </main>
      );
    case "done": {
      const dept = departmentById(s.departmentId ?? "medicine");
      return (
        <main className="kiosk">
          {band}
          <Floor step={s.step} lang={L} />
          <section className="body">
            <div className="sign calm done" role="status" aria-live="polite">
              <p className="who"><I.SpeakerIc />{t(L, "आपका नंबर", "Your number")}</p>
              <p className="token-big num">{s.token}</p>
              <h2>{t(L, `कमरा ${s.room ?? dept.room}, ${dept.hi}`, `Room ${s.room ?? dept.room}, ${dept.en}`)}</h2>
              <p className="hint">{t(L, "पर्ची काउंटर से लीजिए। बोर्ड पर नंबर आने पर कमरे में जाइए।", "Take your slip from the counter. Go to the room when the board shows your number.")}</p>
            </div>
            <Slip s={s} stamped />
          </section>
          <div className="dock idle with-help">
            <button type="button" className="btn primary wide" onClick={() => v.dispatch({ type: "RESET" })}>{t(L, "धन्यवाद, नया मरीज़", "Thank you, next patient")}</button>
            <HelpButton lang={L} onHelp={() => v.dispatch({ type: "HELP" })} />
          </div>
        </main>
      );
    }
    default: {
      const calm = s.step === "department" || s.step === "sending" || s.step === "waiting";
      return (
        <main className="kiosk">
          {band}
          <Floor step={s.step} lang={L} />
          <section className="body">
            <Sign v={v} calm={calm}>
              {(s.step === "department" || s.step === "sending" || s.step === "waiting") && <p className="hint">{t(L, "यह सिर्फ़ सुझाव है, क्लर्क जी पक्का करेंगे।", "This is only a suggestion; the clerk will confirm.")}</p>}
              {s.step === "followup" && s.field === "age" && <NumberEntry key={s.attempts} lang={L} max={110} onDone={(n) => v.dispatch({ type: "CHOOSE", value: n })} />}
              {s.step === "waiting" && <p className="hint">{t(L, "थोड़ा रुकिए, नंबर यहीं बोला जाएगा।", "Please wait, your number will be spoken here.")}</p>}
            </Sign>
            <Slip s={s} />
          </section>
          {!calm && <Dock v={v} onType={() => setPanel("type")} onAbha={() => setPanel("abha")} />}
        </main>
      );
    }
  }
}
