import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../lib/api";
import type { Draft, Encounter } from "../lib/types";
import { DEPARTMENTS, departmentById } from "../../../shared/departments";
import * as I from "../ui/icons";

// The draft editor at the clerk's counter (PRD C2–C4): the kiosk's answers, unsure ones first; Enter verifies.

export type EditableKey = "name" | "age" | "gender" | "village" | "district" | "phone" | "complaint" | "duration";
/** Contract clerks read Hindi first: every label is "हिंदी / English", the English marked for screen readers. */
export function Bi({ hi, en }: { hi: ReactNode; en: ReactNode }) {
  return <span className="bi">{hi}<span lang="en"> / {en}</span></span>; // one element, so flex rows keep it together
}

export const ROWS: Array<{ k: EditableKey; hi: string; en: string }> = [
  { k: "name", hi: "नाम", en: "Name" },
  { k: "age", hi: "उम्र", en: "Age" },
  { k: "gender", hi: "लिंग", en: "Sex" },
  { k: "village", hi: "गाँव", en: "Village" },
  { k: "district", hi: "ज़िला", en: "District" },
  { k: "complaint", hi: "तकलीफ़", en: "Problem" },
  { k: "duration", hi: "कब से", en: "Since" },
  { k: "phone", hi: "मोबाइल", en: "Mobile" },
];

export const since = (ms: number) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? "अभी / just now" : `${m} मिनट पहले / min ago`;
};

/** A field needs the clerk's eye when the kiosk was unsure or gave up asking. */
export function needsCheck(d: Draft, k: EditableKey) {
  if (d.clerkToAsk.includes(k)) return "ask";
  const c = d.confidence[k];
  const has = k === "age" ? d.fields.age !== null : !!d.fields[k];
  if (["name", "age", "village", "complaint"].includes(k) && !has) return "ask";
  if (has && c !== undefined && c < 0.8) return "check";
  return null;
}

export const DEMO = typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");
/** Seconds the demo clerk "checks" before pressing Verify & print. */
const DEMO_CHECK_MS = 5000;

export function DraftEditor({ d, onDone, autoVerify }: { d: Draft; onDone: (e: Encounter | null) => void; autoVerify?: boolean }) {
  const [f, setF] = useState(() => ({ ...d.fields, age: d.fields.age === null ? "" : String(d.fields.age) }));
  const [dept, setDept] = useState(d.departmentId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const first = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  useEffect(() => { setF({ ...d.fields, age: d.fields.age === null ? "" : String(d.fields.age) }); setDept(d.departmentId); setErr(""); setRejecting(false); }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // the demo panel must not pull the page or the keyboard away from the kiosk
  useEffect(() => { if (!DEMO) first.current?.focus(); }, [d.id]);

  // the unsure fields first, so the clerk's eye lands on them (research/23 §4.3)
  const ordered = [...ROWS].sort((a, b) => Number(!needsCheck(d, a.k)) - Number(!needsCheck(d, b.k)));

  const verify = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const age = String(f.age).trim() === "" ? null : Number(f.age);
      await api(`/drafts/${d.id}`, { method: "PATCH", json: { fields: { ...f, age }, departmentId: dept } });
      const e = await api<Encounter>(`/drafts/${d.id}/verify`, { method: "POST", json: {} });
      onDone(e);
    } catch (x: any) {
      setErr(x.message ?? "सेव नहीं हुआ / Could not save.");
    } finally { setBusy(false); }
  };

  const reject = async (why: string) => {
    if (!why.trim()) return setErr("पहले कारण लिखिए / Write a reason first.");
    setBusy(true);
    try { await api(`/drafts/${d.id}/reject`, { method: "POST", json: { reason: why } }); onDone(null); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };

  // judge demo: the clerk screen presses Verify & print by itself for the demo kiosk's own draft only
  const verifyRef = useRef(verify);
  verifyRef.current = verify;
  useEffect(() => {
    if (!autoVerify) return;
    const t = setTimeout(() => verifyRef.current(), DEMO_CHECK_MS);
    return () => clearTimeout(t);
  }, [autoVerify, d.id]);

  const dep = departmentById(dept);
  return (
    <form className="editor" onSubmit={verify} onKeyDown={(e) => { if (e.key === "Escape") onDone(null); if (e.key === "Enter" && (e.target as HTMLElement).tagName === "SELECT") { e.preventDefault(); verify(); } }} aria-labelledby="ed-h">
      {d.redFlag && (
        <div className="alert" role="alert">
          <I.Alert size={28} />
          <div><b><Bi hi="ख़तरे का लक्षण: तुरंत इमरजेंसी भेजिए" en="Danger sign: send to Emergency now" /></b><span>{d.redFlag.label.hi} / <span lang="en">{d.redFlag.label.en}</span> · सुना / <span lang="en">heard</span> “{d.redFlag.phrase}”</span></div>
          <button type="button" className="cbtn danger" onClick={() => reject("Sent to Emergency")} disabled={busy}><Bi hi="इमरजेंसी भेज दिया" en="Sent to Emergency" /></button>
        </div>
      )}
      <div className="ed-head">
        <h2 id="ed-h">{d.fields.name || <Bi hi="नाम नहीं सुना" en="Name not heard" />}</h2>
        <span className="meta">{d.lang === "hi" ? "हिंदी" : d.lang === "en" ? "English" : d.lang} · {d.speaker === "family" ? <Bi hi="परिवार ने बोला" en="family member spoke" /> : <Bi hi="मरीज़ ने बोला" en="patient spoke" />} · {since(d.createdAt)}{d.demo ? " · डेमो / demo" : ""}</span>
      </div>

      <div className="rows" role="group" aria-label="Check the answers">
        {ordered.map((r, i) => {
          const need = needsCheck(d, r.k);
          const id = `f-${r.k}`;
          return (
            <div key={r.k} className={need ? `crow ${need}` : "crow"}>
              <label htmlFor={id}>{r.hi}<small lang="en">{r.en}</small></label>
              {r.k === "gender" ? (
                <select id={id} value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as any })} ref={i === 0 ? (el) => { first.current = el; } : undefined}>
                  <option value="">नहीं बताया / Not said</option><option value="F">महिला / Female</option><option value="M">पुरुष / Male</option>
                </select>
              ) : (
                <input id={id} value={String(f[r.k] ?? "")} onChange={(e) => setF({ ...f, [r.k]: e.target.value })} autoComplete="off"
                  inputMode={r.k === "age" || r.k === "phone" ? "numeric" : undefined} className={r.k === "age" || r.k === "phone" ? "num" : undefined}
                  ref={i === 0 ? (el) => { first.current = el; } : undefined} />
              )}
              <span className="flag">{need === "ask" ? <Bi hi="मरीज़ से पूछिए" en="Ask the patient" /> : need === "check" ? <Bi hi="जाँचिए" en="Check" /> : (r.k === "age" ? d.fields.age !== null : !!d.fields[r.k]) ? <I.Tick size={20} label="साफ़ सुना / Heard clearly" /> : null}</span>
            </div>
          );
        })}
        <div className="crow">
          <label htmlFor="f-dept">विभाग<small lang="en">Department</small></label>
          <select id="f-dept" value={dept} onChange={(e) => setDept(e.target.value)}>
            {DEPARTMENTS.map((x) => <option key={x.id} value={x.id}>{x.hi} / {x.en} · कमरा {x.room}</option>)}
          </select>
          <span className="flag muted"><Bi hi={`किओस्क का सुझाव: ${departmentById(d.suggestedDepartmentId ?? d.departmentId).hi}`} en={`kiosk suggested ${departmentById(d.suggestedDepartmentId ?? d.departmentId).en}`} /></span>
        </div>
      </div>

      {(d.transcript.length > 0 || d.audioClips > 0) && (
        <details className="heard-log">
          <summary>मरीज़ ने क्या कहा / What the patient said ({d.transcript.length} {d.transcript.length === 1 ? "line" : "lines"}{d.audioClips ? `, ${d.audioClips} audio ${d.audioClips === 1 ? "clip" : "clips"}` : ""})</summary>
          {d.audioClips > 0 && <Replay id={d.id} n={d.audioClips} />}
          <ol>{d.transcript.map((l, i) => <li key={i}>{l}</li>)}</ol>
          <p className="muted-note"><Bi hi="आवाज़ सिर्फ़ सर्वर की मेमोरी में रहती है; छापने, रद्द करने या 30 मिनट बाद मिट जाती है।" en="Audio is kept in server memory only and deleted when you print or reject, or after 30 minutes." /></p>
        </details>
      )}

      {autoVerify && <p className="demo-note" role="status">डेमो / Demo: the clerk reads the answers, then presses Verify &amp; print (in {DEMO_CHECK_MS / 1000} s).</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="ed-actions">
        {d.redFlag ? (
          <button type="submit" className="cbtn" disabled={busy}><I.Printer size={22} /><Bi hi="जाँच में ज़रूरी नहीं: ओपीडी टोकन छापिए" en="Not urgent after checking: print OPD token" /></button>
        ) : (
          <button type="submit" className="cbtn primary" disabled={busy}><I.Printer size={22} /><Bi hi="जाँचकर टोकन छापिए" en="Verify & print token" /><kbd>Enter</kbd></button>
        )}
        <span className="hint">कमरा {dep.room}, {dep.hi} / <span lang="en">Room {dep.room}, {dep.en}</span></span>
        {!rejecting ? (
          <button type="button" className="cbtn ghost" onClick={() => setRejecting(true)}><Bi hi="रद्द करें…" en="Reject…" /></button>
        ) : (
          <span className="reject">
            <input aria-label="कारण / Reason" placeholder="कारण / Reason (duplicate, test, left…)" value={reason} onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); reject(reason); } }} autoFocus />
            <button type="button" className="cbtn ghost" onClick={() => reject(reason)}><Bi hi="रद्द" en="Reject" /></button>
          </span>
        )}
      </div>
    </form>
  );
}

/** Plays the patient's answers one after another (PRD C2). */
function Replay({ id, n }: { id: string; n: number }) {
  const [playing, setPlaying] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { audio.current?.pause(); }, []);
  const play = async () => {
    if (playing !== null) { audio.current?.pause(); setPlaying(null); return; }
    for (let i = 0; i < n; i++) {
      setPlaying(i);
      const a = new Audio(`/api/drafts/${id}/audio/${i}`);
      audio.current = a;
      const ok = await new Promise<boolean>((res) => { a.onended = () => res(true); a.onerror = () => res(false); a.onpause = () => res(false); a.play().catch(() => res(false)); });
      if (!ok || audio.current !== a) break;
    }
    setPlaying(null);
  };
  return (
    <button type="button" className="cbtn replay" onClick={play} aria-pressed={playing !== null}>
      {playing === null ? <>▶ <Bi hi={`मरीज़ की आवाज़ सुनिए (${n})`} en="Play the patient's voice" /></> : <>■ <Bi hi={`रोकिए (${playing + 1}/${n})`} en={`Stop (answer ${playing + 1} of ${n})`} /></>}
    </button>
  );
}

