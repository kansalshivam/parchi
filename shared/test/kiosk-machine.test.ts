import { test } from "node:test";
import assert from "node:assert/strict";
import { reduce, initialState, parseCorrection, type KioskEvent, type KioskState, type MachineContext } from "../kiosk-machine.js";
import type { Village } from "../villages.js";

const VILLAGES: Village[] = [
  { en: "Barhaj", hi: "बरहज", district: "Deoria" }, { en: "Barhalganj", hi: "बरहलगंज", district: "Gorakhpur" },
  { en: "Salempur", hi: "सलेमपुर", district: "Deoria" }, { en: "Bhatni", hi: "भटनी", district: "Deoria" },
];
const ctx: MachineContext = { villages: VILLAGES, now: () => 1000 };
const run = (events: KioskEvent[], s: KioskState = initialState()) => events.reduce((acc, e) => reduce(acc, e, ctx), s);
const heard = (text: string): KioskEvent => ({ type: "HEARD", text });

test("happy path: one sentence, read-back, department, sent, token", () => {
  let s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"),
    heard("मेरा नाम कमला देवी है उम्र 62 साल गांव सलेमपुर तीन दिन से पेट में दर्द और उल्टी")]);
  assert.equal(s.step, "readback");
  assert.equal(s.fields.name, "कमला देवी");
  s = run([heard("हाँ सही है")], s);
  assert.equal(s.step, "department");
  assert.equal(s.departmentId, "medicine");
  assert.equal(s.fields.village, "सलेमपुर");
  assert.equal(s.fields.district, "Deoria");
  s = run([{ type: "PROMPT_DONE" }, { type: "SENT" }, { type: "TOKEN", token: 47, room: "12" }], s);
  assert.equal(s.step, "done");
  assert.deepEqual(s.prompt, { id: "token", vars: { name: "कमला देवी", token: 47, room: "12" } });
});

test("danger sign at any step goes straight to emergency", () => {
  const s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("naam Ram umar 70"), heard("mere seene mein dard hai")]);
  assert.equal(s.step, "emergency");
  assert.equal(s.redFlag?.id, "chest");
});

test("saying yes to the danger question sends to emergency (safe side)", () => {
  const s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("haan")]);
  assert.equal(s.step, "emergency");
});

test("follow-ups ask one missing field at a time, in order", () => {
  let s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("nahi"), heard("pet mein dard hai teen din se")]);
  assert.equal(s.step, "followup");
  assert.equal(s.field, "name");
  s = run([heard("Ramesh Kumar")], s);
  assert.equal(s.field, "age");
  s = run([heard("पैंतालीस साल")], s);
  assert.equal(s.fields.age, 45);
  assert.equal(s.field, "village");
});

test("three failed attempts mark the field for the clerk and move on", () => {
  let s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("nahi"), heard("mera naam Suresh hai umar 40 gaon Bhatni bukhar")]);
  // gender is not clear from "Suresh" → asked
  assert.equal(s.field, "gender");
  s = run([heard("hmm"), heard("hmm")], s);
  assert.equal(s.prompt.id, "rephrase_gender");
  s = run([heard("hmm")], s);
  assert.equal(s.prompt.id, "clerkWillAsk");
  s = run([{ type: "PROMPT_DONE" }], s);
  assert.equal(s.step, "readback");
  assert.ok(s.clerkToAsk.includes("gender"));
});

test("spoken correction changes only that field", () => {
  let s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("nahi"), heard("naam Kamla Devi umar 62 gaon Salempur pet dard")]);
  const before = { ...s.fields };
  s = run([heard("naam Kamla nahi, Komal Devi")], s);
  assert.equal(s.fields.name, "Komal Devi");
  assert.equal(s.fields.age, before.age);
  assert.equal(s.fields.village, before.village);
  assert.equal(s.step, "readback");
});

test("'nahi' at read-back asks what to fix, then a correction returns to read-back", () => {
  let s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("nahi"), heard("naam Kamla Devi umar 62 gaon Salempur pet dard")]);
  s = run([heard("nahi galat hai")], s);
  assert.equal(s.step, "fix");
  s = run([heard("umar 65")], s);
  assert.equal(s.step, "readback");
  assert.equal(s.fields.age, 65);
});

test("ambiguous village asks between two choices; touch picks one", () => {
  let s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("nahi"), heard("naam Kamla Devi umar 62 gaon Barha pet dard")]);
  s = run([heard("haan")], s);
  assert.equal(s.step, "village");
  assert.equal(s.villageChoices?.length, 2);
  s = run([{ type: "CHOOSE", value: "Barhaj" }], s);
  assert.equal(s.step, "department");
  assert.equal(s.fields.village, "बरहज");
});

test("declining consent ends politely", () => {
  const s = run([{ type: "START", at: 0 }, heard("hindi"), heard("nahi")]);
  assert.equal(s.step, "declined");
});

test("silence once re-prompts, twice resets and clears data", () => {
  let s = run([{ type: "START", at: 0 }, heard("hindi"), { type: "SILENCE" }]);
  assert.equal(s.step, "consent");
  s = run([{ type: "SILENCE" }], s);
  assert.equal(s.step, "idle");
  assert.equal(s.fields.name, "");
});

test("English flow works", () => {
  const s = run([{ type: "START", at: 0 }, heard("English"), heard("yes"), heard("no"),
    heard("My name is Sunita Sharma, age 34, village Bhatni. I have a headache since 5 days")]);
  assert.equal(s.lang, "en");
  assert.equal(s.field, "gender"); // the name does not tell the gender, so it is asked
  const r = run([heard("woman")], s);
  assert.equal(r.step, "readback");
  assert.equal(r.fields.gender, "F");
  assert.equal(r.fields.name, "Sunita Sharma");
});

test("typed form skips straight to read-back", () => {
  const s = run([{ type: "START", at: 0 }, heard("hindi"), heard("haan"), heard("nahi"),
    { type: "TYPED", fields: { name: "Anil Kumar", age: 50, village: "Bhatni", complaint: "sir dard", gender: "M" } }]);
  assert.equal(s.step, "readback");
});

test("parseCorrection", () => {
  assert.deepEqual(parseCorrection("naam Kamla nahi Komal"), { field: "name", patch: { name: "Komal" } });
  assert.deepEqual(parseCorrection("उम्र 65 है"), { field: "age", patch: { age: 65 } });
  assert.equal(parseCorrection("haan sahi hai"), null);
});

test("typed form: a danger sign in the typed problem still goes to Emergency", () => {
  const s = run([{ type: "TYPED", fields: { name: "Ram", age: 60, village: "Bhatni", complaint: "seene mein dard", gender: "M" } }]);
  assert.equal(s.step, "emergency");
  assert.equal(s.startedAt, 1000);
});

test("language toggle keeps the conversation where it is", () => {
  let s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ")]);
  s = run([{ type: "LANG", lang: "en" }], s);
  assert.equal(s.step, "danger");
  assert.equal(s.lang, "en");
});

test("village choice: a cut-off name offers the two that start the same; 'पहला' picks the first", () => {
  let s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"),
    heard("मेरा नाम कमला देवी है उम्र बासठ साल गांव बरह तीन दिन से पेट में दर्द"), heard("हाँ सही है")]);
  assert.equal(s.step, "village");
  assert.deepEqual(s.villageChoices?.map((v) => v.en), ["Barhaj", "Barhalganj"]);
  s = run([heard("पहला")], s);
  assert.equal(s.step, "department");
  assert.equal(s.fields.village, "बरहज");
});

test("phone said in the sentence can be corrected by voice", () => {
  let s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"),
    heard("मेरा नाम कमला देवी है उम्र बासठ साल गांव सलेमपुर फोन 9839012345 पेट में दर्द")]);
  assert.equal(s.step, "readback");
  assert.equal(s.fields.phone, "9839012345");
  s = run([heard("फोन नंबर 9839012346")], s);
  assert.equal(s.fields.phone, "9839012346");
  assert.equal(s.fields.name, "कमला देवी");
});

test("consent time is recorded when the patient agrees", () => {
  const s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ")]);
  assert.equal(s.consentAt, 1000);
});

// ---- 30 Nov: Shivam's own live test on the deployed kiosk
test("danger question: 'no, nothing urgent' (said in English, written in Hindi script) is a no, not a complaint", () => {
  for (const said of ["नो आई डोंट हैव एनीथिंग अर्जेंट मेरा", "नहीं मेरा कुछ अर्जेंट नहीं है", "nahi mera kuch nahi", "no I don't have anything urgent"]) {
    const s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard(said)]);
    assert.equal(s.step, "intro", said);
    assert.equal(s.fields.complaint, "", said);
  }
});

test("a lone 'mera' is never kept as the complaint", () => {
  const s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"), heard("मेरा")]);
  assert.equal(s.fields.complaint, "");
});

test("age self-correction: the number after 'nahi' wins (follow-up and full sentence)", () => {
  let s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"), heard("मेरा नाम शिवम है")]);
  assert.equal(s.field, "age");
  s = run([heard("मेरी उम्र 21, नहीं 22 है")], s);
  assert.equal(s.fields.age, 22);
  s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"), heard("मेरा नाम शिवम है उम्र 21 नहीं 22 साल गांव भटनी दो दिन से बुखार")]);
  assert.equal(s.fields.age, 22);
  s = run([{ type: "START", at: 0 }, heard("english"), heard("yes"), heard("no"), heard("my name is Shivam")]);
  s = run([heard("21 no sorry 22")], s);
  assert.equal(s.fields.age, 22);
});

test("read-back: 'nahi, bimari badalni hai' asks the problem again, then reads back", () => {
  let s = run([{ type: "START", at: 0 }, heard("हिंदी"), heard("हाँ"), heard("नहीं"),
    heard("मेरा नाम कमला देवी है उम्र 62 साल गांव सलेमपुर तीन दिन से पेट में दर्द")]);
  assert.equal(s.step, "readback");
  s = run([heard("नहीं, मुझे बीमारी बदलनी है")], s);
  assert.equal(s.step, "followup");
  assert.equal(s.field, "complaint");
  assert.equal(s.fields.complaint, "");
  s = run([heard("सिर में दर्द")], s);
  assert.equal(s.step, "readback");
  assert.match(s.fields.complaint, /सिर/);
  assert.equal(s.fields.name, "कमला देवी");
  // the same through the "what should change?" step, and in English
  s = run([heard("नहीं")], s);
  assert.equal(s.step, "fix");
  s = run([heard("उम्र")], s);
  assert.equal(s.field, "age");
  s = run([heard("63")], s);
  assert.equal(s.fields.age, 63);
  assert.equal(s.step, "readback");
  s = run([heard("no I want to change the problem")], s);
  assert.equal(s.field, "complaint");
  // a correction with a value still works as before
  s = run([heard("पेट दर्द"), heard("नाम कमला नहीं, कोमल")], s);
  assert.equal(s.fields.name, "कोमल");
});
