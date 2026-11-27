// Patient answer audio for the clerk's replay (PRD C2, compliance C-03).
// RAM only: never written to disk or the database. A draft's clips are deleted when the clerk verifies or rejects it,
// after 30 minutes, or when the server restarts. Bounded so a misbehaving kiosk cannot fill memory.

export interface Clip { data: Buffer; mime: string }

export const AUDIO_LIMITS = { clipsPerDraft: 8, bytesPerClip: 1_000_000, totalBytes: 64_000_000, ttlMs: 30 * 60_000 };

export class AudioStore {
  private m = new Map<string, { clips: Clip[]; expires: number }>();
  private timer: NodeJS.Timeout;

  constructor(private now: () => number = Date.now) {
    this.timer = setInterval(() => this.sweep(), 60_000);
    this.timer.unref();
  }

  private bytes() {
    let n = 0;
    for (const e of this.m.values()) for (const c of e.clips) n += c.data.length;
    return n;
  }

  /** Returns the clip's index, or null when a limit is reached (the clerk still has the text). */
  add(draftId: string, clip: Clip): number | null {
    this.sweep();
    if (clip.data.length > AUDIO_LIMITS.bytesPerClip) return null;
    const e = this.m.get(draftId) ?? { clips: [], expires: this.now() + AUDIO_LIMITS.ttlMs };
    if (e.clips.length >= AUDIO_LIMITS.clipsPerDraft) return null;
    if (this.bytes() + clip.data.length > AUDIO_LIMITS.totalBytes) return null;
    e.clips.push(clip);
    this.m.set(draftId, e);
    return e.clips.length - 1;
  }

  count(draftId: string) {
    const e = this.m.get(draftId);
    return e && e.expires > this.now() ? e.clips.length : 0;
  }

  get(draftId: string, i: number): Clip | null {
    const e = this.m.get(draftId);
    if (!e || e.expires <= this.now()) return null;
    return e.clips[i] ?? null;
  }

  delete(draftId: string) { this.m.delete(draftId); }

  sweep() { const t = this.now(); for (const [k, e] of this.m) if (e.expires <= t) this.m.delete(k); }

  close() { clearInterval(this.timer); this.m.clear(); }
}
