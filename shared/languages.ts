// More Indian languages (PRD K2). Only offered when the server has a Sarvam key: the kiosk's English lines are
// translated (Sarvam translate) and spoken (Bulbul), and the patient's speech is turned into English (Saaras
// translate mode) so the same rule parser and danger-sign rules work. Names may come back translated: the
// read-back and the clerk check them. Hindi and English work without any key.

export interface ExtraLanguage { code: string; native: string; en: string }

export const EXTRA_LANGUAGES: ExtraLanguage[] = [
  { code: "bn-IN", native: "বাংলা", en: "Bengali" },
  { code: "ta-IN", native: "தமிழ்", en: "Tamil" },
  { code: "te-IN", native: "తెలుగు", en: "Telugu" },
  { code: "mr-IN", native: "मराठी", en: "Marathi" },
  { code: "gu-IN", native: "ગુજરાતી", en: "Gujarati" },
  { code: "kn-IN", native: "ಕನ್ನಡ", en: "Kannada" },
  { code: "ml-IN", native: "മലയാളം", en: "Malayalam" },
  { code: "pa-IN", native: "ਪੰਜਾਬੀ", en: "Punjabi" },
  { code: "od-IN", native: "ଓଡ଼ିଆ", en: "Odia" },
];
