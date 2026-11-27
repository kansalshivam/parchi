import type { ReactNode } from "react";
import { departmentById } from "../../../shared/departments";
import type { FieldName } from "../../../shared/parser";
import type { KioskState } from "../../../shared/kiosk-machine";
import { t } from "./lang";
import * as I from "../ui/icons";

// ---------------------------------------------------------------- the parchi (slip)
type RowState = "value" | "asking" | "later" | "clerk";

export function Slip({ s, stamped }: { s: KioskState; stamped?: boolean }) {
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
    ...(f.phone ? [{ key: "phone", icon: <I.Phone className="ic" />, hi: "मोबाइल", en: "Mobile", st: "value" as RowState, value: <span className="num">{f.phone.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3")}</span>, sure: conf("phone"), small: true }] : []),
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
