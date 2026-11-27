import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRegistration, missingFields, parseSingleField, type Fields } from "../parser.js";

// 20 utterances the way recognisers actually return them: Chrome hi-IN gives Devanagari with digits,
// Hinglish speakers come back romanised, some speak English, family members speak for patients.
type Want = Partial<Fields> & { speaker?: "self" | "family" };
const SET: Array<[string, Want]> = [
  ["मेरा नाम कमला देवी है उम्र 62 साल गांव बरहज जिला देवरिया तीन दिन से पेट में दर्द और उल्टी हो रही है",
    { name: "कमला देवी", age: 62, gender: "F", village: "बरहज", district: "देवरिया", duration: "3 दिन", complaint: "पेट में दर्द और उल्टी" }],
  ["mera naam Ramesh Kumar hai umar 45 saal gaon Rampur 2 din se bukhar hai",
    { name: "Ramesh Kumar", age: 45, gender: "M", village: "Rampur", duration: "2 दिन", complaint: "bukhar" }],
  ["My name is Sunita Sharma, age 34, village Bhatpar Rani, district Deoria. I have a headache since 5 days",
    { name: "Sunita Sharma", age: 34, village: "Bhatpar Rani", district: "Deoria", duration: "5 दिन" }],
  ["नाम मोहन लाल उम्र सत्तर साल गांव सलेमपुर घुटने में दर्द",
    { name: "मोहन लाल", age: 70, gender: "M", village: "सलेमपुर", complaint: "घुटने में दर्द" }],
  ["मेरी मां का नाम शांति देवी है उम्र 68 साल गांव पथरदेवा आंख से कम दिखाई देता है",
    { name: "शांति देवी", age: 68, gender: "F", village: "पथरदेवा", speaker: "family", complaint: "आंख से कम दिखाई देता" }],
  ["mere papa ka naam Ram Prasad hai, umar 72, gaon Lar, unko saans phoolti hai",
    { name: "Ram Prasad", age: 72, gender: "M", village: "Lar", speaker: "family" }],
  ["नाम सीमा उम्र 28 साल गांव रुद्रपुर तकलीफ माहवारी में दर्द",
    { name: "सीमा", age: 28, village: "रुद्रपुर", complaint: "माहवारी में दर्द" }],
  ["mera naam Abdul Khan, 55 saal, Bhatni gaon se, phone 98390 12345, khansi ek hafte se",
    { name: "Abdul Khan", age: 55, gender: "M", village: "Bhatni", phone: "9839012345", duration: "1 हफ्ते" }],
  ["मेरा नाम गीता है मेरी उम्र बासठ साल है मैं बरहज गांव से हूं मुझे खुजली की समस्या है",
    { name: "गीता", age: 62, village: "बरहज" }],
  ["naam Pooja Kumari umar 19 gaon Gauri Bazar daant mein dard",
    { name: "Pooja Kumari", age: 19, gender: "F", village: "Gauri Bazar", complaint: "daant mein dard" }],
  ["मेरा बेटा है नाम अंकित उम्र 6 साल गांव तरकुलवा बुखार और खांसी",
    { name: "अंकित", age: 6, gender: "M", village: "तरकुलवा", speaker: "family", complaint: "बुखार और खांसी" }],
  ["name Rajesh Yadav age 40 village Bankata problem back pain since 10 days",
    { name: "Rajesh Yadav", age: 40, gender: "M", village: "Bankata", duration: "10 दिन", complaint: "back pain since" }],
  ["मेरा नाम सावित्री देवी उम्र पचपन गांव भलुअनी फोन नंबर 9415012345 चक्कर आता है",
    { name: "सावित्री देवी", age: 55, gender: "F", village: "भलुअनी", phone: "9415012345" }],
  ["mera naam Suresh hai mera phone 7007123456 hai",
    { name: "Suresh", phone: "7007123456" }],
  ["उम्र 81 साल नाम राधा देवी कान से सुनाई नहीं देता",
    { name: "राधा देवी", age: 81, gender: "F" }],
  ["mera naam Vikas Singh umar tees saal Deoria zila gaon Baitalpur haath ki haddi toot gayi",
    { name: "Vikas Singh", age: 30, gender: "M", district: "Deoria", village: "Baitalpur" }],
  ["नाम फातिमा बेगम उम्र 47 गांव मदनपुर दो हफ्ते से बुखार",
    { name: "फातिमा बेगम", age: 47, gender: "F", village: "मदनपुर", duration: "2 हफ्ते" }],
  ["pet mein dard hai teen din se",
    { duration: "3 दिन", complaint: "pet mein dard" }],
  ["मेरा नाम अनिल कुमार है उम्र 50 साल गांव रामपुर कारखाना सिर दर्द कल से",
    { name: "अनिल कुमार", age: 50, gender: "M", duration: "1 दिन" }],
  ["meri patni ka naam Usha hai umar 38 gaon Salempur unko safed pani ki dikkat hai",
    { name: "Usha", age: 38, gender: "F", village: "Salempur", speaker: "family", complaint: "safed pani ki" }],
];

let total = 0;
let correct = 0;
const misses: string[] = [];

SET.forEach(([utter, want], i) => {
  test(`utterance ${i + 1}`, () => {
    const r = parseRegistration(utter);
    for (const [k, v] of Object.entries(want)) {
      total++;
      const got = k === "speaker" ? r.speaker : (r.fields as any)[k];
      if (got === v) correct++;
      else misses.push(`#${i + 1} ${k}: want "${v}" got "${got}"`);
    }
  });
});

test("field accuracy on the 20-utterance set is at least 85% (KR3)", () => {
  const acc = correct / total;
  console.log(`\nParser field accuracy: ${correct}/${total} = ${(acc * 100).toFixed(1)}%`);
  if (misses.length) console.log("Misses:\n  " + misses.join("\n  "));
  assert.ok(acc >= 0.85, `accuracy ${(acc * 100).toFixed(1)}% < 85%`);
});

test("missingFields lists required empty fields in asking order", () => {
  const r = parseRegistration("pet mein dard hai teen din se");
  assert.deepEqual(missingFields(r.fields), ["name", "age", "village"]);
});

test("parseSingleField: follow-up answers", () => {
  assert.deepEqual(parseSingleField("age", "बासठ साल"), { age: 62 });
  assert.deepEqual(parseSingleField("age", "hundred and fifty"), {});
  assert.deepEqual(parseSingleField("village", "गांव बरहज है"), { village: "बरहज" });
  assert.deepEqual(parseSingleField("name", "Kamla Devi"), { name: "Kamla Devi" });
  assert.deepEqual(parseSingleField("phone", "98390 12345"), { phone: "9839012345" });
  assert.deepEqual(parseSingleField("gender", "महिला"), { gender: "F" });
});
