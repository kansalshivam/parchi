import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { reduce, initialState, LISTENING_STEPS, type KioskEvent, type KioskState } from "../../../shared/kiosk-machine";
import { say, P, type Lang } from "../../../shared/prompts";
import { departmentById } from "../../../shared/departments";
import { BrowserListener, BrowserSpeaker, FakeListener, FakeSpeaker, DemoListener, DemoSpeaker, SarvamListener, SarvamSpeaker, testMode, beep, watchLevel, browserSttSupported as realSupported, type VoiceErrorCode } from "../voice/voice";
import { api, useEvents, useConfig } from "../lib/api";
import { addToOutbox, flushOutbox, isPermanent, type KV } from "../../../shared/outbox";
import { startClip, silentWav, uploadClips, MAX_CLIPS } from "../voice/clips";
import { VILLAGES } from "../data/villages";

// Effects around the pure kiosk machine: speak each prompt, then listen; send the draft; wait for the token.

const ctx = { villages: VILLAGES, now: () => Date.now() };
/** localStorage, if the browser allows it (private windows may not): the outbox for drafts the network dropped */
const store: KV | null = (() => { try { const k = "parchi.probe"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return localStorage; } catch { return null; } })();
const RETRY_MS = 5000;
const TEST = testMode();
const demoRequested = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");
const demoNow = { on: false }; // set while the judge demo runs (scripted patient, no microphone)
const browserSttSupported = () => TEST || demoNow.on || realSupported();

function readbackLines(s: KioskState): string[] {
  const f = s.fields;
  const L = s.lang;
  const lines = [say("readbackIntro", L)];
  if (f.name) lines.push(L === "hi" ? `नाम, ${f.name}।` : `Name, ${f.name}.`);
  if (f.age !== null) lines.push(L === "hi" ? `उम्र, ${f.age} साल।` : `Age, ${f.age} years.`);
  if (f.village) lines.push(L === "hi" ? `गाँव, ${f.village}।` : `Village, ${f.village}.`);
  if (f.complaint) lines.push(L === "hi" ? `तकलीफ़, ${f.complaint}।` : `Problem, ${f.complaint}.`);
  if (f.phone) {
    // digit by digit in groups of 3-3-4, so a misheard digit is easy to catch (PRD S5)
    const g = [f.phone.slice(0, 3), f.phone.slice(3, 6), f.phone.slice(6)].map((x) => x.split("").join(" "));
    lines.push(L === "hi" ? `मोबाइल, ${g.join(", ")}।` : `Mobile, ${g.join(", ")}.`);
  }
  lines.push(say("isRight", L));
  return lines;
}

export interface KioskView {
  state: KioskState;
  interim: string;
  level: number;
  speaking: boolean;
  listening: boolean;
  error: VoiceErrorCode | null;
  dispatch: (e: KioskEvent) => void;
  promptText: string;
  /** Say the question again and listen again (speak button when idle). */
  repeat: () => void;
  /** Stop listening now and use what was heard (speak button while listening). */
  finish: () => void;
  /** Which voice is in use now ("sarvam" falls back to "browser" after any Sarvam failure). */
  voice: "browser" | "sarvam" | "wispr" | "test" | "demo";
  /** This patient's draft could not be sent yet: it is kept on the kiosk and retried with the same clientId. */
  offline: boolean;
  /** Judge demo (T-demo): a scripted patient runs through the real flow; labelled "demo" on screen. */
  demo: boolean;
  startDemo: () => void;
  /** Sound on/off for the demo voice (off = a silent pause per line, captions only). */
  muted: boolean;
  setMuted: (m: boolean) => void;
  /** More languages (K2): offered only when the server can translate and speak them (Sarvam key set) */
  extraLanguagesOn: boolean;
  /** the patient's language when it is not Hindi/English (e.g. "ta-IN"); the kiosk then works in English inside */
  voiceLang: string | null;
  chooseExtra: (code: string) => void;
}

export function useKiosk(): KioskView {
  const [state, rawDispatch] = useReducer((s: KioskState, e: KioskEvent) => reduce(s, e, ctx), undefined, initialState);
  const [interim, setInterim] = useState("");
  const [level, setLevel] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceErrorCode | null>(browserSttSupported() ? null : "STT_UNSUPPORTED");
  const listener = useRef<BrowserListener | FakeListener>(null as unknown as BrowserListener);
  listener.current ??= TEST ? new FakeListener() : new BrowserListener(); // created once (a ref's initial value would run every render)
  const speaker = useRef<BrowserSpeaker | null>(null);
  const cfg = useConfig();
  const [sarvamDown, setSarvamDown] = useState(false);
  const [demo, setDemo] = useState(false);
  const demoL = useRef<DemoListener | null>(null);
  const demoS = useRef<DemoSpeaker | null>(null);
  const [muted, setMutedState] = useState(() => new URLSearchParams(location.search).has("mute"));
  const mutedRef = useRef(muted);
  const setMuted = useCallback((m: boolean) => { mutedRef.current = m; setMutedState(m); if (m) demoS.current?.cancel(); }, []);
  // Free default: the browser's own speech. Optional upgrades when the server has a key: Wispr or Sarvam for
  // listening, Sarvam for the voice. Any failure falls back to the browser for the rest of the session.
  const serverStt = !TEST && !demo && !sarvamDown && (cfg?.stt === "sarvam" || cfg?.stt === "wispr") ? cfg.stt : null;
  const useSarvam = serverStt !== null;
  const useSarvamTts = !TEST && !demo && !sarvamDown && cfg?.tts === "sarvam";
  const sarvamL = useRef<SarvamListener | null>(null);
  const sarvamS = useRef<SarvamSpeaker | null>(null);
  const sarvamRef = useRef(useSarvam);
  sarvamRef.current = useSarvam;
  const ttsRef = useRef(useSarvamTts);
  ttsRef.current = useSarvamTts;
  const sttKind = useRef(serverStt);
  sttKind.current = serverStt;
  const extraLanguagesOn = !TEST && !demo && !sarvamDown && cfg?.stt === "sarvam" && cfg?.tts === "sarvam";
  const [voiceLang, setVoiceLang] = useState<string | null>(null);
  const voiceLangRef = useRef<string | null>(null);
  voiceLangRef.current = voiceLang;
  const [shown, setShown] = useState<{ src: string; text: string } | null>(null);
  const draftId = useRef<string | null>(null);
  const [offline, setOffline] = useState(false);
  const offlineRef = useRef(false);
  const clientId = useRef<string>("");
  const beepAnnounced = useRef(false);
  const maxLevel = useRef(0); // loudest input during the current answer (K13 "come closer")
  const clips = useRef<Blob[]>([]); // this patient's spoken answers, memory only (PRD C2)
  const clipStop = useRef<(() => Promise<Blob | null>) | null>(null);
  const endClip = (keep: boolean) => {
    const stop = clipStop.current;
    clipStop.current = null;
    if (demoNow.on) return; // the demo has no microphone, so no audio to keep
    if (TEST) { if (keep) clips.current = [...clips.current, silentWav()].slice(-MAX_CLIPS); return; }
    stop?.().then((b) => { if (keep && b) clips.current = [...clips.current, b].slice(-MAX_CLIPS); });
  };
  const [nudge, setNudge] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const dispatch = useCallback((e: KioskEvent) => {
    if (e.type === "START" || e.type === "RESET") { clips.current = []; setVoiceLang(null); voiceLangRef.current = null; }
    if (e.type === "RESET" && demoNow.on) { demoNow.on = false; setDemo(false); demoL.current?.stop(); demoS.current?.cancel(); }
    if (e.type === "START" || e.type === "RESET") { offlineRef.current = false; setOffline(false); }
    if (e.type === "START") { clientId.current = crypto.randomUUID(); draftId.current = null; beepAnnounced.current = false; setError(browserSttSupported() ? null : "STT_UNSUPPORTED"); }
    listener.current.stop();
    speaker.current?.cancel();
    sarvamL.current?.stop();
    sarvamS.current?.cancel();
    demoL.current?.stop();
    demoS.current?.cancel();
    setInterim("");
    rawDispatch(e);
  }, []);

  // live level meter while the kiosk is in use
  useEffect(() => {
    if (state.step === "idle" || TEST || demo) return;
    let stop = () => {};
    watchLevel((l) => { setLevel(l); if (l > maxLevel.current) maxLevel.current = l; }).then((s) => (stop = s));
    return () => stop();
  }, [state.step === "idle", demo]); // eslint-disable-line react-hooks/exhaustive-deps

  // outbox: retry every few seconds and when the browser says it is online again; also on load (kiosk restarted)
  useEffect(() => {
    if (!store) return;
    let busy = false;
    const flush = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await flushOutbox(store, (b) => api<{ id: string }>("/drafts", { json: b }));
        for (const x of r.sent) if (x.clientId === clientId.current) { draftId.current = x.id; offlineRef.current = false; setOffline(false); }
      } finally { busy = false; }
    };
    void flush();
    const t = setInterval(flush, RETRY_MS);
    window.addEventListener("online", flush);
    return () => { clearInterval(t); window.removeEventListener("online", flush); };
  }, []);

  // token assigned by the clerk → speak it
  useEvents((type, data) => {
    if (type === "token.assigned" && data.draftId === draftId.current) rawDispatch({ type: "TOKEN", token: data.token, room: data.room });
  });

  const sendDraft = useCallback(async (s: KioskState) => {
    const body = {
      clientId: clientId.current, lang: s.lang, speaker: s.speaker, fields: s.fields, confidence: s.confidence,
      clerkToAsk: s.clerkToAsk, departmentId: s.departmentId, transcript: s.transcript, startedAt: s.startedAt, finishedAt: s.finishedAt ?? Date.now(),
      consentAt: s.consentAt ?? undefined, helpRequested: s.step === "help", demo: demoNow.on || undefined,
    };
    let d: { id: string; token: number | null; room: string };
    try {
      d = await api<{ id: string; token: number | null; room: string }>("/drafts", { json: body });
    } catch (e) {
      if (isPermanent(e) || !store) throw e; // the server refused it, or nowhere to keep it: the clerk is called
      // network down (PRD rule 8): keep the text on this kiosk and retry with the same clientId (server is idempotent)
      addToOutbox(store, body.clientId, body);
      offlineRef.current = true;
      setOffline(true);
      clips.current = [];
      return null;
    }
    draftId.current = d.id;
    if (demoNow.on) window.dispatchEvent(new CustomEvent("parchi-demo-draft", { detail: d.id })); // the clerk panel picks it up
    const mine = clips.current;
    clips.current = [];
    void uploadClips(d.id, mine); // the clerk can replay the answers; the text is enough if this fails
    return d;
  }, []);

  // the turn: whenever the step or prompt changes, speak and (maybe) listen
  const turnKey = `${nudge}|${state.lang}|${state.step}|${state.prompt.id}|${JSON.stringify(state.prompt.vars ?? {})}|${state.attempts}|${state.silences}|${state.fields.name}|${state.fields.age}|${state.fields.village}`;
  useEffect(() => {
    const s = stateRef.current;
    if (s.step === "idle") return;
    let cancelled = false;
    speaker.current ??= TEST ? (new FakeSpeaker() as unknown as BrowserSpeaker) : new BrowserSpeaker();
    const sp: { speak: (t: string, l: Lang) => Promise<void> } = demoNow.on ? (demoS.current ??= new DemoSpeaker(() => mutedRef.current)) : speaker.current;
    const lang: Lang = s.lang;

    (async () => {
      setSpeaking(true);
      let lines: string[];
      if (s.step === "sending") lines = [];
      else if (s.step === "readback" && s.prompt.id === "isRight") lines = readbackLines(s);
      else if (s.step === "department") lines = [say("department", lang, { dept: lang === "hi" ? departmentById(s.departmentId!).hi : departmentById(s.departmentId!).en })];
      else if (s.step === "emergency") lines = [say("emergency", lang), say("emergency", lang)];
      else if (s.step === "waiting" && offlineRef.current) lines = [say("savedOffline", lang)];
      else lines = [say(s.prompt.id, lang, s.prompt.vars)];
      if (s.step === "intro" && !beepAnnounced.current) { lines.push(say("beep", lang)); beepAnnounced.current = true; }
      for (const l of lines) {
        if (cancelled) return;
        if (voiceLangRef.current && ttsRef.current) {
          // English line → the patient's language → spoken by Sarvam; any failure: English with browser voice
          try {
            const { text } = await api<{ text: string }>("/voice/translate", { json: { text: l, target: voiceLangRef.current } });
            if (cancelled) return;
            sarvamS.current ??= new SarvamSpeaker();
            await sarvamS.current.speak(text, voiceLangRef.current);
            continue;
          } catch { if (cancelled) return; setSarvamDown(true); sarvamRef.current = false; ttsRef.current = false; setVoiceLang(null); voiceLangRef.current = null; }
        }
        if (ttsRef.current) {
          sarvamS.current ??= new SarvamSpeaker();
          try { await sarvamS.current.speak(l, lang); continue; }
          catch { if (cancelled) return; setSarvamDown(true); sarvamRef.current = false; ttsRef.current = false; } // browser voice for the rest of the session
        }
        await sp.speak(l, lang);
      }
      setSpeaking(false);
      if (cancelled) return;

      if (s.prompt.id === "clerkWillAsk" || s.step === "department") return rawDispatch({ type: "PROMPT_DONE" });

      if (s.step === "sending") {
        try { await sendDraft(s); if (!cancelled) rawDispatch({ type: "SENT" }); } catch { if (!cancelled) rawDispatch({ type: "HELP" }); }
        return;
      }
      if (s.step === "emergency" || s.step === "help") {
        try { await sendDraft(s); } catch { /* the clerk is told on screen */ }
        if (offlineRef.current && !cancelled) await sp.speak(say("offlineTellStaff", lang), lang);
      }
      if (["done", "declined", "emergency", "help", "waiting"].includes(s.step)) {
        // the screen clears itself for the next patient (no data left on screen: DPIA)
        const wait = s.step === "emergency" ? 60_000 : s.step === "waiting" ? 120_000 : demoNow.on ? 45_000 : 20_000;
        setTimeout(() => { if (!cancelled && stateRef.current.step === s.step) dispatch({ type: "RESET" }); }, wait);
        return;
      }

      if (LISTENING_STEPS.includes(s.step) && browserSttSupported()) {
        beep();
        await new Promise((r) => setTimeout(r, 250));
        if (cancelled) return;
        setListening(true);
        maxLevel.current = 0;
        if (!TEST && !demoNow.on) { const stop = await startClip(); if (cancelled) { void stop(); return; } clipStop.current = stop; }
        const extra = voiceLangRef.current;
        const L = demoNow.on ? demoL.current! : extra && sarvamRef.current
          ? new SarvamListener("/api/voice/stt?mode=translate") // their language in, English text out
          : sarvamRef.current
            ? (sarvamL.current ??= sttKind.current === "wispr" ? new SarvamListener("/api/voice/wispr", true) : new SarvamListener())
            : listener.current;
        if (extra && sarvamRef.current) sarvamL.current = L as SarvamListener;
        L.start((extra ?? lang) as Lang, {
          onInterim: (t) => { setInterim(t); if (demoNow.on) setLevel(0.35 + Math.random() * 0.5); },
          onFinal: (t) => { if (demoNow.on) setLevel(0); endClip(true); setListening(false); setInterim(t); rawDispatch({ type: "HEARD", text: t }); },
          onSilence: () => {
            endClip(false);
            setListening(false);
            // some sound but too faint to recognise: ask them to come closer (K13), then the usual re-prompt
            const faint = !TEST && !demoNow.on && maxLevel.current > 0.02 && maxLevel.current < 0.08;
            if (faint) void sp.speak(say("closer", lang), lang);
            setTimeout(() => !cancelled && rawDispatch({ type: "SILENCE" }), 7000);
          },
          onError: (code) => {
            endClip(false);
            setListening(false);
            if (L !== listener.current && code === "STT_FAILED") {
              // Sarvam failed: switch to browser speech and ask the same question again
              setSarvamDown(true); sarvamRef.current = false; setNudge((n) => n + 1); return;
            }
            setError(code);
          },
        });
      }
    })();
    return () => { cancelled = true; listener.current.stop(); sarvamL.current?.stop(); demoL.current?.stop(); if (clipStop.current) endClip(false); setListening(false); };
  }, [turnKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const promptId = state.step === "waiting" && offline ? "savedOffline" : state.prompt.id in P ? state.prompt.id : "welcome";
  const promptText = state.step === "idle" ? "" : say(promptId as keyof typeof P, state.lang, {
    ...state.prompt.vars,
    dept: state.departmentId ? (state.lang === "hi" ? departmentById(state.departmentId).hi : departmentById(state.departmentId).en) : "",
  });

  const repeat = useCallback(() => { if (demoNow.on) return; listener.current.stop(); speaker.current?.cancel(); sarvamL.current?.stop(); sarvamS.current?.cancel(); setInterim(""); setNudge((n) => n + 1); }, []);
  const finish = useCallback(() => { listener.current.finish(); sarvamL.current?.finish(); }, []);
  const voice: KioskView["voice"] = demo ? "demo" : TEST ? "test" : serverStt ?? "browser";
  const startDemo = useCallback(() => {
    demoNow.on = true;
    setDemo(true);
    demoL.current = new DemoListener();
    dispatch({ type: "START", at: Date.now() });
  }, [dispatch]);
  // /kiosk?demo opened from a click (the launcher button): start straight away; speech needs that click
  useEffect(() => {
    if (demoRequested() && (navigator as any).userActivation?.hasBeenActive) startDemo();
    return () => { demoNow.on = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const chooseExtra = useCallback((code: string) => { setVoiceLang(code); voiceLangRef.current = code; dispatch({ type: "CHOOSE", value: "en" }); }, [dispatch]);

  // show the question in the patient's language too
  useEffect(() => {
    if (!voiceLang || !promptText) return;
    let live = true;
    api<{ text: string }>("/voice/translate", { json: { text: promptText, target: voiceLang } })
      .then((r) => live && setShown({ src: promptText, text: r.text })).catch(() => {});
    return () => { live = false; };
  }, [voiceLang, promptText]);
  const display = voiceLang && shown?.src === promptText ? shown.text : promptText;

  return { state, interim, level, speaking, listening, error, dispatch, promptText: display, repeat, finish, voice, extraLanguagesOn, voiceLang, chooseExtra, offline, demo, startDemo, muted, setMuted };
}
