import type { NextFunction, Request, Response } from "express";

// Typed domain errors (lesson P1-LL-008): every failure has a code the kiosk can turn into a spoken recovery.
export type ErrorCode =
  | "KEY_NOT_SET"
  | "STT_FAILED"
  | "TTS_FAILED"
  | "NOT_UNDERSTOOD"
  | "VALIDATION"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PIN_REQUIRED"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  KEY_NOT_SET: 501,
  STT_FAILED: 502,
  TTS_FAILED: 502,
  NOT_UNDERSTOOD: 422,
  VALIDATION: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PIN_REQUIRED: 401,
  INTERNAL: 500,
};

export class AppError extends Error {
  constructor(public code: ErrorCode, message: string) {
    super(message);
  }
  get status() {
    return STATUS[this.code];
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.status).json({ code: err.code, message: err.message });
    return;
  }
  // Body too large or malformed JSON from express.json()
  const e = err as { type?: string; status?: number };
  if (e?.type === "entity.too.large" || e?.type === "entity.parse.failed") {
    res.status(400).json({ code: "VALIDATION", message: "Request body is too large or not valid JSON." });
    return;
  }
  console.error(err);
  res.status(500).json({ code: "INTERNAL", message: "Something went wrong on the server." });
}
