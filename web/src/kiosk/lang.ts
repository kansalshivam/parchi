import type { Lang } from "../../../shared/prompts";

/** Pick the line for the kiosk language. */
export const t = (lang: Lang, hi: string, en: string) => (lang === "hi" ? hi : en);
