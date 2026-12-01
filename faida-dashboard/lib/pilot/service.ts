/**
 * Pilot operations for the organisation workspace (docs/PILOT.md).
 *
 * Every function takes the signed-in member's context and checks that the
 * record it touches belongs to the member's organisation (`own`). Messages to
 * participants are queued in `outbox`; the bot sends them
 * (faida-export/src/lib/pilot.js) and handles the replies.
 */
import crypto from "crypto";
import { requirePilotStore, DuplicateError, type Row } from "./store";
import { decryptJson, decryptString, encryptJson, encryptString, hashUserId, isEncryptionConfigured, userIdForPhone } from "./crypto";
import { normaliseKenyanPhone } from "./phone";
import { generateTempPassword, hashPassword, type OrgContext } from "./orgAuth";
import { isRole } from "./roles";

export class PilotError extends Error {}

const store = () => requirePilotStore();

function own<T extends Row | null>(ctx: OrgContext, row: T, what = "Record"): NonNullable<T> {
  if (!row || row.org_id !== ctx.org.id) throw new PilotError(`${what} not found.`);
  return row as NonNullable<T>;
}

function requireEncryption() {
  if (!isEncryptionConfigured()) {
    throw new PilotError("FAIDA_ENCRYPTION_KEY isn't set. It must match the bot's, so names and phone numbers can be stored safely.");
  }
}

async function event(p: Row, kind: string, summary: string, actor: string, detail?: unknown) {
  await store().insert("participation_events", {
    org_id: p.org_id, programme_id: p.programme_id, participation_id: p.id,
    kind, summary, actor, detail_enc: detail ? encryptJson(detail) : null,
  });
}

async function queue(p: Row, template: string, params: Record<string, unknown>) {
  await store().insert("outbox", { org_id: p.org_id, person_id: p.person_id, participation_id: p.id, template, params });
}

// ── Organisations and members (Faida admin creates the first account) ─────

export async function createOrganisation(input: { name: string; kind: string; adminName: string; adminEmail: string }) {
  const name = input.name.trim();
  const email = input.adminEmail.trim().toLowerCase();
  if (!name || !input.adminName.trim() || !/^\S+@\S+\.\S+$/.test(email)) throw new PilotError("Organisation name, admin name and a valid email are required.");
  const org = await store().insert("organisations", {
    name, kind: input.kind || "ngo", verified_at: new Date().toISOString(), verified_by: "faida_admin",
  });
  const tempPassword = generateTempPassword();
  try {
    await store().insert("org_members", {
      org_id: org.id, name: input.adminName.trim(), email, password_hash: hashPassword(tempPassword), role: "org_admin",
    });
  } catch (e) {
    if (e instanceof DuplicateError) throw new PilotError("That email already has an account.");
    throw e;
  }
  return { org, email, tempPassword };
}

export async function addMember(ctx: OrgContext, input: { name: string; email: string; role: string; safeguarding: boolean }) {
  const email = input.email.trim().toLowerCase();
  if (!input.name.trim() || !/^\S+@\S+\.\S+$/.test(email) || !isRole(input.role)) throw new PilotError("Name, a valid email and a role are required.");
  const tempPassword = generateTempPassword();
  try {
    await store().insert("org_members", {
      org_id: ctx.org.id, name: input.name.trim(), email, password_hash: hashPassword(tempPassword),
      role: input.role, safeguarding: !!input.safeguarding,
    });
  } catch (e) {
    if (e instanceof DuplicateError) throw new PilotError("That email already has an account.");
    throw e;
  }
  return { email, tempPassword };
}

export async function updateMember(ctx: OrgContext, memberId: string, patch: { active?: boolean; safeguarding?: boolean; role?: string }) {
  const m = own(ctx, await store().get("org_members", memberId), "Member");
  if (m.id === ctx.member.id && patch.active === false) throw new PilotError("You can't deactivate your own account.");
  const body: Record<string, unknown> = {};
  if (patch.active !== undefined) body.active = patch.active;
  if (patch.safeguarding !== undefined) body.safeguarding = patch.safeguarding;
  if (patch.role !== undefined && isRole(patch.role)) body.role = patch.role;
  await store().update("org_members", m.id, body);
}

export async function listMembers(ctx: OrgContext) {
  return store().list("org_members", { org_id: ctx.org.id }, { orderBy: "created_at" });
}

// ── Programmes ───────────────────────────────────────────────

const STANDARD: Record<string, Row> = {
  ward: { id: "ward", key: "ward", label: { en: "Which ward do you live in?", sw: "Unaishi wadi gani?" }, type: "text", required: true, standard: "ward" },
  birth_year: { id: "birth_year", key: "birth_year", label: { en: "What year were you born?", sw: "Ulizaliwa mwaka gani?" }, type: "number", required: true, standard: "birth_year" },
  gender: {
    id: "gender", key: "gender", label: { en: "Are you female or male?", sw: "Wewe ni mwanamke au mwanaume?" }, type: "choice", required: true, standard: "gender",
    options: [{ en: "Female", sw: "Mwanamke" }, { en: "Male", sw: "Mwanaume" }, { en: "Prefer not to say", sw: "Sipendi kusema" }],
  },
  disability: { id: "disability", key: "disability", label: { en: "Do you live with a disability?", sw: "Je, unaishi na ulemavu?" }, type: "yesno", required: false, standard: "disability" },
};

function splitLang(line: string) {
  const [en, sw] = line.split("||").map((x) => x.trim());
  return { en, sw: sw || "" };
}

/**
 * Builds the questions the bot asks, in order: standard questions, extra
 * questions ("Question" or "Question | option, option", "|| Kiswahili" optional),
 * then required documents (one photo each).
 */
export function buildQuestions(input: { standard: string[]; extra: string; documents: string }) {
  const qs: Row[] = [];
  for (const k of ["ward", "birth_year", "gender", "disability"]) if (input.standard.includes(k)) qs.push({ ...STANDARD[k] });
  input.extra.split("\n").map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    const [q, opts] = line.split(" | ");
    const label = splitLang(q);
    const options = opts ? opts.split(",").map((o) => o.trim()).filter(Boolean) : null;
    qs.push({ id: `q_${i + 1}`, key: `q_${i + 1}`, label, type: options ? "choice" : "text", options: options || undefined, required: true });
  });
  input.documents.split("\n").map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    qs.push({ id: `doc_${i + 1}`, key: `doc_${i + 1}`, label: splitLang(line), type: "photo", required: true });
  });
  return qs;
}

/** Turns stored questions back into the setup form's text fields. */
export function questionsToForm(questions: Row[]) {
  const standard = questions.filter((q) => q.standard).map((q) => q.standard as string);
  const fmt = (q: Row) => `${q.label.en}${q.label.sw ? ` || ${q.label.sw}` : ""}`;
  const extra = questions.filter((q) => !q.standard && q.type !== "photo").map((q) => (q.type === "choice" ? `${fmt(q)} | ${(q.options || []).join(", ")}` : fmt(q))).join("\n");
  const documents = questions.filter((q) => q.type === "photo").map(fmt).join("\n");
  return { standard, extra, documents };
}

export type ProgrammeInput = {
  name: string; code: string; description: string; description_sw: string;
  places: string; opens_at: string; closes_at: string;
  minAge: string; maxAge: string; gender: string; wards: string;
  standard: string[]; extra: string; documents: string;
};

function programmeFields(input: ProgrammeInput) {
  const name = input.name.trim();
  if (!name) throw new PilotError("The programme needs a name.");
  const code = (input.code || name).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "PRG";
  const wards = input.wards.split(",").map((w) => w.trim()).filter(Boolean);
  const num = (v: string) => (v && Number(v) > 0 ? Math.floor(Number(v)) : null);
  const standard = [...input.standard];
  if (wards.length && !standard.includes("ward")) standard.push("ward");
  if ((num(input.minAge) || num(input.maxAge)) && !standard.includes("birth_year")) standard.push("birth_year");
  if (input.gender && input.gender !== "any" && !standard.includes("gender")) standard.push("gender");
  return {
    name, code,
    description: input.description.trim(),
    description_sw: input.description_sw.trim(),
    places: num(input.places),
    opens_at: input.opens_at || null,
    closes_at: input.closes_at || null,
    eligibility: { minAge: num(input.minAge), maxAge: num(input.maxAge), gender: input.gender || "any", wards },
    questions: buildQuestions({ standard, extra: input.extra, documents: input.documents }),
  };
}

export async function createProgramme(ctx: OrgContext, input: ProgrammeInput) {
  return store().insert("programmes", { org_id: ctx.org.id, created_by: ctx.member.id, ...programmeFields(input) });
}

export async function updateProgramme(ctx: OrgContext, id: string, input: ProgrammeInput) {
  const prog = own(ctx, await store().get("programmes", id), "Programme");
  return store().update("programmes", prog.id, programmeFields(input));
}

export async function setProgrammeStatus(ctx: OrgContext, id: string, status: string) {
  const prog = own(ctx, await store().get("programmes", id), "Programme");
  if (!["draft", "open", "selecting", "running"].includes(status)) throw new PilotError("Use “Close the programme” to close it.");
  return store().update("programmes", prog.id, { status });
}

export async function listProgrammes(ctx: OrgContext) {
  return store().list("programmes", { org_id: ctx.org.id }, { orderBy: "created_at", desc: true });
}

export async function getProgramme(ctx: OrgContext, id: string) {
  return own(ctx, await store().get("programmes", id), "Programme");
}

// ── People and sign-up ───────────────────────────────────────

export type PersonView = { person: Row; name: string; phone: string | null; attrs: Record<string, unknown> };

export function viewPerson(person: Row): PersonView {
  return {
    person,
    name: decryptString(person.name_enc) || "(name unavailable)",
    phone: decryptString(person.phone_enc),
    attrs: decryptJson(person.attrs_enc) || {},
  };
}

/**
 * Signs one person up: finds or creates their record in this organisation,
 * adds them to the programme and queues the first message, which names the
 * organisation and asks them to reply YES (docs/PILOT.md §8).
 */
export async function signUpPerson(ctx: OrgContext, programmeId: string, input: { name: string; phone: string; ward?: string; language?: string }) {
  requireEncryption();
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  if (prog.status === "closed") throw new PilotError("This programme is closed.");
  const name = input.name.trim();
  const phone = normaliseKenyanPhone(input.phone);
  if (!name) throw new PilotError("A name is required.");
  if (!phone) throw new PilotError(`“${input.phone}” isn't a Kenyan mobile number.`);
  const language = input.language === "sw" ? "sw" : "en";
  const user_id_hash = hashUserId(userIdForPhone(phone));

  let [person] = await store().list("people", { org_id: ctx.org.id, user_id_hash }, { limit: 1 });
  if (!person) {
    person = await store().insert("people", {
      org_id: ctx.org.id, user_id_hash, name_enc: encryptString(name), phone_enc: encryptString(phone),
      ward: input.ward?.trim() || null, language, created_by: "org",
    });
  }
  const [existing] = await store().list("participations", { programme_id: prog.id, person_id: person.id }, { limit: 1 });
  if (existing) return { status: "already" as const, participation: existing };

  const p = await store().insert("participations", { org_id: ctx.org.id, programme_id: prog.id, person_id: person.id, source: "org_signup" });
  await event(p, "status", `Signed up by ${ctx.member.name}`, ctx.member.id);
  await queue(p, "org_signup_confirm", { name: name.split(/\s+/)[0], partner: ctx.org.name, programme: prog.name });
  return { status: "added" as const, participation: p };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Signs up everyone in a CSV with columns name, phone and optionally ward, language. */
export async function importPeople(ctx: OrgContext, programmeId: string, csv: string) {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new PilotError("The file is empty.");
  let header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  let start = 1;
  if (!header.includes("phone")) { header = ["name", "phone", "ward", "language"]; start = 0; }
  const col = (row: string[], name: string) => row[header.indexOf(name)] || "";
  const result = { added: 0, already: 0, skipped: [] as { line: number; reason: string }[] };
  for (let i = start; i < lines.length; i++) {
    const row = parseCsvLine(lines[i]);
    try {
      const r = await signUpPerson(ctx, programmeId, { name: col(row, "name"), phone: col(row, "phone"), ward: col(row, "ward"), language: col(row, "language") });
      if (r.status === "added") result.added++;
      else result.already++;
    } catch (e) {
      result.skipped.push({ line: i + 1, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return result;
}

export async function listParticipants(ctx: OrgContext, programmeId: string) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  const parts = await store().list("participations", { programme_id: prog.id }, { orderBy: "created_at" });
  const people = parts.length ? await store().list("people", { id: parts.map((p) => p.person_id) }) : [];
  const byId = new Map(people.map((x) => [x.id, viewPerson(x)]));
  return parts.map((p) => ({ participation: p, ...(byId.get(p.person_id) as PersonView) }));
}

export async function getParticipant(ctx: OrgContext, participationId: string) {
  const p = own(ctx, await store().get("participations", participationId), "Person");
  const [person, programme, [application], decisions, events, members] = await Promise.all([
    store().get("people", p.person_id),
    store().get("programmes", p.programme_id),
    store().list("programme_applications", { participation_id: p.id }, { limit: 1 }),
    store().list("decisions", { participation_id: p.id }, { orderBy: "decided_at", desc: true }),
    store().list("participation_events", { participation_id: p.id }, { orderBy: "created_at" }),
    store().list("org_members", { org_id: ctx.org.id }),
  ]);
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  return {
    participation: p,
    programme: programme as Row,
    ...viewPerson(person as Row),
    application: application || null,
    answers: application ? decryptJson<Record<string, unknown>>(application.answers_enc) || {} : {},
    decisions,
    timeline: events.map((e) => ({
      id: e.id as string,
      kind: e.kind as string,
      summary: e.summary as string,
      created_at: e.created_at as string,
      actorName: e.actor === "faida" ? "Faida" : e.actor === "participant" ? "Participant" : memberName.get(e.actor) || "Staff",
      detail: decryptJson<{ text?: string }>(e.detail_enc),
    })),
  };
}

// ── Decisions ────────────────────────────────────────────────

export async function decide(ctx: OrgContext, participationId: string, decision: "selected" | "not_selected", reason: string) {
  const p = own(ctx, await store().get("participations", participationId), "Person");
  if (p.status !== "applied") throw new PilotError("Only submitted applications can be decided.");
  const prog = await store().get("programmes", p.programme_id) as Row;
  if (decision === "not_selected" && !reason.trim()) throw new PilotError("Give a reason. The person can ask for it by replying WHY.");
  if (decision === "selected" && prog.places) {
    const taken = (await store().list("participations", { programme_id: prog.id, status: ["selected", "enrolled", "completed"] })).length;
    if (taken >= prog.places) throw new PilotError(`All ${prog.places} places are taken.`);
  }
  await store().insert("decisions", { org_id: ctx.org.id, participation_id: p.id, decision, reason: reason.trim(), decided_by: ctx.member.id });
  const next = await store().update("participations", p.id, { status: decision, reason: decision === "not_selected" ? reason.trim() : null });
  await event(next, "decision", decision === "selected" ? "Selected" : "Not selected", ctx.member.id, reason.trim() ? { text: reason.trim() } : undefined);
  await queue(next, decision === "selected" ? "decision_selected" : "decision_not_selected", { partner: ctx.org.name, programme: prog.name });
}

async function newCaseReference() {
  for (let i = 0; i < 8; i++) {
    const ref = `FB-${crypto.randomInt(1000, 99999)}`;
    if (!(await store().list("cases", { reference: ref }, { limit: 1 })).length) return ref;
  }
  throw new Error("Could not create a case reference");
}

async function openCase(ctx: OrgContext, p: Row, type: string, summary: string, messages: unknown[] = []) {
  const c = await store().insert("cases", {
    org_id: p.org_id, programme_id: p.programme_id, participation_id: p.id, type, summary,
    reference: await newCaseReference(), messages_enc: encryptJson(messages),
    visibility: type === "safeguarding" ? "authorised_only" : "programme_team",
  });
  await event(p, "case", `Case ${c.reference} opened (${type.replace(/_/g, " ")})`, ctx.member.id);
  return c;
}

export async function requestInfo(ctx: OrgContext, participationId: string, request: string) {
  const p = own(ctx, await store().get("participations", participationId), "Person");
  if (!request.trim()) throw new PilotError("Say what you need from them.");
  const prog = await store().get("programmes", p.programme_id) as Row;
  const c = await openCase(ctx, p, "missing_document", "More information requested", [
    { from: "staff", by: ctx.member.name, text: request.trim(), at: new Date().toISOString() },
  ]);
  await queue(p, "info_request", { programme: prog.name, request: request.trim(), reference: c.reference, meta: { caseId: c.id } });
}

// ── Sessions and attendance ──────────────────────────────────

export async function createSession(ctx: OrgContext, programmeId: string, input: { title: string; date: string; time: string; place: string; bring: string }) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  if (!input.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.time)) throw new PilotError("A title, a date and a time are required.");
  return store().insert("programme_sessions", {
    org_id: ctx.org.id, programme_id: prog.id, title: input.title.trim(),
    starts_at: new Date(`${input.date}T${input.time}:00+03:00`).toISOString(),
    place: input.place.trim(), bring: input.bring.trim(),
  });
}

export async function listSessions(ctx: OrgContext, programmeId: string) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  return store().list("programme_sessions", { programme_id: prog.id }, { orderBy: "starts_at" });
}

export async function getSessionWithAttendance(ctx: OrgContext, sessionId: string) {
  const session = own(ctx, await store().get("programme_sessions", sessionId), "Session");
  const [participants, attendance] = await Promise.all([
    listParticipants(ctx, session.programme_id),
    store().list("attendance", { session_id: session.id }),
  ]);
  const marks = new Map(attendance.map((a) => [a.participation_id, a.status as string]));
  const enrolled = participants.filter((x) => ["enrolled", "completed"].includes(x.participation.status));
  return { session, enrolled: enrolled.map((x) => ({ ...x, mark: marks.get(x.participation.id) || null })) };
}

export async function markAttendance(ctx: OrgContext, sessionId: string, participationId: string, status: "present" | "absent" | "excused") {
  const session = own(ctx, await store().get("programme_sessions", sessionId), "Session");
  const p = own(ctx, await store().get("participations", participationId), "Person");
  if (p.programme_id !== session.programme_id) throw new PilotError("That person isn't in this programme.");
  const [existing] = await store().list("attendance", { session_id: session.id, participation_id: p.id }, { limit: 1 });
  if (existing && existing.status === status) return;
  if (existing) await store().update("attendance", existing.id, { status, marked_by: ctx.member.id, marked_at: new Date().toISOString() });
  else await store().insert("attendance", { org_id: ctx.org.id, session_id: session.id, participation_id: p.id, status, marked_by: ctx.member.id });
  await event(p, "attendance", `${session.title}: ${status}`, ctx.member.id);
  if (status === "absent") {
    const prog = await store().get("programmes", p.programme_id) as Row;
    const c = await openCase(ctx, p, "missed_session", `Missed ${session.title}`);
    await queue(p, "missed_session_checkin", { programme: prog.name, meta: { caseId: c.id } });
  }
}

export async function markSessionHeld(ctx: OrgContext, sessionId: string, askFeedback: boolean) {
  const session = own(ctx, await store().get("programme_sessions", sessionId), "Session");
  if (session.status === "held") return 0;
  await store().update("programme_sessions", session.id, { status: "held", held_at: new Date().toISOString() });
  if (!askFeedback) return 0;
  const prog = await store().get("programmes", session.programme_id) as Row;
  const present = await store().list("attendance", { session_id: session.id, status: "present" });
  for (const a of present) {
    const p = await store().get("participations", a.participation_id);
    if (p) await queue(p, "session_feedback", { programme: prog.name, meta: { sessionId: session.id } });
  }
  return present.length;
}

// ── Cases ────────────────────────────────────────────────────

function canSeeCase(ctx: OrgContext, c: Row) {
  return c.visibility !== "authorised_only" || !!ctx.member.safeguarding;
}

export async function listCases(ctx: OrgContext, programmeId: string) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  const cases = await store().list("cases", { programme_id: prog.id }, { orderBy: "opened_at", desc: true });
  return { visible: cases.filter((c) => canSeeCase(ctx, c)), hidden: cases.filter((c) => !canSeeCase(ctx, c)).length };
}

export async function getCase(ctx: OrgContext, caseId: string) {
  const c = own(ctx, await store().get("cases", caseId), "Case");
  if (!canSeeCase(ctx, c)) throw new PilotError("Only staff allowed to handle safeguarding can open this case.");
  const p = await store().get("participations", c.participation_id) as Row;
  const person = await store().get("people", p.person_id) as Row;
  return { case: c, participation: p, ...viewPerson(person), messages: decryptJson<Record<string, any>[]>(c.messages_enc) || [] };
}

async function caseAndParticipation(ctx: OrgContext, caseId: string) {
  const c = own(ctx, await store().get("cases", caseId), "Case");
  if (!canSeeCase(ctx, c)) throw new PilotError("Only staff allowed to handle safeguarding can change this case.");
  const p = await store().get("participations", c.participation_id) as Row;
  return { c, p };
}

export async function replyToCase(ctx: OrgContext, caseId: string, text: string) {
  const { c, p } = await caseAndParticipation(ctx, caseId);
  if (!text.trim()) throw new PilotError("Write a reply.");
  const messages = decryptJson<Record<string, unknown>[]>(c.messages_enc) || [];
  messages.push({ from: "staff", by: ctx.member.name, text: text.trim(), at: new Date().toISOString() });
  await store().update("cases", c.id, { messages_enc: encryptJson(messages), status: c.status === "open" ? "in_progress" : c.status });
  const prog = await store().get("programmes", c.programme_id) as Row;
  await queue(p, "case_message", { programme: prog.name, message: text.trim(), reference: c.reference, meta: { caseId: c.id } });
  await event(p, "case", `Staff replied on ${c.reference}`, ctx.member.id);
}

export async function resolveCase(ctx: OrgContext, caseId: string, outcome: string) {
  const { c, p } = await caseAndParticipation(ctx, caseId);
  if (!outcome.trim()) throw new PilotError("Describe the outcome. The participant sees it and is asked whether it fixed the problem.");
  await store().update("cases", c.id, { status: "resolved", outcome: outcome.trim(), resolved_at: new Date().toISOString() });
  await queue(p, "case_update", { reference: c.reference, outcome: outcome.trim(), meta: { caseId: c.id } });
  await event(p, "case", `${c.reference} resolved`, ctx.member.id);
}

export async function updateCase(ctx: OrgContext, caseId: string, patch: { assignee_id?: string | null; type?: string; status?: string }) {
  const { c, p } = await caseAndParticipation(ctx, caseId);
  const body: Record<string, unknown> = {};
  if (patch.assignee_id !== undefined) {
    if (patch.assignee_id) own(ctx, await store().get("org_members", patch.assignee_id), "Member");
    body.assignee_id = patch.assignee_id || null;
  }
  if (patch.type && ["missed_session", "concern", "grievance", "safeguarding", "missing_document"].includes(patch.type)) {
    body.type = patch.type;
    body.visibility = patch.type === "safeguarding" ? "authorised_only" : c.visibility;
  }
  if (patch.status === "closed") { body.status = "closed"; body.closed_at = new Date().toISOString(); }
  await store().update("cases", c.id, body);
  if (body.type && body.type !== c.type) await event(p, "case", `${c.reference} marked as ${String(body.type).replace(/_/g, " ")}`, ctx.member.id);
}

// ── Closing ──────────────────────────────────────────────────

export async function closeProgramme(ctx: OrgContext, programmeId: string, completedIds: string[]) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  if (prog.status === "closed") throw new PilotError("This programme is already closed.");
  const enrolled = await store().list("participations", { programme_id: prog.id, status: "enrolled" });
  const done = new Set(completedIds);
  for (const p of enrolled) {
    const finished = done.has(p.id);
    const next = await store().update("participations", p.id, finished ? { status: "completed" } : { status: "withdrawn", reason: "did_not_complete" });
    await event(next, "status", finished ? "Completed the programme" : "Did not complete", ctx.member.id);
    await queue(next, "programme_closing", { programme: prog.name });
  }
  await store().update("programmes", prog.id, { status: "closed" });
  return { completed: enrolled.filter((p) => done.has(p.id)).length, notCompleted: enrolled.filter((p) => !done.has(p.id)).length };
}

// ── Overview and report ──────────────────────────────────────

export const SUPPRESS_BELOW = 5;

/** Counts of 1–4 are shown as "<5" so nobody can be picked out of a small group. */
export function suppress(n: number): string {
  return n > 0 && n < SUPPRESS_BELOW ? `<${SUPPRESS_BELOW}` : String(n);
}

const STAGES = ["signed_up", "confirmed", "applied", "selected", "enrolled", "completed"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = {
  signed_up: "Signed up", confirmed: "Confirmed (said YES)", applied: "Applied", selected: "Selected", enrolled: "Took their place", completed: "Completed",
};

function ageBand(birthYear: unknown) {
  const by = Number(birthYear);
  if (!by) return "Not given";
  const age = new Date().getFullYear() - by;
  if (age < 18) return "Under 18";
  if (age <= 24) return "18–24";
  if (age <= 29) return "25–29";
  if (age <= 35) return "30–35";
  return "36+";
}

export async function programmeReport(ctx: OrgContext, programmeId: string) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  const s = store();
  const [parts, decisions, sessions, attendance, cases, events] = await Promise.all([
    s.list("participations", { programme_id: prog.id }),
    s.list("decisions", { org_id: ctx.org.id }),
    s.list("programme_sessions", { programme_id: prog.id }, { orderBy: "starts_at" }),
    s.list("attendance", { org_id: ctx.org.id }),
    s.list("cases", { programme_id: prog.id }),
    s.list("participation_events", { programme_id: prog.id, summary: "Accepted place" }),
  ]);
  const people = parts.length ? await s.list("people", { id: parts.map((p) => p.person_id) }) : [];
  const personById = new Map(people.map((x) => [x.id, x]));
  const selectedIds = new Set(decisions.filter((d) => d.decision === "selected").map((d) => d.participation_id));
  const acceptedIds = new Set(events.map((e) => e.participation_id));

  const reached = (p: Row): Record<Stage, boolean> => ({
    signed_up: true,
    confirmed: p.status !== "invited" && !(p.status === "declined" && p.reason === "declined_signup"),
    applied: !!p.reference_code,
    selected: selectedIds.has(p.id),
    enrolled: ["enrolled", "completed"].includes(p.status) || acceptedIds.has(p.id),
    completed: p.status === "completed",
  });

  const funnel = Object.fromEntries(STAGES.map((st) => [st, parts.filter((p) => reached(p)[st]).length])) as Record<Stage, number>;

  const tally = (values: (string | null | undefined)[]) => {
    const m = new Map<string, number>();
    for (const v of values) if (v) m.set(v, (m.get(v) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const REASON_LABELS: Record<string, string> = {
    declined_signup: "Didn't confirm (said NO or STOP)", declined_place: "Turned down their place",
    left_by_participant: "Left the programme", did_not_complete: "Didn't complete",
  };
  const notSelectedReasons = tally(decisions.filter((d) => d.decision === "not_selected" && parts.some((p) => p.id === d.participation_id)).map((d) => d.reason || "No reason given"));
  const dropReasons = tally(parts.filter((p) => ["declined", "withdrawn"].includes(p.status)).map((p) => REASON_LABELS[p.reason] || p.reason || "Unknown"));

  const sessionRows = sessions.map((ses) => {
    const marks = attendance.filter((a) => a.session_id === ses.id);
    const count = (st: string) => marks.filter((a) => a.status === st).length;
    return { session: ses, present: count("present"), absent: count("absent"), excused: count("excused") };
  });

  const days = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86400000;
  const resolveDays = cases.filter((c) => c.resolved_at).map((c) => days(c.opened_at, c.resolved_at)).sort((a, b) => a - b);
  const median = resolveDays.length ? resolveDays[Math.floor(resolveDays.length / 2)] : null;
  const caseTypes = tally(cases.map((c) => c.type));
  const openCases = cases.filter((c) => c.status === "open" || c.status === "in_progress").length;

  const attrsOf = (p: Row): Record<string, any> => decryptJson<Record<string, any>>(personById.get(p.person_id)?.attrs_enc) || {};
  const dims: Record<string, (p: Row) => string> = {
    Ward: (p) => personById.get(p.person_id)?.ward || "Not given",
    Gender: (p) => String(attrsOf(p).gender || "Not given"),
    "Age group": (p) => ageBand(attrsOf(p).birth_year),
    Disability: (p) => {
      const d = attrsOf(p).disability;
      return d === true ? "Yes" : d === false ? "No" : "Not given";
    },
  };
  const breakdowns = Object.entries(dims).map(([dimension, fn]) => {
    const groups = new Map<string, Row[]>();
    for (const p of parts) {
      const k = fn(p);
      groups.set(k, [...(groups.get(k) || []), p]);
    }
    return {
      dimension,
      rows: [...groups.entries()].sort().map(([value, ps]) => ({
        value,
        counts: Object.fromEntries(STAGES.map((st) => [st, ps.filter((p) => reached(p)[st]).length])) as Record<Stage, number>,
      })),
    };
  });

  return { programme: prog, funnel, notSelectedReasons, dropReasons, sessionRows, caseTypes, openCases, totalCases: cases.length, medianDaysToResolve: median, breakdowns };
}

/** The report as CSV rows (small counts suppressed). */
export function reportToCsv(r: Awaited<ReturnType<typeof programmeReport>>): string {
  const rows: string[][] = [["section", "dimension", "group", "measure", "count"]];
  for (const st of STAGES) rows.push(["funnel", "", "", STAGE_LABELS[st], String(r.funnel[st])]);
  for (const [reason, n] of r.notSelectedReasons) rows.push(["not selected", "", "", reason, suppress(n)]);
  for (const [reason, n] of r.dropReasons) rows.push(["left or declined", "", "", reason, suppress(n)]);
  for (const s of r.sessionRows) for (const k of ["present", "absent", "excused"] as const) rows.push(["attendance", s.session.title, "", k, String(s[k])]);
  for (const [type, n] of r.caseTypes) rows.push(["cases", "", "", type, String(n)]);
  for (const b of r.breakdowns) for (const g of b.rows) for (const st of STAGES) rows.push(["breakdown", b.dimension, g.value, STAGE_LABELS[st], suppress(g.counts[st])]);
  return rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n");
}

/** Programme overview: counts and what needs attention today. */
export async function programmeOverview(ctx: OrgContext, programmeId: string) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  const s = store();
  const [parts, cases, sessions, apps] = await Promise.all([
    s.list("participations", { programme_id: prog.id }),
    s.list("cases", { programme_id: prog.id }),
    s.list("programme_sessions", { programme_id: prog.id }, { orderBy: "starts_at" }),
    s.list("programme_applications", { programme_id: prog.id }),
  ]);
  const byStatus = (st: string) => parts.filter((p) => p.status === st).length;
  const appliedIds = new Set(parts.filter((p) => p.status === "applied").map((p) => p.id));
  const withGaps = apps.filter((a) => appliedIds.has(a.participation_id) && (a.checks || []).some((c: Row) => c.result !== "pass")).length;
  const now = Date.now();
  const upcoming = sessions.filter((x) => x.status === "planned" && new Date(x.starts_at).getTime() > now - 6 * 3600000).slice(0, 3);
  const visibleCases = cases.filter((c) => canSeeCase(ctx, c));
  return {
    programme: prog,
    counts: {
      signedUp: parts.length,
      awaitingYes: byStatus("invited"),
      applying: byStatus("confirmed"),
      toDecide: byStatus("applied"),
      selected: byStatus("selected"),
      enrolled: byStatus("enrolled"),
      completed: byStatus("completed"),
    },
    applicationsWithGaps: withGaps,
    openCases: visibleCases.filter((c) => c.status === "open" || c.status === "in_progress").length,
    upcoming,
  };
}

/** Recent outbox problems, so staff can see messages that didn't go out. */
export async function failedMessages(ctx: OrgContext, programmeId: string) {
  const prog = own(ctx, await store().get("programmes", programmeId), "Programme");
  const parts = await store().list("participations", { programme_id: prog.id });
  if (!parts.length) return [];
  return store().list("outbox", { participation_id: parts.map((p) => p.id), status: "failed" });
}
