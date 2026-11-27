import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import QRCode from "qrcode";
import { useKiosk, type KioskView } from "./useKiosk";
import { say, type Lang, type PromptId } from "../../../shared/prompts";
import { departmentById } from "../../../shared/departments";
import type { Fields, FieldName } from "../../../shared/parser";
import type { KioskState, Step } from "../../../shared/kiosk-machine";
import { VILLAGES } from "../data/villages";
import { Band, ModeBadge } from "../ui/Band";
import * as I from "../ui/icons";
import "../styles/kiosk.css";

// The kiosk (T023): signage + slip (design/final/kiosk.html). The question is a yellow sign; the parchi
// fills in below it as the patient speaks; the controls sit at hand height. Speak or touch, always both.

const t = (lang: Lang, hi: string, en: string) => (lang === "hi" ? hi : en);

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
      const vs = (s.villageChoices ?? []).slice(0, 2).map((v, i) => ({
        value: v.en, n: i + 1, big: L === "hi" ? v.hi : v.en, d: t(L, `ज़िला ${v.district === "Deoria" ? "देवरिया" : v.district === "Gorakhpur" ? "गोरखपुर" : v.district}`, `${v.district} district`), e: L === "hi" ? `${v.en}, ${v.district}` : v.hi,
      }));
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
  if (s.step === "village" && a && b) { vars.a = other === "hi" ? a.hi : a.en; vars.b = other === "hi" ? b.hi : b.en; }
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

// ---------------------------------------------------------------- the parchi (slip)
type RowState = "value" | "asking" | "later" | "clerk";

function Slip({ s, stamped }: { s: KioskState; stamped?: boolean }) {
  const L = s.lang;
  const f = s.fields;
  const conf = (k: FieldName) => (s.confidence[k] ?? 0) >= 0.8;
  const asking = (k: FieldName[]) =>
    (s.step === "followup" && !!s.field && k.includes(s.field)) || (s.step === "village" && k.includes("village"));
  const state = (k: FieldName[], has: boolean): RowState =>
    asking(k) ? "asking" : has ? "value" : k.some((x) => s.clerkToAsk.includes(x)) ? "clerk" : "later";
  const gender = f.gender === "F" ? t(L, "महिला", "woman") : f.gender === "M" ? t(L, "पुरुष", "man") : "";
  const dept = s.departmentId ? departmentById(s.departmentId) : null;
  const today = new Date().toLocaleDateString(L === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

  const rows: Array<{ key: string; icon: ReactNode; hi: string; en: string; st: RowState; value: ReactNode; sure: boolean; later?: string; small?: boolean }> = [
    { key: "name", icon: <I.Person className="ic" />, hi: "नाम", en: "Name", st: state(["name"], !!f.name), value: f.name, sure: conf("name") },
    {
      key: "age", icon: <I.Calendar className="ic" />, hi: "उम्र", en: "Age", st: state(["age", "gender"], f.age !== null),
      value: <span className="num">{f.age !== null ? t(L, `${f.age} साल`, `${f.age} years`) : ""}{gender ? `, ${gender}` : ""}</span>, sure: conf("age"),
    },
    { key: "village", icon: <I.Home className="ic" />, hi: "गाँव", en: "Village", st: state(["village"], !!f.village), value: f.village, sure: conf("village") },
    {
      key: "complaint", icon: <I.Heart className="ic" />, hi: "तकलीफ़", en: "Problem", st: state(["complaint"], !!f.complaint), small: true,
      value: [f.complaint, f.duration && t(L, `${f.duration} से`, `for ${f.duration}`)].filter(Boolean).join(", "), sure: conf("complaint"),
    },
    {
      key: "dept", icon: <I.Doc className="ic" />, hi: "विभाग", en: "Department", st: dept ? "value" : "later",
      value: dept ? `${t(L, dept.hi, dept.en)} · ${t(L, "कमरा", "Room")} ${dept.room}` : "", sure: !!dept, later: t(L, "आख़िर में बताएँगे", "Shown at the end"), small: true,
    },
    {
      key: "token", icon: <I.Ticket className="ic" />, hi: "टोकन", en: "Token", st: s.token ? "value" : "later",
      value: s.token ? <span className="num">{s.token}</span> : "", sure: !!s.token, later: t(L, "क्लर्क जी देंगे", "The clerk will give it"),
    },
  ];

  return (
    <article className="slip" aria-label={t(L, "आपकी पर्ची", "Your slip")}>
      <header><b>{t(L, "आपकी पर्ची", "Your OPD slip")}</b><span lang="en">{L === "hi" ? `OPD slip, ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" })}` : today}</span></header>
      <div className="rows">
        {rows.map((r) => (
          <div key={r.key} className={r.st === "asking" ? "row asking" : "row"}>
            {r.icon}
            <span className="k">{t(L, r.hi, r.en)}<small lang={L === "hi" ? "en" : "hi"}>{t(L, r.en, r.hi)}</small></span>
            {r.st === "value" && <span className={r.small ? "v small" : "v"}>{r.value}</span>}
            {r.st === "asking" && <span className="v asking">{t(L, "अभी पूछ रहे हैं", "Asking now")}</span>}
            {r.st === "clerk" && <span className="v clerk">{t(L, "क्लर्क जी पूछेंगे", "The clerk will ask")}</span>}
            {r.st === "later" && <span className="v later">{r.later ?? t(L, "अभी बाकी", "Not yet")}</span>}
            {r.st === "value" && r.sure ? <I.Tick className="tick" label={t(L, "पक्का", "Confirmed")} /> : <span />}
          </div>
        ))}
      </div>
      {stamped && <div className="stamp" aria-hidden="true"><span>{t(L, "जिला अस्पताल", "District Hospital")}<b>OPD</b>{t(L, "पंजीकृत", "Registered")}</span></div>}
    </article>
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
      <button type="button" className="help" onClick={() => v.dispatch({ type: "HELP" })}>
        <I.Clerk size={40} />{t(L, "क्लर्क जी", "Clerk")}<span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Ask the clerk", "क्लर्क जी")}</span>
      </button>
      <FastPaths lang={L} onType={onType} onAbha={onAbha} />
    </div>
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

// ---------------------------------------------------------------- panels: type instead, ABHA Scan & Share
function TypeForm({ s, onDone, onClose }: { s: KioskState; onDone: (f: Partial<Fields>) => void; onClose: () => void }) {
  const L = s.lang;
  const [f, setF] = useState({
    name: s.fields.name, age: s.fields.age === null ? "" : String(s.fields.age), gender: s.fields.gender, village: s.fields.village,
    complaint: s.fields.complaint, phone: s.fields.phone,
  });
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const age = f.age.trim() === "" ? null : Number(f.age);
    if (!f.name.trim()) return setErr(t(L, "नाम लिखिए।", "Please write the name."));
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 110)) return setErr(t(L, "उम्र 0 से 110 के बीच लिखिए।", "Age must be 0 to 110."));
    if (f.phone && !/^[6-9]\d{9}$/.test(f.phone)) return setErr(t(L, "मोबाइल नंबर 10 अंकों का हो।", "Mobile number must have 10 digits."));
    const out: Partial<Fields> = { name: f.name.trim(), age, village: f.village.trim(), complaint: f.complaint.trim(), phone: f.phone.trim() };
    if (f.gender) out.gender = f.gender as Fields["gender"];
    const v = VILLAGES.find((x) => x.en.toLowerCase() === f.village.trim().toLowerCase() || x.hi === f.village.trim());
    if (v) out.district = v.district;
    onDone(out);
  };
  return (
    <section className="full">
      <form className="panel" onSubmit={submit} aria-labelledby="type-h">
        <h2 id="type-h">{t(L, "लिखकर भरें", "Type your details")}</h2>
        <p className="en">{say("consent", L).replace(" ठीक है?", "").replace(" Is that okay?", "")}</p>
        <div className="form">
          <label>{t(L, "नाम", "Name")}<input value={f.name} onChange={set("name")} autoComplete="off" required /></label>
          <div className="pair">
            <label>{t(L, "उम्र (साल)", "Age (years)")}<input value={f.age} onChange={set("age")} inputMode="numeric" className="num" /></label>
            <label>{t(L, "महिला / पुरुष", "Woman / man")}
              <select value={f.gender} onChange={set("gender")}>
                <option value="">{t(L, "चुनिए", "Choose")}</option>
                <option value="F">{t(L, "महिला", "Woman")}</option>
                <option value="M">{t(L, "पुरुष", "Man")}</option>
              </select>
            </label>
          </div>
          <label>{t(L, "गाँव", "Village")}<input value={f.village} onChange={set("village")} list="villages" autoComplete="off" /></label>
          <datalist id="villages">{VILLAGES.map((v) => <option key={v.en} value={L === "hi" ? v.hi : v.en} />)}</datalist>
          <label>{t(L, "तकलीफ़", "Problem")}<input value={f.complaint} onChange={set("complaint")} autoComplete="off" /></label>
          <label>{t(L, "मोबाइल (ज़रूरी नहीं)", "Mobile (optional)")}<input value={f.phone} onChange={set("phone")} inputMode="numeric" className="num" autoComplete="off" /></label>
        </div>
        {err && <p className="heard" role="alert"><I.Alert size={22} />{err}</p>}
        <div className="actions">
          <button type="submit" className="btn primary">{t(L, "आगे बढ़ें", "Continue")}</button>
          <button type="button" className="btn" onClick={onClose}>{t(L, "वापस, बोलकर भरूँगा", "Back to speaking")}</button>
        </div>
      </form>
    </section>
  );
}

function AbhaPanel({ lang: L, onClose }: { lang: Lang; onClose: () => void }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    // Demo stand-in: a real hospital prints its own ABDM "Scan & Share" facility QR here.
    QRCode.toString("PARCHI-DEMO: hospital Scan & Share QR goes here", { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then(setSvg);
  }, []);
  return (
    <section className="full">
      <div className="panel">
        <h2>{t(L, "ABHA ऐप है? यह QR स्कैन कीजिए", "Have the ABHA app? Scan this QR")}</h2>
        <p>{t(L, "अपने फ़ोन के ABHA ऐप से स्कैन करें। आपकी जानकारी सीधे काउंटर पर पहुँचेगी और टोकन फ़ोन पर आएगा।", "Scan with the ABHA app on your phone. Your details reach the counter and the token comes to your phone.")}</p>
        <div className="qr" role="img" aria-label="Scan & Share QR (demo)" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="en">{t(L, "डेमो: असली अस्पताल का Scan & Share QR यहाँ लगेगा।", "Demo: the hospital's real Scan & Share QR goes here.")}</p>
        <div className="actions"><button type="button" className="btn primary" onClick={onClose}>{t(L, "वापस", "Back")}</button></div>
      </div>
    </section>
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
  const band = <Band hi="ओपीडी पर्ची, बोलकर" en="OPD registration by voice" right={<><ModeBadge />{langToggle}</>} />;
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
          <div className="dock idle"><FastPaths lang="hi" onType={() => setPanel("type")} onAbha={() => setPanel("abha")} /></div>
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
          <div className="dock idle"><button type="button" className="btn primary wide" onClick={() => v.dispatch({ type: "RESET" })}>{t(L, "धन्यवाद, नया मरीज़", "Thank you, next patient")}</button></div>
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
