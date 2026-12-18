/**
 * Faida Bot — Conversation Handler
 * ──────────────────────────────────────────────────────────
 * Handles all incoming messages and returns response strings.
 * Pure logic via processMessage(); handleMessage applies session updates.
 */

const fs = require("fs");
const { handlePilotMessage } = require("../lib/pilot");
const { loadEngagement } = require("../lib/engagement");
const { matchBenefits, getAllBenefits } = require("../lib/eligibility");
const {
  updateSession,
  persistCompletedApplication,
  recordAnalyticsEvent,
  syncReminderContact,
  deleteUserData,
} = require("../lib/session");
const { CONSENT_VERSION } = require("../lib/privacy");
const { getMessages } = require("../lib/messages");
const { findNearestOffice, formatOfficeMessage, getBenefitOffice, getInPersonPlace } = require("../lib/offices");
const { pickReusable, maskValue } = require("../lib/applicant");
const { logEligibilityMatches, logEvent, logError } = require("../lib/logger");
const {
  getFormForBenefit,
  getFieldLabel,
  validateField,
  resolvePlaceTemplate,
  shouldAsk,
} = require("../lib/applications");
const { getForm, isExpired } = require("../forms/registry");
const { fillForm } = require("../forms/fill");
const formsOnDemand = require("../forms/ondemand");
const formStore = require("../lib/formstore");
const {
  generateReferenceCode,
  formatApplicationDocument,
  getFieldLabel: getDocumentLabel,
  humanizeValue,
} = require("../lib/documents");
const { getBenefits } = require("../lib/benefits-store");
const { isAiAvailable, chatWithFaida } = require("../lib/ai");
const { runAgentTurn, isAgentEnabled } = require("../agent/agent");
const { missingProfileFields } = require("../agent/tools");
const { detectLanguage } = require("../agent/language");
const {
  getLiveOpportunities,
  formatOpportunitiesList,
  refreshOpportunities,
} = require("../lib/opportunities");
const { isVerifiedUrl } = require("../lib/sources");
const {
  startWebFormFromUrl,
  findNextFieldIndex,
  answerCurrentField,
  formatWebFormDocument,
  isWebFormComplete,
} = require("../lib/formassist");
const { generateFormPdf, generateApplicationPdf } = require("../lib/pdfexport");
const { submitFilledForm } = require("../lib/submit");
const {
  isProfileComplete,
  buildMatchProfile,
  isInQuestionnaire,
  parseAge,
  parseGender,
  parseCounty,
  parseCategories,
} = require("../lib/profile");

// Flood guard for every message (form answers and list picks are free, and a
// 14-question form is ~20 messages in 5 minutes), and a tighter cap on
// Claude turns, which cost money
const RATE_LIMIT_MAX = 60;
const AGENT_RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

const CATEGORY_MAP = {
  "1": "financial",
  "2": "health",
  "3": "employment",
  "4": "legal",
  "5": "housing",
};

const CATEGORY_KEYWORDS = {
  financial: "financial",
  finance: "financial",
  grant: "financial",
  loan: "financial",
  money: "financial",
  pesa: "financial",
  fedha: "financial",
  health: "health",
  medical: "health",
  hospital: "health",
  afya: "health",
  employment: "employment",
  job: "employment",
  work: "employment",
  kazi: "employment",
  training: "employment",
  legal: "legal",
  lawyer: "legal",
  court: "legal",
  kisheria: "legal",
  housing: "housing",
  house: "housing",
  nyumba: "housing",
};

const GREETING_TRIGGERS = ["start", "hi", "hello", "habari", "hii", "hey", "sasa", "mambo"];
const RESTART_TRIGGERS = ["restart", "start over", "startover", "update profile"];
const START_TRIGGERS = [...GREETING_TRIGGERS, ...RESTART_TRIGGERS];
const MENU_TRIGGERS = ["menu", "main menu", "back", "menyu"];
const HELP_TRIGGERS = ["help", "how does this work", "what is faida", "msaada"];
const SHARE_TRIGGERS = ["share", "shiriki"];
const RESULTS_TRIGGERS = ["results", "matokeo"];
const FEEDBACK_TRIGGERS = ["feedback", "maoni", "kadiria"];
const NEAREST_TRIGGERS = ["nearest", "office", "ofisi"];
const REMINDERS_ON_TRIGGERS = ["reminders on", "reminder on", "kumbusho on"];
const REMINDERS_OFF_TRIGGERS = ["reminders off", "reminder off", "kumbusho off"];
// STOP / SITISHA outside a form turn off messages Faida starts (the website promises
// "Say STOP and it stops"). Inside a form, STOP keeps its meaning: cancel the form.
const STOP_TRIGGERS = ["stop", "sitisha", "unsubscribe"];
// NOT NOW / SIO SASA: skip the current suggestion (the website's quick reply).
const NOT_NOW_TRIGGERS = ["not now", "sio sasa", "si sasa", "later", "baadaye"];
const CHAT_TRIGGERS = ["chat", "ask", "ai", "uliza", "msaidizi"];
const OPPORTUNITIES_TRIGGERS = ["opportunities", "fursa", "latest", "new grants"];
const REFRESH_TRIGGERS = ["refresh", "update", "sasisha"];
const PDF_TRIGGERS = ["pdf", "export", "print", "pakua"];
const SUBMIT_TRIGGERS = ["submit", "wasilisha", "tuma"];
const FORM_TRIGGERS = ["form", "fomu", "fetch"];
const IDK_TRIGGERS = ["0", "i don't know", "i dont know", "idk", "don't know", "dont know", "sijui", "unknown"];

const PRIVACY_TRIGGERS = ["privacy", "faragha"];
// "MY FORM", "my form 2", "fomu yangu", "resend my form"…: a saved filled form again
const MY_FORM_PATTERN = /^(?:(?:send|resend|get)\s+)?(?:my\s+forms?|fomu\s+yangu|nitumie\s+fomu(?:\s+yangu)?)(?:\s+(?:again|tena))?(?:\s+(\d{1,2}))?$/;
const DELETE_TRIGGERS = [
  "delete my data", "delete my info", "delete data", "delete me",
  "futa data yangu", "futa taarifa zangu", "futa data",
];
const DELETE_CONFIRM_TRIGGERS = ["yes", "yes delete", "ndio", "ndiyo"];
const CONSENT_YES = [
  "1", "yes", "y", "yes please", "yeah", "yep", "ok", "okay", "sure", "go ahead", "continue",
  "agree", "i agree", "yes i agree", "ndio", "ndiyo", "sawa", "sawa sawa", "nakubali", "kubali", "endelea",
];
const CONSENT_NO = ["2", "no", "nope", "no thanks", "no thank you", "decline", "hapana", "sitaki", "la"];

const APPLY_CANCEL_TRIGGERS = ["cancel", "stop", "sitisha", "cha", "acha"];
const APPLY_BACK_TRIGGERS = ["back", "rudi", "prev", "previous", "karibu"];

/**
 * Main entry — processes message and applies session updates.
 * Also fires non-blocking Supabase side-effects (analytics, application
 * persistence) when session transitions are detected.
 */
async function handleMessage(userId, text, session, meta = {}) {
  const input = (text || "").trim().toLowerCase();
  const rawText = (text || "").trim();
  const msgs = () => getMessages(session.language);

  // ── Rate limit every message, including async AI / form / refresh paths ──
  const rateCheck = checkRateLimit(session);
  updateSession(userId, rateCheck.updates);
  if (rateCheck.limited) {
    return { reply: msgs().rateLimited(rateCheck.waitMinutes, session.step === "application") };
  }
  meta = { ...meta, rateChecked: true };

  // ── Privacy commands — available at any step, before or after consent ──
  if (PRIVACY_TRIGGERS.includes(input)) {
    return { reply: msgs().privacyNotice() };
  }

  if (DELETE_TRIGGERS.includes(input)) {
    updateSession(userId, { step: "confirm_delete", stepBeforeDelete: session.step });
    return { reply: msgs().deleteConfirm() };
  }

  if (session.step === "confirm_delete") {
    if (DELETE_CONFIRM_TRIGGERS.includes(input)) {
      const lang = session.language;
      const ok = await deleteUserData(userId);
      logEvent(ok ? "user_data_deleted" : "user_data_delete_failed", {});
      return { reply: ok ? getMessages(lang).deleteDone() : getMessages(lang).deleteFailed() };
    }
    updateSession(userId, { step: session.stepBeforeDelete || "menu", stepBeforeDelete: null });
    return { reply: msgs().deleteCancelled() };
  }

  // ── Partner programmes (docs/PILOT.md): people an organisation signed up ──
  // Their YES to the partner's first message is their consent for that
  // programme, so this runs before Faida's own consent step.
  if (!meta.isVoice) {
    try {
      const pilot = await handlePilotMessage(userId, rawText, { image: meta.image });
      if (pilot) return pilot;
    } catch (err) {
      logEvent("pilot_handler_error", { error: err.message });
    }
  }
  // A photo nobody asked for: nothing to answer
  if (meta.image && !rawText) return {};

  // ── Programme-only conversation ──
  // Someone an organisation signed up, who hasn't joined Faida's own service:
  // the agent helps with their programmes only, under that programme's consent.
  // FAIDA (or JIUNGE) takes them to Faida's own sign-up and privacy notice.
  // Not while they're answering Faida's own privacy notice (after FAIDA): that reply is theirs to give.
  if (
    isAgentEnabled() && !meta.isVoice && rawText && !hasCurrentConsent(session) &&
    session.step !== "ask_consent" && !JOIN_FAIDA.includes(input)
  ) {
    const engagement = await safeLoadEngagement(userId);
    if (engagement) return handleAgentTurn(userId, session, rawText, { mode: "programme", engagement });
  }

  // ── Consent (Kenya Data Protection Act) ──
  if (session.step === "ask_consent") {
    const answer = input.replace(/[\s.!?,]+$/g, "");
    if (CONSENT_YES.includes(answer) && isAgentEnabled() && !session.consentResumeStep) {
      // Natural flow: pick up whatever brought them here
      const intent = session.pendingIntent;
      updateSession(userId, {
        consent: { version: CONSENT_VERSION, at: new Date().toISOString() },
        step: "chat",
        pendingIntent: null,
      });
      return handleAgentTurn(userId, session, rawText, {
        note:
          "The user has just agreed to the privacy notice. " +
          (intent
            ? `Their first message, before the notice, was: "${intent}". Thank them briefly and respond to that.`
            : "Thank them briefly, ask what they'd like help with, and start getting to know them."),
      });
    }
    if (CONSENT_YES.includes(answer)) {
      const resumeStep = session.consentResumeStep || "ask_age";
      updateSession(userId, {
        consent: { version: CONSENT_VERSION, at: new Date().toISOString() },
        step: resumeStep,
        consentResumeStep: null,
      });
      return {
        reply:
          resumeStep === "ask_age"
            ? msgs().welcome()
            : questionnairePromptForStep({ ...session, step: resumeStep }),
      };
    }
    if (CONSENT_NO.includes(answer)) {
      const lang = session.language;
      await deleteUserData(userId);
      return { reply: getMessages(lang).consentDeclined() };
    }
    return { reply: msgs().consentRequired() };
  }

  // Users who started before the consent step existed: ask once, then resume
  if (session.language && !hasCurrentConsent(session) && !["welcome", "ask_language"].includes(session.step)) {
    const resumeStep = isInQuestionnaire(session.step) ? session.step : "menu";
    updateSession(userId, { step: "ask_consent", consentResumeStep: resumeStep });
    return { reply: msgs().consentUpdated() };
  }

  // ── MY FORM: send a saved filled form again ──
  const myForm = !DETERMINISTIC_STEPS.has(session.step) && input.match(MY_FORM_PATTERN);
  if (myForm) return resendSavedForm(userId, session, Number(myForm[1] || 1));

  // ── Natural-language flow (Claude agent) ──
  if (isAgentEnabled()) {
    const natural = await routeNaturalFlow(userId, session, input, rawText);
    if (natural) return natural;
  }

  // ── Web form filling (async) ──
  if (session.step === "web_form") {
    if (MENU_TRIGGERS.includes(input) || APPLY_CANCEL_TRIGGERS.includes(input)) {
      updateSession(userId, { step: "menu", webForm: null });
      return { reply: msgs().menu() };
    }
    if (PDF_TRIGGERS.includes(input)) {
      return exportWebFormPdf(session);
    }
    if (SUBMIT_TRIGGERS.includes(input)) {
      return submitWebForm(session);
    }
    try {
      const result = await handleWebFormAnswer(session, rawText);
      updateSession(userId, { step: "web_form", webForm: result.webForm });
      const payload = { reply: result.reply };
      if (result.document) payload.document = result.document;
      return payload;
    } catch (err) {
      logError(err, { userId, event: "web_form" });
      return { reply: msgs().formError() };
    }
  }

  // ── PDF / SUBMIT shortcuts when form data exists ──
  if (PDF_TRIGGERS.includes(input) && session.webForm) {
    return exportWebFormPdf(session);
  }
  if (SUBMIT_TRIGGERS.includes(input) && session.webForm) {
    return submitWebForm(session);
  }

  // ── FORM <url> — fetch verified page and start guided fill ──
  // Not while a form is being filled: "Form 3" is an answer there, not a command
  const fillingForm = DETERMINISTIC_STEPS.has(session.step);
  if (!fillingForm && FORM_TRIGGERS.some((t) => input === t || input.startsWith(`${t} `))) {
    const url = extractUrlFromText(rawText);
    if (!url) {
      return {
        reply:
          msgs().formStartHelp() +
          "\n\nExample:\n*FORM https://www.m-taji.co.ke/opportunities/your-id*",
      };
    }
    try {
      const started = await beginWebForm(session, url);
      updateSession(userId, { step: "web_form", webForm: started.webForm });
      return { reply: started.reply };
    } catch (err) {
      logError(err, { userId, event: "form_start", url });
      return { reply: msgs().formFetchFailed() };
    }
  }

  // ── Natural AI chat (no CHAT keyword — profile must be complete) ──
  if (shouldRouteToNaturalAi(session, input, rawText)) {
    return handleNaturalAiChat(userId, session, rawText);
  }

  // ── Profile incomplete: guide user to questionnaire first ──
  if (
    !fillingForm &&
    !isProfileComplete(session) &&
    !isInQuestionnaire(session.step) &&
    !isStructuredCommand(input) &&
    rawText.length > 2 &&
    !START_TRIGGERS.includes(input)
  ) {
    return { reply: msgs().profileRequiredForAi() };
  }

  // ── AI chat mode (async — handled before sync processMessage) ──
  // Commands (D1, A, RESULTS, HELP, a bare list number…) leave chat and run
  // normally; previously chat swallowed everything until the user typed MENU.
  if (session.step === "ai_chat" && isStructuredCommand(input) && !MENU_TRIGGERS.includes(input)) {
    updateSession(userId, { step: "results" });
  }
  if (session.step === "ai_chat") {
    if (MENU_TRIGGERS.includes(input) || ["exit", "quit", "stop", "toka"].includes(input)) {
      updateSession(userId, { step: "menu" });
      return { reply: msgs().menu() };
    }
    if (!aiOn()) {
      return { reply: msgs().aiUnavailable() };
    }
    if (isAgentEnabled()) {
      return handleAgentTurn(userId, session, rawText);
    }
    try {
      const { reply, history, startWebFormUrl } = await chatWithFaida(session, rawText);
      updateSession(userId, { step: "ai_chat", aiHistory: history });

      if (startWebFormUrl) {
        try {
          const started = await beginWebForm(session, startWebFormUrl);
          updateSession(userId, {
            step: "web_form",
            webForm: started.webForm,
            aiHistory: history,
          });
          return { reply: `${reply}\n\n━━━━━━━━━━━━━━━━━━━━\n${started.reply}` };
        } catch (err) {
          logError(err, { userId, event: "ai_form_start" });
        }
      }

      return { reply };
    } catch (err) {
      logError(err, { userId, event: "ai_chat" });
      return { reply: msgs().aiError() };
    }
  }

  if (CHAT_TRIGGERS.includes(input)) {
    if (!isProfileComplete(session)) return { reply: msgs().profileRequiredForAi() };
    if (!aiOn()) return { reply: msgs().aiUnavailable() };
    updateSession(userId, { step: "ai_chat", aiHistory: [] });
    return { reply: msgs().aiWelcome() };
  }

  if (OPPORTUNITIES_TRIGGERS.includes(input)) {
    try {
      const opps = await getLiveOpportunities(false);
      return { reply: formatOpportunitiesList(opps, session.language) };
    } catch (err) {
      logError(err, { userId, event: "opportunities_list" });
      return { reply: msgs().aiError() };
    }
  }

  if (REFRESH_TRIGGERS.includes(input)) {
    try {
      const result = await refreshOpportunities();
      return { reply: msgs().opportunitiesRefreshed(result.count) };
    } catch (err) {
      logError(err, { userId, event: "opportunities_refresh" });
      return { reply: msgs().aiError() };
    }
  }

  const { reply, updates, routeToAi, officialForm, summaryForm, fetchForm } = processMessage(text, session, meta);

  if (routeToAi && isProfileComplete(session) && aiOn()) {
    return handleNaturalAiChat(userId, { ...session, ...updates }, rawText);
  }

  if (updates) {
    // updateSession mutates `session` in place — snapshot it first so the
    // before/after comparisons below see the previous state
    const prev = { ...session };
    updateSession(userId, updates);
    if (typeof updates.remindersOptIn === "boolean" && updates.remindersOptIn !== !!prev.remindersOptIn) {
      syncReminderContact(userId, updates.remindersOptIn).catch(() => {});
    }
    if (updates.lastMatches && updates.lastMatches.length > 0) {
      const prevIds = (prev.lastMatches || []).map((m) => m.benefit.id).join(",");
      const nextIds = updates.lastMatches.map((m) => m.benefit.id).join(",");
      if (prevIds !== nextIds) {
        logEligibilityMatches(userId, updates.lastMatches);
      }
    }

    const prevActive = prev.application?.benefitId;
    const prevStep = prev.step;
    const nextStep = updates?.step;
    const nextActive = updates?.application?.benefitId;
    const nextStartedAt = updates?.application?.startedAt;

    if (
      nextStep === "application" &&
      nextActive &&
      (!prevActive || prevActive !== nextActive || prevStep !== "application") &&
      nextStartedAt &&
      Date.now() - nextStartedAt < 120_000
    ) {
      recordAnalyticsEvent(
        "application_started",
        userId,
        nextActive,
        { templateId: updates.application.templateId || null }
      ).catch(() => {});
    }

    const prevCompleted = prev.application?.completedApps?.length || 0;
    const nextCompleted = updates?.application?.completedApps?.length || 0;
    if (prevActive && !nextActive && nextCompleted > prevCompleted) {
      const newest = (updates.application.completedApps || []).slice(prevCompleted)[0];
      if (newest) {
        const form = getFormForBenefit(newest.benefitId, newest.templateId);
        const isMobileOnly = ["hustler-fund-personal", "sha-registration"].includes(newest.benefitId);
        const mode = isMobileOnly ? "mobile" : getBenefitOffice(newest.benefitId) ? "office" : "online";
        persistCompletedApplication({
          userId,
          benefitId: newest.benefitId,
          templateId: newest.templateId || form.templateId,
          refCode: newest.refCode,
          startedAt: prev.application?.startedAt || newest.completedAt,
          answers: newest.answers || {},
          templateFields: form.fields,
          submissionMode: mode,
          profileSnapshot: prev.profile || {},
        }).catch(() => {});
      }
    }
  }

  // No stored form for that constituency: fetch and map it in the background
  if (fetchForm) formsOnDemand.requestForm(fetchForm.place, userId, fetchForm.benefitId);

  // An official form was completed: send the issuing body's own PDF, filled in
  if (officialForm) {
    try {
      const spec = getForm(officialForm.formId);
      const out = await fillForm(spec, officialForm.answers, {
        refCode: officialForm.refCode,
      });
      return keepAndAttach(userId, session, reply, out.path, out.fileName, spec.title);
    } catch (err) {
      logError(err, { userId, event: "official_form_fill", formId: officialForm.formId });
      return { reply: `${reply}\n\n${getMessages(session.language).officialFormFailed()}` };
    }
  }

  // Any other application: Faida's own summary as a PDF, to print or show
  if (summaryForm) {
    const benefit = getAllBenefits().find((b) => b.id === summaryForm.benefitId);
    try {
      const filePath = await generateApplicationPdf({
        benefit,
        answers: summaryForm.answers,
        templateId: summaryForm.templateId,
        refCode: summaryForm.refCode,
        lang: session.language,
        nextStep: summaryForm.nextStep.replace(/━+\n?/g, ""),
      });
      return keepAndAttach(userId, session, reply, filePath, `${benefit.id}-${summaryForm.refCode}.pdf`, benefit.name);
    } catch (err) {
      // The answers are in the message itself, so the user still has them
      logError(err, { userId, event: "summary_form_pdf", benefitId: summaryForm.benefitId });
      return { reply };
    }
  }
  return { reply };
}

/**
 * Attaches a finished form and keeps an encrypted copy so the user can ask
 * for it again (MY FORM).
 */
function keepAndAttach(userId, session, reply, filePath, fileName, title) {
  let kept = false;
  try {
    kept = formStore.saveForm(userId, fs.readFileSync(filePath), { fileName, title });
  } catch (err) {
    logError(err, { userId, event: "form_store_save" });
  }
  return {
    reply: kept ? `${reply}\n\n${getMessages(session.language).formKept(formStore.retentionDays())}` : reply,
    document: { path: filePath, mimetype: "application/pdf", fileName },
  };
}

// ── Natural-language flow ─────────────────────────────────────────
// With the agent on, the conversation is the interface: no language menu
// and no numbered questionnaire. Code keeps only what must be exact or
// safe: consent, privacy, list picks, the application form and shortcuts.

/** Steps run by deterministic flows; the agent never takes these messages. */
const DETERMINISTIC_STEPS = new Set([
  "ask_consent", "confirm_delete", "application", "application_resume_prompt", "application_prefill",
  "web_form", "feedback_rating", "feedback_comment", "nearest_location",
  // The numbered questionnaire, used only as the fallback when Claude is down
  "ask_age", "ask_gender", "ask_county", "ask_employment", "ask_disability", "ask_categories",
]);

/** One-word shortcuts that keep their exact meaning. */
const NATURAL_SHORTCUTS = new Set([
  ...MENU_TRIGGERS, ...HELP_TRIGGERS, ...SHARE_TRIGGERS, ...RESULTS_TRIGGERS,
  ...FEEDBACK_TRIGGERS, ...NEAREST_TRIGGERS, ...REMINDERS_ON_TRIGGERS, ...REMINDERS_OFF_TRIGGERS,
  ...OPPORTUNITIES_TRIGGERS, ...REFRESH_TRIGGERS, ...PDF_TRIGGERS, ...SUBMIT_TRIGGERS,
  // "Say STOP and it stops" (the website's promise) must never depend on the model
  ...STOP_TRIGGERS, ...NOT_NOW_TRIGGERS,
]);

/** True when a message should run the exact (non-model) path. */
function isNaturalFastPath(session, input) {
  const hasList = (session.lastMatches || []).length > 0 && ["results", "menu"].includes(session.step);
  if (hasList && (/^d?\d{1,2}$/.test(input) || ["a", "b", "c", "apply"].includes(input) || /^apply \d{1,2}$/.test(input))) {
    return true;
  }
  return NATURAL_SHORTCUTS.has(input) || input === "form" || input.startsWith("form ");
}

/**
 * Routes a message in the natural flow. Returns a reply, or null to let the
 * deterministic handler take it.
 */
async function routeNaturalFlow(userId, session, input, rawText) {
  if (DETERMINISTIC_STEPS.has(session.step)) return null;

  // First contact: welcome + privacy notice, keeping what they asked for
  if (!hasCurrentConsent(session)) {
    const language = detectLanguage(rawText) || session.language || "en";
    const justGreeting = GREETING_TRIGGERS.includes(input) || input.length < 4;
    updateSession(userId, { step: "ask_consent", language, pendingIntent: justGreeting ? null : rawText });
    return { reply: getMessages(language).naturalWelcome() };
  }

  // Follow the language they write in
  const language = detectLanguage(rawText);
  if (language && language !== session.language) updateSession(userId, { language });

  if (isNaturalFastPath(session, input)) return null;

  if (RESTART_TRIGGERS.includes(input)) {
    updateSession(userId, {
      profile: {}, profileComplete: false, lastMatches: [], lastResultContext: null,
      aiHistory: [], webForm: null, step: "chat",
    });
    return handleAgentTurn(userId, session, rawText, {
      note: "The user asked to start over, so their profile was cleared. Get to know them again.",
    });
  }

  return handleAgentTurn(userId, session, rawText);
}

/** Short results list for the natural flow (the full cards are one tap away). */
function buildCompactResults(matches, lang) {
  const isSw = lang === "sw";
  const lines = matches.slice(0, 6).map((m, i) => {
    const b = m.benefit;
    const why = (m.reasons || []).find((r) => !/^matches "|strong text match/.test(r));
    return `*${i + 1}. ${b.emoji} ${b.name}*\n   ${b.amount}${why ? `\n   _${why}_` : ""}`;
  });
  const footer = isSw
    ? "Jibu kwa *namba* kuona maelezo, au niulize chochote."
    : "Reply with a *number* for details, or ask me anything.";
  return `${lines.join("\n\n")}\n\n${footer}`;
}

/** True when any assistant can take free text: the Claude agent or the older AI chat. */
function aiOn() {
  return isAgentEnabled() || isAiAvailable();
}


/** Words that take a programme-only person to Faida's own sign-up. */
const JOIN_FAIDA = ["faida", "join faida", "jiunge", "jiunge na faida", "jiunge faida"];

/** The person's programmes, or null (also on a store error: the conversation carries on without them). */
async function safeLoadEngagement(userId) {
  try {
    return await loadEngagement(userId);
  } catch (err) {
    logEvent("engagement_load_error", { error: err.message });
    return null;
  }
}

/**
 * Runs one Claude agent turn and commits what its tools changed: profile,
 * shown list, reminders, history. Then performs hand-offs to the existing
 * flows (starting the guided application).
 *
 * mode "programme": only the person's programmes (see the routing above);
 * nothing but the conversation history is saved to their Faida session.
 */
async function handleAgentTurn(userId, session, rawText, { note, mode = "full", engagement } = {}) {
  const agentCheck = checkRateLimit(session, "agentTimestamps", AGENT_RATE_LIMIT_MAX);
  if (agentCheck.limited) {
    return { reply: getMessages(session.language).rateLimited(agentCheck.waitMinutes) };
  }
  updateSession(userId, agentCheck.updates);

  const eng = engagement !== undefined ? engagement : await safeLoadEngagement(userId);
  let result;
  try {
    result = await runAgentTurn(session, rawText, {
      formatResults: (matches, lang) => buildCompactResults(matches, lang),
      note,
      mode,
      engagement: eng,
    });
  } catch (err) {
    logError(err, { userId, event: "agent_turn" });
    const msgs = getMessages(session.language || eng?.lang);
    if (mode === "programme") return { reply: msgs.aiError() };
    const missing = missingProfileFields(session.profile);
    if (missing.length === 0) return { reply: msgs.aiError() };
    // Claude unreachable mid-onboarding: carry on with the structured
    // questionnaire so the user isn't stuck
    const step = missing[0].step;
    updateSession(userId, { step });
    return { reply: `${msgs.aiError()}\n\n${questionnairePromptForStep({ ...session, step })}` };
  }

  const { reply, ctx } = result;
  // Messages tools asked to send after the reply, e.g. "Reply YES to leave"
  const followUps = ctx.actions.filter((a) => a.type === "text").map((a) => a.text);
  if (mode === "programme") {
    updateSession(userId, { aiHistory: ctx.history });
    return { reply: [reply, ...followUps].filter(Boolean).join("\n\n") };
  }

  const missing = missingProfileFields(ctx.profile);
  const prev = { ...session };
  const updates = {
    profile: ctx.profile,
    profileComplete: missing.length === 0,
    lastMatches: ctx.lastMatches,
    aiHistory: ctx.history,
    remindersOptIn: ctx.remindersOptIn,
    language: ctx.language,
    // A shown list wins (so "2" opens item 2 without the model), even while a
    // profile question is still open; otherwise keep chatting, or the menu
    step: ctx.lastMatches.length > 0 ? "results" : missing.length > 0 ? "chat" : "menu",
  };
  if (ctx.presentedText) updates.lastResultContext = null;
  // The offer the user just asked about becomes the one "A" / "apply" act on.
  // If it isn't in their list, add it at the end so shown numbers don't shift.
  if (ctx.focusOfferId && missing.length === 0) {
    let matches = updates.lastMatches;
    let idx = matches.findIndex((m) => m.benefit.id === ctx.focusOfferId);
    if (idx < 0) {
      const benefit = getAllBenefits().find((b) => b.id === ctx.focusOfferId);
      matches = [...matches, { benefit, score: 0, reasons: [] }];
      idx = matches.length - 1;
    }
    updates.lastMatches = matches;
    updates.lastResultContext = { selectedIndex: idx };
    updates.step = "results";
  }
  updateSession(userId, updates);

  if (ctx.remindersOptIn !== !!prev.remindersOptIn) {
    syncReminderContact(userId, ctx.remindersOptIn).catch(() => {});
  }
  if (ctx.presentedText) logEligibilityMatches(userId, ctx.lastMatches);

  const parts = [reply, ctx.presentedText, ...followUps];

  const apply = ctx.actions.find((a) => a.type === "apply");
  if (apply) {
    let matches = session.lastMatches || [];
    let idx = matches.findIndex((m) => m.benefit.id === apply.offerId);
    if (idx < 0) {
      const benefit = getAllBenefits().find((b) => b.id === apply.offerId);
      matches = [{ benefit, score: 0, reasons: [] }, ...matches];
      idx = 0;
      updateSession(userId, { lastMatches: matches });
    }
    // The user already said to go ahead: pick a half-filled one up directly
    // rather than asking "continue or start fresh?" a second time
    const resume = session.application?.benefitId === apply.offerId;
    const started = startApplication(session, matches[idx].benefit, idx, {}, resume);
    updateSession(userId, started.updates);
    if (started.updates.step === "application") {
      recordAnalyticsEvent("application_started", userId, apply.offerId, {
        templateId: started.updates.application?.templateId || null,
        via: "agent",
      }).catch(() => {});
    }
    parts.push(started.reply);
  }

  // "Send me my answers as a document": a completed form, not a new application
  const sendForm = ctx.actions.find((a) => a.type === "send_form");
  if (sendForm && !apply) {
    const sent = resendSavedForm(userId, session, sendForm.n);
    if (sent.document) return { reply: parts.filter(Boolean).join("\n\n"), document: sent.document };
    parts.push(sent.reply);
  }

  return { reply: parts.filter(Boolean).join("\n\n") };
}

/**
 * Returns true when the user agreed to the current privacy notice.
 */
function hasCurrentConsent(session) {
  return (session.consent?.version || 0) >= CONSENT_VERSION;
}

/**
 * Returns true for commands that should not be treated as natural chat.
 */
function isStructuredCommand(input) {
  if (!input) return true;
  if (MENU_TRIGGERS.includes(input) || HELP_TRIGGERS.includes(input)) return true;
  if (SHARE_TRIGGERS.includes(input) || RESULTS_TRIGGERS.includes(input)) return true;
  if (FEEDBACK_TRIGGERS.includes(input) || NEAREST_TRIGGERS.includes(input)) return true;
  if (REMINDERS_ON_TRIGGERS.includes(input) || REMINDERS_OFF_TRIGGERS.includes(input)) return true;
  if (STOP_TRIGGERS.includes(input) || NOT_NOW_TRIGGERS.includes(input)) return true;
  if (CHAT_TRIGGERS.includes(input) || OPPORTUNITIES_TRIGGERS.includes(input)) return true;
  if (REFRESH_TRIGGERS.includes(input) || PDF_TRIGGERS.includes(input)) return true;
  if (SUBMIT_TRIGGERS.includes(input) || START_TRIGGERS.includes(input)) return true;
  if (FORM_TRIGGERS.includes(input) || input.startsWith("form ")) return true;
  if (/^d\d+$/.test(input) || input.startsWith("apply")) return true;
  // Bare list numbers ("1", "4") pick from the list just shown
  if (["a", "b", "c"].includes(input) || /^\d{1,2}$/.test(input)) return true;
  return false;
}

/**
 * Returns true when a free-text message should go to the AI assistant.
 */
function shouldRouteToNaturalAi(session, input, rawText) {
  if (!aiOn()) return false;
  if (!isProfileComplete(session)) return false;
  if (isStructuredCommand(input)) return false;
  if (isInQuestionnaire(session.step)) return false;
  if (["application", "web_form", "feedback_rating", "feedback_comment", "nearest_location", "application_resume_prompt", "application_prefill"].includes(session.step)) {
    return false;
  }
  if (!rawText || rawText.length < 2) return false;
  return ["menu", "results", "ai_chat"].includes(session.step);
}

/**
 * Handles natural-language AI conversation with query-aware matching.
 */
async function handleNaturalAiChat(userId, session, rawText) {
  const msgs = getMessages(session.language);

  if (isAgentEnabled()) {
    return handleAgentTurn(userId, session, rawText);
  }
  if (!isAiAvailable()) {
    return { reply: msgs.aiUnavailable() };
  }

  try {
    const matchProfile = buildMatchProfile(session);
    const queryMatches = matchBenefits(matchProfile, rawText).slice(0, 8);
    const enrichedSession = {
      ...session,
      lastMatches: queryMatches.length > 0 ? queryMatches : session.lastMatches || [],
    };

    const { reply, history, startWebFormUrl } = await chatWithFaida(enrichedSession, rawText);

    // Query matches are context for the AI only. Keep the list the user was
    // shown, so "D1" still means the first item they saw.
    updateSession(userId, {
      step: "ai_chat",
      aiHistory: history,
      profileComplete: true,
    });

    if (startWebFormUrl) {
      try {
        const started = await beginWebForm(enrichedSession, startWebFormUrl);
        updateSession(userId, { step: "web_form", webForm: started.webForm, aiHistory: history });
        return { reply: `${reply}\n\n━━━━━━━━━━━━━━━━━━━━\n${started.reply}` };
      } catch (err) {
        logError(err, { userId, event: "ai_form_start" });
      }
    }

    return { reply };
  } catch (err) {
    logError(err, { userId, event: "natural_ai_chat" });
    return { reply: msgs.aiError() };
  }
}

/**
 * Extracts the first https URL from a message.
 */
function extractUrlFromText(text) {
  const match = (text || "").match(/https?:\/\/[^\s]+/i);
  if (!match) return null;
  return match[0].replace(/[>,)\]]+$/, "");
}

/**
 * Builds profile object for web form prefilling.
 */
function profileForWebForm(session) {
  const p = session.profile || {};
  const appAnswers = session.application?.answers || {};
  return {
    ...p,
    fullName: appAnswers.fullName,
    idNumber: appAnswers.idNumber,
    phoneNumber: appAnswers.phoneNumber,
    email: appAnswers.email,
    county: p.county || appAnswers.county,
  };
}

/**
 * Starts guided form filling from a verified URL.
 */
async function beginWebForm(session, url) {
  if (!isVerifiedUrl(url)) {
    throw new Error("Unverified URL");
  }

  const webForm = await startWebFormFromUrl(url, profileForWebForm(session));
  const msgs = getMessages(session.language);
  const idx = findNextFieldIndex(webForm);

  if (idx >= webForm.fields.length || isWebFormComplete(webForm)) {
    return {
      webForm,
      reply:
        msgs.formFetched(webForm.title, webForm.fields.length) +
        "\n\n" +
        formatWebFormDocument(webForm, session.language) +
        "\n\n" +
        msgs.formCompleteHelp(),
    };
  }

  const field = webForm.fields[idx];
  return {
    webForm: { ...webForm, currentFieldIndex: idx },
    reply:
      msgs.formFetched(webForm.title, webForm.fields.length) +
      "\n\n" +
      buildWebFormQuestion(field, idx + 1, webForm.fields.length, session.language),
  };
}

/**
 * Formats the current web form question for WhatsApp.
 */
function buildWebFormQuestion(field, num, total, lang) {
  const required = field.required ? "" : lang === "sw" ? " _(si lazima)_" : " _(optional)_";
  return `*${num}/${total}* — ${field.label}${required}`;
}

/**
 * Handles one answer while filling a web form.
 */
async function handleWebFormAnswer(session, text) {
  const msgs = getMessages(session.language);
  const result = answerCurrentField(session.webForm, text);

  if (!result.ok) {
    return { reply: msgs.formFieldError(result.error), webForm: session.webForm };
  }

  const webForm = result.webForm;
  if (result.complete || isWebFormComplete(webForm)) {
    return {
      webForm,
      reply: formatWebFormDocument(webForm, session.language) + "\n\n" + msgs.formCompleteHelp(),
    };
  }

  const idx = findNextFieldIndex(webForm);
  const field = webForm.fields[idx];
  return {
    webForm: { ...webForm, currentFieldIndex: idx },
    reply: buildWebFormQuestion(field, idx + 1, webForm.fields.length, session.language),
  };
}

/**
 * Generates and returns a PDF attachment for the current web form.
 */
async function exportWebFormPdf(session) {
  const msgs = getMessages(session.language);
  const webForm = session.webForm;

  if (!webForm) {
    return { reply: msgs.formNoActive() };
  }

  const filePath = await generateFormPdf({
    title: webForm.title,
    sourceUrl: webForm.sourceUrl,
    refCode: webForm.refCode,
    fields: webForm.fields,
    answers: webForm.answers,
    lang: session.language,
  });

  return {
    reply: msgs.formPdfReady(webForm.refCode),
    document: {
      path: filePath,
      mimetype: "application/pdf",
      fileName: `faida-${webForm.refCode}.pdf`,
    },
  };
}

/**
 * Prepares partner submission instructions for a filled web form.
 */
async function submitWebForm(session) {
  const msgs = getMessages(session.language);
  if (!session.webForm) {
    return { reply: msgs.formNoActive() };
  }

  const result = await submitFilledForm(session.webForm, session.profile || {});
  return { reply: result.reply };
}

/**
 * Re-shows the current onboarding question after a greeting mid-flow.
 */
function questionnairePromptForStep(session) {
  const msgs = getMessages(session.language);
  switch (session.step) {
    case "ask_language":
      return getMessages("en").askLanguage();
    case "ask_consent":
      return msgs.consentNotice();
    case "ask_age":
      return msgs.welcome();
    case "ask_gender":
      return msgs.askGender();
    case "ask_county":
      return msgs.askCounty();
    case "ask_employment":
      return msgs.askEmployment();
    case "ask_disability":
      return msgs.askDisability();
    case "ask_categories":
      return msgs.askCategories();
    default:
      return msgs.menu();
  }
}

/**
 * Pure message processor — returns reply and session updates without side effects.
 */
function processMessage(text, session, meta = {}) {
  // handleMessage already counted this message; only standalone callers check here
  const rateCheck = meta.rateChecked
    ? { limited: false, updates: {} }
    : checkRateLimit(session);

  if (meta.isVoice) {
    const msgs = getMessages(session.language);
    return { reply: msgs.voiceMessage(), updates: rateCheck.updates };
  }

  if (rateCheck.limited) {
    const msgs = getMessages(session.language);
    return { reply: msgs.rateLimited(rateCheck.waitMinutes, session.step === "application"), updates: rateCheck.updates };
  }

  const baseUpdates = rateCheck.updates;
  let workingSession = { ...session, ...baseUpdates };
  const input = (text || "").trim().toLowerCase();
  const msgs = () => getMessages(workingSession.language);

  // ── In-application escape: BACK / CANCEL must run BEFORE global MENU
  if (workingSession.step === "application") {
    if (APPLY_CANCEL_TRIGGERS.includes(input)) {
      return cancelApplication(workingSession, baseUpdates);
    }
    if (APPLY_BACK_TRIGGERS.includes(input)) {
      return backApplicationField(workingSession, baseUpdates);
    }
  }

  // ── Global commands ─────────────────────────────────────
  if (MENU_TRIGGERS.includes(input)) {
    return { reply: msgs().menu(), updates: { ...baseUpdates, step: "menu" } };
  }

  if (HELP_TRIGGERS.includes(input)) {
    return { reply: msgs().help(), updates: baseUpdates };
  }

  if (SHARE_TRIGGERS.includes(input)) {
    return { reply: msgs().shareMessage(), updates: baseUpdates };
  }

  if (RESULTS_TRIGGERS.includes(input)) {
    return handleResults(workingSession, baseUpdates);
  }

  if (FEEDBACK_TRIGGERS.includes(input)) {
    return {
      reply: msgs().feedbackPrompt(),
      updates: { ...baseUpdates, step: "feedback_rating" },
    };
  }

  if (NEAREST_TRIGGERS.includes(input)) {
    return handleNearestCommand(workingSession, null, baseUpdates);
  }

  if (REMINDERS_ON_TRIGGERS.includes(input)) {
    return {
      reply: msgs().remindersOn(),
      updates: { ...baseUpdates, remindersOptIn: true },
    };
  }

  if (REMINDERS_OFF_TRIGGERS.includes(input) || STOP_TRIGGERS.includes(input)) {
    return {
      reply: msgs().remindersOff(),
      updates: { ...baseUpdates, remindersOptIn: false },
    };
  }

  if (NOT_NOW_TRIGGERS.includes(input)) {
    return { reply: msgs().notNow(), updates: baseUpdates };
  }

  // ── Application flow global commands ────────────────────────
  if (input.startsWith("apply")) {
    return handleApplyCommand(workingSession, input, baseUpdates);
  }

  if (RESTART_TRIGGERS.includes(input)) {
    const updates = {
      ...baseUpdates,
      step: workingSession.language ? "ask_age" : "ask_language",
      profile: {},
      profileComplete: false,
      lastMatches: [],
      aiHistory: [],
      webForm: null,
    };
    const reply = workingSession.language ? msgs().welcome() : getMessages("en").askLanguage();
    return { reply, updates };
  }

  if (GREETING_TRIGGERS.includes(input)) {
    // Half-filled application: offer to carry on rather than dropping it silently
    const openApp = workingSession.application;
    const openBenefit = getActiveBenefit(workingSession);
    if (openBenefit && Object.keys(openApp?.answers || {}).length > 0) {
      return {
        reply: msgs().applyResumeBenefit(openBenefit.name, Object.keys(openApp.answers).length),
        updates: { ...baseUpdates, step: "application_resume_prompt" },
      };
    }
    if (isProfileComplete(workingSession)) {
      return {
        reply: msgs().welcomeBack(),
        updates: { ...baseUpdates, step: "menu" },
      };
    }
    if (isInQuestionnaire(workingSession.step) && workingSession.step !== "welcome") {
      return {
        reply: msgs().questionnaireResume() + "\n\n" + questionnairePromptForStep(workingSession),
        updates: baseUpdates,
      };
    }
    const updates = {
      ...baseUpdates,
      step: workingSession.language ? "ask_age" : "ask_language",
      profile: {},
      profileComplete: false,
      lastMatches: [],
    };
    const reply = workingSession.language ? msgs().welcome() : getMessages("en").askLanguage();
    return { reply, updates };
  }

  // ── Detail view: D1, D2... (or a bare "1" right after a results list) ──
  const afterResults = ["results", "menu"].includes(workingSession.step);
  const detailMatch = input.match(afterResults ? /^d?(\d{1,2})$/ : /^d(\d+)$/);
  if (detailMatch) {
    const idx = parseInt(detailMatch[1], 10) - 1;
    const matches = workingSession.lastMatches || [];
    if (idx >= 0 && idx < matches.length) {
      const benefit = matches[idx].benefit;
      const detailsMsg = formatApplicationDetails(benefit, workingSession.language);
      const actionsMsg = msgs().resultActionsMenu(benefit.name, idx + 1);
      // Store which result the action commands will operate on
      const updates = { ...baseUpdates, lastResultContext: { selectedIndex: idx } };
      return {
        reply: detailsMsg + "\n" + actionsMsg,
        updates,
      };
    }
    return {
      reply: msgs().invalidDetail(detailMatch[1]),
      updates: baseUpdates,
    };
  }

  // ── Post-results A/B/C actions ────────────────────────────
  if (workingSession.step === "results" || workingSession.step === "menu") {
    const matches = workingSession.lastMatches || [];
    const defaultIdx = matches.length > 0 ? 0 : -1;
    const ctxIdx =
      workingSession.lastResultContext?.selectedIndex !== undefined
        ? workingSession.lastResultContext.selectedIndex
        : defaultIdx;

    if (input === "a" && ctxIdx >= 0) {
      return startApplication(workingSession, matches[ctxIdx].benefit, ctxIdx, baseUpdates);
    }
    if (input === "b" && ctxIdx >= 0) {
      const benefit = matches[ctxIdx].benefit;
      return {
        reply: formatApplicationDetails(benefit, workingSession.language),
        updates: baseUpdates,
      };
    }
    if (input === "c" && ctxIdx >= 0) {
      return {
        reply: msgs().menu(),
        updates: { ...baseUpdates, step: "menu" },
      };
    }
    // Handle standalone A/B/C when user never saw D# (use #1 default)
    if ((input === "a" || input === "b" || input === "c") && matches.length > 0) {
      const benefit = matches[0].benefit;
      if (input === "a") return startApplication(workingSession, benefit, 0, baseUpdates);
      if (input === "b")
        return { reply: formatApplicationDetails(benefit, workingSession.language), updates: baseUpdates };
      if (input === "c")
        return { reply: msgs().menu(), updates: { ...baseUpdates, step: "menu" } };
    }
    if (input === "a" || input === "b" || input === "c") {
      return { reply: msgs().invalidApplyAction(), updates: baseUpdates };
    }
  }

  // ── Use details saved from earlier applications? ──
  if (workingSession.step === "application_prefill") {
    if (APPLY_CANCEL_TRIGGERS.includes(input)) return cancelApplication(workingSession, baseUpdates);
    return handleApplicationPrefill(workingSession, input, baseUpdates);
  }

  // ── Resume-application prompt (after CANCEL of partial) ──
  if (workingSession.step === "application_resume_prompt") {
    if (input === "1") {
      const benefit = getActiveBenefit(workingSession);
      if (!benefit) return toResults(workingSession, baseUpdates);
      return {
        reply: buildCurrentFieldQuestion(workingSession),
        updates: { ...baseUpdates, step: "application" },
      };
    }
    if (input === "2") {
      // Start fresh — reset answers, keep benefitId
      const benefit = getActiveBenefit(workingSession);
      if (!benefit) return toResults(workingSession, baseUpdates);
      return freshApplication(workingSession, benefit, baseUpdates);
    }
    if (APPLY_CANCEL_TRIGGERS.includes(input) || input === "3") {
      // Back to menu/results
      return toResults(workingSession, baseUpdates);
    }
  }

  // ── Category quick-browse from menu ───────────────────────
  const categoryFromKeyword = CATEGORY_KEYWORDS[input];
  if (categoryFromKeyword && ["menu", "results"].includes(workingSession.step)) {
    return handleCategoryBrowse(workingSession, categoryFromKeyword, baseUpdates);
  }

  const step = workingSession.step;

  // ── Language selection ────────────────────────────────────
  if (step === "ask_language" || step === "welcome") {
    const language = ["1", "english", "en"].includes(input)
      ? "en"
      : ["2", "swahili", "kiswahili", "sw"].includes(input)
        ? "sw"
        : null;
    if (language) {
      // Privacy notice + consent come before any personal questions
      const consented = hasCurrentConsent(workingSession);
      return {
        reply: consented ? getMessages(language).welcome() : getMessages(language).consentNotice(),
        updates: { ...baseUpdates, step: consented ? "ask_age" : "ask_consent", language },
      };
    }
    return { reply: getMessages("en").invalidLanguage(), updates: baseUpdates };
  }

  // ── Feedback flow ─────────────────────────────────────────
  if (step === "feedback_rating") {
    const rating = parseInt(input, 10);
    if (isNaN(rating) || rating < 1 || rating > 5) {
      return { reply: msgs().invalidFeedbackRating(), updates: baseUpdates };
    }
    return {
      reply: msgs().feedbackComment(),
      updates: {
        ...baseUpdates,
        step: "feedback_comment",
        feedback: { rating, comment: null, submittedAt: new Date().toISOString() },
      },
    };
  }

  if (step === "feedback_comment") {
    const comment = ["skip", "ruka", "no", "hapana"].includes(input) ? null : text.trim();
    const rating = workingSession.feedback?.rating || 0;
    return {
      reply: msgs().feedbackThanks(rating),
      updates: {
        ...baseUpdates,
        step: "menu",
        feedback: { rating, comment, submittedAt: new Date().toISOString() },
      },
    };
  }

  // ── Nearest office location step ──────────────────────────
  if (step === "nearest_location") {
    const location = isIdk(input) ? workingSession.profile?.county || "Kenya" : text.trim();
    return handleNearestWithLocation(workingSession, location, baseUpdates);
  }

  // ── Conversation flow steps ───────────────────────────────
  if (step === "ask_age") {
    if (isIdk(input)) {
      return advanceStep(workingSession, "ask_gender", { age: 30, ageUnknown: true }, msgs().askGender(), baseUpdates);
    }
    const age = parseAge(input);
    if (age === null) {
      return { reply: msgs().invalidAge(), updates: baseUpdates };
    }
    return advanceStep(workingSession, "ask_gender", { age }, msgs().askGender(), baseUpdates);
  }

  if (step === "ask_gender") {
    let gender;
    if (["1", "male", "m", "man", "boy", "mwanaume"].includes(input)) gender = "male";
    else if (["2", "female", "f", "woman", "girl", "mwanamke"].includes(input)) gender = "female";
    else if (isIdk(input)) gender = "unknown";
    else if (parseGender(input)) gender = parseGender(input);
    else return { reply: msgs().invalidGender(), updates: baseUpdates };

    return advanceStep(workingSession, "ask_county", { gender }, msgs().askCounty(), baseUpdates);
  }

  if (step === "ask_county") {
    if (isIdk(input)) {
      return advanceStep(workingSession, "ask_employment", { county: "Unknown" }, msgs().askEmployment(), baseUpdates);
    }
    if (input.length < 2) {
      return { reply: msgs().invalidCounty(), updates: baseUpdates };
    }
    // "I live in nakuru" → "Nakuru", so county-specific benefits still match
    const county = parseCounty(text) || text.trim();
    return advanceStep(workingSession, "ask_employment", { county }, msgs().askEmployment(), baseUpdates);
  }

  if (step === "ask_employment") {
    let employed = false;
    let businessOwner = false;
    const hasSafaricom = true;

    if (isIdk(input)) {
      employed = false;
      businessOwner = false;
    } else if (["1", "employed", "employee", "job", "working for someone", "ninaajiriwa"].includes(input)) {
      employed = true;
    } else if (["2", "business", "self employed", "self-employed", "own business", "entrepreneur", "biashara"].includes(input)) {
      businessOwner = true;
    } else if (["3", "unemployed", "not employed", "looking for work", "no job", "student"].includes(input)) {
      employed = false;
    } else {
      return { reply: msgs().invalidEmployment(), updates: baseUpdates };
    }

    return advanceStep(
      workingSession,
      "ask_disability",
      { employed, businessOwner, hasSafaricom },
      msgs().askDisability(),
      baseUpdates
    );
  }

  if (step === "ask_disability") {
    let disability;
    if (["1", "yes", "ndio", "ndiyo"].includes(input)) disability = true;
    else if (["2", "no", "hapana"].includes(input)) disability = false;
    else if (isIdk(input)) disability = false;
    else return { reply: msgs().invalidDisability(), updates: baseUpdates };

    return advanceStep(workingSession, "ask_categories", { disability }, msgs().askCategories(), baseUpdates);
  }

  if (step === "ask_categories") {
    let categoriesWanted = [];

    if (isIdk(input) || ["6", "all", "everything", "zote"].includes(input)) {
      categoriesWanted = ["financial", "health", "employment", "legal", "housing"];
    } else {
      const parts = input.split(/[,\s]+/);
      for (const part of parts) {
        const cat = CATEGORY_MAP[part.trim()];
        if (cat && !categoriesWanted.includes(cat)) categoriesWanted.push(cat);
      }
      if (categoriesWanted.length === 0) categoriesWanted = parseCategories(input);
      if (categoriesWanted.length === 0) {
        return {
          reply: msgs().invalidCategories(msgs().askCategories),
          updates: baseUpdates,
        };
      }
    }

    const profile = { ...workingSession.profile, categoriesWanted };
    const matches = matchBenefits(profile);

    if (matches.length === 0) {
      return {
        reply: msgs().noMatches(),
        updates: {
          ...baseUpdates,
          step: "menu",
          profileComplete: true,
          profile,
          lastMatches: matches,
        },
      };
    }

    return {
      reply: buildResultsMessage(matches.slice(0, 6), workingSession.language),
      updates: {
        ...baseUpdates,
        step: "results",
        profileComplete: true,
        profile,
        lastMatches: matches,
      },
    };
  }

  // ── In-application form filling step ────────────────────────
  if (step === "application") {
    return handleApplicationInput(workingSession, text, baseUpdates);
  }

  // ── Post-results / menu: free conversation goes to AI (via handleMessage) ──
  if (step === "results" || step === "menu") {
    if (isProfileComplete(workingSession) && aiOn()) {
      return { reply: null, routeToAi: true, updates: baseUpdates };
    }
    return { reply: msgs().unknownInput(), updates: baseUpdates };
  }

  // First contact — show language selection
  return {
    reply: getMessages("en").askLanguage(),
    updates: {
      ...baseUpdates,
      step: "ask_language",
      profile: {},
      lastMatches: [],
    },
  };
}

/**
 * Advances to the next step with updated profile fields.
 */
function advanceStep(session, nextStep, profileFields, reply, baseUpdates) {
  return {
    reply,
    updates: {
      ...baseUpdates,
      step: nextStep,
      profile: { ...session.profile, ...profileFields },
    },
  };
}

/**
 * Returns previous match results if available.
 */
function handleResults(session, baseUpdates) {
  const msgs = getMessages(session.language);
  const matches = session.lastMatches || [];

  if (matches.length === 0) {
    return { reply: msgs.noPreviousResults(), updates: baseUpdates };
  }

  return {
    reply: buildResultsMessage(matches.slice(0, 6), session.language),
    updates: { ...baseUpdates, step: "results" },
  };
}

/**
 * Starts the NEAREST flow or uses profile county.
 */
function handleNearestCommand(session, locationText, baseUpdates) {
  const msgs = getMessages(session.language);
  const matches = session.lastMatches || [];

  if (matches.length === 0) {
    return { reply: msgs.nearestNoMatches(), updates: baseUpdates };
  }

  if (locationText) {
    return handleNearestWithLocation(session, locationText, baseUpdates);
  }

  if (session.profile?.county && session.profile.county !== "Unknown") {
    return handleNearestWithLocation(session, session.profile.county, baseUpdates);
  }

  return {
    reply: msgs.nearestPrompt(),
    updates: { ...baseUpdates, step: "nearest_location" },
  };
}

/**
 * Looks up and formats the nearest office for the user's top benefit.
 */
function handleNearestWithLocation(session, locationText, baseUpdates) {
  const matches = session.lastMatches || [];
  if (matches.length === 0) {
    return {
      reply: getMessages(session.language).nearestNoMatches(),
      updates: { ...baseUpdates, step: "menu" },
    };
  }
  const topBenefit = matches[0].benefit;
  const county = session.profile?.county;

  const result = findNearestOffice(topBenefit.id, county, locationText);
  return {
    reply: formatOfficeMessage(result, topBenefit.name, session.language),
    updates: { ...baseUpdates, step: "results" },
  };
}

/**
 * Quick category browse from the menu step.
 */
function handleCategoryBrowse(session, category, baseUpdates) {
  const msgs = getMessages(session.language);
  const quickProfile = { ...session.profile, categoriesWanted: [category] };
  const matches = matchBenefits(quickProfile);

  if (matches.length === 0) {
    return { reply: msgs.noMatches(), updates: baseUpdates };
  }

  return {
    reply: buildResultsMessage(matches.slice(0, 5), session.language),
    updates: { ...baseUpdates, lastMatches: matches, step: "results" },
  };
}

/**
 * Checks if the user exceeded the message rate limit.
 */
/**
 * Sliding-window limiter. Blocked messages aren't counted, so the window
 * clears on its own instead of every retry extending it.
 */
function checkRateLimit(session, key = "messageTimestamps", max = RATE_LIMIT_MAX) {
  const now = Date.now();
  const timestamps = (session[key] || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (timestamps.length >= max) {
    const waitMs = RATE_LIMIT_WINDOW_MS - (now - timestamps[0]);
    return { limited: true, waitMinutes: Math.max(1, Math.ceil(waitMs / 60000)), updates: { [key]: timestamps } };
  }
  timestamps.push(now);
  return { limited: false, updates: { [key]: timestamps } };
}

/**
 * Returns true if the input is an "I don't know" response.
 */
function isIdk(input) {
  return IDK_TRIGGERS.includes(input);
}

/**
 * Builds the results summary message with benefit cards.
 */
function buildResultsMessage(matches, lang) {
  const msgs = getMessages(lang);
  const total = matches.length;
  const header = msgs.resultsHeader(total);

  const cards = matches
    .map((m, i) => formatBenefitCard(m, i + 1, lang))
    .join("\n\n─────────────────────\n\n");

  return header + cards + msgs.resultsFooter();
}

/**
 * Formats a single benefit card for results display.
 */
function formatBenefitCard(result, index, lang) {
  const msgs = getMessages(lang);
  const { benefit, reasons } = result;
  const providerLabel = lang === "sw" ? "Mtoa huduma" : "Provider";
  const amountLabel = lang === "sw" ? "Kiasi" : "Amount";

  return (
    `*${index}. ${benefit.emoji} ${benefit.name}*\n` +
    `${providerLabel}: ${benefit.provider}\n` +
    `${amountLabel}: ${benefit.amount}\n` +
    `${msgs.cardReason(reasons)}\n` +
    msgs.cardApply(index)
  );
}

/**
 * Formats full application details for a benefit.
 */
function formatApplicationDetails(benefit, lang) {
  const msgs = getMessages(lang);
  const labels = msgs.detailLabels;

  return (
    `*${benefit.emoji} ${benefit.name}*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `*${labels.whatYouGet}*\n${benefit.amount}\n\n` +
    `*${labels.about}*\n${benefit.description}\n\n` +
    `*${labels.howToApply}*\n${benefit.howToApply}\n\n` +
    `*${labels.documents}*\n${benefit.documents}\n\n` +
    `*${labels.deadline}* ${benefit.deadline}\n\n` +
    `*${labels.link}* ${benefit.link}\n\n` +
    msgs.detailFooter()
  );
}

// ── Application flow helpers ──────────────────────────────────────

function getActiveBenefit(session) {
  const app = session.application;
  if (!app || !app.benefitId) return null;
  return getBenefits().find((b) => b.id === app.benefitId) || null;
}

function toResults(session, baseUpdates) {
  const msgs = getMessages(session.language);
  const matches = session.lastMatches || [];
  if (matches.length === 0) {
    return { reply: msgs.menu(), updates: { ...baseUpdates, step: "menu" } };
  }
  return {
    reply: buildResultsMessage(matches.slice(0, 6), session.language),
    updates: { ...baseUpdates, step: "results" },
  };
}

function handleApplyCommand(session, input, baseUpdates) {
  const msgs = getMessages(session.language);
  const matches = session.lastMatches || [];
  const parts = input.split(/\s+/);
  const numStr = parts[1];

  if (matches.length === 0) {
    return toResults(session, baseUpdates);
  }

  // "APPLY" with no number → check if partial in-progress exists
  if (!numStr) {
    const active = getActiveBenefit(session);
    if (active && session.application?.benefitId && Object.keys(session.application.answers || {}).length > 0) {
      const savedCount = Object.keys(session.application.answers).length;
      return {
        reply: msgs.applyResumeBenefit(active.name, savedCount),
        updates: { ...baseUpdates, step: "application_resume_prompt" },
      };
    }
    // An offer the user just looked at or asked about: apply for that one
    const focusIdx = session.lastResultContext?.selectedIndex;
    if (focusIdx !== undefined && focusIdx !== null && matches[focusIdx]) {
      return startApplication(session, matches[focusIdx].benefit, focusIdx, baseUpdates);
    }
    return toResults(session, baseUpdates);
  }

  // "APPLY N" — start / resume the nth match
  const idx = parseInt(numStr, 10) - 1;
  if (isNaN(idx) || idx < 0 || idx >= matches.length) {
    return { reply: msgs.invalidApplyCommand(), updates: baseUpdates };
  }
  const benefit = matches[idx].benefit;
  const existing = session.application;
  const hasPartial =
    existing?.benefitId === benefit.id &&
    Object.keys(existing.answers || {}).length > 0;

  if (hasPartial) {
    return startApplication(session, benefit, idx, baseUpdates, /*forceResume*/ true);
  }
  return startApplication(session, benefit, idx, baseUpdates);
}

function startApplication(session, benefit, matchIndex, baseUpdates, forceResume = false) {
  const msgs = getMessages(session.language);
  const form = getFormForBenefit(benefit.id);
  const existing = session.application;
  const hasPartial =
    existing?.benefitId === benefit.id &&
    Object.keys(existing.answers || {}).length > 0;

  // If resuming partial (and not told to start fresh), show resume prompt
  if (hasPartial && !forceResume && session.step !== "application_resume_prompt") {
    const savedCount = Object.keys(existing.answers).length;
    return {
      reply: msgs.applyResumeBenefit(benefit.name, savedCount),
      updates: { ...baseUpdates, step: "application_resume_prompt" },
    };
  }

  if (hasPartial && forceResume) {
    // Continue existing
    const application = {
      ...existing,
      templateId: existing.templateId || form.templateId,
      startedAt: existing.startedAt || Date.now(),
      completedApps: existing.completedApps || [],
    };
    return {
      reply: msgs.applyResumed(benefit.name, Object.keys(existing.answers).length) + "\n\n" + buildCurrentFieldQuestion({ ...session, application }),
      updates: { ...baseUpdates, step: "application", application, lastResultContext: { selectedIndex: matchIndex } },
    };
  }
  return freshApplication(session, benefit, { ...baseUpdates, lastResultContext: { selectedIndex: matchIndex } });
}

/** "Ksh 50,000 (grant — …)" → 50000 for a fixed amount; null for ranges, "up to" or "varies". */
function fixedAmount(benefit) {
  const text = String(benefit?.amount || "");
  if (/[–-]\s*(ksh|usd|eur)?\s*\d|up to|varies|vary|upto|range/i.test(text)) return null;
  const m = text.match(/^\s*ksh\.?\s*([\d,]+)\b/i);
  return m ? m[1].replace(/,/g, "") : null;
}

const QUESTION_START = /^(what|which|how|why|when|where|who|can|could|do|does|did|is|are|will|would|should|nini|je|vipi|kwa nini|lini|wapi|nani)\b/i;

/**
 * True when a reply to a free-text question is really a question of the
 * user's own ("what other opportunities are there?"). Long answers are left
 * alone: a business description may well contain a "?".
 */
function looksLikeQuestion(field, input) {
  const text = (input || "").trim();
  if (!text || text.length > 80) return false;
  if (field.type && !["text", "email"].includes(field.type)) return false;
  return text.endsWith("?") || (QUESTION_START.test(text) && text.split(/\s+/).length >= 4);
}

/** First field at or after `from` that still needs asking. */
function nextFieldIndex(fields, answers, from) {
  let i = from;
  while (
    i < fields.length &&
    (answers[fields[i].key] !== undefined || (fields[i].askIf && !shouldAsk(fields[i], answers)))
  ) {
    i++;
  }
  return i;
}

/**
 * Starts an application from scratch. Details the user gave in earlier
 * applications (savedDetails) are offered back in one YES/NO instead of
 * asked again; a fixed grant amount is filled in rather than asked.
 */
function freshApplication(session, benefit, baseUpdates) {
  const msgs = getMessages(session.language);
  const form = getFormForBenefit(benefit.id);
  const answers = {};
  const amount = fixedAmount(benefit);
  if (amount && form.fields.some((f) => f.key === "loanAmountRequested")) answers.loanAmountRequested = amount;

  const application = {
    benefitId: benefit.id,
    currentFieldIndex: nextFieldIndex(form.fields, answers, 0),
    templateId: form.templateId,
    answers,
    startedAt: Date.now(),
    completedApps: session.application?.completedApps || [],
  };
  const intro = msgs.applyNowIntro(benefit.name, form.estimatedMinutes, form.fieldCount) + "\n\n";
  const offer = offerSavedDetails(session, application, form, intro);
  if (offer) return { reply: offer.reply, updates: { ...baseUpdates, ...offer.updates } };
  return {
    reply: intro + buildCurrentFieldQuestion({ ...session, application }),
    updates: { ...baseUpdates, step: "application", application },
  };
}

/** "Full Name" from the label table, or "student name" from the key. */
function detailLabel(key, lang) {
  const label = getDocumentLabel(key, lang);
  if (label !== key) return label;
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * If the user gave some of this form's answers in earlier applications,
 * asks once whether to reuse them (step "application_prefill"). Returns
 * { reply, updates } or null when there's too little to offer.
 */
function offerSavedDetails(session, application, form, prefix = "") {
  const lang = session.language || "en";
  const known = { ...(session.profile?.county ? { county: session.profile.county } : {}), ...pickReusable(session.savedDetails) };
  const answered = application.answers || {};
  const prefill = {};
  for (const f of form.fields) {
    if (known[f.key] !== undefined && answered[f.key] === undefined) prefill[f.key] = known[f.key];
  }
  // One YES beats retyping only when there's more than one detail to reuse
  if (Object.keys(prefill).length < 2) return null;
  const lines = form.fields
    .filter((f) => prefill[f.key] !== undefined)
    .map((f) => `${detailLabel(f.key, lang)}: ${maskValue(f.key, humanizeValue(f.key, prefill[f.key], lang))}`);
  const remaining = form.fields.filter((f) => prefill[f.key] === undefined && answered[f.key] === undefined && !f.askIf).length;
  return {
    reply: prefix + getMessages(session.language).applyPrefillOffer(lines, remaining),
    updates: { step: "application_prefill", application: { ...application, prefill } },
  };
}

/** YES / NO to using saved details at the start of an application. */
function handleApplicationPrefill(session, input, baseUpdates) {
  const msgs = getMessages(session.language);
  const app = session.application;
  if (!app?.prefill) return toResults(session, baseUpdates);
  const yes = ["yes", "y", "ndio", "ndiyo", "sawa", "ok", "okay", "use them", "yes please"].includes(input);
  const no = ["no", "n", "hapana", "la"].includes(input);
  if (!yes && !no) return { reply: msgs.applyPrefillAsk(), updates: baseUpdates };

  const { prefill, ...rest } = app;
  const answers = yes ? { ...rest.answers, ...prefill } : rest.answers;
  const form = getFormForBenefit(app.benefitId, app.templateId);
  const nextIdx = nextFieldIndex(form.fields, answers, 0);
  const nextApp = { ...rest, answers, currentFieldIndex: nextIdx };
  if (nextIdx >= form.fields.length) {
    return completeApplication({ ...session, application: nextApp }, baseUpdates);
  }
  const note = yes ? msgs.applyPrefillUsed(Object.keys(prefill).length) + "\n\n" : "";
  return {
    reply: note + buildCurrentFieldQuestion({ ...session, application: nextApp }),
    updates: { ...baseUpdates, step: "application", application: nextApp },
  };
}

function cancelApplication(session, baseUpdates) {
  const msgs = getMessages(session.language);
  const matches = session.lastMatches || [];
  const app = session.application;
  let resumeIndex = null;
  if (app?.benefitId) {
    const idx = matches.findIndex((m) => m.benefit.id === app.benefitId);
    if (idx >= 0) resumeIndex = idx + 1;
  }
  return {
    reply: msgs.applyCancelled(resumeIndex),
    updates: { ...baseUpdates, step: "results" },
  };
}

function backApplicationField(session, baseUpdates) {
  const app = session.application;
  if (!app) return toResults(session, baseUpdates);

  const form = getFormForBenefit(app.benefitId || "any-id", app.templateId);
  const prevIdx = Math.max(0, app.currentFieldIndex - 1);

  // Delete the answer for the current field (so BACK re-enters it)
  const curField = form.fields[app.currentFieldIndex];
  const newAnswers = { ...(app.answers || {}) };
  if (curField) delete newAnswers[curField.key];

  // Also delete the previous field answer we're going back to
  const prevField = form.fields[prevIdx];
  if (prevField) delete newAnswers[prevField.key];

  const newApp = { ...app, currentFieldIndex: prevIdx, answers: newAnswers };
  return {
    reply: buildCurrentFieldQuestion({ ...session, application: newApp }),
    updates: {
      ...baseUpdates,
      step: "application",
      application: newApp,
    },
  };
}

function buildCurrentFieldQuestion(session) {
  const msgs = getMessages(session.language);
  const app = session.application;
  if (!app) return "";
  if (app.templateId?.startsWith("fetching:")) return msgs.applyOfficialFormStillFetching(app.answers?.constituency || "");
  const form = getFormForBenefit(app.benefitId || "any-id", app.templateId);
  const field = form.fields[app.currentFieldIndex];
  if (!field) return msgs.applyCompleteHeader("Unknown", "FAIDA-NONE");
  const label = getFieldLabel(field, session.language || "en");
  return msgs.applyFieldQuestion(
    label,
    field.placeholder,
    app.currentFieldIndex + 1,
    form.fieldCount
  );
}

function handleApplicationInput(session, rawText, baseUpdates) {
  const msgs = getMessages(session.language);
  const app = session.application;
  const lang = session.language || "en";
  if (!app || !app.benefitId) return toResults(session, baseUpdates);

  // Waiting for this place's official form to be fetched and mapped
  if (app.templateId?.startsWith("fetching:")) {
    const place = app.answers?.constituency || "";
    const skip = /^(skip|ruka|endelea|continue)$/i.test((rawText || "").trim());
    if (!skip && formsOnDemand.isPending(place)) {
      return { reply: msgs.applyOfficialFormStillFetching(place), updates: baseUpdates };
    }
    // Skipped, or the fetch is over (its message may have been missed)
    const next = continueAfterFormFetch(session, { skipped: skip });
    return { reply: next.reply, updates: { ...baseUpdates, ...next.updates } };
  }

  let form = getFormForBenefit(app.benefitId, app.templateId);
  let fields = form.fields;
  const field = fields[app.currentFieldIndex];
  if (!field) {
    // Complete application
    return completeApplication(session, baseUpdates);
  }

  const input = rawText || "";
  // "What other opportunities are there?" typed mid-form is a question, not a name
  if (looksLikeQuestion(field, input)) {
    return {
      reply: msgs.applyLooksLikeQuestion() + "\n\n" + buildCurrentFieldQuestion(session),
      updates: baseUpdates,
    };
  }
  const validation = validateField(field, input, lang);

  if (!validation.valid) {
    return {
      reply: msgs.applyFieldError(validation.error || "Invalid input"),
      updates: baseUpdates,
    };
  }

  const newAnswers = { ...(app.answers || {}) };
  if (!validation.skip && validation.value !== undefined) {
    newAnswers[field.key] = validation.value;
  }

  // The place answer decides which official form (if any) the rest follows
  let templateId = app.templateId;
  let formNote = "";
  if (field.key === "constituency" && app.currentFieldIndex === 0 && /^(place|official)/.test(templateId || "")) {
    templateId = resolvePlaceTemplate(app.benefitId, newAnswers.constituency);
    if (templateId.startsWith("place-fallback:") && formsOnDemand.canFetch(newAnswers.constituency)) {
      const fetchingApp = { ...app, templateId: `fetching:${app.benefitId}`, answers: newAnswers, currentFieldIndex: 1 };
      return {
        reply: msgs.applyOfficialFormFetching(newAnswers.constituency),
        updates: { ...baseUpdates, step: "application", application: fetchingApp },
        fetchForm: { place: newAnswers.constituency, benefitId: app.benefitId },
      };
    }
    form = getFormForBenefit(app.benefitId, templateId);
    fields = form.fields;
    formNote = form.official
      ? msgs.applyOfficialFormFound(form.official.title, fields.length - 1, outdatedYear(form.official)) + "\n\n"
      : msgs.applyOfficialFormMissing(newAnswers.constituency) + "\n\n";
  }

  // Advance, skipping questions already answered (saved details) or that
  // don't apply to earlier answers
  const nextIdx = nextFieldIndex(fields, newAnswers, app.currentFieldIndex + 1);

  if (nextIdx >= fields.length) {
    // Done! Finish
    const finalApp = { ...app, templateId, answers: newAnswers, currentFieldIndex: fields.length };
    return completeApplication({ ...session, application: finalApp }, baseUpdates);
  }

  const advancedApp = {
    ...app,
    templateId,
    answers: newAnswers,
    currentFieldIndex: nextIdx,
  };

  // The constituency just picked an official form: offer saved details for it
  if (form.official && field.key === "constituency") {
    const offer = offerSavedDetails(session, advancedApp, form, formNote);
    if (offer) return { reply: offer.reply, updates: { ...baseUpdates, ...offer.updates } };
  }

  return {
    reply: formNote + buildCurrentFieldQuestion({ ...session, application: advancedApp }),
    updates: {
      ...baseUpdates,
      step: "application",
      application: advancedApp,
    },
  };
}

/**
 * After a form fetch (or SKIP while waiting): carry on with the place's
 * official form if it's now stored, else with Faida's own questions.
 * Returns { reply, updates }.
 */
function continueAfterFormFetch(session, { skipped = false } = {}) {
  const msgs = getMessages(session.language);
  const app = session.application;
  const place = app.answers?.constituency || "";
  const templateId = skipped ? `place-fallback:${app.benefitId}` : resolvePlaceTemplate(app.benefitId, place);
  const form = getFormForBenefit(app.benefitId, templateId);
  const note = form.official
    ? msgs.applyOfficialFormFound(form.official.title, form.fields.length - 1, outdatedYear(form.official))
    : msgs.applyOfficialFormMissing(place);
  const nextApp = { ...app, templateId, currentFieldIndex: nextFieldIndex(form.fields, app.answers || {}, 1) };
  const offer = offerSavedDetails(session, nextApp, form, note + "\n\n");
  if (offer) return offer;
  return {
    reply: note + "\n\n" + buildCurrentFieldQuestion({ ...session, application: nextApp }),
    updates: { step: "application", application: nextApp },
  };
}

/**
 * Called when a background form fetch finishes. If the user is still
 * waiting on it, moves their application on and returns the message to
 * send them; otherwise returns null.
 */
function resumeAfterFormFetch(userId, session) {
  if (!session?.application?.templateId?.startsWith("fetching:")) return null;
  const { reply, updates } = continueAfterFormFetch(session);
  updateSession(userId, updates);
  return reply;
}

/** MY FORM [n]: the nth newest saved form, as a document. */
function resendSavedForm(userId, session, n) {
  const msgs = getMessages(session.language);
  let saved;
  try {
    saved = formStore.listForms(userId);
  } catch (err) {
    logError(err, { userId, event: "form_store_list" });
    saved = [];
  }
  if (!saved.length) return { reply: msgs.myFormNone(formStore.retentionDays()) };
  if (n < 1 || n > saved.length) return { reply: msgs.myFormMissing(saved.length) };
  const out = formStore.exportForm(userId, n);
  if (!out) return { reply: msgs.myFormNone(formStore.retentionDays()) };
  logEvent("form_resent", { n });
  return {
    reply: msgs.myFormSent(out.title, out.savedAt, n === 1 ? saved.length : 1),
    document: { path: out.path, mimetype: "application/pdf", fileName: out.fileName },
  };
}

/** "FY 2024/2025" for a form whose cycle has ended, else null. */
function outdatedYear(spec) {
  if (!isExpired(spec)) return null;
  return spec.financialYear ? `FY ${spec.financialYear}` : "last year's cycle";
}

function completeApplication(session, baseUpdates) {
  const msgs = getMessages(session.language);
  const app = session.application;
  const lang = session.language || "en";
  if (!app || !app.benefitId) return toResults(session, baseUpdates);

  const benefit = getActiveBenefit(session);
  if (!benefit) return toResults(session, baseUpdates);

  // Check for user-level cancellation on instant-mobile flow
  const confirmKey = "confirmTerms";
  if (app.answers[confirmKey] === "cancel") {
    const matches = session.lastMatches || [];
    const idx = matches.findIndex((m) => m.benefit.id === app.benefitId);
    const resumeIdx = idx >= 0 ? idx + 1 : null;
    return {
      reply: msgs.applyCancelled(resumeIdx),
      updates: { ...baseUpdates, step: "results" },
    };
  }

  // How this offer is taken up: by phone (USSD/app), at its own office, or online
  const isMobileOnly = ["hustler-fund-personal", "sha-registration"].includes(app.benefitId);
  const office = isMobileOnly ? null : getBenefitOffice(app.benefitId);

  const refCode = generateReferenceCode(app.benefitId, benefit.id.slice(-2));
  const officialSpec = getFormForBenefit(app.benefitId, app.templateId).official;
  const documentBody = formatApplicationDocument(
    benefit,
    app.answers,
    app.templateId || "loans-personal",
    lang,
    refCode,
    { inPerson: !!office || !!getInPersonPlace(app.benefitId) }
  );

  // Record completion
  const completedApps = [...(app.completedApps || []), {
    benefitId: app.benefitId,
    answers: { ...app.answers },
    completedAt: Date.now(),
    refCode,
    templateId: app.templateId || null,
  }];

  // Next step: dial / app, the offer's own office, or its website
  let nextStepText;
  if (isMobileOnly) {
    const dialMap = {
      "hustler-fund-personal": { code: "*254#", site: "https://hustlerfund.go.ke" },
      "sha-registration": { code: "*147#", site: "https://sha.go.ke" },
    };
    const d = dialMap[app.benefitId];
    nextStepText = msgs.applyCompleteNextStepsMobile(d.code, d.site);
  } else if (office) {
    nextStepText = msgs.applyCompleteNextStepsOffice(
      office.name,
      office.address || "",
      office.phone || (lang === "sw" ? "Angalia mtandao" : "Check website"),
      office.hours || (lang === "sw" ? "Jumatatu–Ijumaa, 8am–5pm" : "Mon–Fri, 8am–5pm")
    );
  } else if (getInPersonPlace(app.benefitId, lang)) {
    // Applied for at a local office (ward, court, county): not online
    nextStepText = msgs.applyCompleteNextStepsInPerson(getInPersonPlace(app.benefitId, lang), benefit.link);
  } else {
    nextStepText = msgs.applyCompleteNextStepsOnline(benefit.link);
  }

  const header = msgs.applyCompleteHeader(benefit.name, refCode, !nextStepText.includes("🌐"));
  const docInfo = msgs.applyCompleteDocumentInfo();
  const footer = msgs.applyCompleteFooter();

  // Official form: send the body's own form, filled in, plus what's left to do
  const reply = officialSpec
    ? msgs.applyOfficialFormReady({
        title: officialSpec.title,
        refCode,
        leaveBlank: officialSpec.leaveBlank.map((x) => x[lang] || x.en),
        documents: officialSpec.documents.map((x) => x[lang] || x.en),
        returnTo: officialSpec.returnTo?.[lang] || officialSpec.returnTo?.en || "",
        outdated: outdatedYear(officialSpec),
      })
    : header + docInfo + documentBody + "\n" + nextStepText + footer;

  const resetApp = {
    benefitId: null,
    currentFieldIndex: 0,
    templateId: null,
    answers: {},
    startedAt: null,
    completedApps,
  };

  // Emit log
  try {
    logEvent("application_complete", {
      benefitId: app.benefitId,
      refCode,
      hasOffice: !!office,
    });
  } catch (_) {}

  return {
    reply,
    updates: {
      ...baseUpdates,
      step: "results",
      application: resetApp,
      // Name, ID, business… carry over to the next application
      savedDetails: { ...(session.savedDetails || {}), ...pickReusable(app.answers) },
    },
    ...(officialSpec
      ? { officialForm: { formId: officialSpec.id, answers: { ...app.answers }, refCode } }
      : { summaryForm: { benefitId: app.benefitId, templateId: app.templateId, answers: { ...app.answers }, refCode, nextStep: nextStepText } }),
  };
}

module.exports = { handleMessage, processMessage, resumeAfterFormFetch };
