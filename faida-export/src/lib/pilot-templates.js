/**
 * Faida Pilot — message templates
 * ──────────────────────────────────────────────────────────
 * Messages Faida starts for a partner programme (docs/PILOT.md §7).
 *
 * Each template has:
 *   - text.en / text.sw: what is sent over the current WhatsApp connection
 *   - params: the order of {{1}}, {{2}}… when sent as an approved WhatsApp
 *     Cloud API template (submit the English and Kiswahili wording to Meta
 *     under the same name)
 *   - awaiting: what the bot waits for after sending it (undefined = leave
 *     the participant's current state alone, null = clear it)
 *   - awaitingIfIdle: only set `awaiting` when the bot isn't already waiting
 *     for something else from them (so a survey never interrupts an application)
 */

const T = {
  org_signup_confirm: {
    label: "Sign-up message (asks for YES)",
    params: ["name", "partner", "programme"],
    awaiting: "confirm_signup",
    text: {
      en: (p) => `Hi ${p.name}, ${p.partner} has added you to Faida for ${p.programme}.\n\nReply *YES* to continue, or *STOP* and you won't hear from Faida again.`,
      sw: (p) => `Habari ${p.name}, ${p.partner} imekuongeza kwenye Faida kwa ${p.programme}.\n\nJibu *NDIYO* kuendelea, au *SITISHA* na hutasikia kutoka kwa Faida tena.`,
    },
  },
  application_reminder: {
    label: "Reminder: application closes soon",
    params: ["programme", "date"],
    awaiting: undefined,
    text: {
      en: (p) => `Your application for ${p.programme} closes on ${p.date}. Reply to carry on where you stopped.`,
      sw: (p) => `Ombi lako la ${p.programme} linafungwa tarehe ${p.date}. Jibu ili kuendelea pale ulipoishia.`,
    },
  },
  decision_selected: {
    label: "Selected: asked to take their place",
    params: ["partner", "programme"],
    awaiting: "accept_place",
    text: {
      en: (p) => `Good news: ${p.partner} has selected you for ${p.programme}.\n\nReply *YES* to take your place, or *NO* if you can't.`,
      sw: (p) => `Habari njema: ${p.partner} imekuchagua kwa ${p.programme}.\n\nJibu *NDIYO* kuchukua nafasi yako, au *HAPANA* kama huwezi.`,
    },
  },
  decision_not_selected: {
    label: "Not selected: told the decision",
    params: ["partner", "programme"],
    awaiting: "why",
    text: {
      en: (p) => `${p.partner} could not offer you a place in ${p.programme} this time.\n\nReply *WHY* to see the reason.`,
      sw: (p) => `${p.partner} haikuweza kukupa nafasi katika ${p.programme} wakati huu.\n\nJibu *KWA NINI* kuona sababu.`,
    },
  },
  session_reminder: {
    label: "Session reminder",
    params: ["programme", "when", "place", "bring"],
    awaiting: undefined,
    text: {
      en: (p) => `Reminder: ${p.programme}, ${p.when}, at ${p.place}.${p.bring ? ` Bring ${p.bring}.` : ""}`,
      sw: (p) => `Kikumbusho: ${p.programme}, ${p.when}, mahali: ${p.place}.${p.bring ? ` Beba ${p.bring}.` : ""}`,
    },
  },
  missed_session_checkin: {
    label: "Missed-session check-in",
    params: ["programme"],
    awaiting: "case_reply",
    text: {
      en: (p) => `We missed you at today's ${p.programme} session. Is anything stopping you from coming? You can reply in your own words.`,
      sw: (p) => `Tulikukosa kwenye kipindi cha leo cha ${p.programme}. Kuna kitu kinachokuzuia kuja? Unaweza kujibu kwa maneno yako.`,
    },
  },
  session_feedback: {
    label: "Asked how the session went",
    params: ["programme"],
    awaiting: "feedback",
    text: {
      en: (p) => `How was today's ${p.programme} session? Reply in your own words.`,
      sw: (p) => `Kipindi cha leo cha ${p.programme} kilikuwaje? Jibu kwa maneno yako.`,
    },
  },
  info_request: {
    label: "Request for more information",
    params: ["programme", "request", "reference"],
    awaiting: "case_reply",
    text: {
      en: (p) => `About your ${p.programme} application: ${p.request}\n\nPlease reply here. You can send a photo. (Ref ${p.reference})`,
      sw: (p) => `Kuhusu ombi lako la ${p.programme}: ${p.request}\n\nTafadhali jibu hapa. Unaweza kutuma picha. (Kumbukumbu ${p.reference})`,
    },
  },
  case_message: {
    label: "Staff reply on a case",
    params: ["programme", "message", "reference"],
    awaiting: "case_reply",
    text: {
      en: (p) => `${p.programme} team: ${p.message}\n\n(Ref ${p.reference}. Reply here.)`,
      sw: (p) => `Timu ya ${p.programme}: ${p.message}\n\n(Kumbukumbu ${p.reference}. Jibu hapa.)`,
    },
  },
  case_update: {
    label: "Case resolved: asked if it is fixed",
    params: ["reference", "outcome"],
    awaiting: "case_confirm",
    text: {
      en: (p) => `Update on ${p.reference}: ${p.outcome}\n\nHas this fixed it? Reply *YES* or *NOT YET*.`,
      sw: (p) => `Habari kuhusu ${p.reference}: ${p.outcome}\n\nJe, hili limetatua tatizo? Jibu *NDIYO* au *BADO*.`,
    },
  },
  announcement: {
    label: "Announcement",
    params: ["partner", "title", "body"],
    awaiting: undefined,
    text: {
      en: (p) => `${p.partner}: *${p.title}*\n\n${p.body}\n\nReply here if you have a question.`,
      sw: (p) => `${p.partner}: *${p.title}*\n\n${p.body}\n\nJibu hapa kama una swali.`,
    },
  },
  survey_invite: {
    label: "Invitation to a poll, survey or consultation",
    params: ["partner", "title", "count"],
    awaiting: "survey_start",
    awaitingIfIdle: true,
    text: {
      en: (p) => `${p.partner} would like your views: *${p.title}* (${p.count} ${Number(p.count) === 1 ? "question" : "questions"}).\n\nReply *START* to answer, or ignore this message to skip.`,
      sw: (p) => `${p.partner} ingependa maoni yako: *${p.title}* (${Number(p.count) === 1 ? "swali 1" : `maswali ${p.count}`}).\n\nJibu *ANZA* kujibu, au puuza ujumbe huu kuruka.`,
    },
  },
  programme_closing: {
    label: "Closing message and last question",
    params: ["programme"],
    awaiting: "closing_feedback",
    text: {
      en: (p) => `${p.programme} has finished. Thank you for taking part.\n\nOne last question: what difference has it made for you?`,
      sw: (p) => `${p.programme} imekamilika. Asante kwa kushiriki.\n\nSwali la mwisho: imeleta tofauti gani kwako?`,
    },
  },
};

/** Returns the template definition or throws for an unknown name. */
function getTemplate(name) {
  const t = T[name];
  if (!t) throw new Error(`Unknown pilot template: ${name}`);
  return t;
}

/** Renders the text for the current WhatsApp connection. */
function renderTemplate(name, params, language = "en") {
  const t = getTemplate(name);
  const lang = language === "sw" ? "sw" : "en";
  return t.text[lang](params || {});
}

/** Ordered body parameters for a WhatsApp Cloud API template message. */
function templateParams(name, params) {
  return getTemplate(name).params.map((k) => String((params || {})[k] ?? ""));
}

module.exports = { PILOT_TEMPLATES: T, getTemplate, renderTemplate, templateParams };
