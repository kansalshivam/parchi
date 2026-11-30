// Every line the kiosk says or shows, in Hindi and English (PRD K1–K14; research/23 voice rules):
// one question per turn, under ~8 words, "aap" + "ji", the machine takes the blame, a human is always offered.

export type Lang = "hi" | "en";
type Line = { hi: string; en: string };

export const P = {
  welcome: { hi: "नमस्ते जी। पर्ची बनवाने के लिए बोलिए बटन दबाइए।", en: "Namaste. Press Speak to make your OPD slip." },
  chooseLang: { hi: "नमस्ते जी। आप किस भाषा में बात करेंगे? हिंदी या अंग्रेज़ी?", en: "Namaste. Which language? Hindi or English?" },
  consent: { hi: "आपकी जानकारी सिर्फ़ पर्ची बनाने के लिए ली जाएगी। ठीक है?", en: "Your details are used only to make your slip. Is that okay?" },
  consentNo: { hi: "कोई बात नहीं। क्लर्क जी काउंटर पर मदद करेंगे।", en: "No problem. The clerk will help you at the counter." },
  danger: { hi: "क्या कोई बहुत ज़रूरी तकलीफ़ है? सीने में दर्द, सांस, बेहोशी, या खून?", en: "Any urgent problem? Chest pain, breathing, fainting or bleeding?" },
  intro: { hi: "अपना नाम, उम्र, गाँव और तकलीफ़ बताइए।", en: "Tell me your name, age, village and problem." },
  beep: { hi: "बीप के बाद बोलिए।", en: "Speak after the beep." },
  ask_name: { hi: "आपका नाम क्या है?", en: "What is your name?" },
  ask_age: { hi: "आपकी उम्र कितनी है?", en: "How old are you?" },
  ask_village: { hi: "आप किस गाँव से हैं?", en: "Which village are you from?" },
  ask_complaint: { hi: "आपको क्या तकलीफ़ है?", en: "What is your problem?" },
  ask_gender: { hi: "आप महिला हैं या पुरुष?", en: "Are you a woman or a man?" },
  rephrase_name: { hi: "जैसे: मेरा नाम कमला देवी है।", en: "For example: my name is Kamla Devi." },
  rephrase_age: { hi: "जैसे: बासठ साल।", en: "For example: sixty-two years." },
  rephrase_village: { hi: "जैसे: गाँव बरहज।", en: "For example: village Barhaj." },
  rephrase_complaint: { hi: "जैसे: तीन दिन से पेट में दर्द।", en: "For example: stomach pain for three days." },
  rephrase_gender: { hi: "महिला या पुरुष, बोलिए या छुइए।", en: "Say or touch: woman or man." },
  sorry: { hi: "माफ़ कीजिए, मैं सुन नहीं पाई। एक बार फिर बोलिए।", en: "Sorry, I didn't catch that. Please say it again." },
  closer: { hi: "थोड़ा पास आकर बोलिए।", en: "Please come a little closer and speak." },
  clerkWillAsk: { hi: "कोई बात नहीं, क्लर्क जी यह पूछ लेंगे।", en: "No problem, the clerk will ask this." },
  readbackIntro: { hi: "मैंने यह सुना।", en: "Here is what I heard." },
  isRight: { hi: "सही है?", en: "Is that right?" },
  fixWhich: { hi: "क्या बदलना है? जैसे: नाम कमला नहीं, कोमल।", en: "What should change? For example: name not Kamla, Komal." },
  villageWhich: { hi: "आपका गाँव {a} है या {b}?", en: "Is your village {a} or {b}?" },
  villageOther: { hi: "कोई और गाँव", en: "Another village" },
  department: { hi: "आपको {dept} विभाग जाना है।", en: "Please go to {dept}." },
  sent: { hi: "आपकी जानकारी काउंटर पर भेज दी। क्लर्क जी जाँच करेंगे।", en: "Your details are at the counter. The clerk will check them." },
  token: { hi: "{name} जी, आपका नंबर {token} है। कमरा {room}।", en: "{name}, your number is {token}. Room {room}." },
  emergency: { hi: "तुरंत इमरजेंसी जाइए। क्लर्क जी को बता दिया है।", en: "Go to Emergency now. The clerk has been told." },
  savedOffline: { hi: "नेटवर्क अभी नहीं है। आपकी जानकारी इस मशीन में सुरक्षित है, नेटवर्क आते ही काउंटर पहुँच जाएगी। क्लर्क जी आपको बुलाएँगे।", en: "The network is down. Your details are saved on this kiosk and will reach the counter when it is back. The clerk will call you." },
  offlineTellStaff: { hi: "नेटवर्क नहीं है, इसलिए खुद भी स्टाफ़ को बताइए।", en: "The network is down, so please also tell the staff yourself." },
  help: { hi: "क्लर्क जी को बुला दिया है। वे अभी आएँगे।", en: "The clerk has been called and will come now." },
  bye: { hi: "धन्यवाद। अपना ध्यान रखिए।", en: "Thank you. Take care." },
} satisfies Record<string, Line>;

export type PromptId = keyof typeof P;

export function say(id: PromptId, lang: Lang, vars: Record<string, string | number> = {}): string {
  return P[id][lang].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

/** Split a line at clause boundaries so speech starts quickly and stays short (lesson CP-LL-001). */
export function clauses(text: string, maxWords = 15): string[] {
  const parts = text.split(/(?<=[।.?!,])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const w = p.split(/\s+/);
    for (let i = 0; i < w.length; i += maxWords) out.push(w.slice(i, i + maxWords).join(" "));
  }
  return out;
}

const YES = ["haan", "ha", "han", "ji", "ji haan", "sahi", "theek", "thik", "yes", "correct", "right", "ok", "okay", "हाँ", "हां", "जी", "जी हाँ", "सही", "ठीक", "बिल्कुल", "यस", "ओके"];
const NO = ["nahi", "nahin", "na", "galat", "no", "wrong", "नहीं", "नही", "ना", "गलत", "ग़लत", "नो", "nope", "नॉट", "not"];

/** "haan" / "nahi" detection for yes-no turns. Returns null when unclear. */
export function yesNo(text: string): boolean | null {
  const t = ` ${text.toLowerCase().replace(/[.,!?।]/g, " ").replace(/\s+/g, " ").trim()} `;
  const no = NO.some((w) => t.includes(` ${w} `));
  const yes = YES.some((w) => t.includes(` ${w} `));
  if (no && !yes) return false;
  if (yes && !no) return true;
  if (yes && no) return t.trim().startsWith("nahi") || t.trim().startsWith("नहीं") || t.trim().startsWith("no") ? false : null;
  return null;
}
