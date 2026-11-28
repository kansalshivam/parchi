import express, { Router, type Request, type Response, type NextFunction } from "express";
import { Registry } from "./service.js";
import { EventHub } from "./events.js";
import { AppError } from "./errors.js";
import { config } from "./config.js";
import { kolkataDay } from "./db.js";
import { sarvamStt, sarvamTts, sarvamTranslate, sarvamCode, TtsCache, DailyCap } from "./sarvam.js";
import { AudioStore, AUDIO_LIMITS } from "./audio.js";
import { wisprStt, isPcm16Wav16k } from "./wispr.js";
import { toFhirBundle } from "./fhir.js";
import { clerkAuth, type ClerkAuth } from "./clerk-auth.js";
import type { Draft } from "./service.js";
import { KEYTERMS } from "../../shared/village-list.js";

/** Small fixed-window rate limiter per client IP (threat model: DoS / credit burn). */
function rateLimit(perMinute: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = req.ip ?? "?";
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) hits.set(key, { n: 1, reset: now + 60_000 });
    else if (++h.n > perMinute) return next(new AppError("RATE_LIMITED", "Too many requests. Please wait a minute."));
    next();
  };
}

export interface RouteOptions { audio?: AudioStore; wisprKey?: string; draftsPerMinute?: number; sarvamKey?: string; fetchImpl?: typeof fetch; sarvamDailyCap?: number; auth?: ClerkAuth }

export function apiRoutes(reg: Registry, hub: EventHub, opts: RouteOptions = {}) {
  const r = Router();
  const audio = opts.audio ?? new AudioStore();
  /** Drafts carry how many audio clips the clerk can replay (the audio itself stays in RAM). */
  const withAudio = (d: Draft) => ({ ...d, audioClips: audio.count(d.id) });
  const broadcastQueue = () => {
    hub.emit("queue.updated", reg.queue());
    hub.emit("stats.updated", reg.stats());
  };

  r.get("/events", hub.handler);

  // Clerk PIN (optional): routes that show or change patient details go through `clerk`
  const auth = opts.auth ?? clerkAuth("");
  const clerk = auth.require;
  r.get("/clerk/me", auth.me);
  r.post("/clerk/login", rateLimit(10), auth.login); // 10 tries a minute per device, so a PIN cannot be walked quickly
  r.post("/clerk/logout", auth.logout);

  r.get("/drafts", clerk, (_req, res) => res.json(reg.openDrafts().map(withAudio)));

  r.post("/drafts", rateLimit(opts.draftsPerMinute ?? config.draftsPerMinute), (req, res) => {
    const { draft, created } = reg.createDraft(req.body);
    if (created) {
      hub.emit(draft.status === "emergency" ? "draft.redflag" : "draft.created", draft);
      hub.emit("stats.updated", reg.stats());
    }
    res.status(created ? 201 : 200).json(draft);
  });

  r.get("/drafts/:id", clerk, (req, res) => res.json(withAudio(reg.get(String(req.params.id)))));

  // The patient's spoken answers, for the clerk's replay (PRD C2). RAM only, see audio.ts.
  r.post("/drafts/:id/audio", rateLimit(120), express.raw({ type: ["audio/*", "application/octet-stream"], limit: AUDIO_LIMITS.bytesPerClip }), (req, res, next) => {
    try {
      const d = reg.get(String(req.params.id));
      if (d.status !== "pending" && d.status !== "emergency") throw new AppError("CONFLICT", "This registration is already closed.");
      const data = req.body as Buffer;
      if (!Buffer.isBuffer(data) || data.length < 44) throw new AppError("VALIDATION", "Send the audio clip as the request body.");
      const mime = String(req.headers["content-type"] ?? "audio/webm").split(";")[0];
      const index = audio.add(d.id, { data, mime });
      if (index === null) throw new AppError("RATE_LIMITED", "Audio limit reached for this registration; the text is still there.");
      hub.emit("draft.updated", withAudio(d));
      res.status(201).json({ index });
    } catch (e) { next(e); }
  });

  r.get("/drafts/:id/audio/:n", clerk, (req, res, next) => {
    const clip = audio.get(String(req.params.id), Number(req.params.n));
    if (!clip) return next(new AppError("NOT_FOUND", "No audio (it is deleted after printing or 30 minutes)."));
    res.setHeader("Content-Type", clip.mime);
    res.setHeader("Cache-Control", "no-store");
    res.send(clip.data);
  });

  r.patch("/drafts/:id", clerk, (req, res) => {
    const d = reg.update(String(req.params.id), req.body ?? {});
    hub.emit("draft.updated", withAudio(d));
    res.json(withAudio(d));
  });

  r.post("/drafts/:id/verify", clerk, (req, res) => {
    const { encounter, created } = reg.verify(String(req.params.id));
    audio.delete(String(req.params.id)); // printed: the audio is no longer needed
    if (created) {
      hub.emit("token.assigned", { draftId: encounter.draftId, token: encounter.token, room: encounter.room, department: encounter.department, name: encounter.patient.patient.name });
      hub.emit("draft.updated", reg.get(String(req.params.id)));
      broadcastQueue();
    }
    res.json(encounter);
  });

  r.post("/drafts/:id/reject", clerk, (req, res) => {
    const d = reg.reject(String(req.params.id), String(req.body?.reason ?? ""));
    audio.delete(String(req.params.id));
    hub.emit("draft.rejected", d);
    res.json(d);
  });

  // Hospital-system export: FHIR R4-shaped Bundle (Organization + Patient + Encounter) of one verified registration
  r.get("/encounters/:id/fhir", clerk, (req, res) => {
    const bundle = toFhirBundle({ ...reg.exportInput(String(req.params.id)), hospital: config.hospital });
    res.setHeader("Content-Type", "application/fhir+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    if (req.query.download !== undefined) res.setHeader("Content-Disposition", `attachment; filename="parchi-${bundle.id}.fhir.json"`);
    res.send(JSON.stringify(bundle, null, 2));
  });

  r.get("/queue", (_req, res) => res.json(reg.queue()));

  r.post("/queue/:departmentId/next", clerk, (req, res) => {
    const called = reg.callNext(String(req.params.departmentId));
    broadcastQueue();
    res.json(called);
  });

  r.get("/stats", (_req, res) => res.json(reg.stats()));

  // Sarvam voice (T040). Without a key both routes answer 501 KEY_NOT_SET and the kiosk stays on browser voice.
  const key = opts.sarvamKey ?? config.sarvamKey;
  const sarvam = { key, ttsModel: config.sarvamTtsModel, ttsSpeaker: config.sarvamTtsSpeaker, fetchImpl: opts.fetchImpl };
  const cache = new TtsCache();
  const cap = new DailyCap(opts.sarvamDailyCap ?? config.sarvamDailyCap);
  const needKey = (_req: Request, _res: Response, next: NextFunction) => {
    if (!key) return next(new AppError("KEY_NOT_SET", "Sarvam key is not set; using browser voice."));
    if (!cap.take(kolkataDay(Date.now()))) return next(new AppError("RATE_LIMITED", "Today's Sarvam limit is used up; using browser voice."));
    next();
  };
  const keyterms = KEYTERMS; // ≤ 50 (Sarvam limit): towns + tehsil seats; the full list is matched after recognition

  r.post("/voice/stt", rateLimit(60), needKey, express.raw({ type: ["audio/*", "application/octet-stream"], limit: "2mb" }), async (req, res, next) => {
    try {
      const audio = req.body as Buffer;
      if (!Buffer.isBuffer(audio) || audio.length < 200) throw new AppError("VALIDATION", "Send the recorded audio as the request body.");
      const lang = String(req.query.lang ?? "");
      const mode = req.query.mode === "translate" ? "translate" : "codemix";
      res.json(await sarvamStt(sarvam, audio, String(req.headers["content-type"] ?? "audio/webm").split(";")[0], lang, keyterms, mode));
    } catch (e) { next(e); }
  });

  // Wispr Flow speech-to-text (optional premium). 16 kHz PCM16 WAV in, text out; 501 KEY_NOT_SET without a key.
  const wisprKey = opts.wisprKey ?? config.wisprKey;
  const wisprCap = new DailyCap(opts.sarvamDailyCap ?? config.sarvamDailyCap);
  r.post("/voice/wispr", rateLimit(60), (_req, _res, next) => {
    if (!wisprKey) return next(new AppError("KEY_NOT_SET", "Wispr key is not set; using browser voice."));
    if (!wisprCap.take(kolkataDay(Date.now()))) return next(new AppError("RATE_LIMITED", "Today's Wispr limit is used up; using browser voice."));
    next();
  }, express.raw({ type: ["audio/*", "application/octet-stream"], limit: "4mb" }), async (req, res, next) => {
    try {
      const wav = req.body as Buffer;
      if (!Buffer.isBuffer(wav) || !isPcm16Wav16k(wav)) throw new AppError("VALIDATION", "Send 16 kHz 16-bit PCM WAV.");
      res.json(await wisprStt({ key: wisprKey, fetchImpl: opts.fetchImpl }, wav, String(req.query.lang ?? ""), keyterms));
    } catch (e) { next(e); }
  });

  // Kiosk lines in more Indian languages (PRD K2, Sarvam mode only), cached so each line is paid for once.
  const tcache = new TtsCache(600);
  r.post("/voice/translate", rateLimit(240), async (req, res, next) => {
    try {
      const text = String(req.body?.text ?? "").trim();
      const target = sarvamCode(String(req.body?.target ?? ""), "");
      if (!text || text.length > 600 || !target) throw new AppError("VALIDATION", "Give text (≤ 600 characters) and a target language like ta-IN.");
      if (target === "en-IN") return res.json({ text });
      const k = `${target}|${text}`;
      const hit = tcache.get(k);
      if (hit) return res.json({ text: hit, cached: true });
      await new Promise<void>((ok, bad) => needKey(req, res, (e?: unknown) => (e ? bad(e) : ok())));
      const out = await sarvamTranslate(sarvam, text, target);
      tcache.set(k, out);
      res.json({ text: out, cached: false });
    } catch (e) { next(e); }
  });

  r.post("/voice/tts", rateLimit(120), async (req, res, next) => {
    try {
      const text = String(req.body?.text ?? "").trim();
      const lang = sarvamCode(String(req.body?.lang ?? "hi"));
      if (!text || text.length > 600) throw new AppError("VALIDATION", "Text must be 1 to 600 characters.");
      const k = `${lang}|${text}`;
      const hit = cache.get(k);
      if (hit) return res.json({ audio: hit, cached: true });
      await new Promise<void>((ok, bad) => needKey(req, res, (e?: unknown) => (e ? bad(e) : ok())));
      const audio = await sarvamTts(sarvam, text, lang);
      cache.set(k, audio);
      res.json({ audio, cached: false });
    } catch (e) { next(e); }
  });

  r.use((_req, _res, next) => next(new AppError("NOT_FOUND", "No such API route.")));
  return r;
}
