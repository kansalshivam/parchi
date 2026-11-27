import { asciiDigits } from "./hindi-numbers.js";

// Speech recognisers write the same Hindi word several ways (गाँव / गांव, ज़िला / जिला, नहीं / नही).
// Everything we match against goes through normalize() first, so keyword tables stay short.

const FOLD: Array<[RegExp, string]> = [
  [/ँ/g, "ं"], // chandrabindu → anusvara
  [/़/g, ""], // nukta: ज़ → ज, फ़ → फ, ड़ → ड
  [/[‌‍]/g, ""], // zero-width joiners
  [/ॉ/g, "ो"],
];

/** Lower-case, fold Devanagari variants, ASCII digits, collapse punctuation and spaces. */
export function normalize(text: string): string {
  let s = asciiDigits(text.normalize("NFC")).toLowerCase();
  for (const [re, to] of FOLD) s = s.replace(re, to);
  return s
    .replace(/[,.!?।॥|;:"“”'‘’()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True if `needle` (already a phrase) occurs as whole words inside normalized `hay`. */
export function hasPhrase(hay: string, needle: string): boolean {
  const n = normalize(needle);
  if (!n) return false;
  return ` ${hay} `.includes(` ${n} `);
}

/** Title-case a romanised name; Devanagari is returned unchanged. */
export function tidyName(name: string): string {
  const t = name.replace(/\s+/g, " ").trim();
  if (/[ऀ-ॿ]/.test(t)) return t;
  return t.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}
