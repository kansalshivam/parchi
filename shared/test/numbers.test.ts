import { test } from "node:test";
import assert from "node:assert/strict";
import { findNumbers, extractPhone, groupPhone, asciiDigits } from "../hindi-numbers.js";
import { normalize, hasPhrase, tidyName } from "../normalize.js";

const cases: Array<[string, number[]]> = [
  ["62", [62]],
  ["उम्र 62 साल", [62]],
  ["उम्र ६२ साल", [62]],
  ["बासठ साल", [62]],
  ["baasath saal", [62]],
  ["पैंसठ", [65]],
  ["सत्तर साल की", [70]],
  ["अस्सी", [80]],
  ["तीन दिन से", [3]],
  ["teen din se", [3]],
  ["दस", [10]],
  ["पच्चीस", [25]],
  ["उनसठ", [59]],
  ["निन्यानवे", [99]],
  ["सौ", [100]],
  ["साढ़े तीन सौ", [350]],
  ["saade teen sau", [350]],
  ["डेढ़ सौ", [150]],
  ["dhai hazaar", [2500]],
  ["दो हज़ार", [2000]],
  ["do hazaar", [2000]],
  ["सवा दो सौ", [225]],
  ["पाँच दिन", [5]],
  ["छः", [6]],
  ["umar 45 aur 3 din", [45, 3]],
  ["कोई संख्या नहीं", []],
];

for (const [input, expected] of cases) {
  test(`findNumbers: ${input}`, () => assert.deepEqual(findNumbers(input), expected));
}

test("phone from digits with a space", () => assert.equal(extractPhone("mera number 98390 12345 hai"), "9839012345"));
test("phone from Devanagari digits", () => assert.equal(extractPhone("९८३९०१२३४५"), "9839012345"));
test("phone from spoken digit words", () =>
  assert.equal(extractPhone("नौ आठ तीन नौ शून्य एक दो तीन चार पांच"), "9839012345"));
test("phone must start 6-9 and be 10 digits", () => assert.equal(extractPhone("12345 67890"), null));
test("groupPhone reads in two groups", () => assert.equal(groupPhone("9839012345"), "98390 12345"));
test("asciiDigits", () => assert.equal(asciiDigits("०१२३४५६७८९"), "0123456789"));

test("normalize folds chandrabindu, nukta and punctuation", () => {
  assert.equal(normalize("गाँव, ज़िला!"), "गांव जिला");
  assert.equal(normalize("  Seene  mein DARD। "), "seene mein dard");
});
test("hasPhrase matches whole words only", () => {
  assert.ok(hasPhrase(normalize("mere seene mein dard hai"), "seene mein dard"));
  assert.ok(!hasPhrase(normalize("dardnak"), "dard"));
});
test("tidyName", () => {
  assert.equal(tidyName("kamla  devi"), "Kamla Devi");
  assert.equal(tidyName("कमला देवी"), "कमला देवी");
});
