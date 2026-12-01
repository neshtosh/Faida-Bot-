/**
 * Turning a "Tell us about your programme" enquiry into a workspace: the
 * organisation (pending), its admin and a draft programme with who qualifies,
 * the documents, places and dates filled in.
 *
 * The validation and the programme's questions match the dashboard's
 * (faida-dashboard/lib/pilot/enquiries.ts and service.ts buildQuestions).
 */
import { admin, FaidaError, q, type Row } from "./core.ts";

const keys = (list: string[]) => new Set(list);
export const ORG_KINDS = keys(["county", "national", "ngo", "foundation", "sacco", "employer", "other"]);
const PROGRAMME_TYPES = keys(["training", "grant", "bursary", "cash", "jobs", "health", "farm", "other"]);
const APPLY_CHANNELS = keys(["paper", "office", "online", "ussd", "whatsapp", "field", "none"]);
const WANTS = keys(["reach", "applications", "sessions", "feedback", "reports"]);

export const ROLE_LABELS: Record<string, string> = {
  org_admin: "Organisation admin",
  programme_manager: "Programme manager",
  field_officer: "Field officer",
  me_viewer: "M&E (view only)",
};

export type Values = Record<string, string | string[]>;

const one = (v: Values, k: string) => String((Array.isArray(v[k]) ? (v[k] as string[])[0] : v[k]) ?? "").trim();
const many = (v: Values, k: string, allowed: Set<string>) =>
  (Array.isArray(v[k]) ? (v[k] as string[]) : v[k] ? [String(v[k])] : []).filter((x) => allowed.has(x));
const num = (s: string) => (s && Number(s) > 0 ? Math.floor(Number(s)) : null);
const date = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
export const isEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s);

export function normaliseKenyanPhone(input: string): string | null {
  let d = String(input || "").replace(/\D/g, "");
  if (d.startsWith("00254")) d = d.slice(2);
  if (d.startsWith("0") && d.length === 10) d = `254${d.slice(1)}`;
  else if (d.length === 9 && /^[17]/.test(d)) d = `254${d}`;
  return /^254[17]\d{8}$/.test(d) ? d : null;
}

/** Checks the form and returns the programme_enquiries row to insert. */
export function enquiryFromValues(v: Values): Record<string, unknown> {
  const problems: string[] = [];
  const organisation_name = one(v, "organisation_name");
  const contact_name = one(v, "contact_name");
  const contact_email = one(v, "contact_email").toLowerCase();
  const programme_name = one(v, "programme_name");
  const description = one(v, "description");
  const phoneRaw = one(v, "contact_phone");
  const phone = phoneRaw ? normaliseKenyanPhone(phoneRaw) : "";
  if (!organisation_name) problems.push("your organisation's name");
  if (!contact_name) problems.push("your name");
  if (!isEmail(contact_email)) problems.push("a valid email address");
  if (phoneRaw && !phone) problems.push("a Kenyan phone number (or leave it empty)");
  if (!programme_name) problems.push("the programme's name");
  if (!description) problems.push("what the programme offers");
  if (one(v, "consent") !== "yes") problems.push("your agreement that Faida may contact you");
  const minAge = num(one(v, "min_age")), maxAge = num(one(v, "max_age"));
  if (minAge && maxAge && minAge > maxAge) problems.push("an age range where the minimum is below the maximum");
  if (problems.length) throw new FaidaError(`Please add ${problems.join(", ")}.`);

  const kind = one(v, "organisation_kind");
  const gender = one(v, "gender");
  const type = one(v, "programme_type");
  return {
    organisation_name: organisation_name.slice(0, 200),
    organisation_kind: ORG_KINDS.has(kind) ? kind : "other",
    contact_name: contact_name.slice(0, 200),
    contact_role: one(v, "contact_role").slice(0, 200),
    contact_email: contact_email.slice(0, 200),
    contact_phone: phone || "",
    programme_name: programme_name.slice(0, 200),
    details: {
      programme_type: PROGRAMME_TYPES.has(type) ? type : "other",
      description: description.slice(0, 2000),
      area: one(v, "area").slice(0, 300),
      wards: one(v, "wards").slice(0, 500),
      places: num(one(v, "places")),
      opens_at: date(one(v, "opens_at")),
      closes_at: date(one(v, "closes_at")),
      stage: ["running", "planned", "idea"].includes(one(v, "stage")) ? one(v, "stage") : "planned",
      min_age: minAge,
      max_age: maxAge,
      gender: ["female", "male"].includes(gender) ? gender : "any",
      other_conditions: one(v, "other_conditions").slice(0, 1000),
      documents: one(v, "documents").slice(0, 1000),
      apply_today: many(v, "apply_today", APPLY_CHANNELS),
      has_list: ["yes", "no"].includes(one(v, "has_list")) ? one(v, "has_list") : "",
      list_size: num(one(v, "list_size")),
      has_sessions: ["yes", "no"].includes(one(v, "has_sessions")) ? one(v, "has_sessions") : "",
      wants: many(v, "wants", WANTS),
      anything_else: one(v, "anything_else").slice(0, 2000),
    },
  };
}

// ── The draft programme's questions (same as the dashboard's buildQuestions) ──

const STANDARD: Record<string, Row> = {
  ward: { id: "ward", key: "ward", label: { en: "Which ward do you live in?", sw: "Unaishi wadi gani?" }, type: "text", required: true, standard: "ward" },
  birth_year: { id: "birth_year", key: "birth_year", label: { en: "What year were you born?", sw: "Ulizaliwa mwaka gani?" }, type: "number", required: true, standard: "birth_year" },
  gender: {
    id: "gender", key: "gender", label: { en: "Are you female or male?", sw: "Wewe ni mwanamke au mwanaume?" }, type: "choice", required: true, standard: "gender",
    options: [{ en: "Female", sw: "Mwanamke" }, { en: "Male", sw: "Mwanaume" }, { en: "Prefer not to say", sw: "Sipendi kusema" }],
  },
};

function splitLang(line: string) {
  const [en, sw] = line.split("||").map((x) => x.trim());
  return { en, sw: sw || "" };
}

export function draftProgramme(e: Row, orgId: string, memberId: string) {
  const d = (e.details || {}) as Row;
  const wards = String(d.wards || "").split(",").map((w: string) => w.trim()).filter(Boolean);
  const standard = ["ward", "birth_year", "gender"];
  const questions: Row[] = standard.map((k) => ({ ...STANDARD[k] }));
  String(d.documents || "").split("\n").map((l: string) => l.trim()).filter(Boolean).forEach((line: string, i: number) => {
    questions.push({ id: `doc_${i + 1}`, key: `doc_${i + 1}`, label: splitLang(line), type: "photo", required: true });
  });
  const name = String(e.programme_name).trim();
  return {
    org_id: orgId, created_by: memberId, name,
    code: name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "PRG",
    description: String(d.description || "").trim(), description_sw: "",
    places: d.places || null, opens_at: d.opens_at || null, closes_at: d.closes_at || null,
    eligibility: { minAge: d.min_age || null, maxAge: d.max_age || null, gender: d.gender || "any", wards },
    questions,
  };
}

/** The organisation's profile, from the enquiry's answers. */
export function profileFromEnquiry(e: Row) {
  const d = (e.details || {}) as Row;
  return {
    contact_name: e.contact_name, contact_role: e.contact_role || "", contact_email: e.contact_email, contact_phone: e.contact_phone || "",
    area: d.area || "", wards: d.wards || "", about: "", website: "",
    apply_today: d.apply_today || [], has_list: d.has_list || "", list_size: d.list_size ?? null,
    has_sessions: d.has_sessions || "", wants: d.wants || [], anything_else: d.anything_else || "",
    enquiry_id: e.id,
  };
}

export async function memberByEmail(email: string): Promise<Row | null> {
  const rows = await q(admin().from("org_members").select("*").eq("email", email.toLowerCase()).limit(1));
  return rows[0] || null;
}

/** Creates the pending organisation, its admin and the draft programme, and marks the enquiry set up. */
export async function createWorkspace(e: Row) {
  const sb = admin();
  if (await memberByEmail(e.contact_email)) {
    throw new FaidaError(`${e.contact_email} already has a Faida account. Add the programme in their existing workspace instead.`);
  }
  const org = await q(sb.from("organisations").insert({
    name: e.organisation_name, kind: e.organisation_kind || "other", status: "pending", profile: profileFromEnquiry(e),
  }).select().single());
  const member = await q(sb.from("org_members").insert({
    org_id: org.id, name: e.contact_name, email: String(e.contact_email).toLowerCase(), password_hash: null, role: "org_admin",
  }).select().single());
  const programme = await q(sb.from("programmes").insert(draftProgramme(e, org.id, member.id)).select().single());
  await q(sb.from("programme_enquiries").update({ status: "set_up", org_id: org.id, programme_id: programme.id, updated_at: new Date().toISOString() }).eq("id", e.id));
  return { org, member, programme };
}
