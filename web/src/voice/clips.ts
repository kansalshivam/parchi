// Records each spoken answer so the clerk can replay it (PRD C2). Clips stay in this tab's memory until the
// draft is sent, then go to the server's RAM-only store; nothing is saved to disk on either side.

export const MAX_CLIPS = 8;

/** Start recording one answer. Call the returned function to stop; it resolves to the clip (or null). */
export async function startClip(maxMs = 15_000): Promise<() => Promise<Blob | null>> {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return async () => null;
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
  catch { return async () => null; }
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 24_000 } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start(500);
  const cap = setTimeout(() => { try { rec.stop(); } catch { /* stopped */ } }, maxMs);
  return () => new Promise<Blob | null>((resolve) => {
    clearTimeout(cap);
    const done = () => { stream.getTracks().forEach((t) => t.stop()); resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || "audio/webm" }) : null); };
    if (rec.state === "inactive") return done();
    rec.onstop = done;
    try { rec.stop(); } catch { done(); }
  });
}

/** Test mode: a short silent WAV stands in for the patient's voice, so the replay path can be tested end to end. */
export function silentWav(ms = 300): Blob {
  const rate = 8000, n = Math.round((rate * ms) / 1000);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, n * 2, true);
  return new Blob([buf], { type: "audio/wav" });
}

/** Send the clips after the draft exists; failures are ignored (the clerk still has the text). */
export async function uploadClips(draftId: string, clips: Blob[]) {
  for (const c of clips.slice(-MAX_CLIPS)) {
    try { await fetch(`/api/drafts/${draftId}/audio`, { method: "POST", headers: { "content-type": c.type || "audio/webm" }, body: c }); }
    catch { /* text is enough */ }
  }
}
