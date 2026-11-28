import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Band, ModeBadge } from "./ui/Band";
import * as I from "./ui/icons";

// Four screens, one app (07_hld module map). Each screen loads on its own so the kiosk stays small.
const Kiosk = lazy(() => import("./kiosk/Kiosk"));
const Clerk = lazy(() => import("./clerk/Clerk"));
const Queue = lazy(() => import("./board/Queue"));
const Dashboard = lazy(() => import("./dashboard/Dashboard"));

const TILES = [
  { to: "/kiosk", hi: "किओस्क", en: "Kiosk", d: "Patient speaks, the slip fills in", icon: <I.Mic size={40} /> },
  { to: "/clerk", hi: "क्लर्क काउंटर", en: "Clerk counter", d: "Check, fix, verify and print the token", icon: <I.Printer size={40} /> },
  { to: "/queue", hi: "टोकन बोर्ड", en: "Queue board", d: "The TV in the waiting hall", icon: <I.Board size={40} /> },
  { to: "/dashboard", hi: "आज की ओपीडी", en: "Dashboard", d: "Demand by department, for the superintendent", icon: <I.Chart size={40} /> },
];

function Launcher() {
  useEffect(() => { document.documentElement.dataset.theme = "light"; document.documentElement.lang = "hi"; }, []);
  return (
    <main className="launcher">
      <Band hi="पर्ची" en="Parchi: OPD registration by voice" right={<ModeBadge />} />
      <section className="launch-body">
        <h2>कौन-सी स्क्रीन खोलें?<span lang="en">Open a screen. For a demo, open the kiosk and the clerk counter side by side.</span></h2>
        <Link to="/kiosk?demo=1" className="launch-demo">
          <I.Play size={40} />
          <span><b>देखिए कैसे काम करता है</b><span lang="en">Watch a 60-second demo: a scripted patient uses the real kiosk while the clerk screen fills in beside it. No microphone needed; labelled as a demo.</span></span>
        </Link>
        <ul className="launch-tiles">
          {TILES.map((t) => (
            <li key={t.to}>
              <Link to={t.to} className="launch-tile">
                {t.icon}<b>{t.hi}</b><span lang="en">{t.en}</span><small lang="en">{t.d}</small>
              </Link>
            </li>
          ))}
        </ul>
        <p className="launch-note" lang="en">Voice works in Chrome or Edge (the browser's own speech). Danger signs are always checked by fixed rules, not by AI.</p>
      </section>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<p className="loading">पर्ची खुल रही है… / Loading…</p>}>
        <Routes>
          <Route path="/" element={<Launcher />} />
          <Route path="/kiosk" element={<Kiosk />} />
          <Route path="/clerk" element={<Clerk />} />
          <Route path="/queue" element={<Queue />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="*" element={<Launcher />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
