/**
 * Faida Bot Messages — English & Kiswahili
 * ──────────────────────────────────────────────────────────
 * All user-facing conversation strings for the WhatsApp bot.
 * Use getMessages(lang) to retrieve the correct language set.
 */

/** "Privacy questions: <contact>" line, when PRIVACY_CONTACT is configured. */
function privacyContactLine(label) {
  const contact = process.env.PRIVACY_CONTACT;
  return contact ? `\n${label}: ${contact}\n` : "";
}

const PRIVACY_BODY_EN = () =>
  `To find what fits you, I'll ask a few things: your age, gender, county, work, and whether you have a disability. ` +
  `If you apply through me, I'll also need details like your ID and phone number.

` +
  `• It's only used to help you, and never sold.
` +
  `• You're saved under a code, not your phone number. Sensitive details are encrypted.
` +
  `• Details you give when applying (like your ID) are saved encrypted so you don't have to type them again. Forms I fill for you are kept for ${require("./formstore").retentionDays()} days so you can get them again, then deleted.
` +
  `• Our AI provider reads your messages so I can reply.
` +
  `• Type *PRIVACY* anytime to read this, or *DELETE MY DATA* to erase everything.
` +
  privacyContactLine("Privacy questions");

const PRIVACY_BODY_SW = () =>
  `Ili nikutafutie kinachokufaa, nitakuuliza mambo machache: umri, jinsia, kaunti, kazi, na kama una ulemavu. ` +
  `Ukiomba kupitia kwangu, nitahitaji pia maelezo kama namba ya kitambulisho na ya simu.

` +
  `• Zinatumika tu kukusaidia, na haziuzwi kamwe.
` +
  `• Umehifadhiwa kwa namba ya siri, si namba yako ya simu. Maelezo nyeti yamesimbwa.
` +
  `• Maelezo unayotoa unapoomba (kama kitambulisho) huhifadhiwa yakiwa yamesimbwa ili usiyaandike tena. Fomu ninazokujazia huhifadhiwa kwa siku ${require("./formstore").retentionDays()} ili uweze kuzipata tena, kisha hufutwa.
` +
  `• Mtoa huduma wetu wa AI husoma ujumbe wako ili niweze kukujibu.
` +
  `• Andika *PRIVACY* wakati wowote kusoma haya, au *DELETE MY DATA* kufuta kila kitu.
` +
  privacyContactLine("Maswali kuhusu faragha");

const MESSAGES_EN = {
  consentNotice: () =>
    `🔒 *Your privacy — please read*\n\n` +
    PRIVACY_BODY_EN() +
    `\nReply *YES* to agree, or *NO* if you'd rather not.`,

  consentUpdated: () =>
    `We've updated how Faida handles your information. Please review it before we continue.\n\n` +
    MESSAGES_EN.consentNotice(),

  consentRequired: () =>
    `Please reply *YES* to agree or *NO* to decline.\n\n` + MESSAGES_EN.consentNotice(),

  naturalWelcome: () =>
    `🌿 *Hi, I'm Faida.*\n\n` +
    `Grants, loans, jobs, training, health cover and more are on offer from government, your county and ward, NGOs, SACCOs, employers and colleges. ` +
    `I find the ones that fit you and help you apply. It's free.\n\n` +
    `You don't need to know what to ask for. Just tell me about yourself and what you need, in English or Kiswahili.\n\n` +
    `First, a quick word on your privacy:\n\n` +
    PRIVACY_BODY_EN() +
    `\nReply *YES* and we'll get started.`,

  consentDeclined: () =>
    `No problem — we haven't kept your answers.\n\n` +
    `Faida can't match you to benefits without this, so message *HI* if you change your mind.`,

  privacyNotice: () => `🔒 *How Faida handles your information*\n\n` + PRIVACY_BODY_EN(),

  deleteConfirm: () =>
    `⚠️ *Delete all your data?*\n\n` +
    `This erases your profile, matches, saved and completed applications, and reminders from Faida. It can't be undone.\n\n` +
    `Reply *YES* to delete, or anything else to cancel.`,

  deleteDone: () =>
    `✅ *Your data has been deleted.*\n\n` +
    `Faida no longer has your profile or applications. Message *HI* anytime to start again.`,

  deleteFailed: () =>
    `Sorry, we couldn't delete your data right now. Please try again in a few minutes.`,

  deleteCancelled: () => `Okay — nothing was deleted. Type *MENU* to continue.`,

  askLanguage: () =>
    `🌿 *Habari! Welcome to Faida.*\n\n` +
    `Faida is *completely free* and *confidential*. We help Kenyans find government grants, NGO support, and benefits they qualify for — in minutes.\n\n` +
    `We never sell your data. Your answers are only used to match you with benefits.\n\n` +
    `*Choose your language / Chagua lugha yako:*\n\n` +
    `*1* — English\n` +
    `*2* — Kiswahili`,

  welcome: () =>
    `🌿 *Welcome to Faida!*\n\n` +
    `Faida is *free* and *confidential*. I'll ask you 6 quick questions, then show you everything you may qualify for — with exact steps to apply.\n\n` +
    `Let's start! 👇\n\n` +
    `*How old are you?*\n` +
    `_(Type your age, e.g. 27 — or *0* if you don't know)_`,

  welcomeBack: () =>
    `🌿 *Welcome back to Faida!*\n\n` +
    `We still have your profile saved — no need to answer the same questions again.\n\n` +
    `Reply *MENU* for options, *RESULTS* for your matches, or *CHAT* to ask the assistant.\n\n` +
    `Reply *RESTART* only if you want to update your answers from scratch.`,

  questionnaireResume: () =>
    `👋 Good to see you again! Let's pick up where you left off.`,

  askGender: () =>
    `Got it! 👍\n\n` +
    `*What is your gender?*\n\n` +
    `Reply:\n` +
    `*1* — Male\n` +
    `*2* — Female\n` +
    `*0* — I don't know`,

  askCounty: () =>
    `*Which county are you in?*\n\n` +
    `_(Type your county, e.g. Nairobi, Kisumu — or *0* if you don't know)_`,

  askEmployment: () =>
    `*What is your current work situation?*\n\n` +
    `Reply:\n` +
    `*1* — I am employed (working for someone else)\n` +
    `*2* — I run my own business\n` +
    `*3* — I am looking for work / not employed\n` +
    `*0* — I don't know`,

  askDisability: () =>
    `*Do you have a disability?*\n\n` +
    `Reply:\n` +
    `*1* — Yes\n` +
    `*2* — No\n` +
    `*0* — I don't know / prefer not to say\n\n` +
    `_(Some benefits are specifically for persons with disabilities)_`,

  askCategories: () =>
    `Almost done! 🎉\n\n` +
    `*What kind of support are you looking for?*\n\n` +
    `Reply with one or more numbers separated by commas:\n\n` +
    `*1* — 💰 Financial (grants, loans, tenders)\n` +
    `*2* — 🏥 Health & Wellness\n` +
    `*3* — 💼 Employment & Training\n` +
    `*4* — ⚖️ Legal Services\n` +
    `*5* — 🏠 Housing\n` +
    `*6* — All of the above\n` +
    `*0* — I don't know (show me everything)`,

  noMatches: () =>
    `😔 We couldn't find matching benefits with your current profile.\n\n` +
    `This could change — we update our database regularly.\n\n` +
    `Try:\n` +
    `• *MENU* — restart and adjust your answers\n` +
    `• *RESULTS* — see your last matches\n` +
    `• *SHARE* — share Faida with someone`,

  shareMessage: () =>
    `Here's how to share Faida with someone:\n\n` +
    `📲 *Just send them this message:*\n\n` +
    `---\n` +
    `_Hey! I found a free service that helps Kenyans discover government grants and benefits they qualify for. It takes 2 minutes. Just WhatsApp this number and type "Hi" to get started._\n` +
    `---\n\n` +
    `💚 Every share helps more Kenyans access money that's already meant for them.`,

  menu: () =>
    `*Faida Main Menu* 🌿\n\n` +
    `*START* — Check your benefits again\n` +
    `*RESULTS* — See your last matches\n` +
    `*CHAT* — Ask the AI assistant about benefits\n` +
    `*OPPORTUNITIES* — Latest verified grants from the web\n` +
    `*NEAREST* — Find nearest office for your top benefit\n` +
    `*FEEDBACK* — Rate your experience\n` +
    `*REMINDERS ON* — Get deadline alerts\n` +
    `*SHARE* — Share Faida with someone\n` +
    `*HELP* — How Faida works\n\n` +
    `Or type a category: *FINANCIAL* · *HEALTH* · *EMPLOYMENT* · *LEGAL* · *HOUSING*`,

  help: () =>
    `*How Faida works* 🌿\n\n` +
    `1. You answer 6 quick questions about yourself\n` +
    `2. We check your answers against 30+ government and NGO programmes\n` +
    `3. We show you everything you qualify for — with exact steps to apply\n\n` +
    `*Is my information safe?*\n` +
    `Yes. Faida is free and confidential. We don't sell your data.\n\n` +
    `*Commands:* MENU · RESULTS · CHAT · OPPORTUNITIES · NEAREST · FEEDBACK · REMINDERS ON/OFF · RESTART (new profile) · PRIVACY · DELETE MY DATA\n\n` +
    `Built by Munene · munene.dev`,

  aiWelcome: () =>
    `🤖 *Faida AI Assistant*\n\n` +
    `Ask me about grants, find verified opportunities, or get help filling forms.\n\n` +
    `• *FORM https://...* — fetch & fill a verified application page\n` +
    `• *PDF* — export your filled form for printing\n` +
    `• *SUBMIT* — submit on partner sites (where supported)\n\n` +
    `I only use verified official sources.\n\n` +
    `Type *MENU* anytime to exit chat.`,

  aiUnavailable: () =>
    `🤖 The AI assistant isn't available right now.\n\n` +
    `You can still:\n` +
    `• *START* — Find benefits that match your profile\n` +
    `• *OPPORTUNITIES* — See latest verified grants\n` +
    `• *MENU* — All options`,

  aiError: () =>
    `Sorry, I couldn't reply just now. Please send that again in a moment.\n\n` +
    `_(Or type *MENU* to see what else I can do.)_`,

  opportunitiesRefreshed: (count) =>
    `✅ *Verified opportunities updated!*\n\n` +
    `Found *${count}* listing${count === 1 ? "" : "s"} from official sources.\n\n` +
    `Type *OPPORTUNITIES* to see them · *CHAT* to ask questions · *MENU* for more.`,

  formStartHelp: () =>
    `📋 *Form assistant*\n\nSend a verified link after FORM, for example:\n*FORM https://www.m-taji.co.ke/opportunities/...*`,

  formFetched: (title, fieldCount) =>
    `📋 *Form loaded:* ${title}\nFound *${fieldCount}* field${fieldCount === 1 ? "" : "s"}. I'll help you fill it.`,

  formCompleteHelp: () =>
    `✅ *Form complete!*\n\n` +
    `• *PDF* — download printable copy\n` +
    `• *SUBMIT* — submit on partner site (where supported)\n` +
    `• *MENU* — exit`,

  formFieldError: (msg) => `⚠️ ${msg}\n\nPlease try again.`,

  formNoActive: () => `No active form. Use *FORM https://...* or ask in *CHAT*.`,

  formPdfReady: (ref) => `📄 *PDF ready!* Reference: *${ref}*\n\nAttached for printing.`,

  formFetchFailed: () =>
    `Could not load that page. Use a verified link (.go.ke, m-taji.co.ke, etc.) or try again later.`,

  formError: () => `Something went wrong with the form assistant. Type *MENU* to continue.`,

  rateLimited: (minutes = 1, inApplication = false) =>
    `⏳ That's a lot of messages in a short time. Please wait about ${minutes} minute${minutes === 1 ? "" : "s"}, then carry on.` +
    (inApplication ? `\n\nYour answers so far are saved. Just send your answer again.` : ""),

  voiceMessage: () =>
    `🎤 I received your voice message, but I can only read typed text right now.\n\n` +
    `Please type your reply instead. If you need help, type *HELP*.`,

  noPreviousResults: () =>
    `You don't have any previous results yet.\n\n` +
    `Type *START* to answer the questions and find your benefits.`,

  feedbackPrompt: () =>
    `*We'd love your feedback!* ⭐\n\n` +
    `On a scale of 1–5, how was your experience with Faida?\n\n` +
    `*1* — Poor\n` +
    `*2* — Fair\n` +
    `*3* — Good\n` +
    `*4* — Very good\n` +
    `*5* — Excellent`,

  feedbackComment: () =>
    `Thank you! 🙏\n\n` +
    `Any short comment to help us improve? (Optional)\n\n` +
    `Type your comment, or *SKIP* to finish.`,

  feedbackThanks: (rating) =>
    `✅ Thank you for your feedback (${rating}/5)!\n\n` +
    `Your input helps us improve Faida for all Kenyans.\n\n` +
    `Reply *MENU* for more options.`,

  nearestPrompt: () =>
    `📍 *Find the nearest office*\n\n` +
    `Type your town or area (e.g. *Westlands*, *Kisumu CBD*, *Mombasa Old Town*).\n\n` +
    `Or type *0* to use your county from your profile.`,

  nearestNoMatches: () =>
    `You need to complete the questionnaire first to find the nearest office.\n\n` +
    `Type *START* to begin.`,

  invalidAge: () => `Please enter a valid age (e.g. *25*), or *0* if you don't know.`,
  invalidGender: () => `Please reply *1* for Male, *2* for Female, or *0* if you don't know.`,
  invalidCounty: () => `Please type your county (e.g. *Nairobi*), or *0* if you don't know.`,
  invalidEmployment: () =>
    `Please reply:\n*1* — Employed\n*2* — Own business\n*3* — Looking for work\n*0* — I don't know`,
  invalidDisability: () => `Please reply *1* for Yes, *2* for No, or *0* if you don't know.`,
  invalidCategories: (askCategories) =>
    `Please reply with numbers like *1*, *1,3*, *6* for all, or *0* if unsure.\n\n${askCategories()}`,
  invalidFeedbackRating: () => `Please reply with a number from *1* to *5*.`,
  invalidDetail: (num) =>
    `Hmm, I don't have a benefit #${num} in your last results. Reply *MENU* or *RESULTS*.`,

  resultsHeader: (total) =>
    `✅ *Great news! We found ${total} benefit${total > 1 ? "s" : ""} you may qualify for:*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n`,

  resultsFooter: () =>
    `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
    `💡 Reply *D1*, *D2*, etc. for full application steps.\n` +
    `Or just type your question — I'll help you find grants & fill forms.\n` +
    `Reply *NEAREST* for the nearest office · *MENU* for more options.`,

  profileRequiredForAi: () =>
    `👋 I'd love to help you find the right grants!\n\n` +
    `First I need to learn a bit about you (6 quick questions).\n\n` +
    `Type *START* or *Hi* to begin — then you can chat naturally, no need to type CHAT.`,

  detailFooter: () =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Reply *MENU* to check other benefits\n` +
    `Reply *NEAREST* to find the nearest office\n` +
    `Reply *SHARE* to share Faida with someone`,

  cardReason: (reasons) =>
    reasons.length > 0 ? `\n_Why you qualify: ${reasons.join(", ")}_` : "",

  cardApply: (index) => `Reply *D${index}* to see how to apply`,

  detailLabels: {
    whatYouGet: "What you get:",
    about: "About this benefit:",
    howToApply: "How to apply:",
    documents: "Documents you need:",
    deadline: "Deadline:",
    link: "Official link:",
  },

  unknownInput: () =>
    `I didn't understand that. 🤔\n\n` +
    `Try:\n` +
    `• *D1*, *D2*... for application steps\n` +
    `• *RESULTS* to see your matches again\n` +
    `• *START* to check benefits again\n` +
    `• *MENU* for all options`,

  invalidLanguage: () => `Please reply *1* for English or *2* for Kiswahili.`,

  remindersOn: () =>
    `✅ *Deadline reminders turned ON*\n\n` +
    `We'll message you at 8am Nairobi time when a benefit you matched has a deadline within 7 days.\n\n` +
    `🔒 To reach you, we keep your WhatsApp number encrypted. It is deleted when you turn reminders off.\n\n` +
    `Reply *STOP* or *REMINDERS OFF* anytime to stop.`,

  remindersOff: () =>
    `🔕 *Deadline reminders turned OFF*\n\n` +
    `You won't receive deadline alerts anymore, and your stored number has been deleted.\n\n` +
    `Reply *REMINDERS ON* when you want them again.`,

  notNow: () =>
    `👍 Okay, not now.\n\n` +
    `Reply *MENU* any time to see your options.`,

  resultsHeader: (total) =>
    `✅ *Great news! We found ${total} benefit${total > 1 ? "s" : ""} you may qualify for:*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n`,

  resultsFooter: () =>
    `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
    `💡 Reply *D1*, *D2*, etc. for full application steps.\n` +
    `Reply *NEAREST* for the nearest office · *MENU* for more options.`,

  resultActionsMenu: (benefitName, matchIndex) =>
    `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
    `📌 *${benefitName}* — Next steps:\n\n` +
    `*A* — 📝 Apply now (I'll help you fill the form)\n` +
    `*B* — 📄 See full details and apply yourself\n` +
    `*C* — 💾 Save this and check other benefits`,

  applyNowIntro: (benefitName, estMinutes, fieldCount) =>
    `✅ Great! Let's fill your *${benefitName}* application together.\n\n` +
    `This takes about *${estMinutes} minutes* (${fieldCount} questions).\n\n` +
    `Type *BACK* to go to the previous question\n` +
    `Type *CANCEL* anytime to stop and save your progress\n\n` +
    `Let's start! 👇`,

  applyFieldQuestion: (label, placeholder, fieldNum, totalFields) =>
    `*${fieldNum}/${totalFields}* — ${label}` +
    (placeholder ? `\n_(${placeholder})_` : ""),

  applyFieldError: (errorMsg) =>
    `⚠️ ${errorMsg}\n\nPlease try again, or type *BACK* / *CANCEL*.`,

  applyCancelled: (resumeIndex) =>
    `✅ Application saved. We've kept all your answers.\n\n` +
    `Reply *APPLY${resumeIndex ? ` ${resumeIndex}` : ""}* to resume this benefit, or *MENU* for more.`,

  applyCompleteHeader: (benefitName, refCode, atOffice = true) =>
    `🎉 *Application Ready!*\n\n` +
    `Thank you for completing your *${benefitName}* application.\n\n` +
    `Your reference code: *${refCode}*\n` +
    (atOffice ? `Save this code — you'll need it at the office.\n\n` : `Save this code so you can find these answers again.\n\n`) +
    `━━━━━━━━━━━━━━━━━━━━\n`,

  applyCompleteDocumentInfo: () =>
    `📋 *Pre-filled Application Form*\n` +
    `(Your answers are below, and attached as a PDF to print or show.)\n\n`,

  applyCompleteNextStepsOffice: (officeName, address, phone, hours) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📍 *Next Step: Visit this office to submit:*\n\n` +
    `*${officeName}*\n` +
    `${address}\n` +
    `🕐 ${hours}\n` +
    `📞 ${phone}\n\n`,

  applyCompleteNextStepsMobile: (dialCode, website) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📱 *Next step: apply on your phone*\n\n` +
    `Dial ${dialCode}, or visit ${website}\n\n` +
    `Your answers above are ready to enter.`,

  applyCompleteNextStepsInPerson: (place, website) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🏢 *Next step: apply in person*\n\n` +
    `Take your answers (the PDF below), your documents and this reference code to ${place}. ` +
    `They'll give you their form to fill in: copy your answers across.` +
    (website ? `\nMore information: ${website}` : ""),

  applyCompleteNextStepsOnline: (website) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🌐 *Next step: apply online*\n\n` +
    `Go to ${website} and enter the answers above.\n` +
    `Have the documents listed ready to upload.`,

  applyOfficialFormFound: (title, count, outdated = null) =>
    outdated
      ? `📄 I have the official *${title}*, but it's the ${outdated} form, so the office may have a newer one. ` +
        `I'll still fill it in, so your answers are ready to copy onto the new form if needed (${count} questions; type SKIP for any you don't know).`
      : `📄 Good news: I have the official *${title}*. I'll fill it in as we go (${count} questions; type SKIP for any you don't know).`,

  applyOfficialFormMissing: (place) =>
    `I don't have ${place}'s own form yet, so I'll prepare your answers for you to copy onto the form from the office.`,

  applyOfficialFormFetching: (place) =>
    `📄 Let me get ${place}'s official bursary form. It takes about 2–3 minutes, and I'll message you as soon as it's ready.

` +
    `Prefer not to wait? Reply *SKIP* and I'll prepare your answers in Faida's own format instead.`,

  applyOfficialFormStillFetching: (place) =>
    `⏳ Still getting ${place}'s form. I'll message you as soon as it's ready, or reply *SKIP* to carry on without it.`,

  applyOfficialFormReady: ({ title, refCode, leaveBlank, documents, returnTo, outdated = null }) =>
    `✅ *Your form is ready.* It's the official ${title}, filled in with your answers (attached).\n\n` +
    (outdated
      ? `⚠️ This is the ${outdated} form. Ask the office if it's still accepted. If they've issued a new one, copy your answers across from this.\n\n`
      : "") +
    `*Before you hand it in:*\n` +
    `1. Print it and check every answer.\n` +
    leaveBlank.map((x, i) => `${i + 2}. ${x}`).join("\n") +
    `\n\n*Attach:*\n` +
    documents.map((x) => `• ${x}`).join("\n") +
    (returnTo ? `\n\nThen take it to the *${returnTo}* before the deadline.` : "") +
    `\n\nYour Faida reference: *${refCode}*`,

  officialFormFailed: () =>
    `Sorry, I couldn't attach the filled form just now. Please start this application again in a little while.`,

  formKept: (days) => `🗂️ I'll keep a copy for ${days} days in case you lose it: reply *MY FORM* anytime to get it again.`,

  applyPrefillOffer: (lines, remaining) =>
    `I already have these details from before:\n\n${lines.map((l) => `• ${l}`).join("\n")}\n\n` +
    `Reply *YES* to use them` +
    (remaining > 0 ? ` (then just ${remaining} new question${remaining === 1 ? "" : "s"})` : "") +
    `, or *NO* to answer everything again.`,

  applyPrefillAsk: () => `Please reply *YES* to use your saved details, or *NO* to answer each question again.`,

  applyPrefillUsed: (count) => `Done: I've filled in ${count} answer${count === 1 ? "" : "s"} from before.`,

  applyResumed: (benefitName, count) =>
    `Picking up your *${benefitName}* application where you left off (${count} answer${count === 1 ? "" : "s"} saved). Type *BACK* to change the last one.`,

  applyLooksLikeQuestion: () =>
    `That looks like a question, so I haven't saved it as your answer. Type *CANCEL* to pause the form and ask me anything, or answer this:`,

  myFormSent: (title, savedAt, total) =>
    `📄 Here's your *${title}* again (filled on ${new Date(savedAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}).` +
    (total > 1 ? `\n\nYou have ${total} saved forms. Reply *MY FORM 2*, *MY FORM 3*… for older ones.` : ""),

  myFormNone: (days) =>
    `I don't have any saved forms for you. I keep filled official forms for ${days} days after you complete them.`,

  myFormMissing: (total) => `You have ${total} saved form${total === 1 ? "" : "s"}. Reply *MY FORM* for the newest${total > 1 ? `, up to *MY FORM ${total}*` : ""}.`,

  applyCompleteFooter: () =>
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Reply *MENU* to check other benefits\n` +
    `Reply *RESULTS* to see all your matches\n` +
    `Reply *NEAREST* for the closest office`,

  applyResume: () =>
    `⏯️ Resuming your in-progress application...\n\n`,

  applyResumeBenefit: (benefitName, answersCount) =>
    `You have a partially-filled *${benefitName}* application (${answersCount} answers saved).\n\n` +
    `Reply *1* — Continue where you left off\n` +
    `Reply *2* — Start fresh\n` +
    `Reply *CANCEL* — Back to menu`,

  invalidApplyAction: () =>
    `Reply *A*, *B*, or *C* to choose your next step.\n\n` +
    `*A* — Apply together\n*B* — Full details\n*C* — Other benefits`,

  invalidApplyCommand: () =>
    `If you want to resume a saved application, reply *APPLY* followed by the benefit number (e.g. *APPLY 1*).\n\nOr *MENU* for options.`,
};

const MESSAGES_SW = {
  consentNotice: () =>
    `🔒 *Faragha yako — tafadhali soma*\n\n` +
    PRIVACY_BODY_SW() +
    `\nJibu *NDIO* kukubali, au *HAPANA* kama hutaki.`,

  consentUpdated: () =>
    `Tumesasisha jinsi Faida inavyoshughulikia taarifa zako. Tafadhali zisome kabla hatujaendelea.\n\n` +
    MESSAGES_SW.consentNotice(),

  consentRequired: () =>
    `Tafadhali jibu *NDIO* kukubali au *HAPANA* kukataa.\n\n` + MESSAGES_SW.consentNotice(),

  naturalWelcome: () =>
    `🌿 *Habari, mimi ni Faida.*\n\n` +
    `Ruzuku, mikopo, kazi, mafunzo, bima ya afya na mengine mengi yanatolewa na serikali, kaunti na wadi yako, mashirika (NGOs), SACCO, waajiri na vyuo. ` +
    `Nakutafutia yanayokufaa na kukusaidia kuomba. Ni bure.\n\n` +
    `Huhitaji kujua cha kuuliza. Niambie tu kukuhusu na unachohitaji, kwa Kiswahili au Kiingereza.\n\n` +
    `Kwanza, neno fupi kuhusu faragha yako:\n\n` +
    PRIVACY_BODY_SW() +
    `\nJibu *NDIO* tuanze.`,

  consentDeclined: () =>
    `Sawa — hatujahifadhi majibu yako.\n\n` +
    `Faida haiwezi kukutafutia fursa bila ridhaa hii, kwa hivyo tuma *HI* ukibadilisha nia.`,

  privacyNotice: () => `🔒 *Jinsi Faida inavyoshughulikia taarifa zako*\n\n` + PRIVACY_BODY_SW(),

  deleteConfirm: () =>
    `⚠️ *Futa taarifa zako zote?*\n\n` +
    `Hii itafuta wasifu wako, fursa ulizolinganishwa nazo, maombi yaliyohifadhiwa na yaliyokamilika, na kumbusho kutoka Faida. Haiwezi kurudishwa.\n\n` +
    `Jibu *NDIO* kufuta, au chochote kingine kughairi.`,

  deleteDone: () =>
    `✅ *Taarifa zako zimefutwa.*\n\n` +
    `Faida haina tena wasifu wala maombi yako. Tuma *HI* wakati wowote kuanza upya.`,

  deleteFailed: () =>
    `Samahani, hatukuweza kufuta taarifa zako sasa hivi. Tafadhali jaribu tena baada ya dakika chache.`,

  deleteCancelled: () => `Sawa — hakuna kilichofutwa. Andika *MENU* kuendelea.`,

  askLanguage: MESSAGES_EN.askLanguage,

  welcome: () =>
    `🌿 *Karibu Faida!*\n\n` +
    `Faida ni *bure kabisa* na *siri*. Nitauliza maswali 6 mafupi, kisha nitaonyesha fursa zote unazostahili — pamoja na hatua za kuomba.\n\n` +
    `Tuanze! 👇\n\n` +
    `*Una umri gani?*\n` +
    `_(Andika umri wako, mfano 27 — au *0* ikiwa hujui)_`,

  welcomeBack: () =>
    `🌿 *Karibu tena Faida!*\n\n` +
    `Tuna hifadhi wasifu wako — hauhitaji kujibu maswali yale yale tena.\n\n` +
    `Jibu *MENU* kwa chaguo, *RESULTS* kwa matokeo yako, au *CHAT* kuuliza msaidizi.\n\n` +
    `Jibu *RESTART* tu ukataka kusasisha majibu yako kutoka mwanzo.`,

  questionnaireResume: () =>
    `👋 Nimefurahi kukuona tena! Tuendelee ulipoachia.`,

  askGender: () =>
    `Sawa! 👍\n\n` +
    `*Jinsia yako ni ipi?*\n\n` +
    `Jibu:\n` +
    `*1* — Mwanaume\n` +
    `*2* — Mwanamke\n` +
    `*0* — Sijui`,

  askCounty: () =>
    `*Uko kaunti gani?*\n\n` +
    `_(Andika jina la kaunti, mfano Nairobi, Kisumu — au *0* ikiwa hujui)_`,

  askEmployment: () =>
    `*Hali yako ya kazi ni ipi?*\n\n` +
    `Jibu:\n` +
    `*1* — Ninaajiriwa (nafanya kazi kwa mtu mwingine)\n` +
    `*2* — Nina biashara yangu\n` +
    `*3* — Ninatafuta kazi / sina kazi\n` +
    `*0* — Sijui`,

  askDisability: () =>
    `*Una ulemavu?*\n\n` +
    `Jibu:\n` +
    `*1* — Ndiyo\n` +
    `*2* — Hapana\n` +
    `*0* — Sijui / sipendi kusema\n\n` +
    `_(Baadhi ya fursa ni maalum kwa watu wenye ulemavu)_`,

  askCategories: () =>
    `Karibu kumaliza! 🎉\n\n` +
    `*Unatafuta msaada wa aina gani?*\n\n` +
    `Jibu na nambari moja au zaidi zikitenganishwa na koma:\n\n` +
    `*1* — 💰 Fedha ( ruzuku, mikopo, zabuni)\n` +
    `*2* — 🏥 Afya na Ustawi\n` +
    `*3* — 💼 Ajira na Mafunzo\n` +
    `*4* — ⚖️ Huduma za Kisheria\n` +
    `*5* — 🏠 Nyumba\n` +
    `*6* — Zote hapo juu\n` +
    `*0* — Sijui (onyesha kila kitu)`,

  noMatches: () =>
    `😔 Hatukupata fursa zinazolingana na wasifu wako.\n\n` +
    `Hali hii inaweza kubadilika — tunasasisha hifadhidata yetu mara kwa mara.\n\n` +
    `Jaribu:\n` +
    `• *MENU* — anza upya\n` +
    `• *RESULTS* — angalia matokeo yako ya mwisho\n` +
    `• *SHARE* — shiriki Faida na mtu mwingine`,

  shareMessage: () =>
    `Hivi ndivyo unavyoweza kushiriki Faida:\n\n` +
    `📲 *Mtumie mtu ujumbe huu:*\n\n` +
    `---\n` +
    `_Habari! Nimepata huduma bure inayosaidia Wakenya kupata ruzuku na fursa za serikali. Inachukua dakika 2. Wasiliana na nambari hii na andika "Hi" kuanza._\n` +
    `---\n\n` +
    `💚 Kila ushiriki unasaidia Wakenya zaidi kupata pesa zilizowekewa tayari.`,

  menu: () =>
    `*Menyu Kuu ya Faida* 🌿\n\n` +
    `*START* — Angalia fursa zako tena\n` +
    `*RESULTS* — Angalia matokeo yako ya mwisho\n` +
    `*CHAT* — Uliza msaidizi wa AI kuhusu fursa\n` +
    `*OPPORTUNITIES* — Fursa mpya kutoka vyanzo vilivyothibitishwa\n` +
    `*NEAREST* — Tafuta ofisi iliyo karibu\n` +
    `*FEEDBACK* — Kadiria uzoefu wako\n` +
    `*REMINDERS ON* — Pata kumbusho la muda wa mwisho\n` +
    `*SHARE* — Shiriki Faida\n` +
    `*HELP* — Faida inavyofanya kazi\n\n` +
    `Au andika kategoria: *FINANCIAL* · *HEALTH* · *EMPLOYMENT* · *LEGAL* · *HOUSING*`,

  help: () =>
    `*Faida inavyofanya kazi* 🌿\n\n` +
    `1. Unajibu maswali 6 mafupi kukuhusu\n` +
    `2. Tunalinganisha majibu yako na programu 30+ za serikali na NGO\n` +
    `3. Tunakuonyesha kila unachostahili — pamoja na hatua za kuomba\n\n` +
    `*Taarifa zangu ziko salama?*\n` +
    `Ndiyo. Faida ni bure na siri. Hatuuzi data yako.\n\n` +
    `*Amri:* MENU · START · RESULTS · CHAT · OPPORTUNITIES · NEAREST · FEEDBACK · REMINDERS ON/OFF · PRIVACY · DELETE MY DATA\n\n` +
    `Imetengenezwa na Munene · munene.dev`,

  aiWelcome: () =>
    `🤖 *Msaidizi wa AI wa Faida*\n\n` +
    `Niulize kuhusu ruzuku, tafuta fursa zilizothibitishwa, au nikusaidie kujaza fomu.\n\n` +
    `• *FORM https://...* — pakua na jaza fomu kutoka tovuti rasmi\n` +
    `• *PDF* — pakua nakala ya kuchapisha\n` +
    `• *SUBMIT* — wasilisha kwenye tovuti za washirika\n\n` +
    `Ninatumi tu vyanzo vilivyothibitishwa.\n\n` +
    `Andika *MENU* wakati wowote kutoka.`,

  formStartHelp: () =>
    `📋 *Msaidizi wa fomu*\n\nTuma kiungo kilichothibitishwa baada ya FORM, mfano:\n*FORM https://www.m-taji.co.ke/opportunities/...*`,

  formFetched: (title, fieldCount) =>
    `📋 *Fomu imepakuliwa:* ${title}\nImepata sehemu *${fieldCount}*. Nitakusaidia kujaza.`,

  formCompleteHelp: () =>
    `✅ *Fomu imekamilika!*\n\n` +
    `• *PDF* — pakua nakala ya kuchapisha\n` +
    `• *SUBMIT* — wasilisha kwenye tovuti ya mshirika\n` +
    `• *MENU* — toka`,

  formFieldError: (msg) => `⚠️ ${msg}\n\nJaribu tena.`,

  formNoActive: () => `Hakuna fomu hai. Tumia *FORM https://...* au uliza kwenye *CHAT*.`,

  formPdfReady: (ref) => `📄 *PDF iko tayari!* Msimbo: *${ref}*\n\nImeambatishwa kwa ajili ya kuchapisha.`,

  formFetchFailed: () =>
    `Imeshindwa kupakia ukurasa huo. Tumia kiungo kilichothibitishwa (.go.ke, m-taji.co.ke, nk.)`,

  formError: () => `Kuna tatizo na msaidizi wa fomu. Andika *MENU* kuendelea.`,

  aiUnavailable: () =>
    `🤖 Msaidizi wa AI haupatikani kwa sasa.\n\n` +
    `Bado unaweza:\n` +
    `• *START* — Tafuta fursa zinazokufaa\n` +
    `• *OPPORTUNITIES* — Angalia ruzuku mpya zilizothibitishwa\n` +
    `• *MENU* — Chaguo zote`,

  aiError: () =>
    `Samahani, sikuweza kujibu sasa hivi. Tafadhali tuma tena baada ya muda mfupi.\n\n` +
    `_(Au andika *MENU* kuona ninachoweza kufanya.)_`,

  opportunitiesRefreshed: (count) =>
    `✅ *Fursa zilizothibitishwa zimesasishwa!*\n\n` +
    `Tumepata *${count}* tangazo${count === 1 ? "" : " la"} kutoka vyanzo rasmi.\n\n` +
    `Andika *OPPORTUNITIES* kuona · *CHAT* kuuliza · *MENU* kwa zaidi.`,

  rateLimited: (minutes = 1, inApplication = false) =>
    `⏳ Ujumbe mwingi kwa muda mfupi. Tafadhali subiri kama dakika ${minutes}, kisha uendelee.` +
    (inApplication ? `\n\nMajibu yako mpaka sasa yamehifadhiwa. Tuma jibu lako tena tu.` : ""),

  voiceMessage: () =>
    `🎤 Nimepokea ujumbe wako wa sauti, lakini kwa sasa naelewa maandishi tu.\n\n` +
    `Tafadhali andika jibu lako. Kwa msaada, andika *HELP*.`,

  noPreviousResults: () =>
    `Bado huna matokeo yoyote.\n\n` +
    `Andika *START* kujibu maswali na kupata fursa zako.`,

  feedbackPrompt: () =>
    `*Tungependa maoni yako!* ⭐\n\n` +
    `Kwa kiwango cha 1–5, uzoefu wako na Faida ulikuwaje?\n\n` +
    `*1* — Mbaya\n` +
    `*2* — Wastani\n` +
    `*3* — Vizuri\n` +
    `*4* — Vizuri sana\n` +
    `*5* — Bora kabisa`,

  feedbackComment: () =>
    `Asante! 🙏\n\n` +
    `Maoni yoyote mafupi ya kutusaidia kuboresha? (Si lazima)\n\n` +
    `Andika maoni yako, au *SKIP* kumaliza.`,

  feedbackThanks: (rating) =>
    `✅ Asante kwa maoni yako (${rating}/5)!\n\n` +
    `Maoni yako yanatusaidia kuboresha Faida kwa Wakenya wote.\n\n` +
    `Jibu *MENU* kwa chaguo zaidi.`,

  nearestPrompt: () =>
    `📍 *Tafuta ofisi iliyo karibu*\n\n` +
    `Andika mji au eneo lako (mfano *Westlands*, *Kisumu CBD*, *Mombasa Old Town*).\n\n` +
    `Au andika *0* kutumia kaunti yako kutoka wasifu wako.`,

  nearestNoMatches: () =>
    `Unahitaji kukamilisha maswali kwanza ili kupata ofisi iliyo karibu.\n\n` +
    `Andika *START* kuanza.`,

  invalidAge: () => `Tafadhali andika umri halali (mfano *25*), au *0* ikiwa hujui.`,
  invalidGender: () => `Jibu *1* kwa Mwanaume, *2* kwa Mwanamke, au *0* ikiwa hujui.`,
  invalidCounty: () => `Andika kaunti yako (mfano *Nairobi*), au *0* ikiwa hujui.`,
  invalidEmployment: () =>
    `Jibu:\n*1* — Ninaajiriwa\n*2* — Nina biashara\n*3* — Ninatafuta kazi\n*0* — Sijui`,
  invalidDisability: () => `Jibu *1* kwa Ndiyo, *2* kwa Hapana, au *0* ikiwa hujui.`,
  invalidCategories: (askCategories) =>
    `Jibu na nambari kama *1*, *1,3*, *6* kwa zote, au *0* ikiwa hujui.\n\n${askCategories()}`,
  invalidFeedbackRating: () => `Jibu na nambari kutoka *1* hadi *5*.`,
  invalidDetail: (num) =>
    `Samahani, sina fursa #${num} katika matokeo yako. Jibu *MENU* au *RESULTS*.`,

  resultsHeader: (total) =>
    `✅ *Habari njema! Tumepata fursa ${total} unazoweza kustahili:*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n`,

  resultsFooter: () =>
    `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
    `💡 Jibu *D1*, *D2*, nk. kwa hatua kamili za kuomba.\n` +
    `Au andika swali lako — nitakusaidia kutafuta ruzuku na kujaza fomu.\n` +
    `Jibu *NEAREST* kwa ofisi iliyo karibu · *MENU* kwa chaguo zaidi.`,

  profileRequiredForAi: () =>
    `👋 Ningependa kukusaidia kupata ruzuku zinazokufaa!\n\n` +
    `Kwanza nahitaji kujua kidogo kukuhusu (maswali 6 mafupi).\n\n` +
    `Andika *START* au *Hi* kuanza — kisha unaweza kuongea kawaida, huna haja ya kuandika CHAT.`,

  detailFooter: () =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `Jibu *MENU* kuangalia fursa nyingine\n` +
    `Jibu *NEAREST* kupata ofisi iliyo karibu\n` +
    `Jibu *SHARE* kushiriki Faida`,

  cardReason: (reasons) =>
    reasons.length > 0 ? `\n_Kwa nini unastahili: ${reasons.join(", ")}_` : "",

  cardApply: (index) => `Jibu *D${index}* kuona jinsi ya kuomba`,

  detailLabels: {
    whatYouGet: "Unachopata:",
    about: "Kuhusu fursa hii:",
    howToApply: "Jinsi ya kuomba:",
    documents: "Nyaraka unazohitaji:",
    deadline: "Muda wa mwisho:",
    link: "Kiungo rasmi:",
  },

  unknownInput: () =>
    `Sielewi. 🤔\n\n` +
    `Jaribu:\n` +
    `• *D1*, *D2*... kwa hatua za kuomba\n` +
    `• *RESULTS* kuona matokeo yako tena\n` +
    `• *START* kuangalia fursa tena\n` +
    `• *MENU* kwa chaguo zote`,

  invalidLanguage: () => `Jibu *1* kwa English au *2* kwa Kiswahili.`,

  remindersOn: () =>
    `✅ *Kumbusho la muda wa mwisho limewashwa*\n\n` +
    `Tutakutumia ujumbe saa 8 asubuhi (Saa za Nairobi) fursa ulizostahili inapokaribia muda wake wa mwisho (siku 7).\n\n` +
    `🔒 Ili kukufikia, tunahifadhi namba yako ya WhatsApp kwa usimbaji fiche. Inafutwa ukizima kumbusho.\n\n` +
    `Jibu *SITISHA* au *REMINDERS OFF* kuzima kumbusho.`,

  remindersOff: () =>
    `🔕 *Kumbusho la muda wa mwisho limezimwa*\n\n` +
    `Hutapokea kumbusho tena, na namba yako iliyohifadhiwa imefutwa.\n\n` +
    `Jibu *REMINDERS ON* kuwasha tena.`,

  notNow: () =>
    `👍 Sawa, si sasa.\n\n` +
    `Jibu *MENU* wakati wowote kuona chaguo zako.`,

  resultActionsMenu: (benefitName) =>
    `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
    `📌 *${benefitName}* — Hatua zifuatazo:\n\n` +
    `*A* — 📝 Omba sasa (nitakusaidia kujaza fomu)\n` +
    `*B* — 📄 Tazama maelezo kamili na ujiambie\n` +
    `*C* — 💾 Hifadhi hii na uangalie fursa zingine`,

  applyNowIntro: (benefitName, estMinutes, fieldCount) =>
    `✅ Vizuri! Tutakusaidia kujaza fomu ya *${benefitName}*.\n\n` +
    `Itachukua takriban dakika *${estMinutes}* (maswali ${fieldCount}).\n\n` +
    `Andika *BACK* kurudi swali lililotangulia\n` +
    `Andika *CANCEL* wakati wowote kuzima na kuhifadhi.\n\n` +
    `Tuanze! 👇`,

  applyFieldQuestion: (label, placeholder, fieldNum, totalFields) =>
    `*${fieldNum}/${totalFields}* — ${label}` +
    (placeholder ? `\n_(${placeholder})_` : ""),

  applyFieldError: (errorMsg) =>
    `⚠️ ${errorMsg}\n\nTafadhali jaribu tena, au andika *BACK* / *CANCEL*.`,

  applyCancelled: (resumeIndex) =>
    `✅ Maombi yamehifadhiwa. Majibu yako yote yamehifadhiwa.\n\n` +
    `Jibu *APPLY${resumeIndex ? ` ${resumeIndex}` : ""}* kuendelea na fursa hii, au *MENU* kwa chaguo zaidi.`,

  applyCompleteHeader: (benefitName, refCode, atOffice = true) =>
    `🎉 *Maombi Yamekuwa Tayari!*\n\n` +
    `Asante kwa kukamilisha maombi ya *${benefitName}*.\n\n` +
    `Msimbo wako wa kumbukumbu: *${refCode}*\n` +
    (atOffice ? `Hifadhi msimbo huu — utahitaji kwa ofisi.\n\n` : `Hifadhi msimbo huu ili upate majibu haya tena.\n\n`) +
    `━━━━━━━━━━━━━━━━━━━━\n`,

  applyCompleteDocumentInfo: () =>
    `📋 *Fomu ya Maombi Iliyojazwa*\n` +
    `(Majibu yako yako hapa chini, na yameambatishwa kama PDF ya kuchapisha au kuonyesha.)\n\n`,

  applyCompleteNextStepsOffice: (officeName, address, phone, hours) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📍 *Hatua inayofuata: Tembelea ofisi hii kutoa fomu:*\n\n` +
    `*${officeName}*\n` +
    `${address}\n` +
    `🕐 ${hours}\n` +
    `📞 ${phone}\n\n`,

  applyCompleteNextStepsMobile: (dialCode, website) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📱 *Hatua inayofuata: omba kwenye simu yako*\n\n` +
    `Piga ${dialCode}, au tembelea ${website}\n\n` +
    `Majibu yako hapo juu yako tayari kuingiza.`,

  applyCompleteNextStepsInPerson: (place, website) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🏢 *Hatua inayofuata: omba ana kwa ana*\n\n` +
    `Peleka majibu yako (PDF hapa chini), nyaraka zako na msimbo huu wa kumbukumbu ${place}. ` +
    `Watakupa fomu yao ya kujaza: nakili majibu yako humo.` +
    (website ? `\nMaelezo zaidi: ${website}` : ""),

  applyCompleteNextStepsOnline: (website) =>
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🌐 *Hatua inayofuata: omba mtandaoni*\n\n` +
    `Nenda ${website} na uingize majibu yako hapo juu.\n` +
    `Kuwa na nyaraka zilizoorodheshwa tayari kupakia.`,

  applyOfficialFormFound: (title, count, outdated = null) =>
    outdated
      ? `📄 Nina fomu rasmi ya *${title}*, lakini ni ya ${outdated}, kwa hivyo huenda ofisi ina mpya. ` +
        `Nitaijaza hata hivyo, ili majibu yako yawe tayari kunakiliwa kwenye fomu mpya ikihitajika (maswali ${count}; andika SKIP kwa usiyoyajua).`
      : `📄 Habari njema: nina fomu rasmi ya *${title}*. Nitaijaza tunapoendelea (maswali ${count}; andika SKIP kwa usiyoyajua).`,

  applyOfficialFormMissing: (place) =>
    `Bado sina fomu ya ${place}, kwa hivyo nitaandaa majibu yako ili uyanakili kwenye fomu ya ofisini.`,

  applyOfficialFormFetching: (place) =>
    `📄 Ngoja nitafute fomu rasmi ya basari ya ${place}. Inachukua dakika 2–3, na nitakutumia ujumbe ikiwa tayari.

` +
    `Hutaki kusubiri? Jibu *SKIP* na nitaandaa majibu yako kwa muundo wa Faida badala yake.`,

  applyOfficialFormStillFetching: (place) =>
    `⏳ Bado natafuta fomu ya ${place}. Nitakutumia ujumbe ikiwa tayari, au jibu *SKIP* kuendelea bila hiyo.`,

  applyOfficialFormReady: ({ title, refCode, leaveBlank, documents, returnTo, outdated = null }) =>
    `✅ *Fomu yako iko tayari.* Ni fomu rasmi ya ${title}, imejazwa na majibu yako (imeambatishwa).\n\n` +
    (outdated
      ? `⚠️ Hii ni fomu ya ${outdated}. Uliza ofisi kama bado inakubaliwa. Kama wametoa mpya, nakili majibu yako kutoka hii.\n\n`
      : "") +
    `*Kabla ya kuiwasilisha:*\n` +
    `1. Ichapishe na uhakiki kila jibu.\n` +
    leaveBlank.map((x, i) => `${i + 2}. ${x}`).join("\n") +
    `\n\n*Ambatisha:*\n` +
    documents.map((x) => `• ${x}`).join("\n") +
    (returnTo ? `\n\nKisha ipeleke *${returnTo}* kabla ya tarehe ya mwisho.` : "") +
    `\n\nNamba yako ya Faida: *${refCode}*`,

  officialFormFailed: () =>
    `Samahani, sikuweza kuambatisha fomu iliyojazwa sasa hivi. Tafadhali anza ombi hili tena baada ya muda mfupi.`,

  formKept: (days) => `🗂️ Nitahifadhi nakala kwa siku ${days} ikiwa utaipoteza: jibu *FOMU YANGU* wakati wowote kuipata tena.`,

  applyPrefillOffer: (lines, remaining) =>
    `Tayari nina maelezo haya kutoka awali:\n\n${lines.map((l) => `• ${l}`).join("\n")}\n\n` +
    `Jibu *NDIO* kuyatumia` +
    (remaining > 0 ? ` (kisha maswali ${remaining} mapya tu)` : "") +
    `, au *HAPANA* kujibu yote upya.`,

  applyPrefillAsk: () => `Tafadhali jibu *NDIO* kutumia maelezo yako yaliyohifadhiwa, au *HAPANA* kujibu kila swali upya.`,

  applyPrefillUsed: (count) => `Tayari: nimejaza majibu ${count} kutoka awali.`,

  applyResumed: (benefitName, count) =>
    `Tunaendelea na maombi yako ya *${benefitName}* ulipoachia (majibu ${count} yamehifadhiwa). Andika *BACK* kubadilisha la mwisho.`,

  applyLooksLikeQuestion: () =>
    `Hilo linaonekana kama swali, kwa hivyo sijalihifadhi kama jibu lako. Andika *CANCEL* kusimamisha fomu na kuniuliza chochote, au jibu hili:`,

  myFormSent: (title, savedAt, total) =>
    `📄 Hii hapa tena fomu yako ya *${title}* (ilijazwa ${new Date(savedAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}).` +
    (total > 1 ? `\n\nUna fomu ${total} zilizohifadhiwa. Jibu *FOMU YANGU 2*, *FOMU YANGU 3*… kwa za zamani.` : ""),

  myFormNone: (days) =>
    `Sina fomu yoyote iliyohifadhiwa kwa ajili yako. Ninahifadhi fomu rasmi zilizojazwa kwa siku ${days} baada ya kuzikamilisha.`,

  myFormMissing: (total) => `Una fomu ${total} zilizohifadhiwa. Jibu *FOMU YANGU* kwa ya hivi karibuni${total > 1 ? `, hadi *FOMU YANGU ${total}*` : ""}.`,

  applyCompleteFooter: () =>
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Jibu *MENU* kuangalia fursa zingine\n` +
    `Jibu *RESULTS* kuona matokeo yako yote\n` +
    `Jibu *NEAREST* kwa ofisi iliyo karibu`,

  applyResume: () =>
    `⏯️ Unaendeleza na maombi yako yaliyosave...\n\n`,

  applyResumeBenefit: (benefitName, answersCount) =>
    `Una fomu ya *${benefitName}* iliyosave (majibu ${answersCount} yamehifadhiwa).\n\n` +
    `Jibu *1* — Endelea kwa kile ulichokoma\n` +
    `Jibu *2* — Anza upya\n` +
    `Jibu *CANCEL* — Rudi kwenye menyu`,

  invalidApplyAction: () =>
    `Jibu *A*, *B*, au *C* kuchagua hatua inayofuata.\n\n` +
    `*A* — Jaza kwa pamoja\n*B* — Maelezo kamili\n*C* — Fursa zingine`,

  invalidApplyCommand: () =>
    `Kama unataka kuendeleza na maombi yaliyosave, jibu *APPLY* na nambari ya fursa (mfano *APPLY 1*).\n\nAu *MENU* kwa chaguo.`,
};

/**
 * Returns the message set for a given language code.
 */
function getMessages(lang) {
  return lang === "sw" ? MESSAGES_SW : MESSAGES_EN;
}

module.exports = { getMessages, MESSAGES_EN, MESSAGES_SW };
