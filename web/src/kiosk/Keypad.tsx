import { useState } from "react";
import type { Lang } from "../../../shared/prompts";
import { t } from "./lang";

// On-screen keys (PRD S5, K13): a floor kiosk has no keyboard. Big targets (≥ 64 px), numbers in the
// phone-pad order people know, a letters layout for literate users who prefer to type their name.

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];
const LETTERS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
/** Pressing a key must not take focus away from the field being filled. */
const keep = (e: { preventDefault: () => void }) => e.preventDefault();

export function Keys({ mode, lang: L, onKey, onBack, onSpace }: {
  mode: "digits" | "letters"; lang: Lang; onKey: (k: string) => void; onBack: () => void; onSpace?: () => void;
}) {
  if (mode === "digits") {
    return (
      <div className="keys digits" role="group" aria-label={t(L, "नंबर बटन", "Number keys")}>
        {DIGITS.map((k, i) =>
          k === "" ? <span key={i} /> :
          k === "⌫" ? <button key={i} type="button" className="key back" onMouseDown={keep} onClick={onBack} aria-label={t(L, "मिटाएँ", "Delete")}>⌫</button> :
          <button key={i} type="button" className="key num" onMouseDown={keep} onClick={() => onKey(k)}>{k}</button>,
        )}
      </div>
    );
  }
  return (
    <div className="keys letters" role="group" aria-label={t(L, "अक्षर बटन", "Letter keys")}>
      {LETTERS.map((row) => (
        <div key={row} className="krow">
          {row.split("").map((k) => <button key={k} type="button" className="key" onMouseDown={keep} onClick={() => onKey(k.toLowerCase())}>{k}</button>)}
        </div>
      ))}
      <div className="krow">
        <button type="button" className="key space" onMouseDown={keep} onClick={onSpace}>{t(L, "खाली जगह", "Space")}</button>
        <button type="button" className="key back" onMouseDown={keep} onClick={onBack} aria-label={t(L, "मिटाएँ", "Delete")}>⌫</button>
      </div>
    </div>
  );
}

/** A number answer by touch, for the spoken age question (and anywhere a number is asked). */
export function NumberEntry({ lang: L, max, onDone }: { lang: Lang; max: number; onDone: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  // voice stays first; the pad opens on request so the screen is not a wall of buttons
  if (!open) return <button type="button" className="choice wide touchnum" onClick={() => setOpen(true)}><b>{t(L, "छूकर नंबर डालें", "Enter it by touch")}</b><span className="e" lang={L === "hi" ? "en" : "hi"}>{t(L, "Enter it by touch", "छूकर नंबर डालें")}</span></button>;
  const n = Number(v);
  const ok = v !== "" && n > 0 && n <= max;
  return (
    <div className="numentry">
      <output className="numshow num" aria-live="polite">{v || "—"}</output>
      <Keys mode="digits" lang={L} onKey={(k) => setV((x) => (x + k).replace(/^0+/, "").slice(0, String(max).length))} onBack={() => setV((x) => x.slice(0, -1))} />
      <button type="button" className="btn primary" disabled={!ok} onClick={() => onDone(v)}>{t(L, "यह सही है, आगे", "That's right, next")}</button>
    </div>
  );
}
