import type { Fields } from "../../../shared/parser";

// Shapes the server sends (server/src/service.ts). Kept in one place for the clerk, board and dashboard.

export interface Draft {
  id: string;
  clientId: string;
  status: "pending" | "emergency" | "verified" | "rejected";
  lang: string;
  speaker: "self" | "family";
  fields: Fields;
  confidence: Record<string, number>;
  clerkToAsk: string[];
  departmentId: string;
  redFlag: { id: string; phrase: string; label: { hi: string; en: string } } | null;
  transcript: string[];
  rejectReason: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  createdAt: number;
  demo: boolean;
  token: number | null;
  room: string | null;
  /** spoken answers the clerk can replay (audio held in server memory only) */
  audioClips: number;
  consentAt: number | null;
  /** the kiosk could not understand and called the clerk (K13) */
  helpRequested: boolean;
  /** the kiosk's own department suggestion (kept when the clerk changes it) */
  suggestedDepartmentId: string | null;
}

export interface Encounter {
  id: string;
  draftId: string;
  day: string;
  token: number;
  departmentId: string;
  department: { en: string; hi: string };
  room: string;
  status: string;
  verifiedAt: number;
  patient: { patient: { name: string; gender: string; age: number | null; address: { village: string; district: string }; telecom?: string }; encounter: { reasonText: string; duration: string } };
}

export interface QueueRow { departmentId: string; en: string; hi: string; room: string; nowCalling: number | null; next: number[]; waiting: number }

export interface Stats {
  day: string;
  registrations: number;
  emergencies: number;
  medianKioskSeconds: number | null;
  counterBaselineSeconds: number | null;
  clerkToAskRate: number;
  /** printed tokens whose department the clerk changed from the kiosk's suggestion */
  departmentChanged: { changed: number; of: number; rate: number | null };
  languages: Record<string, number>;
  byDepartment: Array<{ departmentId: string; en: string; hi: string; waiting: number; registered: number }>;
  suggestion: { departmentId: string; ratio: number } | null;
}
