import type { Request, Response } from "express";
import { appendEvent, type DB } from "./db.js";

// Server-Sent Events hub (D-04): one stream, numbered events, a snapshot on (re)connect, a ping every 15 s.

export type EventType =
  | "snapshot" | "draft.created" | "draft.redflag" | "draft.updated" | "draft.rejected"
  | "token.assigned" | "queue.updated" | "stats.updated" | "ping";

export class EventHub {
  private clients = new Set<Response>();
  private timer: NodeJS.Timeout;

  constructor(private db: DB, private snapshot: () => unknown) {
    this.timer = setInterval(() => this.send("ping", { at: Date.now() }, false), 15_000);
    this.timer.unref();
  }

  /** Persist (for audit + resume) and broadcast. */
  emit(type: EventType, payload: unknown) {
    const id = appendEvent(this.db, type, payload);
    for (const res of this.clients) res.write(`id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
  }

  private send(type: EventType, payload: unknown, persist: boolean) {
    if (persist) return this.emit(type, payload);
    for (const res of this.clients) res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
  }

  handler = (req: Request, res: Response) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 2000\n\n");
    // Whether this is a first connect or a resume, the client gets the full current state.
    res.write(`event: snapshot\ndata: ${JSON.stringify(this.snapshot())}\n\n`);
    this.clients.add(res);
    req.on("close", () => this.clients.delete(res));
  };

  close() {
    clearInterval(this.timer);
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}
