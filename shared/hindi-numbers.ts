// Spoken Hindi numbers -> integers.
// Chrome's hi-IN recogniser usually returns digits ("62"), but Sarvam, dialects and
// slow speakers often produce words ("बासठ", "baasath", "saade teen sau"). We accept all three.

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

/** Fold the two encodings of nukta letters (ढ़ as one code point or ढ + ़) and chandrabindu, so lookups match. */
export function fold(word: string): string {
  return word.normalize("NFD").replace(/़/g, "").replace(/ँ/g, "ं").normalize("NFC").toLowerCase();
}

/** Replace Devanagari digits (०-९) with ASCII digits. */
export function asciiDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

// 0..100 in Devanagari. Hindi numbers are irregular, so a table is the honest approach.
const DEVANAGARI_WORDS = [
  "शून्य", "एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ", "दस",
  "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस", "बीस",
  "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस", "तीस",
  "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस", "चालीस",
  "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास", "पचास",
  "इक्यावन", "बावन", "तिरेपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ", "साठ",
  "इकसठ", "बासठ", "तिरेसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर", "सत्तर",
  "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उन्यासी", "अस्सी",
  "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी", "नब्बे",
  "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे", "सौ",
];

// Romanised forms people (and some recognisers) produce. Covers 1-20, tens, and common ages.
const ROMAN: Record<string, number> = {
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, chhah: 6, che: 6,
  saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, das: 10, gyarah: 11, barah: 12, terah: 13, chaudah: 14,
  pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20, pachchis: 25, pachis: 25,
  tees: 30, paintees: 35, chalees: 40, chalis: 40, paintalees: 45, pachaas: 50, pachas: 50,
  pachpan: 55, saath: 60, sath: 60, ikshath: 61, ikasath: 61, baasath: 62, basath: 62, tirsath: 63,
  chaunsath: 64, painsath: 65, pensath: 65, chhiyasath: 66, sadsath: 67, adsath: 68, sattar: 70,
  bahattar: 72, pachattar: 75, assi: 80, nabbe: 90, sau: 100,
};

// English number words (Chrome en-IN and Sarvam sometimes spell ages out: "sixty two").
const ENGLISH: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  hundred: 100, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const ENGLISH_TENS = new Set(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]);

const VARIANT: Record<string, string> = { "पाँच": "पांच", "छः": "छह", "छे": "छह" };

const WORD_VALUE = new Map<string, number>();
DEVANAGARI_WORDS.forEach((w, i) => WORD_VALUE.set(fold(w), i));
for (const [v, canon] of Object.entries(VARIANT)) WORD_VALUE.set(fold(v), WORD_VALUE.get(fold(canon))!);
for (const [w, n] of Object.entries(ROMAN)) WORD_VALUE.set(w, n);
for (const [w, n] of Object.entries(ENGLISH)) if (!WORD_VALUE.has(w)) WORD_VALUE.set(w, n);

const foldKeys = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [fold(k), v]));
const MULTIPLIER: Record<string, number> = foldKeys({ "सौ": 100, sau: 100, "हज़ार": 1000, "हजार": 1000, hazaar: 1000, hazar: 1000 });
const FRACTION: Record<string, number> = foldKeys({
  "साढ़े": 0.5, "साढे": 0.5, saade: 0.5, sadhe: 0.5,
  "डेढ़": 1.5, "डेढ": 1.5, dedh: 1.5, "ढाई": 2.5, dhai: 2.5, "सवा": 0.25, sawa: 0.25,
});

/**
 * Parse one spoken number starting at tokens[i]. Returns the value and how many tokens it used,
 * or null. Handles "62", "बासठ", "saade teen sau" (350), "do hazaar" (2000), "dedh sau" (150).
 */
export function parseNumberAt(tokens: string[], i: number): { value: number; used: number } | null {
  const t = (k: number) => fold(asciiDigits(tokens[k] ?? ""));
  let used = 0;
  let frac = 0;

  if (t(i) in FRACTION) {
    frac = FRACTION[t(i)];
    used = 1;
  }

  // "dedh sau" / "dhai hazaar": the fraction word is the number itself, scaled by the multiplier.
  if ((frac === 1.5 || frac === 2.5) && t(i + used) in MULTIPLIER) {
    return { value: frac * MULTIPLIER[t(i + used)], used: used + 1 };
  }

  let base: number | null = null;
  const cur = t(i + used);
  if (/^\d+$/.test(cur)) base = Number(cur);
  else if (WORD_VALUE.has(cur)) base = WORD_VALUE.get(cur)!;
  else if (/^[a-z]+-[a-z]+$/.test(cur)) {
    // "sixty-two"
    const [a, b] = cur.split("-");
    if (ENGLISH_TENS.has(a) && ENGLISH[b] && ENGLISH[b] < 10) return { value: ENGLISH[a] + ENGLISH[b], used: used + 1 };
  }

  if (base === null) return null;
  used += 1;
  // "sixty two"
  if (ENGLISH_TENS.has(cur) && ENGLISH[t(i + used)] && ENGLISH[t(i + used)] < 10) { base += ENGLISH[t(i + used)]; used += 1; }
  // "hundred and fifty", "one hundred and two"
  if (cur in ENGLISH && cur !== "hundred" && t(i + used) === "hundred") { base *= 100; used += 1; }
  if (base % 100 === 0 && base >= 100 && t(i + used) === "and") {
    const rest = parseNumberAt(tokens, i + used + 1);
    if (rest && rest.value < 100) { base += rest.value; used += 1 + rest.used; }
  }

  let value = base;
  const mult = MULTIPLIER[t(i + used)];
  if (mult) {
    value = base * mult;
    used += 1;
  }
  if (frac === 0.5) value = mult ? value + mult / 2 : value + 0.5;
  if (frac === 0.25) value = mult ? value + mult / 4 : value + 0.25;
  return { value, used };
}

/** All numbers found in a sentence, in order. */
export function findNumbers(text: string): number[] {
  const tokens = tokenize(text);
  const out: number[] = [];
  for (let i = 0; i < tokens.length; ) {
    const hit = parseNumberAt(tokens, i);
    if (hit) {
      out.push(hit.value);
      i += hit.used;
    } else i += 1;
  }
  return out;
}

/** Split on whitespace and punctuation, keeping Devanagari words intact. */
export function tokenize(text: string): string[] {
  return asciiDigits(text)
    .replace(/[,.!?।|;:"'()\-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Collect a phone number from speech: "98390 12345", "nau aath teen nau ...", "९८३९०१२३४५".
 * Returns 10 digits (Indian mobile) or null.
 */
export function extractPhone(text: string): string | null {
  const tokens = tokenize(text);
  let digits = "";
  for (const tok of tokens) {
    const low = fold(tok);
    if (/^\d+$/.test(low)) digits += low;
    else if (WORD_VALUE.has(low) && WORD_VALUE.get(low)! < 10) digits += String(WORD_VALUE.get(low));
    else if (digits.length > 0 && digits.length < 10) {
      // a non-number word breaks the run only if we have not started a long run
      if (digits.length < 5) digits = "";
    }
  }
  const m = digits.match(/[6-9]\d{9}/);
  return m ? m[0] : null;
}

/** Speak a phone number back in two groups: "98390 12345". */
export function groupPhone(phone: string): string {
  return phone.length === 10 ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}
