import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "./errors.js";

// Optional clerk PIN (SESSION 4 item 6). CLERK_PIN unset = open demo (anyone can open /clerk; documented).
// Set = the clerk's routes and the patient details in the live feed need the PIN, given once at /clerk
// (an HttpOnly cookie for the shift) or as an x-clerk-pin header (scripts, tests). The kiosk, queue board
// and dashboard stay open: they show no personal details.

export const CLERK_COOKIE = "parchi_clerk";
const SHIFT_SECONDS = 12 * 60 * 60;

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function cookie(req: Request, name: string): string {
  for (const part of String(req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

export function clerkAuth(pin: string) {
  const on = pin.length > 0;
  // the cookie holds a keyed hash of the PIN, never the PIN itself; changing CLERK_PIN logs everyone out
  const token = on ? createHmac("sha256", pin).update("parchi-clerk-v1").digest("hex") : "";

  const isClerk = (req: Request) => {
    if (!on) return true;
    const header = String(req.headers["x-clerk-pin"] ?? "");
    return (header !== "" && same(header, pin)) || same(cookie(req, CLERK_COOKIE), token);
  };

  const require = (req: Request, _res: Response, next: NextFunction) =>
    isClerk(req) ? next() : next(new AppError("PIN_REQUIRED", "Enter the clerk PIN at the counter screen."));

  const login = (req: Request, res: Response, next: NextFunction) => {
    if (!on) return res.json({ clerk: true, pin: false });
    if (!same(String(req.body?.pin ?? ""), pin)) return next(new AppError("PIN_REQUIRED", "Wrong PIN."));
    const secure = req.secure || req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    res.setHeader("Set-Cookie", `${CLERK_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SHIFT_SECONDS}${secure}`);
    res.json({ clerk: true, pin: true });
  };

  const logout = (_req: Request, res: Response) => {
    res.setHeader("Set-Cookie", `${CLERK_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ clerk: !on, pin: on });
  };

  const me = (req: Request, res: Response) => res.json({ clerk: isClerk(req), pin: on });

  return { on, isClerk, require, login, logout, me };
}
export type ClerkAuth = ReturnType<typeof clerkAuth>;
