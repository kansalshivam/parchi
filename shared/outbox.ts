// Kiosk outbox (PRD rule 8: works when the network drops). A draft that could not be sent is kept on the
// kiosk (text only, never audio) and sent again with the SAME clientId, so the server's idempotent
// POST /drafts can never create it twice. It is deleted as soon as the server has it, or after MAX_AGE_MS.

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface Pending {
  clientId: string;
  body: unknown;
  savedAt: number;
  tries: number;
}

export const OUTBOX_KEY = "parchi.outbox.v1";
export const MAX_ITEMS = 50;
/** A registration older than a working day is no use to the counter; drop it rather than keep personal data. */
export const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function loadOutbox(kv: KV, now = Date.now()): Pending[] {
  let raw: unknown;
  try { raw = JSON.parse(kv.getItem(OUTBOX_KEY) ?? "[]"); } catch { raw = []; }
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is Pending =>
    !!p && typeof p.clientId === "string" && typeof p.savedAt === "number" && now - p.savedAt < MAX_AGE_MS);
}

function save(kv: KV, items: Pending[]) {
  if (items.length) kv.setItem(OUTBOX_KEY, JSON.stringify(items));
  else kv.removeItem(OUTBOX_KEY);
}

/** Keep a draft for later. The same clientId is stored once (the newest body wins). Oldest dropped past MAX_ITEMS. */
export function addToOutbox(kv: KV, clientId: string, body: unknown, now = Date.now()): Pending[] {
  const items = loadOutbox(kv, now).filter((p) => p.clientId !== clientId);
  items.push({ clientId, body, savedAt: now, tries: 0 });
  const kept = items.slice(-MAX_ITEMS);
  save(kv, kept);
  return kept;
}

export function removeFromOutbox(kv: KV, clientId: string, now = Date.now()): void {
  save(kv, loadOutbox(kv, now).filter((p) => p.clientId !== clientId));
}

/** Errors that will never succeed on retry (the server refused the content), as opposed to "could not reach it". */
export function isPermanent(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "VALIDATION" || code === "NOT_FOUND" || code === "CONFLICT";
}

export interface FlushResult { sent: Array<{ clientId: string; id: string }>; dropped: string[]; left: number }

/** Send everything waiting, oldest first. Stops at the first network failure (the rest would fail too). */
export async function flushOutbox(kv: KV, send: (body: unknown) => Promise<{ id: string }>, now = Date.now()): Promise<FlushResult> {
  const out: FlushResult = { sent: [], dropped: [], left: 0 };
  const items = loadOutbox(kv, now);
  for (let i = 0; i < items.length; i++) {
    const p = items[i];
    try {
      const d = await send(p.body);
      out.sent.push({ clientId: p.clientId, id: d.id });
      removeFromOutbox(kv, p.clientId, now);
    } catch (e) {
      if (isPermanent(e)) { out.dropped.push(p.clientId); removeFromOutbox(kv, p.clientId, now); continue; }
      const still = loadOutbox(kv, now).map((x) => (x.clientId === p.clientId ? { ...x, tries: x.tries + 1 } : x));
      save(kv, still);
      break;
    }
  }
  out.left = loadOutbox(kv, now).length;
  return out;
}
