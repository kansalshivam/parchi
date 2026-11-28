import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, useConfig, useEvents } from "../lib/api";
import type { Draft, Encounter, QueueRow } from "../lib/types";
import { DEPARTMENTS, departmentById } from "../../../shared/departments";
import { Band, ModeBadge } from "../ui/Band";
import { PrintSlip } from "./PrintSlip";
import * as I from "../ui/icons";
import "../styles/clerk.css";

// The clerk's counter (T024, PRD C1–C4): check what the kiosk heard, fix it, verify, print.
// Keyboard first: Tab through the fields, Enter verifies and prints, Esc goes back to the list.

type EditableKey = "name" | "age" | "gender" | "village" | "district" | "phone" | "complaint" | "duration";
const ROWS: Array<{ k: EditableKey; hi: string; en: string }> = [
  { k: "name", hi: "नाम", en: "Name" },
  { k: "age", hi: "उम्र", en: "Age" },
  { k: "gender", hi: "लिंग", en: "Sex" },
  { k: "village", hi: "गाँव", en: "Village" },
  { k: "district", hi: "ज़िला", en: "District" },
  { k: "complaint", hi: "तकलीफ़", en: "Problem" },
  { k: "duration", hi: "कब से", en: "Since" },
  { k: "phone", hi: "मोबाइल", en: "Mobile" },
];

const since = (ms: number) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? "just now" : `${m} min ago`;
};

/** A field needs the clerk's eye when the kiosk was unsure or gave up asking. */
function needsCheck(d: Draft, k: EditableKey) {
  if (d.clerkToAsk.includes(k)) return "ask";
  const c = d.confidence[k];
  const has = k === "age" ? d.fields.age !== null : !!d.fields[k];
  if (["name", "age", "village", "complaint"].includes(k) && !has) return "ask";
  if (has && c !== undefined && c < 0.8) return "check";
  return null;
}

const DEMO = typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");
/** Seconds the demo clerk "checks" before pressing Verify & print. */
const DEMO_CHECK_MS = 5000;

function DraftEditor({ d, onDone, autoVerify }: { d: Draft; onDone: (e: Encounter | null) => void; autoVerify?: boolean }) {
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
      setErr(x.message ?? "Could not save.");
    } finally { setBusy(false); }
  };

  const reject = async (why: string) => {
    if (!why.trim()) return setErr("Write a reason first.");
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
          <div><b>Danger sign: send to Emergency now</b><span>{d.redFlag.label.en} · heard “{d.redFlag.phrase}”</span></div>
          <button type="button" className="cbtn danger" onClick={() => reject("Sent to Emergency")} disabled={busy}>Sent to Emergency</button>
        </div>
      )}
      <div className="ed-head">
        <h2 id="ed-h">{d.fields.name || "Name not heard"}</h2>
        <span className="meta">{d.lang === "hi" ? "Hindi" : "English"} · {d.speaker === "family" ? "family member spoke" : "patient spoke"} · {since(d.createdAt)}{d.demo ? " · demo" : ""}</span>
      </div>

      <div className="rows" role="group" aria-label="Check the answers">
        {ordered.map((r, i) => {
          const need = needsCheck(d, r.k);
          const id = `f-${r.k}`;
          return (
            <div key={r.k} className={need ? `crow ${need}` : "crow"}>
              <label htmlFor={id}>{r.en}<small>{r.hi}</small></label>
              {r.k === "gender" ? (
                <select id={id} value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as any })} ref={i === 0 ? (el) => { first.current = el; } : undefined}>
                  <option value="">Not said</option><option value="F">Female</option><option value="M">Male</option>
                </select>
              ) : (
                <input id={id} value={String(f[r.k] ?? "")} onChange={(e) => setF({ ...f, [r.k]: e.target.value })} autoComplete="off"
                  inputMode={r.k === "age" || r.k === "phone" ? "numeric" : undefined} className={r.k === "age" || r.k === "phone" ? "num" : undefined}
                  ref={i === 0 ? (el) => { first.current = el; } : undefined} />
              )}
              <span className="flag">{need === "ask" ? "Ask the patient" : need === "check" ? "Check" : (r.k === "age" ? d.fields.age !== null : !!d.fields[r.k]) ? <I.Tick size={20} label="Heard clearly" /> : null}</span>
            </div>
          );
        })}
        <div className="crow">
          <label htmlFor="f-dept">Department<small>विभाग</small></label>
          <select id="f-dept" value={dept} onChange={(e) => setDept(e.target.value)}>
            {DEPARTMENTS.map((x) => <option key={x.id} value={x.id}>{x.en} · Room {x.room}</option>)}
          </select>
          <span className="flag muted">kiosk suggested {departmentById(d.departmentId).en}</span>
        </div>
      </div>

      {(d.transcript.length > 0 || d.audioClips > 0) && (
        <details className="heard-log">
          <summary>What the patient said ({d.transcript.length} {d.transcript.length === 1 ? "line" : "lines"}{d.audioClips ? `, ${d.audioClips} audio ${d.audioClips === 1 ? "clip" : "clips"}` : ""})</summary>
          {d.audioClips > 0 && <Replay id={d.id} n={d.audioClips} />}
          <ol>{d.transcript.map((l, i) => <li key={i}>{l}</li>)}</ol>
          <p className="muted-note">Audio is kept in server memory only and deleted when you print or reject, or after 30 minutes.</p>
        </details>
      )}

      {autoVerify && <p className="demo-note" role="status">Demo: the clerk reads the answers, then presses Verify &amp; print (in {DEMO_CHECK_MS / 1000} s).</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="ed-actions">
        {d.redFlag ? (
          <button type="submit" className="cbtn" disabled={busy}><I.Printer size={22} />Not urgent after checking: print OPD token</button>
        ) : (
          <button type="submit" className="cbtn primary" disabled={busy}><I.Printer size={22} />Verify &amp; print token<kbd>Enter</kbd></button>
        )}
        <span className="hint">Room {dep.room}, {dep.en}</span>
        {!rejecting ? (
          <button type="button" className="cbtn ghost" onClick={() => setRejecting(true)}>Reject…</button>
        ) : (
          <span className="reject">
            <input aria-label="Reason" placeholder="Reason (duplicate, test, left…)" value={reason} onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); reject(reason); } }} autoFocus />
            <button type="button" className="cbtn ghost" onClick={() => reject(reason)}>Reject</button>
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
      {playing === null ? `▶ Play the patient's voice (${n})` : `■ Stop (answer ${playing + 1} of ${n})`}
    </button>
  );
}

/** Keyboard first: after picking a registration, the cursor goes to its first (least sure) field, so Enter verifies. */
const focusEditor = () => setTimeout(() => document.querySelector<HTMLElement>(".editor .crow input, .editor .crow select")?.focus(), 30);

export default function Clerk() {
  const cfg = useConfig();
  const hospital = cfg?.hospital ?? { en: "District Hospital, Deoria", hi: "जिला अस्पताल, देवरिया" };
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [printed, setPrinted] = useState<Encounter | null>(null);
  const [demoId, setDemoId] = useState<string | null>(null);
  const [roomsOpen, setRoomsOpen] = useState(false); // rows render only while open (closed <details> still lay out their buttons)
  useEffect(() => {
    if (!DEMO) return;
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.data?.type !== "parchi-demo-draft" || typeof e.data.id !== "string") return;
      setDemoId(e.data.id); setSel(e.data.id); setPrinted(null);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);

  const refresh = useCallback(() => { api<Draft[]>("/drafts").then(setDrafts).catch(() => {}); }, []);
  const online = useEvents((type, data) => {
    if (type === "snapshot") { setDrafts(data.drafts); setQueue(data.queue); }
    else if (type === "queue.updated") setQueue(data);
    else if (type.startsWith("draft.") || type === "token.assigned") refresh();
  });
  useEffect(() => { document.documentElement.dataset.theme = "light"; document.documentElement.lang = "en"; }, []);

  const current = drafts.find((d) => d.id === sel) ?? null;
  useEffect(() => { if (!current && drafts.length && !printed && !(sel && sel === demoId)) setSel(drafts[0].id); }, [drafts, current, printed, sel, demoId]);

  const done = (e: Encounter | null) => {
    if (e) { setPrinted(e); if (!DEMO) setTimeout(() => window.print(), 50); } // the demo shows the slip instead of a print dialog
    setSel(null);
    refresh();
  };

  const callNext = async (id: string) => { try { await api(`/queue/${id}/next`, { method: "POST", json: {} }); } catch { /* shown by the board */ } };
  const urgent = drafts.filter((d) => d.status === "emergency");

  return (
    <main className="clerk">
      <Band hi="पंजीकरण काउंटर" en="Registration counter" right={<><span className="pill"><span className={online ? "dot ok" : "dot"} />{online ? "Live" : "Reconnecting…"}</span><ModeBadge /></>} />
      <div className="clerk-grid">
        <aside className="list" aria-label="Waiting at the kiosk">
          <h2>Waiting <span className="num">{drafts.length}</span>{urgent.length > 0 && <em className="num">{urgent.length} urgent</em>}</h2>
          {drafts.length > 0 && (
            <label className="pick">
              <span>Choose a patient<small>मरीज़ चुनिए</small></span>
              <select value={sel ?? ""} onChange={(e) => { setSel(e.target.value); setPrinted(null); }}>
                {drafts.map((d) => <option key={d.id} value={d.id}>{d.redFlag ? "⚠ URGENT: " : d.helpRequested ? "Asked for clerk: " : ""}{d.fields.name || "Name not heard"}{d.fields.age !== null ? `, ${d.fields.age}y` : ""}{d.fields.village ? `, ${d.fields.village}` : ""}</option>)}
              </select>
            </label>
          )}
          {drafts.length === 0 && <p className="empty">No one is waiting. New kiosk registrations appear here by themselves.</p>}
          <ul>
            {drafts.map((d) => {
              const asks = ROWS.filter((r) => needsCheck(d, r.k)).length;
              return (
                <li key={d.id}>
                  <button type="button" className={`item${d.id === sel ? " sel" : ""}${d.redFlag ? " urgent" : d.helpRequested ? " helpme" : ""}`} onClick={() => { setSel(d.id); setPrinted(null); focusEditor(); }} aria-current={d.id === sel}>
                    <b>{d.redFlag && <I.Alert size={18} />}{d.fields.name || "Name not heard"}</b>
                    <span>{[d.fields.age !== null ? `${d.fields.age}y` : "", d.fields.village].filter(Boolean).join(" · ") || "—"}</span>
                    <small>{d.redFlag ? d.redFlag.label.en : d.helpRequested ? "Asked for the clerk: go to the kiosk" : asks ? `${asks} to check` : "all clear"} · {since(d.createdAt)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          <details className="rooms" onToggle={(e) => setRoomsOpen((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>Doctor rooms: call the next token</summary>
            {roomsOpen && queue.filter((q) => q.waiting > 0 || q.nowCalling).map((q) => (
              <div key={q.departmentId} className="room">
                <span>{q.en}<small>Room {q.room} · {q.waiting} waiting</small></span>
                <b className="num">{q.nowCalling ?? "—"}</b>
                <button type="button" className="cbtn" onClick={() => callNext(q.departmentId)} disabled={!q.waiting}>Call next</button>
              </div>
            ))}
            {roomsOpen && !queue.some((q) => q.waiting > 0 || q.nowCalling) && <p className="empty">No tokens yet today.</p>}
          </details>
        </aside>

        <section className="work">
          {printed && !current && (
            <div className="printed" role="status">
              <I.Printer size={36} />
              <div><b>Token <span className="num">{printed.token}</span> printed</b><span>{printed.patient.patient.name} → Room {printed.room}, {printed.department.en}. The kiosk is saying the number.</span></div>
              <button type="button" className="cbtn" onClick={() => window.print()}>Reprint</button>
              <a className="cbtn ghost" href={`/api/encounters/${printed.id}/fhir?download`} download title="FHIR R4-shaped Bundle: Patient + Encounter, for the hospital system">Download record (FHIR)</a>
              <button type="button" className="cbtn primary" onClick={() => { setPrinted(null); if (drafts[0]) setSel(drafts[0].id); }} autoFocus={!DEMO}>Next patient</button>
            </div>
          )}
          {current ? <DraftEditor key={current.id} d={current} onDone={done} autoVerify={DEMO && current.id === demoId && current.demo} /> : !printed && <p className="empty big">Select a registration on the left.</p>}
          {printed && <PrintSlip e={printed} hospital={hospital} />}
        </section>
      </div>
    </main>
  );
}
