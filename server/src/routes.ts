import { Router, type Request, type Response, type NextFunction } from "express";
import { Registry } from "./service.js";
import { EventHub } from "./events.js";
import { AppError } from "./errors.js";
import { config } from "./config.js";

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

export function apiRoutes(reg: Registry, hub: EventHub, opts: { draftsPerMinute?: number } = {}) {
  const r = Router();
  const broadcastQueue = () => {
    hub.emit("queue.updated", reg.queue());
    hub.emit("stats.updated", reg.stats());
  };

  r.get("/events", hub.handler);

  r.get("/drafts", (_req, res) => res.json(reg.openDrafts()));

  r.post("/drafts", rateLimit(opts.draftsPerMinute ?? config.draftsPerMinute), (req, res) => {
    const { draft, created } = reg.createDraft(req.body);
    if (created) {
      hub.emit(draft.status === "emergency" ? "draft.redflag" : "draft.created", draft);
      hub.emit("stats.updated", reg.stats());
    }
    res.status(created ? 201 : 200).json(draft);
  });

  r.get("/drafts/:id", (req, res) => res.json(reg.get(req.params.id)));

  r.patch("/drafts/:id", (req, res) => {
    const d = reg.update(req.params.id, req.body ?? {});
    hub.emit("draft.updated", d);
    res.json(d);
  });

  r.post("/drafts/:id/verify", (req, res) => {
    const { encounter, created } = reg.verify(req.params.id);
    if (created) {
      hub.emit("token.assigned", { draftId: encounter.draftId, token: encounter.token, room: encounter.room, department: encounter.department, name: encounter.patient.patient.name });
      hub.emit("draft.updated", reg.get(req.params.id));
      broadcastQueue();
    }
    res.json(encounter);
  });

  r.post("/drafts/:id/reject", (req, res) => {
    const d = reg.reject(req.params.id, String(req.body?.reason ?? ""));
    hub.emit("draft.rejected", d);
    res.json(d);
  });

  r.get("/queue", (_req, res) => res.json(reg.queue()));

  r.post("/queue/:departmentId/next", (req, res) => {
    const called = reg.callNext(req.params.departmentId);
    broadcastQueue();
    res.json(called);
  });

  r.get("/stats", (_req, res) => res.json(reg.stats()));

  // Sarvam proxies arrive in T040; without a key they answer KEY_NOT_SET so the kiosk stays on browser voice.
  r.post("/voice/stt", (_req, _res, next) => next(config.sarvamKey ? new AppError("INTERNAL", "Not ready yet.") : new AppError("KEY_NOT_SET", "Sarvam key is not set; using browser voice.")));
  r.post("/voice/tts", (_req, _res, next) => next(config.sarvamKey ? new AppError("INTERNAL", "Not ready yet.") : new AppError("KEY_NOT_SET", "Sarvam key is not set; using browser voice.")));

  r.use((_req, _res, next) => next(new AppError("NOT_FOUND", "No such API route.")));
  return r;
}
