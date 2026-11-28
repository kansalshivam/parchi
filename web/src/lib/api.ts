import { useEffect, useRef, useState } from "react";

export interface ApiError { code: string; message: string }

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    ...rest,
    method: rest.method ?? (json !== undefined ? "POST" : "GET"),
    headers: json !== undefined ? { "content-type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.message ?? res.statusText), { code: body.code ?? "INTERNAL" }) as Error & ApiError;
  return body as T;
}

export interface PublicConfig {
  stt: "browser" | "sarvam" | "wispr";
  tts: "browser" | "sarvam";
  llm: boolean;
  /** CLERK_PIN is set on the server: the counter asks for it once per shift */
  clerkPin?: boolean;
  hospital: { en: string; hi: string; district: string };
}

/** Live server events (SSE). Reconnects by itself; every (re)connect starts with a full snapshot. */
export function useEvents(onEvent: (type: string, data: any) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const [online, setOnline] = useState(false);
  useEffect(() => {
    const es = new EventSource("/api/events");
    const types = ["snapshot", "draft.created", "draft.redflag", "draft.updated", "draft.rejected", "token.assigned", "queue.updated", "stats.updated"];
    types.forEach((t) => es.addEventListener(t, (e) => handler.current(t, JSON.parse((e as MessageEvent).data))));
    es.onopen = () => setOnline(true);
    es.onerror = () => setOnline(false);
    return () => es.close();
  }, []);
  return online;
}

let configOnce: Promise<PublicConfig> | null = null;
export function useConfig() {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  useEffect(() => {
    configOnce ??= api<PublicConfig>("/config").catch((e) => { configOnce = null; throw e; });
    configOnce.then(setCfg).catch(() => setCfg(null));
  }, []);
  return cfg;
}
