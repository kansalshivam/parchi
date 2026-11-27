import { fold } from "./hindi-numbers.js";
import { normalize } from "./normalize.js";

// Matches a spoken village name against the district's official village list (PRD K10).
// Recognisers return Devanagari or Latin, so both are reduced to one Latin "skeleton" before comparing.

export interface Village { en: string; hi: string; tehsil?: string; district: string; code?: number; source?: "lgd" }

/** The name to show and say: the Hindi name when there is one, else the official English name. */
export const villageName = (v: Village, lang: "hi" | "en") => (lang === "hi" && v.hi ? v.hi : v.en);
export interface VillageMatch { best: Village | null; score: number; alternatives: Village[]; decision: "accept" | "ask" | "unknown" }

const VOWEL_SIGNS: Record<string, string> = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ृ": "ri", "ं": "n", "ः": "h", "्": "" };
const LETTERS: Record<string, string> = {
  अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऋ: "ri",
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h",
};

/** Rough Latin skeleton: Devanagari transliterated, vowels dropped after the first letter, similar sounds merged. */
const SKELETONS = new Map<string, string>();

export function skeleton(text: string): string {
  const hit = SKELETONS.get(text);
  if (hit !== undefined) return hit;
  const out = skeletonRaw(text);
  if (SKELETONS.size > 20_000) SKELETONS.clear();
  SKELETONS.set(text, out);
  return out;
}

/** Loose Latin spelling with vowels kept: Devanagari transliterated, similar sounds merged, doubled letters collapsed. */
const ROMAN = new Map<string, string>();
export function romanize(text: string): string {
  const hit = ROMAN.get(text);
  if (hit !== undefined) return hit;
  const s = fold(normalize(text));
  let latin = "";
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (LETTERS[c] !== undefined) {
      latin += LETTERS[c];
      const next = chars[i + 1];
      if (next && "अआइईउऊएऐओऔ".includes(c)) continue;
      // inherent vowel, except at the end of a word where Hindi drops it ("बरहज" is barhaj, not barhaja)
      if (next !== undefined && next !== " " && VOWEL_SIGNS[next] === undefined) latin += "a";
    } else if (VOWEL_SIGNS[c] !== undefined) latin += VOWEL_SIGNS[c];
    else latin += c;
  }
  const out = latin
    .replace(/[^a-z]/g, "")
    .replace(/w/g, "v").replace(/z/g, "j").replace(/q/g, "k").replace(/ph|f/g, "p").replace(/sh/g, "s").replace(/(.)h/g, "$1")
    .replace(/ee|ii/g, "i").replace(/oo|uu/g, "u").replace(/(.)\1+/g, "$1");
  if (ROMAN.size > 20_000) ROMAN.clear();
  ROMAN.set(text, out);
  return out;
}

function skeletonRaw(text: string): string {
  return romanize(text).replace(/(?!^)[aeiou]/g, "");
}


function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function similarity(a: string, b: string): number {
  const x = skeleton(a), y = skeleton(b);
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

function looseSimilarity(a: string, b: string): number {
  const x = romanize(a), y = romanize(b);
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/**
 * Consonant skeleton (robust to recogniser vowel errors) weighted with the vowel-aware spelling (tells "Barhaj"
 * from "Bareji" in a 2,000-village list). A name cut short ("बरह…") still scores well on names that start the same.
 */
function fullScore(spoken: string, name: string): number {
  return name ? 0.7 * similarity(spoken, name) + 0.3 * looseSimilarity(spoken, name) : 0;
}

function score(spoken: string, name: string): number {
  if (!name) return 0;
  const x = skeleton(spoken), y = skeleton(name);
  let s = fullScore(spoken, name);
  if (x.length >= 2 && y.length > x.length && y.startsWith(x)) s = Math.max(s, 0.6 + (0.3 * x.length) / y.length);
  const rx = romanize(spoken), ry = romanize(name);
  if (rx.length >= 3 && ry.length > rx.length && ry.startsWith(rx)) s = Math.min(1, s + 0.05); // "बरह…" really starts "Barhaj"
  return s;
}

export function matchVillage(spoken: string, list: Village[]): VillageMatch {
  if (!spoken.trim() || !list.length) return { best: null, score: 0, alternatives: [], decision: "unknown" };
  const ranked = list
    .map((v) => ({ v, s: Math.max(score(spoken, v.en), score(spoken, v.hi)) }))
    .sort((a, b) => b.s - a.s);
  const [top, second] = ranked;
  const alternatives = ranked.slice(0, 2).map((r) => r.v);
  // ask only when another place really sounds alike; an exact spelling wins over near-misses
  const whole = Math.max(fullScore(spoken, top.v.en), fullScore(spoken, top.v.hi)) >= 0.8; // a cut-off name is asked, never assumed
  if (top.s >= 0.8 && whole && (!second || top.s - second.s >= 0.08)) return { best: top.v, score: top.s, alternatives, decision: "accept" };
  if (top.s >= 0.6) return { best: top.v, score: top.s, alternatives, decision: "ask" };
  return { best: null, score: top.s, alternatives, decision: "unknown" };
}
