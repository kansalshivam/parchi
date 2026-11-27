// OPD departments and the spoken words that route a complaint to each one.
// The hospital can edit this table; General Medicine is the safe default (PRD K11).
// This is administrative routing, never a diagnosis.

export interface Department {
  id: string;
  en: string;
  hi: string;
  room: string;
  /** lower-case Latin and Devanagari words or phrases; each match adds weight */
  words: string[];
}

export const DEPARTMENTS: Department[] = [
  {
    id: "medicine", en: "General Medicine", hi: "मेडिसिन", room: "12",
    words: ["bukhar", "बुखार", "fever", "khansi", "खांसी", "खाँसी", "cough", "zukam", "जुकाम", "sugar", "शुगर", "diabetes", "bp", "बीपी",
      "kamzori", "कमज़ोरी", "कमजोरी", "weakness", "ulti", "उल्टी", "vomit", "dast", "दस्त", "loose motion", "pet dard", "पेट दर्द", "pet mein dard", "पेट में दर्द",
      "chakkar", "चक्कर", "dizzy", "thakan", "थकान", "sir dard", "सिर दर्द", "headache", "badan dard", "बदन दर्द"],
  },
  {
    id: "surgery", en: "General Surgery", hi: "सर्जरी", room: "14",
    words: ["ganth", "गांठ", "गाँठ", "lump", "hernia", "हर्निया", "phoda", "फोड़ा", "boil", "ghav", "घाव", "wound", "pathri", "पथरी", "stone", "bawaseer", "बवासीर", "piles", "appendix"],
  },
  {
    id: "ortho", en: "Orthopaedics", hi: "हड्डी विभाग", room: "16",
    words: ["haddi", "हड्डी", "bone", "fracture", "toot", "टूट", "ghutna", "घुटना", "घुटने", "knee", "kamar dard", "कमर दर्द", "back pain", "jodon", "जोड़ों", "joint",
      "moch", "मोच", "sprain", "kandha", "कंधा", "shoulder", "girne", "गिर"],
  },
  {
    id: "gynae", en: "Obstetrics & Gynaecology", hi: "स्त्री रोग", room: "18",
    words: ["mahwari", "माहवारी", "period", "periods", "garbh", "गर्भ", "pregnant", "pregnancy", "गर्भवती", "safed pani", "सफेद पानी", "delivery", "डिलीवरी", "bachchedani", "बच्चेदानी"],
  },
  {
    id: "paeds", en: "Paediatrics", hi: "बाल रोग", room: "20",
    words: ["bachcha", "बच्चा", "बच्चे", "bachche", "baby", "शिशु", "shishu", "child", "बेटा", "बेटी", "beta", "beti"],
  },
  {
    id: "ent", en: "ENT", hi: "नाक-कान-गला", room: "22",
    words: ["kaan", "कान", "ear", "naak", "नाक", "nose", "gala", "गला", "गले", "throat", "tonsil", "sunai", "सुनाई", "hearing"],
  },
  {
    id: "eye", en: "Ophthalmology (Eye)", hi: "आँख विभाग", room: "24",
    words: ["aankh", "आंख", "आँख", "आँखों", "आंखों", "eye", "eyes", "dikhai", "दिखाई", "nazar", "नज़र", "नजर", "motiyabind", "मोतियाबिंद", "cataract", "chashma", "चश्मा"],
  },
  {
    id: "skin", en: "Dermatology (Skin)", hi: "चर्म रोग", room: "26",
    words: ["khujli", "खुजली", "itching", "itch", "daad", "दाद", "chamdi", "चमड़ी", "skin", "twacha", "त्वचा", "daane", "दाने", "rash", "safed daag", "सफेद दाग"],
  },
  {
    id: "dental", en: "Dental", hi: "दंत विभाग", room: "28",
    words: ["daant", "दांत", "दाँत", "tooth", "teeth", "masoode", "मसूड़े", "gums", "daadh", "दाढ़"],
  },
  {
    id: "psych", en: "Psychiatry", hi: "मानसिक रोग", room: "30",
    words: ["neend", "नींद", "sleep", "tension", "टेंशन", "ghabrahat", "घबराहट", "anxiety", "udaas", "उदास", "depression", "dar lagta", "डर लगता"],
  },
];

export const DEFAULT_DEPARTMENT = "medicine";

export function departmentById(id: string): Department {
  return DEPARTMENTS.find((d) => d.id === id) ?? DEPARTMENTS[0];
}
