/**
 * Engagement for the organisation workspace (migration 13_engagement.sql):
 * information people can ask Faida about, announcements, and polls, surveys
 * and consultations answered in the chat. The bot side is
 * faida-export/src/lib/engagement.js and surveys.js.
 */
import { requirePilotStore, type Row } from "./store";
import { decryptJson, decryptString } from "./crypto";
import type { OrgContext } from "./orgAuth";
import { PilotError } from "./service";

const store = () => requirePilotStore();

/** People who have said YES and haven't left: who announcements reach. */
const ENGAGED = ["confirmed", "applied", "selected", "not_selected", "enrolled", "completed"];

/** Who each survey audience reaches (the same lists as the bot's surveys.js). */
export const AUDIENCE: Record<string, { label: string; statuses: string[] }> = {
  taking_part: { label: "People taking part", statuses: ["enrolled"] },
  everyone: { label: "Everyone who has applied or taken part", statuses: ["applied", "selected", "not_selected", "enrolled", "completed"] },
};

export const SURVEY_KINDS: Record<string, { label: string; hint: string }> = {
  poll: { label: "Poll", hint: "One or two quick questions" },
  survey: { label: "Survey", hint: "Several questions" },
  consultation: { label: "Consultation", hint: "Background, then people's views in their own words" },
};

/** An anonymous survey shows written answers only once this many people have answered. */
export const ANONYMOUS_MIN = 3;

function own<T extends Row | null>(ctx: OrgContext, row: T, what = "Record"): NonNullable<T> {
  if (!row || row.org_id !== ctx.org.id) throw new PilotError(`${what} not found.`);
  return row as NonNullable<T>;
}

// ── Information and announcements ─────────────────────────────

/** Entries for this programme, and those for everyone in the organisation. */
export async function listInfo(ctx: OrgContext, programmeId: string) {
  own(ctx, await store().get("programmes", programmeId), "Programme");
  const rows = await store().list("org_info", { org_id: ctx.org.id }, { orderBy: "updated_at", desc: true });
  return rows.filter((r) => !r.programme_id || r.programme_id === programmeId);
}

export async function getInfo(ctx: OrgContext, id: string) {
  return own(ctx, await store().get("org_info", id), "Information");
}

export type InfoInput = { title: string; body: string; body_sw: string; scope: string; status: string };

function infoFields(input: InfoInput, programmeId: string) {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || !body) throw new PilotError("Add a title and the information itself.");
  return {
    title: title.slice(0, 200),
    body: body.slice(0, 4000),
    body_sw: input.body_sw.trim().slice(0, 4000),
    programme_id: input.scope === "everyone" ? null : programmeId,
    status: input.status === "draft" ? "draft" : "published",
  };
}

export async function createInfo(ctx: OrgContext, programmeId: string, input: InfoInput) {
  own(ctx, await store().get("programmes", programmeId), "Programme");
  return store().insert("org_info", { org_id: ctx.org.id, created_by: ctx.member.id, ...infoFields(input, programmeId) });
}

export async function updateInfo(ctx: OrgContext, id: string, programmeId: string, input: InfoInput) {
  const row = await getInfo(ctx, id);
  return store().update("org_info", row.id, infoFields(input, programmeId));
}

export async function deleteInfo(ctx: OrgContext, id: string) {
  const row = await getInfo(ctx, id);
  await store().remove("org_info", row.id);
}

/** Participations an announcement or survey reaches, one per person. */
async function audienceFor(ctx: OrgContext, programmeIds: string[], statuses: string[]) {
  const parts = await store().list("participations", { org_id: ctx.org.id, programme_id: programmeIds, status: statuses });
  const seen = new Set<string>();
  return parts.filter((p) => (seen.has(p.person_id) ? false : (seen.add(p.person_id), true)));
}

/** Sends a published entry to everyone it is for, as a message they can reply to. */
export async function announceInfo(ctx: OrgContext, id: string) {
  const row = await getInfo(ctx, id);
  if (row.status !== "published") throw new PilotError("Publish this information before sending it.");
  const programmeIds = row.programme_id
    ? [row.programme_id]
    : (await store().list("programmes", { org_id: ctx.org.id })).map((p) => p.id);
  const people = await audienceFor(ctx, programmeIds, ENGAGED);
  if (!people.length) throw new PilotError("Nobody to send it to yet: people get it once they've said YES.");
  const body = row.body.length > 700 ? `${row.body.slice(0, 690)}…` : row.body;
  for (const p of people) {
    await store().insert("outbox", {
      org_id: ctx.org.id, person_id: p.person_id, participation_id: p.id, template: "announcement",
      params: { partner: ctx.org.name, title: row.title, body },
    });
  }
  await store().update("org_info", row.id, { announced_at: new Date().toISOString() });
  return people.length;
}

// ── Polls, surveys and consultations ──────────────────────────

/**
 * Questions, one per line: "Question", "Question | option, option" for a
 * choice, "|| Kiswahili" for a translation, and "(optional)" at the end of
 * the question to let people skip it.
 */
export function parseSurveyQuestions(text: string) {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const [q, opts] = line.split(" | ");
    const optional = /\(optional\)\s*$/i.test(q.split("||")[0]);
    const [en, sw] = q.split("||").map((x) => x.trim().replace(/\s*\(optional\)\s*$/i, ""));
    const options = opts ? opts.split(",").map((o) => o.trim()).filter(Boolean) : null;
    if (options && options.length < 2) throw new PilotError(`Question ${i + 1}: a choice needs at least two options.`);
    return {
      key: `q_${i + 1}`,
      label: { en, sw: sw || "" },
      type: options ? "choice" : "text",
      ...(options ? { options } : {}),
      required: !optional,
    };
  });
}

export function surveyQuestionsToText(questions: Row[]) {
  return (questions || []).map((q) => {
    const label = `${q.label.en}${q.label.sw ? ` || ${q.label.sw}` : ""}${q.required ? "" : " (optional)"}`;
    return q.type === "choice" ? `${label} | ${(q.options || []).join(", ")}` : label;
  }).join("\n");
}

export type SurveyInput = {
  kind: string; title: string; intro: string; intro_sw: string; questions: string;
  audience: string; anonymous: boolean; closes_at: string;
};

function surveyFields(input: SurveyInput) {
  const title = input.title.trim();
  if (!title) throw new PilotError("Give it a title people will recognise.");
  const questions = parseSurveyQuestions(input.questions);
  if (!questions.length) throw new PilotError("Add at least one question.");
  if (questions.length > 15) throw new PilotError("Keep it to 15 questions or fewer: people answer on their phones.");
  return {
    kind: SURVEY_KINDS[input.kind] ? input.kind : "survey",
    title: title.slice(0, 200),
    intro: input.intro.trim().slice(0, 1500),
    intro_sw: input.intro_sw.trim().slice(0, 1500),
    questions,
    audience: AUDIENCE[input.audience] ? input.audience : "taking_part",
    anonymous: input.anonymous,
    closes_at: input.closes_at || null,
  };
}

export async function listSurveys(ctx: OrgContext, programmeId: string) {
  own(ctx, await store().get("programmes", programmeId), "Programme");
  const surveys = await store().list("surveys", { programme_id: programmeId }, { orderBy: "created_at", desc: true });
  return Promise.all(surveys.map(async (s) => {
    const responses = await store().list("survey_responses", { survey_id: s.id });
    return { survey: s, completed: responses.filter((r) => r.status === "completed").length, started: responses.filter((r) => r.status === "started").length };
  }));
}

export async function getSurvey(ctx: OrgContext, id: string) {
  return own(ctx, await store().get("surveys", id), "Survey");
}

export async function createSurvey(ctx: OrgContext, programmeId: string, input: SurveyInput) {
  own(ctx, await store().get("programmes", programmeId), "Programme");
  return store().insert("surveys", { org_id: ctx.org.id, programme_id: programmeId, created_by: ctx.member.id, ...surveyFields(input) });
}

export async function updateSurvey(ctx: OrgContext, id: string, input: SurveyInput) {
  const s = await getSurvey(ctx, id);
  if (s.status !== "draft") throw new PilotError("It has been sent, so its questions can't change. Close it and start a new one.");
  return store().update("surveys", s.id, surveyFields(input));
}

/** Opens the survey and invites everyone in its audience. Returns how many were invited. */
export async function sendSurvey(ctx: OrgContext, id: string) {
  const s = await getSurvey(ctx, id);
  if (s.status !== "draft") throw new PilotError("It has already been sent.");
  if (!(s.questions || []).length) throw new PilotError("Add at least one question first.");
  const people = await audienceFor(ctx, [s.programme_id], AUDIENCE[s.audience]?.statuses || AUDIENCE.taking_part.statuses);
  if (!people.length) throw new PilotError("Nobody is in this audience yet.");
  await store().update("surveys", s.id, { status: "open", sent_at: new Date().toISOString() });
  for (const p of people) {
    await store().insert("outbox", {
      org_id: ctx.org.id, person_id: p.person_id, participation_id: p.id, template: "survey_invite",
      params: { partner: ctx.org.name, title: s.title, count: (s.questions || []).length, meta: { surveyId: s.id } },
    });
  }
  return people.length;
}

export async function closeSurvey(ctx: OrgContext, id: string) {
  const s = await getSurvey(ctx, id);
  if (s.status === "closed") return;
  await store().update("surveys", s.id, { status: "closed" });
}

export async function deleteSurvey(ctx: OrgContext, id: string) {
  const s = await getSurvey(ctx, id);
  if (s.status !== "draft") throw new PilotError("Only a draft can be deleted. Close it instead.");
  await store().remove("surveys", s.id);
}

type QuestionResult = {
  key: string; label: string; type: string; answered: number;
  counts?: { option: string; n: number }[];
  texts?: { text: string; name: string | null }[];
  textsHidden?: boolean;
};

/** Results by question. Anonymous: no names, and written answers only once enough people have answered. */
export async function surveyResults(ctx: OrgContext, id: string) {
  const s = await getSurvey(ctx, id);
  const responses = (await store().list("survey_responses", { survey_id: s.id })).filter((r) => r.status === "completed");
  const invited = (await store().list("outbox", { template: "survey_invite", org_id: ctx.org.id })).filter((m) => m.params?.meta?.surveyId === s.id).length;
  const rows: { answers: Record<string, unknown>; name: string | null }[] = [];
  for (const r of responses) {
    let name: string | null = null;
    if (!s.anonymous) {
      const p = await store().get("participations", r.participation_id);
      const person = p ? await store().get("people", p.person_id) : null;
      name = person ? decryptString(person.name_enc) : null;
    }
    rows.push({ answers: decryptJson<Record<string, unknown>>(r.answers_enc) || {}, name });
  }
  const hideTexts = s.anonymous && rows.length < ANONYMOUS_MIN;
  const questions: QuestionResult[] = (s.questions || []).map((q: Row) => {
    const given = rows.filter((r) => r.answers[q.key] !== undefined && r.answers[q.key] !== null);
    if (q.type === "choice") {
      const counts = (q.options || []).map((o: string) => ({ option: o, n: given.filter((r) => r.answers[q.key] === o).length }));
      return { key: q.key, label: q.label.en, type: q.type, answered: given.length, counts };
    }
    const texts = hideTexts ? [] : given.map((r) => ({ text: String(r.answers[q.key]), name: r.name }));
    // Anonymous: alphabetical order, so the order doesn't hint at who answered when
    if (s.anonymous) texts.sort((a, b) => a.text.localeCompare(b.text));
    return { key: q.key, label: q.label.en, type: q.type, answered: given.length, texts, textsHidden: hideTexts };
  });
  return { survey: s, invited, completed: rows.length, questions, rows };
}

function csvCell(v: unknown) {
  const t = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** One row per answer set; names only when the survey isn't anonymous. */
export function surveyToCsv(r: Awaited<ReturnType<typeof surveyResults>>) {
  const qs = (r.survey.questions || []) as Row[];
  const header = [...(r.survey.anonymous ? [] : ["Name"]), ...qs.map((q) => q.label.en)];
  const rows = r.survey.anonymous && r.rows.length < ANONYMOUS_MIN ? [] : r.rows.slice();
  if (r.survey.anonymous) rows.sort(() => 0.5 - Math.random());
  const lines = rows.map((row) => [...(r.survey.anonymous ? [] : [row.name]), ...qs.map((q) => row.answers[q.key])].map(csvCell).join(","));
  return [header.map(csvCell).join(","), ...lines].join("\n");
}
