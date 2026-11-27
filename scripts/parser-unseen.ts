// Unseen-utterance check (27 Nov 2026). Run: npx tsx scripts/parser-unseen.ts
// Set A: 10 sentences written after the parser was tuned on its 20-utterance set. First score, untouched: 37/50 (74%).
//        One round of general rules followed (English numbers, family cues, verb agreement, "X se aaya", self-intro);
//        set A is therefore no longer unseen.
// Set B: 10 more, written after round 1, first score untouched: 42/50 (84%). Misses: commas ignored (field ran into
//        the next word), "उमर" not ending a name, "papa ka naam" not seen as family. Round 2 fixed those; B is now seen.
// Set C: 10 more, written after round 2, unpunctuated like Chrome's hi-IN output. First score, untouched: 49/52 (94.2%).
//        THIS is the honest unseen number to quote. Its 2 misses (पेशाब not a symptom word, "मेरी बेटी का" taken as the
//        problem) were then fixed, so set C is now seen too.
// Scoring: name/village/district/age/gender/phone exact; duration exact; complaint = the expected words appear in it.
import { parseRegistration, type Fields } from "../shared/parser.js";
import type { Village } from "../shared/villages.js";
import { VILLAGES } from "../web/src/data/villages.js";

type Want = Partial<Fields> & { speaker?: "self" | "family" };
export const UNSEEN: Array<[string, Want]> = [
  ["जी मेरा नाम हरि ओम है, साठ साल का हूं, भटनी से आया हूं, पैर में सूजन है", { name: "हरि ओम", age: 60, gender: "M", village: "भटनी", complaint: "पैर में सूजन" }],
  ["Namaste, main Rekha hoon, 36 saal, Salempur se, do din se ulti ho rahi hai", { name: "Rekha", age: 36, village: "Salempur", duration: "2 दिन", complaint: "ulti" }],
  ["हमारी दादी जी हैं इनका नाम पार्वती है उम्र 75 साल गांव लार इनको कमजोरी है", { name: "पार्वती", age: 75, gender: "F", village: "लार", speaker: "family", complaint: "कमजोरी" }],
  ["my name is Deepak Verma I am 29 years old from Rudrapur I have stomach pain since yesterday", { name: "Deepak Verma", age: 29, village: "Rudrapur", complaint: "stomach pain" }],
  ["naam Shabnam umar 41 saal gaon Pathardeva pair mein dard teen hafte se", { name: "Shabnam", age: 41, village: "Pathardeva", duration: "3 हफ्ते", complaint: "pair mein dard" }],
  ["उम्र 52 साल, गांव बैतालपुर, नाम राजकुमार, सीने में जलन होती है खाने के बाद", { name: "राजकुमार", age: 52, village: "बैतालपुर", complaint: "सीने में जलन" }],
  ["मेरा नाम सुनील है मोबाइल नंबर 9876543210 गांव मदनपुर उम्र पैंतीस", { name: "सुनील", phone: "9876543210", village: "मदनपुर", age: 35 }],
  ["mere bete ka naam Aarav hai woh 4 saal ka hai gaon Bankata usko dast ho rahe hain", { name: "Aarav", age: 4, gender: "M", village: "Bankata", speaker: "family", complaint: "dast" }],
  ["मेरा नाम कुसुम देवी, मैं पैंसठ वर्ष की हूं, गांव तरकुलवा, जिला देवरिया, एक महीने से खांसी", { name: "कुसुम देवी", age: 65, gender: "F", village: "तरकुलवा", district: "देवरिया", duration: "1 महीने", complaint: "खांसी" }],
  ["Ramesh Chand, sixty two, village Bhaluani, knee pain", { name: "Ramesh Chand", age: 62, village: "Bhaluani", complaint: "knee pain" }],
];

export const UNSEEN_B: Array<[string, Want]> = [
  ["हाँ जी, नाम है लक्ष्मी, सैंतालीस साल, गांव भाटपार रानी, बदन में दर्द रहता है", { name: "लक्ष्मी", age: 47, village: "भाटपार रानी", complaint: "बदन में दर्द" }],
  ["mera naam Imran hai, main 33 saal ka hoon, Lar se aaya hoon, aankh lal hai do din se", { name: "Imran", age: 33, gender: "M", village: "Lar", duration: "2 दिन", complaint: "aankh lal" }],
  ["ये मेरी बहू है, इसका नाम रीना है, उम्र 24, गांव मदनपुर, उल्टी और चक्कर", { name: "रीना", age: 24, gender: "F", village: "मदनपुर", speaker: "family", complaint: "उल्टी और चक्कर" }],
  ["Good morning, my name is Arjun Mishra, 58 years, village Salempur, sugar check karwana hai", { name: "Arjun Mishra", age: 58, village: "Salempur", complaint: "sugar" }],
  ["नाम बिंदु, उमर अड़तीस, गाँव पथरदेवा, पीठ में दर्द चार दिन से", { name: "बिंदु", age: 38, village: "पथरदेवा", duration: "4 दिन", complaint: "पीठ में दर्द" }],
  ["papa ka naam Shyam Lal hai, unki umar 66 saal hai, gaon Bhatni, peshab mein jalan", { name: "Shyam Lal", age: 66, gender: "M", village: "Bhatni", speaker: "family", complaint: "peshab mein jalan" }],
  ["मैं गुड्डी हूं, उम्र तीस, रुद्रपुर से, गले में खराश", { name: "गुड्डी", age: 30, village: "रुद्रपुर", complaint: "गले में खराश" }],
  ["naam Sonu umar 12 saal gaon Gauri Bazar kaan beh raha hai", { name: "Sonu", age: 12, village: "Gauri Bazar", complaint: "kaan beh" }],
  ["मेरा नाम ओमप्रकाश सिंह, उम्र सत्तर साल, मोबाइल 9450011223, गांव बनकटा, पेट फूलता है", { name: "ओमप्रकाश सिंह", age: 70, gender: "M", phone: "9450011223", village: "बनकटा", complaint: "पेट फूलता" }],
  ["I am Meena, forty five, from Baitalpur, skin rash for one week", { name: "Meena", age: 45, village: "Baitalpur", duration: "1 हफ्ते", complaint: "skin rash" }],
];

export const UNSEEN_C: Array<[string, Want]> = [
  ["मेरा नाम राम सजीवन है उम्र सत्तावन साल गांव सलेमपुर पेशाब में जलन है एक हफ्ते से", { name: "राम सजीवन", age: 57, village: "सलेमपुर", duration: "1 हफ्ते", complaint: "पेशाब में जलन" }],
  ["naam Kiran Devi umar 44 gaon Tarkulwa haath mein sujan hai", { name: "Kiran Devi", age: 44, gender: "F", village: "Tarkulwa", complaint: "haath mein sujan" }],
  ["मेरी बेटी का नाम अंजलि है आठ साल की है गांव बनकटा बुखार है तीन दिन से", { name: "अंजलि", age: 8, gender: "F", speaker: "family", village: "बनकटा", duration: "3 दिन", complaint: "बुखार" }],
  ["my name is Sanjay Gupta age 50 from Bhatni I need a blood pressure check", { name: "Sanjay Gupta", age: 50, village: "Bhatni", complaint: "blood pressure" }],
  ["हमारे दादा जी का नाम जगदीश है उम्र अस्सी साल गांव लार कम सुनाई देता है", { name: "जगदीश", age: 80, gender: "M", speaker: "family", village: "लार", complaint: "कम सुनाई देता" }],
  ["naam Salma umar 29 saal gaon Madanpur pet mein dard aur ulti", { name: "Salma", age: 29, village: "Madanpur", complaint: "pet mein dard aur ulti" }],
  ["मैं विनोद हूं चालीस साल का हूं रुद्रपुर से आया हूं कमर में दर्द है", { name: "विनोद", age: 40, gender: "M", village: "रुद्रपुर", complaint: "कमर में दर्द" }],
  ["naam Pinky umar 22 gaon Desai Deoria periods mein dard", { name: "Pinky", age: 22, village: "Desai Deoria", complaint: "periods mein dard" }],
  ["उम्र 63 साल नाम सरस्वती देवी गांव भलुअनी मोबाइल 8004567890 घुटनों में दर्द", { name: "सरस्वती देवी", age: 63, gender: "F", village: "भलुअनी", phone: "8004567890", complaint: "घुटनों में दर्द" }],
  ["Name Rohit Kumar age 26 village Rampur Karkhana tooth pain since 2 days", { name: "Rohit Kumar", age: 26, gender: "M", village: "Rampur Karkhana", duration: "2 दिन", complaint: "tooth pain" }],
];

export function score(set = UNSEEN, villages: Village[] = []) {
  let ok = 0, total = 0;
  const rows: string[] = [];
  for (const [text, want] of set) {
    const r = parseRegistration(text, villages);
    const misses: string[] = [];
    for (const [k, v] of Object.entries(want)) {
      total++;
      const got = k === "speaker" ? r.speaker : (r.fields as any)[k];
      const pass = k === "complaint" ? String(got ?? "").toLowerCase().includes(String(v).toLowerCase())
        : typeof v === "string" ? String(got ?? "").trim().toLowerCase() === v.toLowerCase() : got === v;
      if (pass) ok++; else misses.push(`${k}: want "${v}", got "${got ?? ""}"`);
    }
    rows.push(`${misses.length ? "✗" : "✓"} ${text}\n${misses.map((m) => "    " + m).join("\n")}`);
  }
  return { ok, total, rows };
}

const pctOf = (a: number, b: number) => `${a}/${b} (${((a / b) * 100).toFixed(1)}%)`;
const a = score(UNSEEN, VILLAGES);
const b = score(UNSEEN_B, VILLAGES);
const c = score(UNSEEN_C, VILLAGES);
const cNoList = score(UNSEEN_C, []);
console.log("Set C, with the district village list (as the kiosk runs):\n" + c.rows.join("\n"));
console.log(`\nSet A (tuned on after its first score of 37/50): ${pctOf(a.ok, a.total)}`);
console.log(`Set B (tuned on after its first score of 42/50): ${pctOf(b.ok, b.total)}`);
console.log(`Set C (first unseen score 49/52 = 94.2%; tuned after): ${pctOf(c.ok, c.total)} (without village list ${pctOf(cNoList.ok, cNoList.total)})`);
