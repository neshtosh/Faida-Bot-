/**
 * Programme enquiries from the public "Tell us about your programme" form
 * (/tell-us), and turning one into a partner: organisation, first admin
 * account and a draft programme pre-filled with what the bot needs
 * (who qualifies, documents, places, dates). Server only.
 */
import { requirePilotStore, type Row } from "./store";
import { normaliseKenyanPhone } from "./phone";
import { APPLY_CHANNELS, ORG_KINDS, PROGRAMME_TYPES, WANTS } from "./kinds";
import { createProgramme, PilotError } from "./service";
import { createPendingOrganisation, inviteDelaySeconds, queueInvite } from "./onboarding";

export type EnquiryValues = Record<string, string | string[]>;

const one = (v: EnquiryValues, k: string) => String((Array.isArray(v[k]) ? (v[k] as string[])[0] : v[k]) ?? "").trim();
const many = (v: EnquiryValues, k: string, allowed: [string, string][]) =>
  (Array.isArray(v[k]) ? (v[k] as string[]) : v[k] ? [String(v[k])] : []).filter((x) => allowed.some(([a]) => a === x));
const num = (s: string) => (s && Number(s) > 0 ? Math.floor(Number(s)) : null);
const date = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

export function formToValues(fd: FormData): EnquiryValues {
  const out: EnquiryValues = {};
  fd.forEach((value, key) => {
    if (key.startsWith("$")) return; // Next's internal action fields
    const v = String(value);
    if (key in out) out[key] = ([] as string[]).concat(out[key] as string[], v);
    else out[key] = ["apply_today", "wants"].includes(key) ? [v] : v;
  });
  return out;
}

/** Validates and stores an enquiry. Throws PilotError with a message for the person filling it in. */
export async function createEnquiry(v: EnquiryValues) {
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
  if (!/^\S+@\S+\.\S+$/.test(contact_email)) problems.push("a valid email address");
  if (phoneRaw && !phone) problems.push("a Kenyan phone number (or leave it empty)");
  if (!programme_name) problems.push("the programme's name");
  if (!description) problems.push("what the programme offers");
  if (one(v, "consent") !== "yes") problems.push("your agreement that Faida may contact you");
  const minAge = num(one(v, "min_age")), maxAge = num(one(v, "max_age"));
  if (minAge && maxAge && minAge > maxAge) problems.push("an age range where the minimum is below the maximum");
  if (problems.length) throw new PilotError(`Please add ${problems.join(", ")}.`);

  const kind = one(v, "organisation_kind");
  const gender = one(v, "gender");
  return requirePilotStore().insert("programme_enquiries", {
    organisation_name: organisation_name.slice(0, 200),
    organisation_kind: ORG_KINDS.some(([k]) => k === kind) ? kind : "other",
    contact_name: contact_name.slice(0, 200),
    contact_role: one(v, "contact_role").slice(0, 200),
    contact_email: contact_email.slice(0, 200),
    contact_phone: phone || "",
    programme_name: programme_name.slice(0, 200),
    details: {
      programme_type: PROGRAMME_TYPES.some(([k]) => k === one(v, "programme_type")) ? one(v, "programme_type") : "other",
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
  });
}

export async function listEnquiries(status?: string) {
  const store = requirePilotStore();
  return store.list("programme_enquiries", status ? { status } : {}, { orderBy: "created_at", desc: true });
}

export async function getEnquiry(id: string) {
  const e = await requirePilotStore().get("programme_enquiries", id);
  if (!e) throw new PilotError("Enquiry not found.");
  return e;
}

export async function updateEnquiry(id: string, patch: { status?: string; notes?: string }) {
  const e = await getEnquiry(id);
  const body: Record<string, unknown> = {};
  if (patch.status && ["new", "contacted", "declined"].includes(patch.status) && e.status !== "set_up") body.status = patch.status;
  if (patch.notes !== undefined) body.notes = patch.notes.slice(0, 4000);
  return requirePilotStore().update("programme_enquiries", e.id, body);
}

/**
 * Sets up the partner from an enquiry: the organisation (pending until its
 * admin accepts the invite), an admin account for the person who wrote in,
 * a draft programme with who qualifies, the documents, places and dates
 * filled in, and an invite email queued to go out after `delaySeconds`.
 */
export async function setUpPartner(id: string, opts: { delaySeconds: number; origin: string }) {
  const e = await getEnquiry(id);
  if (e.status === "set_up") throw new PilotError("This enquiry has already been set up.");
  const store = requirePilotStore();
  const email = String(e.contact_email).toLowerCase();
  const [existing] = await store.list("org_members", { email }, { limit: 1 });
  if (existing) throw new PilotError(`${email} already has a Faida account. Add the programme in their existing workspace instead.`);
  const d = (e.details || {}) as Row;
  const { org, member } = await createPendingOrganisation(e);
  const programme = await createProgramme({ org, member }, {
    name: e.programme_name, code: "", description: d.description || "", description_sw: "",
    places: d.places ? String(d.places) : "", opens_at: d.opens_at || "", closes_at: d.closes_at || "",
    minAge: d.min_age ? String(d.min_age) : "", maxAge: d.max_age ? String(d.max_age) : "",
    gender: d.gender || "any", wards: d.wards || "",
    standard: ["ward", "birth_year", "gender"], extra: "", documents: d.documents || "",
  });
  const invite = await queueInvite(org, member, { delaySeconds: opts.delaySeconds, origin: opts.origin, programmeName: programme.name });
  await store.update("programme_enquiries", e.id, { status: "set_up", org_id: org.id, programme_id: programme.id });
  return { email, orgId: org.id, organisation: org.name as string, programme: programme.name as string, sendAfter: invite.sendAfter.toISOString() };
}

/**
 * Right after the public form: sets the partner up and schedules the invite.
 * If the email already has an account, the enquiry waits for Faida staff.
 */
export async function autoSetUp(enquiry: Row, origin: string): Promise<{ email: string; existingAccount: boolean }> {
  const email = String(enquiry.contact_email).toLowerCase();
  const [existing] = await requirePilotStore().list("org_members", { email }, { limit: 1 });
  if (existing) {
    await requirePilotStore().update("programme_enquiries", enquiry.id, {
      notes: "This email already had a Faida account, so no new workspace was made. Add the programme in their existing workspace.",
    });
    return { email, existingAccount: true };
  }
  await setUpPartner(enquiry.id, { delaySeconds: inviteDelaySeconds(), origin });
  return { email, existingAccount: false };
}
