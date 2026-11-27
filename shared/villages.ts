import { fold } from "./hindi-numbers.js";
import { normalize } from "./normalize.js";

// Matches a spoken village name against the district's official village list (PRD K10).
// Recognisers return Devanagari or Latin, so both are reduced to one Latin "skeleton" before comparing.

export interface Village { en: string; hi: string; tehsil?: string; district: string }
export interface VillageMatch { best: Village | null; score: number; alternatives: Village[]; decision: "accept" | "ask" | "unknown" }

const VOWEL_SIGNS: Record<string, string> = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ृ": "ri", "ं": "n", "ः": "h", "्": "" };
const LETTERS: Record<string, string> = {
  अ: "a", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऋ: "ri",
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h",
};

/** Rough Latin skeleton: Devanagari transliterated, vowels dropped after the first letter, similar sounds merged. */
export function skeleton(text: string): string {
  const s = fold(normalize(text));
  let latin = "";
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (LETTERS[c] !== undefined) {
      latin += LETTERS[c];
      const next = chars[i + 1];
      if (next && "अआइईउऊएऐओऔ".includes(c)) continue;
      if (next === undefined || (VOWEL_SIGNS[next] === undefined && next !== " ")) latin += "a"; // inherent vowel
    } else if (VOWEL_SIGNS[c] !== undefined) latin += VOWEL_SIGNS[c];
    else latin += c;
  }
  return latin
    .replace(/[^a-z]/g, "")
    .replace(/w/g, "v").replace(/z/g, "j").replace(/q/g, "k").replace(/ph|f/g, "p").replace(/sh/g, "s").replace(/(.)h/g, "$1")
    .replace(/(.)\1+/g, "$1")
    .replace(/(?!^)[aeiou]/g, "");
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

/** Like similarity, but a recogniser that cut the name short ("बरह…") still scores well on names that start the same. */
function score(spoken: string, name: string): number {
  const x = skeleton(spoken), y = skeleton(name);
  const s = similarity(spoken, name);
  if (x.length >= 2 && y.length > x.length && y.startsWith(x)) return Math.max(s, 0.6 + (0.3 * x.length) / y.length);
  return s;
}

export function matchVillage(spoken: string, list: Village[]): VillageMatch {
  if (!spoken.trim() || !list.length) return { best: null, score: 0, alternatives: [], decision: "unknown" };
  const ranked = list
    .map((v) => ({ v, s: Math.max(score(spoken, v.en), score(spoken, v.hi)) }))
    .sort((a, b) => b.s - a.s);
  const [top, second] = ranked;
  const alternatives = ranked.slice(0, 2).map((r) => r.v);
  if (top.s >= 0.8 && (!second || top.s - second.s >= 0.15)) return { best: top.v, score: top.s, alternatives, decision: "accept" };
  if (top.s >= 0.6) return { best: top.v, score: top.s, alternatives, decision: "ask" };
  return { best: null, score: top.s, alternatives, decision: "unknown" };
}
