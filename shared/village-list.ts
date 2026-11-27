import type { Village } from "./villages.js";
import lgd from "./data/deoria-villages.lgd.json" with { type: "json" };

// The district's places the kiosk can confirm (PRD K10, T042).
// 1. Official: every village of District Deoria in the Local Government Directory (LGD), 2,198 villages in
//    5 tehsils, bundled in data/deoria-villages.lgd.json (source line inside). LGD gives a Hindi name for only
//    92 of them; the matcher compares spellings across scripts, so Hindi speech still matches the English names.
// 2. Towns and nearby places patients also name (towns are not LGD villages; Barhalganj is in Gorakhpur and
//    stays as the classic sound-alike for Barhaj).
export const TOWNS: Village[] = [
  { en: "Barhaj", hi: "बरहज", district: "Deoria", tehsil: "Barhaj" },
  { en: "Barhalganj", hi: "बरहलगंज", district: "Gorakhpur" },
  { en: "Salempur", hi: "सलेमपुर", district: "Deoria", tehsil: "Salempur" },
  { en: "Bhatni", hi: "भटनी", district: "Deoria" },
  { en: "Bhatpar Rani", hi: "भाटपार रानी", district: "Deoria" },
  { en: "Rudrapur", hi: "रुद्रपुर", district: "Deoria", tehsil: "Rudrapur" },
  { en: "Pathardeva", hi: "पथरदेवा", district: "Deoria" },
  { en: "Lar", hi: "लार", district: "Deoria" },
  { en: "Bankata", hi: "बनकटा", district: "Deoria" },
  { en: "Gauri Bazar", hi: "गौरी बाजार", district: "Deoria" },
  { en: "Baitalpur", hi: "बैतालपुर", district: "Deoria" },
  { en: "Bhaluani", hi: "भलुअनी", district: "Deoria" },
  { en: "Tarkulwa", hi: "तरकुलवा", district: "Deoria" },
  { en: "Madanpur", hi: "मदनपुर", district: "Deoria" },
  { en: "Rampur Karkhana", hi: "रामपुर कारखाना", district: "Deoria" },
  { en: "Desai Deoria", hi: "देसही देवरिया", district: "Deoria" },
];

export const LGD_VILLAGES: Village[] = (lgd.rows as Array<[number, string, string, string]>).map(([code, en, hi, tehsil]) => ({ code, en, hi, tehsil, district: "Deoria", source: "lgd" }));

/** Towns first (they are what most patients say), then the official village list. */
export const VILLAGES: Village[] = [...TOWNS, ...LGD_VILLAGES.filter((v) => !TOWNS.some((t) => t.en.toLowerCase() === v.en.toLowerCase()))];

/** Up to 50 names to bias Sarvam recognition (its keyterms limit): towns and tehsil seats. */
export const KEYTERMS: string[] = [...new Set([...TOWNS.flatMap((t) => [t.en, t.hi]), ...LGD_VILLAGES.map((v) => v.tehsil ?? "")].filter(Boolean))].slice(0, 50);
