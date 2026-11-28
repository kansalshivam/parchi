import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { config, publicConfig } from "./config.js";
import { errorHandler } from "./errors.js";
import { openDb, type DB } from "./db.js";
import { Registry } from "./service.js";
import { EventHub } from "./events.js";
import { apiRoutes, type RouteOptions } from "./routes.js";
import { seedDemo, keepDemoSeeded } from "./seed.js";
import { AudioStore } from "./audio.js";
import { clerkAuth } from "./clerk-auth.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// Built web app: dist/web (works from server/src in dev via tsx and from server/dist/server/src in production).
const webDir = [path.resolve(here, "../../dist/web"), path.resolve(here, "../../../../dist/web")].find((p) =>
  fs.existsSync(path.join(p, "index.html")),
);

export function createApp(db: DB = openDb(path.join(config.dataDir, "parchi.db")), opts: RouteOptions & { seed?: boolean; clerkPin?: string } = {}) {
  const app = express();
  app.locals.db = db;
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  const auth = clerkAuth(opts.clerkPin ?? config.clerkPin);
  app.get("/api/config", (_req, res) => {
    res.json({ ...publicConfig(), clerkPin: auth.on });
  });

  const registry = new Registry(db);
  const audio = opts.audio ?? new AudioStore();
  const hub = new EventHub(db, () => ({ drafts: registry.openDrafts().map((d) => ({ ...d, audioClips: audio.count(d.id) })), queue: registry.queue(), stats: registry.stats(), config: { ...publicConfig(), clerkPin: auth.on } }), auth.isClerk);
  app.locals.registry = registry;
  if (opts.seed) { seedDemo(db, registry); keepDemoSeeded(db, registry); }
  app.locals.hub = hub;
  app.locals.audio = audio;
  app.use("/api", apiRoutes(registry, hub, { ...opts, audio, auth }));

  if (webDir) {
    app.use(express.static(webDir, { index: false, maxAge: "1h" }));
    // Client-side routes (/kiosk, /clerk, /queue, /dashboard) all serve the app shell.
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(webDir, "index.html")));
  }
  app.use(errorHandler);
  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  createApp(undefined, { seed: process.env.SEED_DEMO !== "0" }).listen(config.port, () => {
    console.log(`Parchi is running on http://localhost:${config.port}  (voice: ${publicConfig().stt})`);
  });
}
