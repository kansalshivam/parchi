import { useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { say, type Lang } from "../../../shared/prompts";
import type { Fields } from "../../../shared/parser";
import type { KioskState } from "../../../shared/kiosk-machine";
import { VILLAGES } from "../data/villages";
import { matchVillage, villageName } from "../../../shared/villages";
import { Keys } from "./Keypad";
import { t } from "./lang";
import * as I from "../ui/icons";

// ---------------------------------------------------------------- panels: type instead, ABHA Scan & Share
type Key = "name" | "age" | "village" | "complaint" | "phone";

/** Villages that start like what was typed (either script), best first: a touch list instead of spelling it out. */
function villageHints(typed: string, L: Lang) {
  const q = typed.trim().toLowerCase();
  if (q.length < 2) return [];
  return VILLAGES.filter((v) => v.en.toLowerCase().startsWith(q) || v.hi.startsWith(typed.trim()) || matchVillage(typed, [v]).score >= 0.75)
    .slice(0, 4).map((v) => ({ v, label: villageName(v, L) }));
}

export function TypeForm({ s, onDone, onClose }: { s: KioskState; onDone: (f: Partial<Fields>) => void; onClose: () => void }) {
  const L = s.lang;
  const [f, setF] = useState({
    name: s.fields.name, age: s.fields.age === null ? "" : String(s.fields.age), gender: s.fields.gender, village: s.fields.village,
    complaint: s.fields.complaint, phone: s.fields.phone,
  });
  const [focus, setFocus] = useState<Key | null>(null); // keys appear when a box is tapped, like a phone keyboard
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const numeric = focus === "age" || focus === "phone";
  const maxLen: Record<Key, number> = { name: 80, age: 3, village: 80, complaint: 300, phone: 10 };
  const type = (k: string) => focus && setF((x) => {
    const cur = x[focus];
    const ch = /[a-z]/.test(k) && (cur === "" || cur.endsWith(" ")) ? k.toUpperCase() : k; // "Ramesh Kumar"
    return { ...x, [focus]: (cur + ch).slice(0, maxLen[focus]) };
  });
  const back = () => focus && setF((x) => ({ ...x, [focus]: x[focus].slice(0, -1) }));
  const hints = focus === "village" ? villageHints(f.village, L) : [];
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
  // inputMode "none": the on-screen keys below replace the device keyboard; a real keyboard still works
  const field = (k: Key, label: string, extra: { className?: string } = {}) => (
    <label className={focus === k ? "focused" : undefined}>{label}
      <input value={f[k]} onChange={set(k)} onFocus={() => setFocus(k)} onPointerDown={() => setFocus(k)} inputMode="none" autoComplete="off" {...extra} />
    </label>
  );
  return (
    <section className="full typing">
      <form className="panel type-panel" onSubmit={submit} aria-labelledby="type-h">
        <h2 id="type-h">{t(L, "लिखकर भरें", "Type your details")}</h2>
        <p className="en">{say("consent", L).replace(" ठीक है?", "").replace(" Is that okay?", "")}</p>
        <div className="form">
          {field("name", t(L, "नाम", "Name"))}
          <div className="pair">
            {field("age", t(L, "उम्र (साल)", "Age (years)"), { className: "num" })}
            <label>{t(L, "महिला / पुरुष", "Woman / man")}
              <select value={f.gender} onChange={set("gender")}>
                <option value="">{t(L, "चुनिए", "Choose")}</option>
                <option value="F">{t(L, "महिला", "Woman")}</option>
                <option value="M">{t(L, "पुरुष", "Man")}</option>
              </select>
            </label>
          </div>
          {field("village", t(L, "गाँव", "Village"))}
          {hints.length > 0 && (
            <div className="hints" role="group" aria-label={t(L, "मिलते गाँव", "Matching villages")}>
              {hints.map((h) => <button key={h.v.en} type="button" className="hint-chip" onClick={() => { setF((x) => ({ ...x, village: h.label })); setFocus("complaint"); }}>{h.label}</button>)}
            </div>
          )}
          {field("complaint", t(L, "तकलीफ़", "Problem"))}
          {field("phone", t(L, "मोबाइल (ज़रूरी नहीं)", "Mobile (optional)"), { className: "num" })}
        </div>
        {err && <p className="heard" role="alert"><I.Alert size={22} />{err}</p>}
        <div className="actions">
          <button type="submit" className="btn primary">{t(L, "आगे बढ़ें", "Continue")}</button>
          <button type="button" className="btn" onClick={onClose}>{t(L, "वापस, बोलकर भरूँगा", "Back to speaking")}</button>
        </div>
      </form>
      {focus && <div className="panel keys-panel" aria-label={t(L, "स्क्रीन के बटन", "On-screen keys")}>
        <p className="en">{numeric ? t(L, "नंबर छुइए", "Touch the numbers") : t(L, "अंग्रेज़ी अक्षर छुइए (हिंदी में बोलकर भरें)", "Touch the letters (for Hindi, speak instead)")}</p>
        <Keys mode={numeric ? "digits" : "letters"} lang={L} onKey={type} onBack={back} onSpace={() => type(" ")} />
        <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={() => setFocus(null)}>{t(L, "बटन छिपाएँ", "Hide keys")}</button>
      </div>}
    </section>
  );
}

export function AbhaPanel({ lang: L, onClose }: { lang: Lang; onClose: () => void }) {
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
