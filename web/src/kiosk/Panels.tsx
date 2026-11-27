import { useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { say, type Lang } from "../../../shared/prompts";
import type { Fields } from "../../../shared/parser";
import type { KioskState } from "../../../shared/kiosk-machine";
import { VILLAGES } from "../data/villages";
import { t } from "./lang";
import * as I from "../ui/icons";

// ---------------------------------------------------------------- panels: type instead, ABHA Scan & Share
export function TypeForm({ s, onDone, onClose }: { s: KioskState; onDone: (f: Partial<Fields>) => void; onClose: () => void }) {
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
