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

// ---------------------------------------------------------------- judge demo: a scripted patient (no microphone)
/** The demo patient (Kamla Devi, 62). One line per listening turn, in the order the real kiosk asks.
 *  The fourth line is "misheard" on purpose (कमल for कमला) so the demo shows a spoken correction. */
export const DEMO_SCRIPT = [
  "हिंदी",
  "हाँ",
  "नहीं",
  "मेरा नाम कमल देवी है, उम्र बासठ साल, गाँव पथरदेवा, तीन दिन से पेट में दर्द और उल्टी हो रही है",
  "नाम कमल देवी नहीं, कमला देवी",
  "हाँ सही है",
  "पहला",
];

/** Plays DEMO_SCRIPT as if heard: a short pause, the words appear one by one (as interim text), then the final line.
 *  The rest of the kiosk cannot tell it from a microphone, so the demo runs the real flow unchanged. */
export class DemoListener implements Listener {
  private i = 0;
  private timers: number[] = [];
  constructor(private script: string[] = DEMO_SCRIPT, private pace = 1) {}
  get finished() { return this.i >= this.script.length; }
  start(_lang: Lang, h: ListenHandlers) {
    this.stop();
    const line = this.script[this.i++];
    if (line === undefined) return; // script over: the kiosk just waits (the clerk side finishes the demo)
    const words = line.split(" ");
    const first = 900 * this.pace;
    const step = Math.min(260, 2600 / words.length) * this.pace;
    words.forEach((_, k) => this.timers.push(window.setTimeout(() => h.onInterim?.(words.slice(0, k + 1).join(" ")), first + k * step)));
    this.timers.push(window.setTimeout(() => h.onFinal(line), first + words.length * step + 400 * this.pace));
  }
  stop() { this.timers.forEach((t) => clearTimeout(t)); this.timers = []; }
  finish() { /* scripted */ }
}

/** Demo voice: the browser's real speech, or (sound off) a pause as long as the line would take, so the
 *  captions stay readable. Every line is also recorded in window.__parchiSaid for the e2e check. */
export class DemoSpeaker implements Speaker {
  private real = new BrowserSpeaker();
  private timer = 0;
  private wake: (() => void) | null = null;
  constructor(public muted: () => boolean) { (window as any).__parchiSaid = []; }
  async speak(text: string, lang: Lang) {
    (window as any).__parchiSaid.push(text);
    if (!this.muted() && window.speechSynthesis) {
      const t0 = Date.now();
      await this.real.speak(text, lang);
      if (Date.now() - t0 > 150) return; // it really spoke
      // no voice installed or speech blocked: fall through to a silent pause of the same length
    }
    await new Promise<void>((r) => { this.wake = r; this.timer = window.setTimeout(r, Math.min(5000, 500 + text.length * 45)); });
  }
  cancel() { this.real.cancel(); clearTimeout(this.timer); this.wake?.(); this.wake = null; }
}

// ---------------------------------------------------------------- Sarvam (server proxy, T040)
/**
 * Records one answer with MediaRecorder and sends it to /api/voice/stt (Saaras v4, codemix).
 * End of speech comes from the live input level: speech starts above ~0.08, ends after 1.2 s below ~0.04.
 */
export class SarvamListener implements Listener {
  private stopFn: (() => void) | null = null;
  private finishFn: (() => void) | null = null;

  /** endpoint: /api/voice/stt (Sarvam) or /api/voice/wispr (Wispr, which needs 16 kHz PCM WAV) */
  constructor(private endpoint = "/api/voice/stt", private wav16k = false) {}

  start(lang: Lang, h: ListenHandlers) {
    this.stop();
    let cancelled = false;
    this.stopFn = () => { cancelled = true; };
    (async () => {
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
      catch { return h.onError("MIC_DENIED"); }
      if (cancelled) return stream.getTracks().forEach((t) => t.stop());
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const c = ctx();
      const src = c.createMediaStreamSource(stream);
      const an = c.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const t0 = performance.now();
      let spokeAt = 0, quietSince = 0, raf = 0, ended = false;
      const end = (send: boolean) => {
        if (ended) return;
        ended = true;
        cancelAnimationFrame(raf);
        rec.onstop = async () => {
          src.disconnect();
          stream.getTracks().forEach((t) => t.stop());
          if (cancelled || !send) return;
          if (!spokeAt) return h.onSilence();
          h.onInterim?.("…");
          try {
            const recorded = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
            const blob = this.wav16k ? await toWav16k(recorded) : recorded;
            const res = await fetch(`${this.endpoint}${this.endpoint.includes("?") ? "&" : "?"}lang=${lang}`, { method: "POST", headers: { "content-type": blob.type }, body: blob });
            if (cancelled) return;
            if (!res.ok) return h.onError("STT_FAILED");
            const { text } = (await res.json()) as { text: string };
            if (text) h.onFinal(text); else h.onSilence();
          } catch { if (!cancelled) h.onError("STT_FAILED"); }
        };
        try { rec.stop(); } catch { /* already stopped */ }
      };
      this.stopFn = () => { cancelled = true; end(false); };
      this.finishFn = () => end(true);
      rec.start(250);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        const now = performance.now();
        if (level > 0.08) { spokeAt ||= now; quietSince = 0; }
        else if (spokeAt && level < 0.04) quietSince ||= now;
        if (!spokeAt && now - t0 > 7000) return end(true); // nothing said
        if (spokeAt && quietSince && now - quietSince > 1200) return end(true); // finished speaking
        if (now - t0 > 15000) return end(true); // REST clips stay well under 30 s
        raf = requestAnimationFrame(tick);
      };
      tick();
    })();
  }

  finish() { this.finishFn?.(); }

  stop() { this.stopFn?.(); this.stopFn = null; this.finishFn = null; }
}

/** Speaks through /api/voice/tts (Bulbul). Throws on any failure so the caller can fall back to browser voice. */
export class SarvamSpeaker implements Speaker {
  private audio: HTMLAudioElement | null = null;
  private cancelled = false;

  /** lang: "hi", "en" or a Sarvam code such as "ta-IN" */
  async speak(text: string, lang: Lang | string) {
    this.cancelled = false;
    const res = await fetch("/api/voice/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, lang }) });
    if (!res.ok) throw new Error(`tts ${res.status}`);
    const { audio } = (await res.json()) as { audio: string };
    if (this.cancelled) return;
    await new Promise<void>((resolve, reject) => {
      const a = new Audio(`data:audio/wav;base64,${audio}`);
      this.audio = a;
      a.onended = () => resolve();
      a.onerror = () => reject(new Error("playback"));
      a.play().catch(reject);
      setTimeout(resolve, 20_000);
    });
  }

  cancel() { this.cancelled = true; this.audio?.pause(); this.audio = null; }
}

/** Decode any recorded clip and re-encode it as 16 kHz mono 16-bit PCM WAV (what the Wispr API accepts). */
export async function toWav16k(blob: Blob): Promise<Blob> {
  const decoded = await ctx().decodeAudioData(await blob.arrayBuffer());
  const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
  const off = new OfflineAudioContext(1, frames, 16000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o: number, t: string) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); out.setUint32(4, 36 + pcm.length * 2, true); w(8, "WAVE"); w(12, "fmt "); out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true); out.setUint32(28, 32000, true);
  out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, "data"); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([out.buffer], { type: "audio/wav" });
}
