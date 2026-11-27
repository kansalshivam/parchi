import { normalize } from "./normalize.js";
import { fold } from "./hindi-numbers.js";

// Danger signs that must send the patient to Emergency at once (PRD K4, compliance C-08).
// Deterministic on purpose: the same words always give the same answer, and the server re-checks every draft.
// To be reviewed by a doctor before any real pilot (D-05, qualified review).

export interface RedFlag { id: string; phrase: string; label: { hi: string; en: string } }

const RULES: Array<{ id: string; hi: string; en: string; phrases: string[] }> = [
  { id: "chest", hi: "सीने में दर्द", en: "Chest pain", phrases: ["seene mein dard", "seene me dard", "सीने में दर्द", "छाती में दर्द", "chhati mein dard", "chest pain", "chest me dard", "दिल में दर्द", "dil mein dard", "heart attack", "हार्ट अटैक"] },
  { id: "breath", hi: "सांस की तकलीफ़", en: "Trouble breathing", phrases: ["saans nahi", "सांस नहीं", "saans nahi aa rahi", "saans phool", "सांस फूल", "saans lene mein", "सांस लेने में", "saans ruk", "सांस रुक", "breathing problem", "can't breathe", "cannot breathe", "short of breath", "दम घुट", "dam ghut"] },
  { id: "unconscious", hi: "बेहोशी", en: "Fainting / unconscious", phrases: ["behosh", "बेहोश", "behoshi", "बेहोशी", "unconscious", "fainted", "होश नहीं", "hosh nahi"] },
  { id: "stroke", hi: "लकवा के लक्षण", en: "Stroke signs", phrases: ["lakwa", "लकवा", "muh tedha", "मुंह टेढ़ा", "मुँह टेढ़ा", "muh tedha ho gaya", "haath pair sunn", "हाथ पैर सुन्न", "ek taraf kamzori", "एक तरफ कमजोरी", "bolne mein dikkat", "बोलने में दिक्कत", "zubaan ladkhada", "जुबान लड़खड़ा", "stroke", "paralysis"] },
  { id: "bleeding", hi: "बहुत खून बहना", en: "Heavy bleeding", phrases: ["bahut khoon", "बहुत खून", "khoon beh", "खून बह", "khoon ruk nahi", "खून रुक नहीं", "heavy bleeding", "bleeding a lot", "khoon ki ulti", "खून की उल्टी"] },
  { id: "pregnancy", hi: "गर्भ में खून या तेज़ दर्द", en: "Pregnancy bleeding or severe pain", phrases: ["pregnancy mein khoon", "garbh mein khoon", "गर्भ में खून", "pet mein bachcha khoon", "pregnant bleeding", "pregnancy bleeding", "गर्भवती खून", "garbhvati khoon", "pani ki thaili", "पानी की थैली"] },
  { id: "seizure", hi: "दौरा / मिर्गी", en: "Seizure", phrases: ["daura pad", "दौरा पड़", "दौरा पड़ा", "mirgi", "मिर्गी", "jhatke aa rahe", "झटके आ रहे", "seizure", "fits"] },
  { id: "poison", hi: "ज़हर / ज़हरीला काटना", en: "Poisoning or snake bite", phrases: ["zehar", "जहर", "ज़हर", "poison", "saanp ne kaata", "सांप ने काटा", "saanp kaat", "snake bite", "keetnashak", "कीटनाशक"] },
  { id: "injury", hi: "गंभीर चोट / दुर्घटना", en: "Serious injury or accident", phrases: ["accident", "एक्सीडेंट", "durghatna", "दुर्घटना", "sar par chot", "सिर पर चोट", "sir pe chot", "jal gaya", "जल गया", "jal gayi", "जल गई", "burn"] },
  { id: "child", hi: "बच्चे की हालत गंभीर", en: "Child in danger", phrases: ["bachcha neela", "बच्चा नीला", "bachcha saans nahi", "बच्चा सांस नहीं", "bachcha dhila", "बच्चा ढीला", "dudh nahi pi raha", "दूध नहीं पी रहा"] },
];

// "seene mein dard nahi hai" must NOT fire. A negation right after the phrase cancels it.
const NEGATION = new Set(["nahi", "नहीं", "nahin", "na", "not", "no", "मत"].map(fold));
// Phrases that already contain "nahi" as part of the danger itself.
const INTRINSIC_NEG = /nahi|नहीं|ruk|रुक|can't|cannot/;

const PREPARED = RULES.map((r) => ({ ...r, prepared: r.phrases.map((p) => fold(normalize(p))) }));

const MAX_GAP = 2; // "सीने में बहुत तेज़ दर्द": up to two filler words may sit between the words of a phrase

/** Find phrase words in order, allowing small gaps that hold no negation. Returns the index after the match. */
function matchAt(words: string[], phrase: string[], start: number, maxGap: number): number {
  let i = start;
  for (let k = 1; k < phrase.length; k++) {
    let found = -1;
    for (let j = i + 1; j <= Math.min(words.length - 1, i + 1 + maxGap); j++) {
      if (words[j] === phrase[k]) { found = j; break; }
      if (NEGATION.has(words[j])) break; // "सीने में नहीं, पेट में दर्द" is not chest pain
    }
    if (found < 0) return -1;
    i = found;
  }
  return i + 1;
}

export function redFlags(text: string): RedFlag | null {
  const words = fold(normalize(text)).split(" ").filter(Boolean);
  for (const r of PREPARED) {
    for (let i = 0; i < r.prepared.length; i++) {
      const phrase = r.prepared[i].split(" ").filter(Boolean);
      for (let w = 0; w < words.length; w++) {
        if (words[w] !== phrase[0]) continue;
        // "सांस नहीं" holds its own negation: it must be said word for word, or "सांस फूलना नहीं" (no breathlessness) would fire
        const end = matchAt(words, phrase, w, INTRINSIC_NEG.test(r.phrases[i]) ? 0 : MAX_GAP);
        if (end < 0) continue;
        const after = words.slice(end, end + 2);
        const negated = !INTRINSIC_NEG.test(r.phrases[i]) && after.some((x) => NEGATION.has(x));
        if (!negated) return { id: r.id, phrase: r.phrases[i], label: { hi: r.hi, en: r.en } };
      }
    }
  }
  return null;
}
