import { useEffect, useState } from "react";
import { api, useEvents } from "../lib/api";
import type { Stats } from "../lib/types";
import { departmentById } from "../../../shared/departments";
import { Band, ModeBadge } from "../ui/Band";
import "../styles/dashboard.css";

// Medical Superintendent's view (T027, PRD D1): today's OPD demand by department, live.
// One series (registrations) as horizontal bars, waiting shown as a direct label; 4 stat tiles; one suggestion.

const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (s: number | null) => (s === null ? "—" : s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

export default function Dashboard() {
  const [st, setSt] = useState<Stats | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  useEffect(() => { document.documentElement.dataset.theme = "light"; document.documentElement.lang = "en"; api<Stats>("/stats").then(setSt).catch(() => {}); }, []);
  const online = useEvents((type, data) => {
    if (type === "snapshot") setSt(data.stats);
    else if (type === "stats.updated") setSt(data);
  });

  const rows = st ? [...st.byDepartment].sort((a, b) => b.registered - a.registered) : [];
  const max = Math.max(1, ...rows.map((r) => r.registered));
  const langTotal = st ? Object.values(st.languages).reduce((a, b) => a + b, 0) : 0;
  const sug = st?.suggestion ? departmentById(st.suggestion.departmentId) : null;
  const date = st ? new Date(`${st.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "";

  return (
    <main className="dash">
      <Band hi="ओपीडी आज" en="Today's OPD" right={<><span className="pill"><span className={online ? "dot ok" : "dot"} />{online ? "Live" : "Reconnecting…"}</span><ModeBadge /></>} />
      <div className="dash-body">
        <div className="dash-title">
          <h2>OPD demand, {date}</h2>
          <p>Kiosk registrations since midnight (Asia/Kolkata). Updates by itself.</p>
        </div>

        {sug && st?.suggestion && (
          <p className="suggest" role="status"><b>Suggestion:</b> {sug.en} (Room {sug.room}) has {st.suggestion.ratio}× the average queue. Consider opening a second doctor's room for {sug.en} today.</p>
        )}

        <section className="tiles4" aria-label="Today in numbers">
          <div className="stat"><span>Registrations</span><b className="num">{st?.registrations ?? "—"}</b><small>through the kiosk today</small></div>
          <div className="stat"><span>Median time at kiosk</span><b className="num">{secs(st?.medianKioskSeconds ?? null)}</b><small>{st?.counterBaselineSeconds ? `counter: ${secs(st.counterBaselineSeconds)} (hospital's own measure)` : "counter time: not measured yet"}</small></div>
          <div className="stat warn"><span>Sent to Emergency</span><b className="num">{st?.emergencies ?? "—"}</b><small>danger sign heard, rule-based</small></div>
          <div className="stat"><span>Clerk had to ask</span><b className="num">{st ? pct(st.clerkToAskRate) : "—"}</b><small>at least one field not understood</small></div>
          <div className="stat"><span>Wrong department</span><b className="num">{st?.departmentChanged?.rate != null ? pct(st.departmentChanged.rate) : "—"}</b><small>{st?.departmentChanged?.of ? `clerk changed the kiosk's suggestion: ${st.departmentChanged.changed} of ${st.departmentChanged.of} tokens` : "no printed tokens to compare yet"}</small></div>
        </section>

        <section className="chart-card" aria-labelledby="ch-h">
          <div className="chart-head">
            <h3 id="ch-h">Registered today, by department</h3>
            <button type="button" className="linkbtn" onClick={() => setTable((t) => !t)} aria-pressed={table}>{table ? "Show chart" : "Show table"}</button>
          </div>
          {!table ? (
            <div className="bars" role="list" onMouseLeave={() => setHover(null)}>
              {rows.map((r) => (
                <div key={r.departmentId} role="listitem" className={hover === r.departmentId ? "bar-row hover" : "bar-row"}
                  onMouseEnter={() => setHover(r.departmentId)} onFocus={() => setHover(r.departmentId)} tabIndex={0}
                  aria-label={`${r.en}: ${r.registered} registered, ${r.waiting} waiting`}>
                  <span className="bl">{r.en}<small>{r.hi}</small></span>
                  <span className="track">{r.registered > 0 && <i style={{ width: `${(r.registered / max) * 100}%` }} />}</span>
                  <span className="bv num">{r.registered}<small>{r.waiting} waiting</small></span>
                  {hover === r.departmentId && (
                    <span className="tip" role="tooltip"><b>{r.en}</b>{r.registered} registered today · {r.waiting} waiting now · Room {departmentById(r.departmentId).room}</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <table className="dtable">
              <thead><tr><th scope="col">Department</th><th scope="col">Room</th><th scope="col" className="num">Registered</th><th scope="col" className="num">Waiting</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.departmentId}><td>{r.en}</td><td className="num">{departmentById(r.departmentId).room}</td><td className="num">{r.registered}</td><td className="num">{r.waiting}</td></tr>)}</tbody>
            </table>
          )}
        </section>

        <section className="chart-card" aria-labelledby="lg-h">
          <h3 id="lg-h">Language chosen at the kiosk</h3>
          <div className="langs">
            {Object.entries(st?.languages ?? {}).map(([k, n]) => (
              <div key={k} className="lang-row"><span>{k === "hi" ? "Hindi" : k === "en" ? "English" : k}</span><b className="num">{n}</b><small>{langTotal ? pct(n / langTotal) : ""}</small></div>
            ))}
            {!langTotal && <p className="muted">No registrations yet today.</p>}
          </div>
        </section>
        <p className="muted foot">Numbers include demo registrations marked "demo" so the screen is not empty in a demo. Department suggestions are routing only, never a diagnosis.</p>
      </div>
    </main>
  );
}
