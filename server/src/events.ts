import type { Request, Response } from "express";
import { appendEvent, type DB } from "./db.js";

// Server-Sent Events hub (D-04): one stream, numbered events, a snapshot on (re)connect, a ping every 15 s.

export type EventType =
  | "snapshot" | "draft.created" | "draft.redflag" | "draft.updated" | "draft.rejected"
  | "token.assigned" | "queue.updated" | "stats.updated" | "ping";

/** What a viewer without the clerk PIN may see (only matters when CLERK_PIN is set): the queue, the numbers,
 *  and token calls without names. Patient drafts go to the clerk only. */
const PUBLIC: Partial<Record<EventType, (p: any) => unknown>> = {
  "queue.updated": (p) => p,
  "stats.updated": (p) => p,
  "token.assigned": ({ name: _name, ...rest }) => rest, // the kiosk matches its own draftId; the name stays with the clerk
  ping: (p) => p,
};

type Snapshot = { drafts: unknown[] } & Record<string, unknown>;

export class EventHub {
  /** each open stream, and whether it may see patient details (always true when no clerk PIN is set) */
  private clients = new Map<Response, boolean>();
  private timer: NodeJS.Timeout;

  constructor(private db: DB, private snapshot: () => Snapshot, private isClerk: (req: Request) => boolean = () => true) {
    this.timer = setInterval(() => this.broadcast("ping", { at: Date.now() }), 15_000);
    this.timer.unref();
  }

  /** Persist (for audit + resume) and broadcast. */
  emit(type: EventType, payload: unknown) {
    const id = appendEvent(this.db, type, payload);
    this.broadcast(type, payload, `id: ${id}\n`);
  }

  private broadcast(type: EventType, payload: unknown, head = "") {
    const full = JSON.stringify(payload);
    const redact = PUBLIC[type];
    const pub = redact ? JSON.stringify(redact(payload)) : null;
    for (const [res, clerk] of this.clients) {
      const data = clerk ? full : pub;
      if (data !== null) res.write(`${head}event: ${type}\ndata: ${data}\n\n`);
    }
  }

  handler = (req: Request, res: Response) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 2000\n\n");
    // Whether this is a first connect or a resume, the client gets the full current state (drafts: clerk only).
    const clerk = this.isClerk(req);
    const snap = this.snapshot();
    res.write(`event: snapshot\ndata: ${JSON.stringify(clerk ? snap : { ...snap, drafts: [] })}\n\n`);
    this.clients.set(res, clerk);
    req.on("close", () => this.clients.delete(res));
  };

  close() {
    clearInterval(this.timer);
    for (const res of this.clients.keys()) res.end();
    this.clients.clear();
  }
}
