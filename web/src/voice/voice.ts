import { clauses, type Lang } from "../../../shared/prompts";

// Voice layer (LLD 08_lld_voice_and_queue, D-05): one Listener/Speaker interface, browser speech by default,
// Sarvam through the server when a key is set (T040).

export type VoiceErrorCode = "STT_UNSUPPORTED" | "MIC_DENIED" | "STT_FAILED" | "NO_SPEECH";

export interface ListenHandlers {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onSilence: () => void; // nothing was said
  onError: (code: VoiceErrorCode) => void;
}

export interface Listener {
  start(lang: Lang, h: ListenHandlers): void;
  stop(): void;
}

export interface Speaker {
  speak(text: string, lang: Lang): Promise<void>;
  cancel(): void;
}

const BCP47: Record<Lang, string> = { hi: "hi-IN", en: "en-IN" };

// ---------------------------------------------------------------- browser speech recognition
type SR = any;
const SRClass: SR | undefined = typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;

export const browserSttSupported = () => !!SRClass;

export class BrowserListener implements Listener {
  private rec: SR | null = null;
  private done = false;

  start(lang: Lang, h: ListenHandlers) {
    if (!SRClass) return h.onError("STT_UNSUPPORTED");
    this.stop();
    const rec = new SRClass();
    this.rec = rec;
    this.done = false;
    rec.lang = BCP47[lang];
    rec.interimResults = true;
    rec.continuous = false; // one answer per turn; ends after the speaker pauses
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (ev: any) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) finalText += r[0].transcript + " ";
        else interim += r[0].transcript;
      }
      h.onInterim?.((finalText + interim).trim());
    };
    rec.onerror = (ev: any) => {
      if (this.done) return;
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { this.done = true; h.onError("MIC_DENIED"); }
      else if (ev.error === "no-speech") { this.done = true; h.onSilence(); }
      else if (ev.error !== "aborted") { this.done = true; h.onError("STT_FAILED"); }
    };
    rec.onend = () => {
      if (this.done) return;
      this.done = true;
      const t = finalText.trim();
      if (t) h.onFinal(t);
      else h.onSilence();
    };
    try { rec.start(); } catch { this.done = true; h.onError("STT_FAILED"); }
  }

  /** End the turn now and keep what was heard (the patient tapped "stop"). */
  finish() {
    try { this.rec?.stop(); } catch { /* not running */ }
  }

  stop() {
    if (this.rec) {
      this.done = true;
      try { this.rec.abort(); } catch { /* already stopped */ }
      this.rec = null;
    }
  }
}

// ---------------------------------------------------------------- browser speech synthesis
function pickVoice(lang: Lang): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const want = BCP47[lang].toLowerCase();
  return (
    voices.find((v) => v.lang.toLowerCase() === want && /google/i.test(v.name)) ||
    voices.find((v) => v.lang.toLowerCase() === want) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(lang))
  );
}

export class BrowserSpeaker implements Speaker {
  private cancelled = false;

  constructor() {
    // Chrome loads voices asynchronously; touching the list early warms it up.
    window.speechSynthesis?.getVoices();
  }

  async speak(text: string, lang: Lang) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    this.cancelled = false;
    synth.cancel();
    // Short clauses (lesson CP-LL-001) also avoid Chrome's cut-off on long utterances.
    for (const part of clauses(text)) {
      if (this.cancelled) return;
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(part);
        u.lang = BCP47[lang];
        const v = pickVoice(lang);
        if (v) u.voice = v;
        u.rate = 0.92; // a little slower for older listeners
        u.onend = () => resolve();
        u.onerror = () => resolve();
        synth.speak(u);
        setTimeout(resolve, 12_000); // never hang the kiosk on a stuck utterance
      });
    }
  }

  cancel() {
    this.cancelled = true;
    window.speechSynthesis?.cancel();
  }
}

// ---------------------------------------------------------------- beep + input level (both modes)
let audioCtx: AudioContext | null = null;
const ctx = () => (audioCtx ??= new AudioContext());

/** A short, soft tone that tells the patient "speak now" (research/23: announce the beep, then beep). */
export function beep() {
  try {
    const c = ctx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, c.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.18);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + 0.2);
  } catch { /* audio not allowed yet */ }
}

/** Live microphone level 0..1 for the meter and the "come closer" hint. Returns a stop function. */
export async function watchLevel(onLevel: (level: number) => void): Promise<() => void> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return () => {};
  }
  const c = ctx();
  const src = c.createMediaStreamSource(stream);
  const an = c.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  let raf = 0;
  const tick = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(raf);
    src.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };
}

// ---------------------------------------------------------------- test mode (?test=1): scripted voice for e2e (T031)
/** Takes transcripts from window.__parchiHear(text) instead of the mic; never used unless the URL asks for it. */
export class FakeListener implements Listener {
  private h: ListenHandlers | null = null;
  constructor() {
    (window as any).__parchiHear = (text: string) => { const h = this.h; this.h = null; if (!h) return false; if (text) { h.onInterim?.(text); h.onFinal(text); } else h.onSilence(); return true; };
    (window as any).__parchiListening = () => !!this.h;
  }
  start(_lang: Lang, h: ListenHandlers) { this.h = h; }
  stop() { this.h = null; }
  finish() { /* nothing buffered */ }
}

/** Silent speaker for test mode: records lines instead of speaking. */
export class FakeSpeaker implements Speaker {
  constructor() { (window as any).__parchiSaid = []; }
  async speak(text: string) { (window as any).__parchiSaid.push(text); await new Promise((r) => setTimeout(r, 20)); }
  cancel() {}
}

export const testMode = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("test");
