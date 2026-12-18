/**
 * Faida Pilot — the participant's side of a partner programme
 * ──────────────────────────────────────────────────────────
 * docs/PILOT.md §3 and §7. The dashboard writes programmes, sign-ups,
 * decisions, sessions and case updates; the bot:
 *   - sends what the dashboard queued in `outbox` (processOutbox)
 *   - queues session and closing-date reminders (runPilotReminders)
 *   - handles replies from people in a programme (handlePilotMessage):
 *     confirming a sign-up, applying in the chat, taking a place, check-ins,
 *     feedback, concerns, case replies, STOP, "where is my application?"
 *
 * A participation's `awaiting` field says which reply the bot expects next;
 * it is set when a message is sent (pilot-templates.js) and cleared when the
 * reply is handled. People who are not in a programme never reach this module.
 */

const crypto = require("crypto");
const { getPilotStore } = require("./pilot-store");
const { getTemplate, renderTemplate, templateParams } = require("./pilot-templates");
const { hashUserId, encryptJson, decryptJson, decryptString, isEncryptionConfigured } = require("./privacy");
const { logger } = require("./logger");
const { orgTimeZone, dayKey } = require("./timezone");

const YES = ["yes", "y", "ndiyo", "ndio", "sawa", "ok", "okay", "1"];
const NO = ["no", "n", "hapana", "la", "2"];
const NOT_YET = ["not yet", "bado", "no", "hapana"];
const STOP = ["stop", "sitisha", "unsubscribe"];
const SKIP = ["skip", "ruka"];
const EDIT = ["edit", "badilisha", "rekebisha"];
const WHY = ["why", "kwa nini", "kwanini", "sababu"];
const STATUS = ["status", "hali", "where is my application", "where is my application?", "ombi langu", "ombi langu liko wapi", "ombi langu liko wapi?"];

const ENDED = ["withdrawn", "declined"];

function norm(text) {
  return String(text || "").trim().toLowerCase().replace(/[.!]+$/, "");
}

function t(lang, en, sw) {
  return lang === "sw" ? sw : en;
}

// ── Records helpers ──────────────────────────────────────────

async function logEvent(p, kind, summary, { detail, actor = "faida" } = {}) {
  const store = getPilotStore();
  await store.insert("participation_events", {
    org_id: p.org_id,
    programme_id: p.programme_id,
    participation_id: p.id,
    kind,
    summary,
    detail_enc: detail ? encryptJson(detail) : null,
    actor,
  });
}

async function setParticipation(p, patch) {
  const next = await getPilotStore().update("participations", p.id, patch);
  Object.assign(p, next);
  return p;
}

function randomCode(len) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (const b of crypto.randomBytes(len)) out += chars[b % chars.length];
  return out;
}

async function uniqueValue(table, column, make) {
  const store = getPilotStore();
  for (let i = 0; i < 8; i++) {
    const value = make();
    const taken = await store.list(table, { [column]: value }, { limit: 1 });
    if (!taken.length) return value;
  }
  throw new Error(`Could not generate a unique ${column}`);
}

/** Opens a case and returns it. `messages` are [{from, text, at}]. */
async function openCase(p, { type, summary, messages = [], visibility = "programme_team" }) {
  const reference = await uniqueValue("cases", "reference", () => `FB-${crypto.randomInt(1000, 99999)}`);
  const row = await getPilotStore().insert("cases", {
    org_id: p.org_id,
    programme_id: p.programme_id,
    participation_id: p.id,
    type,
    reference,
    summary,
    visibility,
    messages_enc: encryptJson(messages),
  });
  await logEvent(p, "case", `Case ${reference} opened (${type.replace(/_/g, " ")})`);
  return row;
}

async function appendCaseMessage(caseRow, message) {
  const messages = decryptJson(caseRow.messages_enc) || [];
  messages.push(message);
  return getPilotStore().update("cases", caseRow.id, { messages_enc: encryptJson(messages) });
}

// ── Questions and checks ─────────────────────────────────────

function questionLabel(q, lang) {
  const l = q.label || {};
  return (lang === "sw" && l.sw) || l.en || q.key;
}

function optionLabel(o, lang) {
  if (typeof o === "string") return o;
  return (lang === "sw" && o.sw) || o.en || "";
}

function questionPrompt(q, i, total, lang) {
  let s = `*${i + 1}/${total}* ${questionLabel(q, lang)}`;
  if (q.type === "choice") {
    s += "\n" + (q.options || []).map((o, k) => `${k + 1}. ${optionLabel(o, lang)}`).join("\n");
  } else if (q.type === "yesno") {
    s += t(lang, "\nReply YES or NO.", "\nJibu NDIYO au HAPANA.");
  } else if (q.type === "photo") {
    s += t(lang, "\nSend a photo.", "\nTuma picha.");
  }
  if (!q.required) s += t(lang, "\n_(Optional: reply SKIP to leave it out.)_", "\n_(Si lazima: jibu RUKA kuiacha.)_");
  return s;
}

/** Parses one answer. Returns { ok, value } or { ok: false, error }. */
function parseAnswer(q, text, hasImage, lang) {
  const s = norm(text);
  if (!q.required && SKIP.includes(s)) return { ok: true, value: null, skipped: true };
  switch (q.type) {
    case "photo":
      return hasImage ? { ok: true, value: "photo" } : { ok: false, error: t(lang, "Please send a photo.", "Tafadhali tuma picha.") };
    case "yesno":
      if (YES.includes(s)) return { ok: true, value: true };
      if (NO.includes(s)) return { ok: true, value: false };
      return { ok: false, error: t(lang, "Please reply YES or NO.", "Tafadhali jibu NDIYO au HAPANA.") };
    case "number": {
      const m = s.replace(/[\s,]/g, "").match(/^\d{1,9}$/);
      if (!m) return { ok: false, error: t(lang, "Please reply with a number.", "Tafadhali jibu kwa namba.") };
      const n = Number(m[0]);
      if (q.standard === "birth_year" && (n < 1900 || n > new Date().getFullYear())) {
        return { ok: false, error: t(lang, "Please reply with the year you were born, e.g. 2001.", "Tafadhali jibu mwaka uliozaliwa, mfano 2001.") };
      }
      return { ok: true, value: n };
    }
    case "choice": {
      const opts = q.options || [];
      const idx = /^\d+$/.test(s) ? Number(s) - 1 : opts.findIndex((o) => [optionLabel(o, "en"), optionLabel(o, "sw")].some((l) => norm(l) === s));
      if (idx < 0 || idx >= opts.length) return { ok: false, error: t(lang, "Please reply with one of the numbers.", "Tafadhali jibu kwa moja ya namba.") };
      return { ok: true, value: optionLabel(opts[idx], "en") };
    }
    default: {
      const v = String(text || "").trim();
      if (!v) return { ok: false, error: t(lang, "Please type your answer.", "Tafadhali andika jibu lako.") };
      return { ok: true, value: v.slice(0, 500) };
    }
  }
}

/**
 * Automatic checks for an application (shown apart from human decisions).
 * Returns [{ rule, label, result: "pass" | "fail" | "missing" }].
 */
function computeChecks(programme, answers, documents, person) {
  const checks = [];
  const qs = programme.questions || [];
  const docKeys = new Set((documents || []).map((d) => d.key));
  for (const q of qs) {
    if (!q.required) continue;
    const present = q.type === "photo" ? docKeys.has(q.key) : answers[q.key] !== undefined && answers[q.key] !== null;
    checks.push({ rule: `answered:${q.key}`, label: q.type === "photo" ? `Document: ${questionLabel(q, "en")}` : `Answered: ${questionLabel(q, "en")}`, result: present ? "pass" : "missing" });
  }
  const e = programme.eligibility || {};
  const byStandard = (std) => {
    const q = qs.find((x) => x.standard === std);
    return q ? answers[q.key] : undefined;
  };
  if (e.minAge || e.maxAge) {
    const by = byStandard("birth_year");
    if (by == null) checks.push({ rule: "age", label: `Age ${e.minAge || "?"}–${e.maxAge || "?"}`, result: "missing" });
    else {
      const age = new Date().getFullYear() - Number(by);
      const ok = (!e.minAge || age >= e.minAge) && (!e.maxAge || age <= e.maxAge);
      checks.push({ rule: "age", label: `Age ${e.minAge || "?"}–${e.maxAge || "?"} (about ${age})`, result: ok ? "pass" : "fail" });
    }
  }
  if (e.gender && e.gender !== "any") {
    const g = byStandard("gender");
    checks.push({ rule: "gender", label: `Gender: ${e.gender}`, result: g == null ? "missing" : norm(g) === norm(e.gender) ? "pass" : "fail" });
  }
  if (Array.isArray(e.wards) && e.wards.length) {
    const ward = byStandard("ward") || (person && person.ward);
    const ok = ward && e.wards.some((w) => norm(w) === norm(ward));
    checks.push({ rule: "ward", label: `Ward: ${e.wards.join(", ")}`, result: !ward ? "missing" : ok ? "pass" : "fail" });
  }
  return checks;
}

// ── Lookups ──────────────────────────────────────────────────

async function getContext(p) {
  const store = getPilotStore();
  const [programme, person, org] = await Promise.all([
    store.get("programmes", p.programme_id),
    store.get("people", p.person_id),
    store.get("organisations", p.org_id),
  ]);
  return { programme, person, org, lang: person && person.language === "sw" ? "sw" : "en" };
}

/** All participations for the WhatsApp user, newest first. */
async function participationsForUser(userId) {
  const store = getPilotStore();
  const people = await store.list("people", { user_id_hash: hashUserId(userId) });
  if (!people.length) return [];
  return store.list("participations", { person_id: people.map((x) => x.id) }, { orderBy: "updated_at", desc: true });
}

// ── Status replies ───────────────────────────────────────────

function statusText(p, programme, lang) {
  const name = programme ? programme.name : "your programme";
  const ref = p.reference_code ? ` (${p.reference_code})` : "";
  const map = {
    invited: t(lang, `You've been added to ${name}. Reply YES to continue.`, `Umeongezwa kwenye ${name}. Jibu NDIYO kuendelea.`),
    confirmed: t(lang, `Your application for ${name} isn't finished yet. Reply to carry on.`, `Ombi lako la ${name} bado halijakamilika. Jibu ili kuendelea.`),
    applied: t(lang, `Your application for ${name}${ref} has been sent and is being reviewed. I'll tell you the decision.`, `Ombi lako la ${name}${ref} limetumwa na linakaguliwa. Nitakujulisha uamuzi.`),
    selected: t(lang, `You've been selected for ${name}${ref}. Reply YES to take your place.`, `Umechaguliwa kwa ${name}${ref}. Jibu NDIYO kuchukua nafasi yako.`),
    not_selected: t(lang, `You weren't offered a place in ${name} this time. Reply WHY to see the reason.`, `Hukupewa nafasi katika ${name} wakati huu. Jibu KWA NINI kuona sababu.`),
    enrolled: t(lang, `You're taking part in ${name}${ref}. I'll remind you the day before each session.`, `Unashiriki katika ${name}${ref}. Nitakukumbusha siku moja kabla ya kila kipindi.`),
    completed: t(lang, `You've completed ${name}. Well done.`, `Umekamilisha ${name}. Hongera.`),
    withdrawn: t(lang, `You're no longer in ${name}.`, `Hauko tena katika ${name}.`),
    declined: t(lang, `You chose not to join ${name}.`, `Ulichagua kutojiunga na ${name}.`),
  };
  return map[p.status] || map.applied;
}

// ── Application in the chat ──────────────────────────────────

async function getOrCreateApplication(p) {
  const store = getPilotStore();
  const [existing] = await store.list("programme_applications", { participation_id: p.id }, { limit: 1 });
  if (existing) return existing;
  return store.insert("programme_applications", {
    org_id: p.org_id,
    programme_id: p.programme_id,
    participation_id: p.id,
    answers_enc: encryptJson({}),
  });
}

async function askQuestion(p, ctx, index, intro = "") {
  const qs = ctx.programme.questions || [];
  await setParticipation(p, { awaiting: "answer", awaiting_meta: { i: index } });
  return `${intro}${questionPrompt(qs[index], index, qs.length, ctx.lang)}`;
}

async function startApplication(p, ctx) {
  const qs = ctx.programme.questions || [];
  await getOrCreateApplication(p);
  if (!qs.length) return showSummary(p, ctx);
  const intro = t(
    ctx.lang,
    `Thank you. ${ctx.programme.name} needs ${qs.length} answer${qs.length === 1 ? "" : "s"}. You can reply STOP at any time.\n\n`,
    `Asante. ${ctx.programme.name} inahitaji majibu ${qs.length}. Unaweza kujibu SITISHA wakati wowote.\n\n`
  );
  return askQuestion(p, ctx, 0, intro);
}

async function showSummary(p, ctx) {
  const app = await getOrCreateApplication(p);
  const answers = decryptJson(app.answers_enc) || {};
  const docKeys = new Set((app.documents || []).map((d) => d.key));
  const lines = (ctx.programme.questions || []).map((q) => {
    const label = questionLabel(q, ctx.lang);
    if (q.type === "photo") return `• ${label}: ${docKeys.has(q.key) ? "✅" : t(ctx.lang, "not sent", "haijatumwa")}`;
    const v = answers[q.key];
    const shown = v === true ? t(ctx.lang, "Yes", "Ndiyo") : v === false ? t(ctx.lang, "No", "Hapana") : v == null ? "—" : String(v);
    return `• ${label}: ${shown}`;
  });
  await setParticipation(p, { awaiting: "confirm_application", awaiting_meta: {} });
  return t(
    ctx.lang,
    `Here is your application for ${ctx.programme.name}:\n\n${lines.join("\n")}\n\nReply *YES* to send it, or *EDIT* to start the answers again.`,
    `Hili ndilo ombi lako la ${ctx.programme.name}:\n\n${lines.join("\n")}\n\nJibu *NDIYO* kulituma, au *BADILISHA* kuanza majibu upya.`
  );
}

async function handleAnswer(p, ctx, text, image) {
  const qs = ctx.programme.questions || [];
  const i = Number((p.awaiting_meta || {}).i || 0);
  const q = qs[i];
  if (!q) return showSummary(p, ctx);

  const parsed = parseAnswer(q, text, !!image, ctx.lang);
  if (!parsed.ok) return `${parsed.error}\n\n${questionPrompt(q, i, qs.length, ctx.lang)}`;

  const store = getPilotStore();
  const app = await getOrCreateApplication(p);
  const answers = decryptJson(app.answers_enc) || {};
  const patch = {};
  if (q.type === "photo" && image) {
    const ref = await store.saveDocument(image.buffer, image.mimetype);
    patch.documents = [...(app.documents || []).filter((d) => d.key !== q.key), { key: q.key, ref, mimetype: image.mimetype || "image/jpeg", at: new Date().toISOString() }];
  } else if (!parsed.skipped) {
    answers[q.key] = parsed.value;
    patch.answers_enc = encryptJson(answers);
  }
  if (Object.keys(patch).length) await store.update("programme_applications", app.id, patch);

  // Standard questions also fill in the person's record (ward in the clear, the rest encrypted)
  if (q.standard && !parsed.skipped) {
    if (q.standard === "ward") await store.update("people", ctx.person.id, { ward: String(parsed.value) });
    else {
      const attrs = decryptJson(ctx.person.attrs_enc) || {};
      attrs[q.standard] = parsed.value;
      await store.update("people", ctx.person.id, { attrs_enc: encryptJson(attrs) });
    }
  }

  if (i + 1 < qs.length) return askQuestion(p, ctx, i + 1);
  return showSummary(p, ctx);
}

async function submitApplication(p, ctx) {
  const store = getPilotStore();
  const app = await getOrCreateApplication(p);
  const answers = decryptJson(app.answers_enc) || {};
  const person = await store.get("people", p.person_id);
  const checks = computeChecks(ctx.programme, answers, app.documents, person);
  const code = (ctx.programme.code || "FAI").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "FAI";
  const reference = p.reference_code || (await uniqueValue("participations", "reference_code", () => `${code}-${randomCode(4)}`));
  await store.update("programme_applications", app.id, { checks, submitted_at: new Date().toISOString() });
  await setParticipation(p, { status: "applied", reference_code: reference, awaiting: null, awaiting_meta: {} });
  await logEvent(p, "status", `Application submitted (${reference})`, { actor: "participant" });
  const partner = ctx.org ? ctx.org.name : "The team";
  return t(
    ctx.lang,
    `✅ Sent. Your reference is *${reference}*.\n\n${partner} will review it and I'll tell you the decision. Ask "where is my application?" any time.`,
    `✅ Limetumwa. Nambari yako ya kumbukumbu ni *${reference}*.\n\n${partner} italikagua na nitakujulisha uamuzi. Uliza "ombi langu liko wapi?" wakati wowote.`
  );
}

// ── Inbound replies ──────────────────────────────────────────

/**
 * Handles a message from someone in a partner programme.
 * Returns { reply } when the pilot handled it, or null to let the normal bot answer.
 * `image` is { buffer, mimetype } when the person sent a photo.
 */
async function handlePilotMessage(userId, text, { image } = {}) {
  const parts = await participationsForUser(userId);
  if (!parts.length) return null;
  const s = norm(text);

  const waiting = parts.find((p) => p.awaiting && !ENDED.includes(p.status));
  if (!waiting) {
    // Not waiting for anything: answer status questions, otherwise let the normal bot reply
    const latest = parts.find((p) => !ENDED.includes(p.status)) || parts[0];
    if (STATUS.includes(s)) {
      const ctx = await getContext(latest);
      return { reply: statusText(latest, ctx.programme, ctx.lang) };
    }
    if (WHY.includes(s) && latest.status === "not_selected") {
      const ctx = await getContext(latest);
      return { reply: await whyReply(latest, ctx) };
    }
    const surveys = require("./surveys");
    if (surveys.START.includes(s)) {
      const ctx = await getContext(latest);
      const started = await surveys.startLatestSurvey(parts.filter((x) => !ENDED.includes(x.status)), ctx.lang);
      if (started) return { reply: started };
    }
    return null;
  }

  const p = waiting;
  const ctx = await getContext(p);
  if (!ctx.programme) return null;
  const { lang } = ctx;
  const partner = ctx.org ? ctx.org.name : "The team";

  if (STATUS.includes(s) && !["answer", "case_reply", "feedback", "closing_feedback", "survey_answer"].includes(p.awaiting)) {
    return { reply: statusText(p, ctx.programme, lang) };
  }

  // STOP: before confirming, it declines straight away; later it asks once
  if (STOP.includes(s) && p.awaiting !== "confirm_leave") {
    if (p.awaiting === "confirm_signup") return { reply: await decline(p, ctx) };
    await setParticipation(p, { awaiting: "confirm_leave", awaiting_meta: { prev: p.awaiting, prevMeta: p.awaiting_meta || {} } });
    return { reply: t(lang, `Do you want to leave ${ctx.programme.name}? Reply *YES* to leave, or *NO* to stay.`, `Unataka kuondoka kwenye ${ctx.programme.name}? Jibu *NDIYO* kuondoka, au *HAPANA* kubaki.`) };
  }

  switch (p.awaiting) {
    case "confirm_signup": {
      if (YES.includes(s)) {
        const store = getPilotStore();
        await store.insert("consents", {
          org_id: p.org_id, person_id: p.person_id, programme_id: p.programme_id,
          purpose: "programme_messages", given_at: new Date().toISOString(),
        });
        await setParticipation(p, { status: "confirmed" });
        await logEvent(p, "status", "Confirmed sign-up", { actor: "participant" });
        return { reply: await startApplication(p, ctx) };
      }
      if (NO.includes(s)) return { reply: await decline(p, ctx) };
      return { reply: t(lang, `Please reply *YES* to continue with ${ctx.programme.name}, or *STOP*.`, `Tafadhali jibu *NDIYO* kuendelea na ${ctx.programme.name}, au *SITISHA*.`) };
    }

    case "answer":
      return { reply: await handleAnswer(p, ctx, text, image) };

    case "confirm_application": {
      if (YES.includes(s)) return { reply: await submitApplication(p, ctx) };
      if (EDIT.includes(s)) {
        const app = await getOrCreateApplication(p);
        await getPilotStore().update("programme_applications", app.id, { answers_enc: encryptJson({}), documents: [] });
        return { reply: await askQuestion(p, ctx, 0) };
      }
      return { reply: t(lang, "Reply *YES* to send your application, or *EDIT* to start the answers again.", "Jibu *NDIYO* kutuma ombi lako, au *BADILISHA* kuanza majibu upya.") };
    }

    case "accept_place": {
      if (YES.includes(s)) {
        await setParticipation(p, { status: "enrolled", awaiting: null, awaiting_meta: {} });
        await logEvent(p, "status", "Accepted place", { actor: "participant" });
        return { reply: t(lang, `You're in. Welcome to ${ctx.programme.name}. I'll remind you the day before each session.`, `Umeingia. Karibu ${ctx.programme.name}. Nitakukumbusha siku moja kabla ya kila kipindi.`) };
      }
      if (NO.includes(s)) {
        await setParticipation(p, { status: "declined", reason: "declined_place", awaiting: null, awaiting_meta: {} });
        await logEvent(p, "status", "Declined place", { actor: "participant" });
        return { reply: t(lang, `Okay. I've told ${partner} you can't take the place. Thank you for letting us know.`, `Sawa. Nimeiambia ${partner} kwamba huwezi kuchukua nafasi. Asante kwa kutujulisha.`) };
      }
      return { reply: t(lang, "Reply *YES* to take your place, or *NO* if you can't.", "Jibu *NDIYO* kuchukua nafasi yako, au *HAPANA* kama huwezi.") };
    }

    case "why": {
      if (WHY.includes(s)) {
        await setParticipation(p, { awaiting: null, awaiting_meta: {} });
        return { reply: await whyReply(p, ctx) };
      }
      await setParticipation(p, { awaiting: null, awaiting_meta: {} });
      return null;
    }

    case "case_reply": {
      const caseRow = await getPilotStore().get("cases", (p.awaiting_meta || {}).caseId);
      if (!caseRow) {
        await setParticipation(p, { awaiting: null, awaiting_meta: {} });
        return null;
      }
      let note = String(text || "").trim();
      if (image) {
        const ref = await getPilotStore().saveDocument(image.buffer, image.mimetype);
        const app = await getOrCreateApplication(p);
        await getPilotStore().update("programme_applications", app.id, {
          documents: [...(app.documents || []), { key: `case:${caseRow.reference}`, ref, mimetype: image.mimetype || "image/jpeg", at: new Date().toISOString() }],
        });
        note = note ? `${note} [photo]` : "[photo]";
      }
      if (!note) return { reply: t(lang, "Please type your reply or send a photo.", "Tafadhali andika jibu lako au tuma picha.") };
      await appendCaseMessage(caseRow, { from: "participant", text: note, at: new Date().toISOString() });
      if (caseRow.status === "resolved" || caseRow.status === "closed") await getPilotStore().update("cases", caseRow.id, { status: "open" });
      await setParticipation(p, { awaiting: null, awaiting_meta: {} });
      await logEvent(p, "reply", `Replied on ${caseRow.reference}`, { actor: "participant" });
      return { reply: t(lang, `Thank you. I've added this to ${caseRow.reference}. The team will reply here.`, `Asante. Nimeongeza hili kwenye ${caseRow.reference}. Timu itajibu hapa.`) };
    }

    case "feedback": {
      const said = String(text || "").trim();
      if (!said) return { reply: t(lang, "Please reply in your own words.", "Tafadhali jibu kwa maneno yako.") };
      await logEvent(p, "feedback", "Session feedback", { detail: { text: said, sessionId: (p.awaiting_meta || {}).sessionId }, actor: "participant" });
      await setParticipation(p, { awaiting: "raise_concern", awaiting_meta: { text: said.slice(0, 1000), sessionId: (p.awaiting_meta || {}).sessionId } });
      return { reply: t(lang, "Thank you for telling us. Is this something you'd like the team to look into? Reply *YES* to raise it as a concern, or *NO*.", "Asante kwa kutuambia. Je, ungependa timu ilishughulikie hili? Jibu *NDIYO* kuliwasilisha kama lalamiko, au *HAPANA*.") };
    }

    case "raise_concern": {
      if (YES.includes(s)) {
        const said = (p.awaiting_meta || {}).text || "";
        const c = await openCase(p, { type: "concern", summary: "Raised after session feedback", messages: [{ from: "participant", text: said, at: new Date().toISOString() }] });
        await setParticipation(p, { awaiting: null, awaiting_meta: {} });
        return { reply: t(lang, `I've passed it to the ${partner} team as a concern. Your reference is *${c.reference}*. Only the people handling it can see it, and it won't affect your place. I'll tell you what they decide.`, `Nimelipeleka kwa timu ya ${partner} kama lalamiko. Nambari yako ya kumbukumbu ni *${c.reference}*. Ni wanaolishughulikia tu wanaoweza kuliona, na haliathiri nafasi yako. Nitakujulisha watakachoamua.`) };
      }
      await setParticipation(p, { awaiting: null, awaiting_meta: {} });
      return { reply: t(lang, "Okay. Thank you for your feedback.", "Sawa. Asante kwa maoni yako.") };
    }

    case "case_confirm": {
      const caseRow = await getPilotStore().get("cases", (p.awaiting_meta || {}).caseId);
      await setParticipation(p, { awaiting: null, awaiting_meta: {} });
      if (!caseRow) return null;
      if (YES.includes(s)) {
        await getPilotStore().update("cases", caseRow.id, { status: "closed", closed_at: new Date().toISOString() });
        await logEvent(p, "case", `Confirmed ${caseRow.reference} is fixed`, { actor: "participant" });
        return { reply: t(lang, `Thank you. I've closed ${caseRow.reference}.`, `Asante. Nimefunga ${caseRow.reference}.`) };
      }
      if (NOT_YET.includes(s)) {
        await getPilotStore().update("cases", caseRow.id, { status: "open", resolved_at: null });
        await appendCaseMessage(caseRow, { from: "participant", text: "Not fixed yet", at: new Date().toISOString() });
        await logEvent(p, "case", `Reopened ${caseRow.reference}`, { actor: "participant" });
        return { reply: t(lang, `Thanks for telling me. I've reopened ${caseRow.reference} and the team will follow up.`, `Asante kwa kunijulisha. Nimefungua tena ${caseRow.reference} na timu itafuatilia.`) };
      }
      await appendCaseMessage(caseRow, { from: "participant", text: String(text || "").trim(), at: new Date().toISOString() });
      await getPilotStore().update("cases", caseRow.id, { status: "open", resolved_at: null });
      return { reply: t(lang, `Thank you. I've added this to ${caseRow.reference}.`, `Asante. Nimeongeza hili kwenye ${caseRow.reference}.`) };
    }

    case "closing_feedback": {
      const said = String(text || "").trim();
      if (!said) return { reply: t(lang, "Please reply in your own words.", "Tafadhali jibu kwa maneno yako.") };
      await logEvent(p, "feedback", "Closing feedback", { detail: { text: said }, actor: "participant" });
      await setParticipation(p, { awaiting: null, awaiting_meta: {} });
      return { reply: t(lang, "Thank you. That helps the team a lot.", "Asante. Hilo linasaidia timu sana.") };
    }

    case "survey_start": {
      const reply = await require("./surveys").handleSurveyStart(p, text, lang);
      return reply === null ? null : { reply };
    }

    case "survey_answer":
      return { reply: await require("./surveys").handleSurveyAnswer(p, text, lang) };

    case "confirm_leave": {
      const meta = p.awaiting_meta || {};
      if (YES.includes(s)) {
        await setParticipation(p, { status: "withdrawn", reason: "left_by_participant", awaiting: null, awaiting_meta: {} });
        await withdrawConsent(p);
        await logEvent(p, "status", "Left the programme", { actor: "participant" });
        return { reply: t(lang, `You've left ${ctx.programme.name}. You won't get more messages about it.`, `Umeondoka kwenye ${ctx.programme.name}. Hutapata ujumbe zaidi kuhusu mpango huu.`) };
      }
      await setParticipation(p, { awaiting: meta.prev || null, awaiting_meta: meta.prevMeta || {} });
      return { reply: t(lang, `Okay, you're still in ${ctx.programme.name}.`, `Sawa, bado uko kwenye ${ctx.programme.name}.`) };
    }

    default:
      await setParticipation(p, { awaiting: null, awaiting_meta: {} });
      return null;
  }
}

async function decline(p, ctx) {
  await setParticipation(p, { status: "declined", reason: "declined_signup", awaiting: null, awaiting_meta: {} });
  await withdrawConsent(p);
  await logEvent(p, "status", "Declined sign-up", { actor: "participant" });
  return t(ctx.lang, `Okay. You won't hear from Faida about ${ctx.programme.name} again.`, `Sawa. Hutasikia tena kutoka kwa Faida kuhusu ${ctx.programme.name}.`);
}

async function withdrawConsent(p) {
  const store = getPilotStore();
  const consents = await store.list("consents", { person_id: p.person_id, programme_id: p.programme_id });
  for (const c of consents) if (!c.withdrawn_at) await store.update("consents", c.id, { withdrawn_at: new Date().toISOString() });
}

async function whyReply(p, ctx) {
  const [decision] = await getPilotStore().list("decisions", { participation_id: p.id }, { orderBy: "decided_at", desc: true, limit: 1 });
  const reason = (decision && decision.reason) || p.reason;
  return reason
    ? t(ctx.lang, `The reason given: ${reason}`, `Sababu iliyotolewa: ${reason}`)
    : t(ctx.lang, "No reason was recorded. I've asked the team to add one.", "Hakuna sababu iliyorekodiwa. Nimeiomba timu iongeze.");
}

// ── Outbox ───────────────────────────────────────────────────

/** Turns a stored phone number into the WhatsApp user ID the bot uses. */
function phoneToUserId(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits ? `${digits}@s.whatsapp.net` : null;
}

/**
 * Sends queued messages. `channel.sendTemplate(userId, name, language, params, text)`
 * delivers one message (an approved template on the Cloud API, plain text otherwise).
 */
async function processOutbox(channel, { limit = 20 } = {}) {
  const store = getPilotStore();
  // No limit on the read: a suspended organisation's waiting messages mustn't block everyone else's
  const queued = await store.list("outbox", { status: "queued" }, { orderBy: "created_at" });
  const result = { sent: 0, failed: 0, skipped: 0 };
  const orgs = new Map();
  for (const msg of queued) {
    try {
      // A suspended organisation's messages wait; they go out if it's reactivated
      if (!orgs.has(msg.org_id)) orgs.set(msg.org_id, await store.get("organisations", msg.org_id));
      if (orgs.get(msg.org_id)?.status === "suspended") continue;
      if (result.sent + result.failed + result.skipped >= limit) break;
      const tpl = getTemplate(msg.template);
      const person = await store.get("people", msg.person_id);
      const p = msg.participation_id ? await store.get("participations", msg.participation_id) : null;
      // Nothing but the sign-up question goes to someone who hasn't said YES; nothing after they leave
      const blocked = !person || (p && ENDED.includes(p.status)) || (p && p.status === "invited" && msg.template !== "org_signup_confirm");
      if (blocked) {
        await store.update("outbox", msg.id, { status: "skipped", error: !person ? "person missing" : `participation ${p.status}` });
        result.skipped++;
        continue;
      }
      const userId = phoneToUserId(decryptString(person.phone_enc));
      if (!userId) throw new Error(isEncryptionConfigured() ? "no phone number on record" : "FAIDA_ENCRYPTION_KEY is not set");
      const lang = person.language === "sw" ? "sw" : "en";
      const text = renderTemplate(msg.template, msg.params, lang);
      await channel.sendTemplate(userId, msg.template, lang, templateParams(msg.template, msg.params), text);
      await store.update("outbox", msg.id, { status: "sent", sent_at: new Date().toISOString(), attempts: (msg.attempts || 0) + 1, error: null });
      if (p) {
        if (tpl.awaiting !== undefined && !(tpl.awaitingIfIdle && p.awaiting)) {
          await setParticipation(p, { awaiting: tpl.awaiting, awaiting_meta: (msg.params && msg.params.meta) || {} });
        }
        await logEvent(p, "message_sent", `Sent: ${tpl.label || msg.template}`);
      }
      result.sent++;
    } catch (err) {
      const attempts = (msg.attempts || 0) + 1;
      await store.update("outbox", msg.id, { attempts, error: String(err.message || err).slice(0, 300), status: attempts >= 3 ? "failed" : "queued" });
      result.failed++;
      logger.warn({ event: "pilot_outbox_error", template: msg.template, err: err.message }, "Pilot message not sent");
    }
  }
  return result;
}

// ── Reminders ────────────────────────────────────────────────

const TZ = "Africa/Nairobi";

function formatWhen(iso, lang, tz = TZ) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat(lang === "sw" ? "sw-KE" : "en-KE", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);
  const time = new Intl.DateTimeFormat("en-KE", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: false }).format(d);
  return `${t(lang, "tomorrow", "kesho")}, ${day}, ${time}`;
}

async function alreadyQueued(store, template, participationId, key, value) {
  const rows = await store.list("outbox", { template, participation_id: participationId });
  return rows.some((r) => r.params && r.params[key] === value);
}

/**
 * Queues reminders for tomorrow's sessions and for applications that close tomorrow,
 * "tomorrow" being in each organisation's own time zone.
 * Safe to run repeatedly: each reminder is queued once.
 */
async function runPilotReminders(now = new Date(), { localHours = null } = {}) {
  const store = getPilotStore();
  // The scheduler passes the local hours reminders may go out in ([16, 20]: 4pm to 8pm)
  const inHours = (tz) => {
    if (!localHours) return true;
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(now));
    return hour >= localHours[0] && hour < localHours[1];
  };
  const zones = new Map();
  const zoneFor = async (orgId) => {
    if (!zones.has(orgId)) zones.set(orgId, orgTimeZone(await store.get("organisations", orgId)));
    return zones.get(orgId);
  };
  const isTomorrow = (date, tz) => dayKey(date, tz) === dayKey(new Date(now.getTime() + 24 * 3600 * 1000), tz);
  let queued = 0;

  const sessions = await store.list("programme_sessions", { status: "planned" });
  for (const s of sessions) {
    const tz = await zoneFor(s.org_id);
    if (!inHours(tz) || !isTomorrow(new Date(s.starts_at), tz)) continue;
    const programme = await store.get("programmes", s.programme_id);
    const enrolled = await store.list("participations", { programme_id: s.programme_id, status: "enrolled" });
    for (const p of enrolled) {
      if (await alreadyQueued(store, "session_reminder", p.id, "sessionId", s.id)) continue;
      const person = await store.get("people", p.person_id);
      const lang = person && person.language === "sw" ? "sw" : "en";
      await store.insert("outbox", {
        org_id: p.org_id, person_id: p.person_id, participation_id: p.id, template: "session_reminder",
        params: { sessionId: s.id, programme: programme.name, when: formatWhen(s.starts_at, lang, tz), place: s.place, bring: s.bring },
      });
      queued++;
    }
  }

  const programmes = await store.list("programmes", { status: "open" });
  for (const prog of programmes) {
    if (!prog.closes_at) continue;
    const tz = await zoneFor(prog.org_id);
    if (!inHours(tz)) continue;
    if (String(prog.closes_at).slice(0, 10) !== dayKey(new Date(now.getTime() + 24 * 3600 * 1000), tz)) continue;
    const unfinished = await store.list("participations", { programme_id: prog.id, status: "confirmed" });
    for (const p of unfinished) {
      if (await alreadyQueued(store, "application_reminder", p.id, "date", prog.closes_at)) continue;
      await store.insert("outbox", {
        org_id: p.org_id, person_id: p.person_id, participation_id: p.id, template: "application_reminder",
        params: { programme: prog.name, date: prog.closes_at },
      });
      queued++;
    }
  }
  return { queued };
}

/**
 * Starts the pilot loops: the outbox every 15 seconds, reminders once an hour,
 * each organisation's going out between 4pm and 8pm its local time
 * (they're queued once, so repeats are harmless).
 */
function startPilotScheduler(channel) {
  let outboxBusy = false;
  setInterval(async () => {
    if (outboxBusy) return;
    outboxBusy = true;
    try {
      const r = await processOutbox(channel);
      if (r.sent || r.failed) logger.info({ event: "pilot_outbox", ...r }, "Pilot outbox processed");
    } catch (err) {
      logger.warn({ event: "pilot_outbox_loop_error", err: err.message }, "Pilot outbox loop failed");
    } finally {
      outboxBusy = false;
    }
  }, 15 * 1000);

  setInterval(async () => {
    try {
      const r = await runPilotReminders(new Date(), { localHours: [16, 20] });
      if (r.queued) logger.info({ event: "pilot_reminders", ...r }, "Pilot reminders queued");
    } catch (err) {
      logger.warn({ event: "pilot_reminders_error", err: err.message }, "Pilot reminders failed");
    }
  }, 60 * 60 * 1000);
}

module.exports = {
  handlePilotMessage,
  processOutbox,
  runPilotReminders,
  startPilotScheduler,
  computeChecks,
  parseAnswer,
  phoneToUserId,
  openCase,
  // Used by engagement.js and surveys.js
  questionPrompt,
  logEvent,
  setParticipation,
  appendCaseMessage,
  ENDED,
};
