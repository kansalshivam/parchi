import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Encounter } from "../lib/types";

// The printed parchi (T025, PRD C3): fits A6 and 80 mm thermal rolls; only shown when printing.
// The QR carries the token reference only (no health data), so a lost slip reveals nothing.

export function PrintSlip({ e, hospital }: { e: Encounter; hospital: { en: string; hi: string } }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    QRCode.toString(`PARCHI|${e.day}|${e.token}|${e.departmentId}`, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).then(setQr);
  }, [e.day, e.token, e.departmentId]);
  const p = e.patient.patient;
  // Registration no.: day + token, unique per hospital and the same on every reprint (PRD C3)
  const regNo = `OPD-${e.day.replaceAll("-", "")}-${String(e.token).padStart(4, "0")}`;
  const when = new Date(e.verifiedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="print-slip" aria-hidden="true">
      <header><b>{hospital.hi}</b><span>{hospital.en} · OPD</span></header>
      <div className="ps-token"><span>टोकन / Token<small className="num">पंजीकरण / Reg. no. {regNo}</small></span><b className="num">{e.token}</b></div>
      <div className="ps-room">कमरा / Room <b className="num">{e.room}</b> · {e.department.hi} / {e.department.en}</div>
      <dl>
        <dt>नाम / Name</dt><dd>{p.name}</dd>
        <dt>उम्र / Age</dt><dd className="num">{p.age ?? "—"}{p.gender === "female" ? ", F" : p.gender === "male" ? ", M" : ""}</dd>
        <dt>गाँव / Village</dt><dd>{[p.address.village, p.address.district].filter(Boolean).join(", ") || "—"}</dd>
        <dt>तकलीफ़ / Problem</dt><dd>{[e.patient.encounter.reasonText, e.patient.encounter.duration].filter(Boolean).join(", ") || "—"}</dd>
      </dl>
      <footer>
        <div className="ps-qr" dangerouslySetInnerHTML={{ __html: qr }} />
        <p>{when}<br />शिकायत? मरीज़ कल्याण अधिकारी, कमरा 3<br />Problem? Patient Welfare Officer, Room 3</p>
      </footer>
    </div>
  );
}
