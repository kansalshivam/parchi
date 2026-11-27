import { test } from "node:test";
import assert from "node:assert/strict";
import { redFlags } from "../redflags.js";
import { suggestDepartment } from "../routing.js";
import { matchVillage, type Village } from "../villages.js";

// KR4: 100% of danger phrases flagged, 0 of normal complaints, negations respected.
const DANGER = [
  "मेरे सीने में दर्द हो रहा है", "seene mein dard hai", "chest pain since morning", "saans nahi aa rahi", "सांस फूल रही है",
  "papa behosh ho gaye", "बेहोशी आ गई थी", "muh tedha ho gaya aur haath pair sunn", "लकवा मार गया", "bahut khoon beh raha hai",
  "गर्भ में खून आ रहा है", "pregnancy bleeding", "dauraa nahi, daura pad raha hai", "mirgi ka daura", "saanp ne kaata",
  "zehar kha liya", "accident ho gaya sar par chot", "बच्चा नीला पड़ गया", "haath jal gaya", "दिल में दर्द",
];
const NORMAL = [
  "pet mein dard aur ulti", "तीन दिन से बुखार", "घुटने में दर्द", "khansi ek hafte se", "आंख से कम दिखाई देता है",
  "daant mein dard", "khujli ho rahi hai", "kamar dard", "sir dard", "कान से सुनाई नहीं देता",
  "safed pani ki dikkat", "माहवारी में दर्द", "neend nahi aati", "chakkar aata hai", "sugar ki dawai chahiye",
  "पैर में सूजन", "gala kharab hai", "naak band hai", "हड्डी में दर्द", "kamzori lagti hai",
];
const NEGATED = ["seene mein dard nahi hai", "सीने में दर्द नहीं है", "behosh nahi hui", "chest pain no", "lakwa nahi hai"];

// Found in the browser check (27 Nov): intensifiers between the words of a danger phrase.
const DANGER_GAPPED = ["मेरे पिताजी को सीने में बहुत दर्द है", "chhati mein tez dard ho raha hai", "seene mein bahut zyada dard", "बहुत खून बह रहा है", "saans lene mein bahut dikkat"];
DANGER_GAPPED.forEach((t) => test(`flags danger with filler words: ${t}`, () => assert.ok(redFlags(t), t)));
const NEGATED_GAPPED = ["सीने में नहीं, पेट में दर्द है", "seene mein dard bilkul nahi hai", "सांस फूलना नहीं, खांसी है", "saans phoolna nahi, sirf khansi"];
NEGATED_GAPPED.forEach((t) => test(`gapped negation respected: ${t}`, () => assert.equal(redFlags(t), null, t)));

DANGER.forEach((t) => test(`flags danger: ${t}`, () => assert.ok(redFlags(t), t)));
NORMAL.forEach((t) => test(`no flag: ${t}`, () => assert.equal(redFlags(t), null, t)));
NEGATED.forEach((t) => test(`negation respected: ${t}`, () => assert.equal(redFlags(t), null, t)));

const ROUTES: Array<[string, number | null, string]> = [
  ["pet mein dard aur ulti", 62, "medicine"], ["तीन दिन से बुखार", 40, "medicine"], ["घुटने में दर्द", 70, "ortho"],
  ["haddi toot gayi", 30, "ortho"], ["आंख से कम दिखाई देता है", 68, "eye"], ["motiyabind", 70, "eye"],
  ["कान से सुनाई नहीं देता", 81, "ent"], ["gala kharab hai", 25, "ent"], ["daant mein dard", 19, "dental"],
  ["khujli ho rahi hai", 30, "skin"], ["daad", 22, "skin"], ["माहवारी में दर्द", 28, "gynae"],
  ["safed pani ki dikkat", 38, "gynae"], ["hernia ki ganth", 50, "surgery"], ["pathri ka dard", 45, "surgery"],
  ["neend nahi aati tension", 33, "psych"], ["bukhar aur khansi", 6, "paeds"], ["aankh laal", 8, "eye"],
  ["kuch samajh nahi aa raha", 40, "medicine"], ["", null, "medicine"],
];
ROUTES.forEach(([c, age, want]) => test(`route "${c}" (${age}) → ${want}`, () => assert.equal(suggestDepartment(c, age).id, want)));

const LIST: Village[] = [
  { en: "Barhaj", hi: "बरहज", district: "Deoria" }, { en: "Barhalganj", hi: "बरहलगंज", district: "Gorakhpur" },
  { en: "Salempur", hi: "सलेमपुर", district: "Deoria" }, { en: "Bhatni", hi: "भटनी", district: "Deoria" },
  { en: "Rudrapur", hi: "रुद्रपुर", district: "Deoria" }, { en: "Pathardeva", hi: "पथरदेवा", district: "Deoria" },
  { en: "Lar", hi: "लार", district: "Deoria" }, { en: "Bankata", hi: "बनकटा", district: "Deoria" },
  { en: "Gauri Bazar", hi: "गौरी बाजार", district: "Deoria" }, { en: "Bhalua", hi: "भलुआ", district: "Deoria" },
];
test("village exact Devanagari is accepted", () => assert.equal(matchVillage("सलेमपुर", LIST).best?.en, "Salempur"));
test("village romanised is accepted", () => assert.equal(matchVillage("Salempur", LIST).decision, "accept"));
test("village misheard spelling still matches", () => assert.equal(matchVillage("Sallempoor", LIST).best?.en, "Salempur"));
test("village Devanagari vs Latin list", () => assert.equal(matchVillage("रुद्रपुर", LIST).best?.en, "Rudrapur"));
test("near-identical villages are asked, not guessed", () => {
  const m = matchVillage("बरह", LIST);
  assert.notEqual(m.decision, "accept");
});
test("unknown village is kept as said (decision unknown)", () => assert.equal(matchVillage("Kathmandu", LIST).decision, "unknown"));
test("Gauri Bazar two words", () => assert.equal(matchVillage("gauri bazar", LIST).best?.en, "Gauri Bazar"));

// T042: the official LGD list for District Deoria (2,198 villages) plus towns
import { VILLAGES as DISTRICT, LGD_VILLAGES, KEYTERMS } from "../village-list.js";
test("LGD Deoria list is bundled and cited sizes hold", () => {
  assert.equal(LGD_VILLAGES.length, 2198);
  assert.ok(KEYTERMS.length > 0 && KEYTERMS.length <= 50);
});
test("real names resolve in the full district list (Hindi speech, English LGD names)", () => {
  for (const [said, want] of [["भटनी", "Bhatni"], ["सलेमपुर", "Salempur"], ["तरकुलवा", "Tarkulwa"], ["मदनपुर", "Madanpur"], ["बरहज", "Barhaj"], ["Sallempoor", "Salempur"]]) {
    const m = matchVillage(said, DISTRICT);
    assert.equal(m.decision, "accept", said);
    assert.equal(m.best?.en, want, said);
  }
});
test("true sound-alikes in the official data are asked, not guessed", () => {
  assert.equal(matchVillage("करमहा", DISTRICT).decision, "ask"); // LGD has both Karamaha and Karmaha
});
