// Hospital-system export (SESSION 4 item 4): one verified registration as a FHIR R4-shaped Bundle
// (Organization + Patient + Encounter), built only from what Parchi stored. "R4-shaped" means it follows
// the R4 resource structure and value sets for the fields used; it has not been run through an official
// FHIR validator or an ABDM/HMIS sandbox, so a hospital system would still map it on import.

import { departmentById } from "../../shared/departments.js";
import type { Fields } from "../../shared/parser.js";

export interface FhirInput {
  encounter: { id: string; day: string; token: number; departmentId: string; status: "waiting" | "called" | "done"; verifiedAt: number; calledAt: number | null; demo: boolean };
  draft: { id: string; lang: string; fields: Fields; redFlag: { label: { en: string } } | null };
  hospital: { en: string; district: string };
}

const ENCOUNTER_STATUS = { waiting: "arrived", called: "in-progress", done: "finished" } as const;
const LANG = { hi: "hi", en: "en" } as Record<string, string>;

export function toFhirBundle({ encounter: e, draft: d, hospital }: FhirInput) {
  const f = d.fields;
  const dep = departmentById(e.departmentId);
  const orgId = "hospital";
  const patientId = `patient-${d.id}`;
  const encId = `encounter-${e.id}`;
  const url = (type: string, id: string) => `urn:parchi:${type}:${id}`;
  const tokenSystem = `urn:parchi:opd-token:${e.day}`;

  const organization = {
    resourceType: "Organization",
    id: orgId,
    name: hospital.en,
    address: [{ district: hospital.district, country: "IN" }],
  };

  const patient = {
    resourceType: "Patient",
    id: patientId,
    meta: { tag: e.demo ? [{ system: "urn:parchi:tag", code: "demo", display: "Demo data, not a real patient" }] : undefined },
    identifier: [{ system: "urn:parchi:registration", value: d.id }],
    name: f.name ? [{ text: f.name }] : undefined,
    gender: f.gender === "F" ? "female" : f.gender === "M" ? "male" : "unknown",
    // the patient said an age, not a birth date: kept as stated rather than inventing a birthDate
    extension: f.age !== null ? [{ url: "urn:parchi:fhir:stated-age", valueAge: { value: f.age, unit: "years", system: "http://unitsofmeasure.org", code: "a" } }] : undefined,
    telecom: f.phone ? [{ system: "phone", value: `+91${f.phone}`, use: "mobile" }] : undefined,
    address: f.village || f.district ? [{ use: "home", text: [f.village, f.district].filter(Boolean).join(", "), city: f.village || undefined, district: f.district || undefined, country: "IN" }] : undefined,
    communication: LANG[d.lang] ? [{ language: { coding: [{ system: "urn:ietf:bcp:47", code: LANG[d.lang] }] }, preferred: true }] : undefined,
    managingOrganization: { reference: url("Organization", orgId) },
  };

  const encounter = {
    resourceType: "Encounter",
    id: encId,
    identifier: [{ system: tokenSystem, value: String(e.token) }],
    status: ENCOUNTER_STATUS[e.status],
    class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB", display: "ambulatory" },
    serviceType: { text: dep.en },
    priority: d.redFlag ? { text: `Danger sign at the kiosk: ${d.redFlag.label.en}` } : undefined,
    subject: { reference: url("Patient", patientId), display: f.name || undefined },
    period: { start: new Date(e.verifiedAt).toISOString() },
    reasonCode: f.complaint ? [{ text: [f.complaint, f.duration && `since ${f.duration}`].filter(Boolean).join(", ") }] : undefined,
    location: [{ location: { display: `Room ${dep.room}, ${dep.en}` } }],
    serviceProvider: { reference: url("Organization", orgId) },
  };

  return strip({
    resourceType: "Bundle",
    id: `parchi-${e.id}`,
    type: "collection",
    timestamp: new Date(e.verifiedAt).toISOString(),
    entry: [organization, patient, encounter].map((resource) => ({ fullUrl: url(resource.resourceType, resource.id), resource })),
  });
}

/** FHIR forbids empty values: drop undefined, empty strings, empty arrays and empty objects. */
function strip<T>(v: T): T {
  if (Array.isArray(v)) return v.map(strip).filter((x) => !isEmpty(x)) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) { const s = strip(x); if (!isEmpty(s)) out[k] = s; }
    return out as T;
  }
  return v;
}
const isEmpty = (x: unknown) => x === undefined || x === null || x === "" || (Array.isArray(x) && !x.length) || (typeof x === "object" && x !== null && !Array.isArray(x) && !Object.keys(x).length);
