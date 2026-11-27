import { DEPARTMENTS, DEFAULT_DEPARTMENT } from "./departments.js";
import { normalize } from "./normalize.js";
import { fold } from "./hindi-numbers.js";

// Suggests (never decides) an OPD department from the spoken complaint (PRD K11).

export interface Suggestion { id: string; score: number; matched: string[] }

const PREPARED = DEPARTMENTS.map((d) => ({ id: d.id, words: d.words.map((w) => ({ raw: w, f: fold(normalize(w)) })) }));

export function suggestDepartment(complaint: string, age: number | null = null): Suggestion {
  const hay = ` ${fold(normalize(complaint))} `;
  const scored = PREPARED.map((d) => {
    const matched = d.words.filter((w) => w.f && hay.includes(` ${w.f} `)).map((w) => w.raw);
    // multi-word matches ("pet mein dard") count more than single words
    const score = matched.reduce((s, w) => s + (w.includes(" ") ? 2 : 1), 0);
    return { id: d.id, score, matched };
  }).filter((x) => x.score > 0);

  // children under 14 go to Paediatrics unless the complaint is clearly eye, ENT, dental or skin
  if (age !== null && age < 14) {
    const specialist = scored.filter((s) => ["eye", "ent", "dental", "skin"].includes(s.id)).sort((a, b) => b.score - a.score)[0];
    return specialist ?? { id: "paeds", score: 1, matched: ["age < 14"] };
  }
  scored.sort((a, b) => b.score - a.score || (a.id === DEFAULT_DEPARTMENT ? -1 : 1));
  // a tie between two specialities is unclear → General Medicine (safe default)
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score && scored[0].id !== DEFAULT_DEPARTMENT)) {
    return { id: DEFAULT_DEPARTMENT, score: 0, matched: [] };
  }
  return scored[0];
}
