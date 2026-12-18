/**
 * Faida Surveys — polls, surveys and consultations in the chat
 * ──────────────────────────────────────────────────────────
 * The dashboard creates a survey for a programme and sends it (outbox
 * template survey_invite). Each person answers one question at a time, in
 * the same chat as everything else from their organisation:
 *
 *   invite → START (or YES straight after the invite, or the agent's start_survey)
 *          → questions → thank you
 *
 * LATER (BAADAYE) pauses; START picks up at the next unanswered question.
 * Answers are encrypted. For an anonymous survey the dashboard never shows
 * who answered what (the link is kept only so nobody answers twice).
 */

const { getPilotStore } = require("./pilot-store");
const { encryptJson, decryptJson } = require("./privacy");
const { dayKey, orgTimeZone } = require("./timezone");

const START = ["start", "anza", "begin"];
const LATER = ["later", "baadaye", "pause"];

/** Participation statuses each audience reaches. "everyone" leaves out people still applying. */
const AUDIENCE = {
  taking_part: ["enrolled"],
  everyone: ["applied", "selected", "not_selected", "enrolled", "completed"],
};

const KIND_LABEL = { poll: "poll", survey: "survey", consultation: "consultation" };

function pilot() {
  // Required lazily: pilot.js requires this module from inside its message handler
  return require("./pilot");
}

function t(lang, en, sw) {
  return lang === "sw" ? sw : en;
}

function norm(text) {
  return String(text || "").trim().toLowerCase().replace(/[.!]+$/g, "");
}

/** Open surveys this participation is invited to, with their response (if any). */
async function openSurveysFor(p, now = new Date()) {
  const store = getPilotStore();
  const surveys = await store.list("surveys", { programme_id: p.programme_id, status: "open" }, { orderBy: "sent_at" });
  if (!surveys.length) return [];
  const org = await store.get("organisations", p.org_id);
  const today = dayKey(now, orgTimeZone(org));
  const out = [];
  for (const s of surveys) {
    if (!(AUDIENCE[s.audience] || AUDIENCE.taking_part).includes(p.status)) continue;
    if (s.closes_at && String(s.closes_at).slice(0, 10) < today) continue;
    const [response] = await store.list("survey_responses", { survey_id: s.id, participation_id: p.id }, { limit: 1 });
    out.push({ survey: s, response: response || null });
  }
  return out;
}

async function getOrCreateResponse(p, survey) {
  const store = getPilotStore();
  const [existing] = await store.list("survey_responses", { survey_id: survey.id, participation_id: p.id }, { limit: 1 });
  if (existing) return existing;
  return store.insert("survey_responses", { org_id: p.org_id, survey_id: survey.id, participation_id: p.id, answers_enc: encryptJson({}) });
}

/** Index of the first question without an answer. */
function nextIndex(survey, answers) {
  const qs = survey.questions || [];
  const i = qs.findIndex((q) => !(q.key in answers));
  return i < 0 ? qs.length : i;
}

/**
 * Starts (or resumes) a survey for this participation. Returns the text to send:
 * the intro and the first unanswered question, or a note that it's done.
 */
async function startSurvey(p, survey, lang) {
  const { questionPrompt, setParticipation, logEvent } = pilot();
  const qs = survey.questions || [];
  if (survey.status !== "open") return { text: t(lang, "That survey has closed.", "Utafiti huo umefungwa."), started: false };
  if (!qs.length) return { text: t(lang, "That survey has no questions yet.", "Utafiti huo bado hauna maswali."), started: false };
  const response = await getOrCreateResponse(p, survey);
  if (response.status === "completed") {
    return { text: t(lang, `You've already answered *${survey.title}*. Thank you.`, `Tayari umejibu *${survey.title}*. Asante.`), started: false };
  }
  const answers = decryptJson(response.answers_enc) || {};
  const i = nextIndex(survey, answers);
  if (response.status !== "started") await getPilotStore().update("survey_responses", response.id, { status: "started" });
  // Keep what we were waiting for before, to restore it afterwards
  const prev = p.awaiting && !["survey_start", "survey_answer"].includes(p.awaiting) ? { prev: p.awaiting, prevMeta: p.awaiting_meta || {} } : {};
  await setParticipation(p, { awaiting: "survey_answer", awaiting_meta: { surveyId: survey.id, i, ...prev } });
  if (i === 0) await logEvent(p, "survey", `Started: ${survey.title}`, { actor: "participant" });
  const intro = (lang === "sw" && survey.intro_sw) || survey.intro;
  const head = i === 0 && intro ? `${intro}\n\n` : "";
  const resume = i > 0 ? t(lang, "Picking up where you stopped.\n\n", "Tunaendelea ulipoishia.\n\n") : "";
  const how = i === 0 ? t(lang, "\n\n_(Reply LATER to stop for now.)_", "\n\n_(Jibu BAADAYE kusimama kwa sasa.)_") : "";
  return { text: `${head}${resume}${questionPrompt(qs[i], i, qs.length, lang)}${how}`, started: true };
}

async function restoreAwaiting(p) {
  const meta = p.awaiting_meta || {};
  await pilot().setParticipation(p, { awaiting: meta.prev || null, awaiting_meta: meta.prevMeta || {} });
}

/** Handles a reply while a survey question is open. */
async function handleSurveyAnswer(p, text, lang) {
  const { parseAnswer, questionPrompt, logEvent } = pilot();
  const store = getPilotStore();
  const meta = p.awaiting_meta || {};
  const survey = await store.get("surveys", meta.surveyId);
  if (!survey || survey.status !== "open") {
    await restoreAwaiting(p);
    return t(lang, "That survey has closed. Thank you.", "Utafiti huo umefungwa. Asante.");
  }
  const s = norm(text);
  if (LATER.includes(s)) {
    await restoreAwaiting(p);
    return t(lang, "OK, we'll stop here. Reply *START* any time to carry on.", "Sawa, tutasimama hapa. Jibu *ANZA* wakati wowote kuendelea.");
  }
  const qs = survey.questions || [];
  const i = Math.min(meta.i || 0, qs.length - 1);
  const parsed = parseAnswer(qs[i], text, false, lang);
  if (!parsed.ok) return parsed.error;

  const response = await getOrCreateResponse(p, survey);
  const answers = decryptJson(response.answers_enc) || {};
  answers[qs[i].key] = parsed.value;
  const next = nextIndex(survey, answers);
  if (next < qs.length) {
    await store.update("survey_responses", response.id, { answers_enc: encryptJson(answers) });
    await pilot().setParticipation(p, { awaiting_meta: { ...meta, i: next } });
    return questionPrompt(qs[next], next, qs.length, lang);
  }
  await store.update("survey_responses", response.id, {
    answers_enc: encryptJson(answers), status: "completed", completed_at: new Date().toISOString(),
  });
  await logEvent(p, "survey", survey.anonymous ? `Answered an anonymous ${KIND_LABEL[survey.kind]}` : `Answered: ${survey.title}`, { actor: "participant" });
  await restoreAwaiting(p);
  return survey.anonymous
    ? t(lang, "Thank you. Your answers have been sent, without your name.", "Asante. Majibu yako yametumwa, bila jina lako.")
    : t(lang, "Thank you. Your answers have been sent to the team.", "Asante. Majibu yako yametumwa kwa timu.");
}

/** Reply to the invitation itself (awaiting survey_start). Returns null to let the rest of the bot answer. */
async function handleSurveyStart(p, text, lang) {
  const { setParticipation } = pilot();
  const store = getPilotStore();
  const survey = await store.get("surveys", (p.awaiting_meta || {}).surveyId);
  const s = norm(text);
  const YES = ["yes", "y", "ndiyo", "ndio", "sawa", "ok", "okay", "1"];
  const NO = ["no", "n", "hapana", "la", "2", "skip", "ruka"];
  if (survey && (YES.includes(s) || START.includes(s))) return (await startSurvey(p, survey, lang)).text;
  await setParticipation(p, { awaiting: null, awaiting_meta: {} });
  if (survey && NO.includes(s)) {
    const response = await getOrCreateResponse(p, survey);
    if (response.status !== "completed") await store.update("survey_responses", response.id, { status: "declined" });
    return t(lang, "OK, no problem.", "Sawa, hakuna shida.");
  }
  return null;
}

/** START (ANZA) when the bot isn't waiting for anything: the latest open survey not yet answered. */
async function startLatestSurvey(parts, lang) {
  for (const p of parts) {
    const open = await openSurveysFor(p);
    const todo = open.reverse().find((x) => !x.response || x.response.status !== "completed");
    if (todo) return (await startSurvey(p, todo.survey, lang)).text;
  }
  return null;
}

module.exports = {
  START,
  AUDIENCE,
  openSurveysFor,
  startSurvey,
  handleSurveyAnswer,
  handleSurveyStart,
  startLatestSurvey,
};
