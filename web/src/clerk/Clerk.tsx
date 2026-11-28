import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, useConfig, useEvents } from "../lib/api";
import type { Draft, Encounter, QueueRow } from "../lib/types";
import { Band, ModeBadge } from "../ui/Band";
import { PrintSlip } from "./PrintSlip";
import { DraftEditor, ROWS, needsCheck, since, DEMO, Bi } from "./Editor";
import * as I from "../ui/icons";
import "../styles/clerk.css";

// The clerk's counter (T024, PRD C1–C4): check what the kiosk heard, fix it, verify, print.
// Keyboard first: Tab through the fields, Enter verifies and prints, Esc goes back to the list.

/** Keyboard first: after picking a registration, the cursor goes to its first (least sure) field, so Enter verifies. */
const focusEditor = () => setTimeout(() => document.querySelector<HTMLElement>(".editor .crow input, .editor .crow select")?.focus(), 30);

/** Optional clerk PIN (CLERK_PIN on the server): asked once, kept as an HttpOnly cookie for the shift. */
export default function ClerkScreen() {
  const [gate, setGate] = useState<"checking" | "open" | "locked">("checking");
  useEffect(() => {
    api<{ clerk: boolean }>("/clerk/me").then((r) => setGate(r.clerk ? "open" : "locked")).catch(() => setGate("open"));
  }, []);
  if (gate === "open") return <Clerk />;
  return (
    <main className="clerk">
      <Band hi="पंजीकरण काउंटर" en="Registration counter" />
      {gate === "locked" ? <PinGate onOpen={() => setGate("open")} /> : <p className="empty big"><Bi hi="खुल रहा है…" en="Loading…" /></p>}
    </main>
  );
}

function PinGate({ onOpen }: { onOpen: () => void }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await api("/clerk/login", { json: { pin } }); onOpen(); }
    catch (x: any) { setErr(x.code === "RATE_LIMITED" ? "बहुत बार कोशिश हुई, एक मिनट रुकिए / Too many tries. Wait a minute." : "गलत पिन / Wrong PIN."); setPin(""); }
    finally { setBusy(false); }
  };
  return (
    <form className="pin-gate" onSubmit={submit}>
      <h2>क्लर्क पिन<small lang="en">Clerk PIN</small></h2>
      <p><Bi hi="मरीज़ की जानकारी सिर्फ़ काउंटर पर दिखती है। इस शिफ़्ट के लिए एक बार पिन डालिए।" en="Patient details are shown only at the counter. Enter the PIN once for this shift." /></p>
      <label htmlFor="pin">पिन<small lang="en">PIN</small></label>
      <input id="pin" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
      {err && <p className="err" role="alert">{err}</p>}
      <button type="submit" className="cbtn primary" disabled={busy || !pin}><Bi hi="काउंटर खोलिए" en="Open the counter" /></button>
    </form>
  );
}

function Clerk() {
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
  useEffect(() => { document.documentElement.dataset.theme = "light"; document.documentElement.lang = "hi"; }, []);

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
      <Band hi="पंजीकरण काउंटर" en="Registration counter" right={<><span className="pill"><span className={online ? "dot ok" : "dot"} />{online ? <Bi hi="लाइव" en="Live" /> : <Bi hi="जुड़ रहा है…" en="Reconnecting…" />}</span><ModeBadge /></>} />
      <div className="clerk-grid">
        <aside className="list" aria-label="किओस्क से आए मरीज़ / Waiting at the kiosk">
          <h2><Bi hi="इंतज़ार में" en="Waiting" /> <span className="num">{drafts.length}</span>{urgent.length > 0 && <em className="num">{urgent.length} ज़रूरी / urgent</em>}</h2>
          {drafts.length > 0 && (
            <label className="pick">
              <span>मरीज़ चुनिए<small lang="en">Choose a patient</small></span>
              <select value={sel ?? ""} onChange={(e) => { setSel(e.target.value); setPrinted(null); }}>
                {drafts.map((d) => <option key={d.id} value={d.id}>{d.redFlag ? "⚠ ज़रूरी / URGENT: " : d.helpRequested ? "क्लर्क बुलाया / Asked for clerk: " : ""}{d.fields.name || "नाम नहीं सुना / Name not heard"}{d.fields.age !== null ? `, ${d.fields.age} साल` : ""}{d.fields.village ? `, ${d.fields.village}` : ""}</option>)}
              </select>
            </label>
          )}
          {drafts.length === 0 && <p className="empty"><Bi hi="कोई इंतज़ार में नहीं। किओस्क से नए मरीज़ यहाँ अपने-आप आएँगे।" en="No one is waiting. New kiosk registrations appear here by themselves." /></p>}
          <ul>
            {drafts.map((d) => {
              const asks = ROWS.filter((r) => needsCheck(d, r.k)).length;
              return (
                <li key={d.id}>
                  <button type="button" className={`item${d.id === sel ? " sel" : ""}${d.redFlag ? " urgent" : d.helpRequested ? " helpme" : ""}`} onClick={() => { setSel(d.id); setPrinted(null); focusEditor(); }} aria-current={d.id === sel}>
                    <b>{d.redFlag && <I.Alert size={18} />}{d.fields.name || <Bi hi="नाम नहीं सुना" en="Name not heard" />}</b>
                    <span>{[d.fields.age !== null ? `${d.fields.age} साल` : "", d.fields.village].filter(Boolean).join(" · ") || "—"}</span>
                    <small>{d.redFlag ? <Bi hi={d.redFlag.label.hi} en={d.redFlag.label.en} /> : d.helpRequested ? <Bi hi="क्लर्क बुलाया: किओस्क पर जाइए" en="Asked for the clerk: go to the kiosk" /> : asks ? <Bi hi={`${asks} जाँचने हैं`} en={`${asks} to check`} /> : <Bi hi="सब ठीक" en="all clear" />} · {since(d.createdAt)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          <details className="rooms" onToggle={(e) => setRoomsOpen((e.currentTarget as HTMLDetailsElement).open)}>
            <summary><Bi hi="डॉक्टर के कमरे: अगला टोकन बुलाइए" en="Doctor rooms: call the next token" /></summary>
            {roomsOpen && queue.filter((q) => q.waiting > 0 || q.nowCalling).map((q) => (
              <div key={q.departmentId} className="room">
                <span>{q.hi} / <span lang="en">{q.en}</span><small>कमरा {q.room} · {q.waiting} इंतज़ार में / <span lang="en">waiting</span></small></span>
                <b className="num">{q.nowCalling ?? "—"}</b>
                <button type="button" className="cbtn" onClick={() => callNext(q.departmentId)} disabled={!q.waiting}><Bi hi="अगला" en="Call next" /></button>
              </div>
            ))}
            {roomsOpen && !queue.some((q) => q.waiting > 0 || q.nowCalling) && <p className="empty"><Bi hi="आज अभी कोई टोकन नहीं।" en="No tokens yet today." /></p>}
          </details>
        </aside>

        <section className="work">
          {printed && !current && (
            <div className="printed" role="status">
              <I.Printer size={36} />
              <div><b>टोकन <span className="num">{printed.token}</span> छप गया / <span lang="en">Token printed</span></b><span>{printed.patient.patient.name} → कमरा {printed.room}, {printed.department.hi}। <Bi hi="किओस्क नंबर बोल रहा है।" en="The kiosk is saying the number." /></span></div>
              <button type="button" className="cbtn" onClick={() => window.print()}><Bi hi="फिर छापिए" en="Reprint" /></button>
              <a className="cbtn ghost" href={`/api/encounters/${printed.id}/fhir?download`} download title="FHIR R4-shaped Bundle: Patient + Encounter, for the hospital system"><Bi hi="रिकॉर्ड (FHIR)" en="Download record (FHIR)" /></a>
              <button type="button" className="cbtn primary" onClick={() => { setPrinted(null); if (drafts[0]) setSel(drafts[0].id); }} autoFocus={!DEMO}><Bi hi="अगला मरीज़" en="Next patient" /></button>
            </div>
          )}
          {current ? <DraftEditor key={current.id} d={current} onDone={done} autoVerify={DEMO && current.id === demoId && current.demo} /> : !printed && <p className="empty big"><Bi hi="बाईं ओर से मरीज़ चुनिए।" en="Select a registration on the left." /></p>}
          {printed && <PrintSlip e={printed} hospital={hospital} />}
        </section>
      </div>
    </main>
  );
}
