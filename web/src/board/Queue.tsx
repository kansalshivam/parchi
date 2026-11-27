import { useEffect, useRef, useState } from "react";
import { useEvents } from "../lib/api";
import type { QueueRow } from "../lib/types";
import { BrowserSpeaker, beep } from "../voice/voice";
import "../styles/board.css";

// Public token board (T026, PRD Q1–Q2): dark for TV glare, huge numerals, now calling + next 3 per room.
// A new call: chime, then the number is spoken twice in Hindi, and the tile is highlighted.
// Emergencies never appear here (they never get an OPD token).

export default function Queue() {
  const [rows, setRows] = useState<QueueRow[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [sound, setSound] = useState(false);
  const prev = useRef<Map<string, number | null>>(new Map());
  const speaker = useRef<BrowserSpeaker | null>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
    document.documentElement.lang = "hi";
    const t = setInterval(() => setClock(new Date()), 15_000);
    return () => { clearInterval(t); document.documentElement.dataset.theme = "light"; };
  }, []);

  const announce = async (r: QueueRow) => {
    setFresh(r.departmentId);
    setTimeout(() => setFresh((f) => (f === r.departmentId ? null : f)), 12_000);
    if (!soundRef.current) return;
    beep();
    speaker.current ??= new BrowserSpeaker();
    const line = `टोकन ${r.nowCalling}, कमरा ${r.room}।`;
    await new Promise((res) => setTimeout(res, 400));
    await speaker.current.speak(line, "hi");
    await speaker.current.speak(line, "hi");
  };

  const online = useEvents((type, data) => {
    const next: QueueRow[] | null = type === "snapshot" ? data.queue : type === "queue.updated" ? data : null;
    if (!next) return;
    if (type === "queue.updated") {
      for (const r of next) if (r.nowCalling && prev.current.get(r.departmentId) !== r.nowCalling) announce(r);
    }
    prev.current = new Map(next.map((r) => [r.departmentId, r.nowCalling]));
    setRows(next);
  });

  const shown = rows.filter((r) => r.nowCalling || r.waiting);
  const time = clock.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

  return (
    <main className="board">
      <header className="board-head">
        <h1>ओपीडी टोकन<span lang="en">OPD tokens · अपना नंबर देखिए</span></h1>
        <div className="board-right">
          {!sound && <button type="button" className="sound" onClick={() => { setSound(true); beep(); }}>आवाज़ चालू करें<span lang="en">Turn on sound</span></button>}
          <span className="clock num" aria-label="Time">{time}</span>
          <span className={online ? "live ok" : "live"}>{online ? "Live" : "Reconnecting…"}</span>
        </div>
      </header>
      {shown.length === 0 ? (
        <p className="board-empty">अभी कोई टोकन नहीं।<span lang="en">No tokens yet today.</span></p>
      ) : (
        <ul className="tiles">
          {shown.map((r) => (
            <li key={r.departmentId} className={fresh === r.departmentId ? "tile fresh" : "tile"} aria-live={fresh === r.departmentId ? "assertive" : undefined}>
              <div className="dept"><b>{r.hi}</b><span lang="en">{r.en}</span></div>
              <div className="room">कमरा<b className="num">{r.room}</b></div>
              <div className="now"><span>अभी / Now</span>{r.nowCalling ? <b className="num">{r.nowCalling}</b> : <b className="none">शुरू नहीं<small lang="en">Not started</small></b>}</div>
              <div className="next"><span>अगले / Next</span>{r.next.length ? r.next.map((n) => <b key={n} className="num">{n}</b>) : <em>—</em>}</div>
            </li>
          ))}
        </ul>
      )}
      <footer className="board-foot">नंबर आने पर कमरे में जाइए। इमरजेंसी के मरीज़ सीधे इमरजेंसी जाएँ।<span lang="en">Go to the room when your number shows. Emergency patients go straight to Emergency.</span></footer>
    </main>
  );
}
