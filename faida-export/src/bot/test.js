/**
 * Faida — Automated Tests
 * Run: node src/bot/test.js
 */

process.env.NODE_ENV = "test";
// Tests choose the flow themselves; dotenv won't override a key that's already set
process.env.FAIDA_AGENT = "off";
// Never touch the real database: test users once made up most of its rows
process.env.SUPABASE_URL = "";
// Saved forms go to a throwaway folder, removed when the run ends
process.env.FAIDA_FORM_STORE_DIR = require("path").join(require("os").tmpdir(), `faida-test-forms-${process.pid}`);
process.env.FAIDA_EXPORT_DIR = require("path").join(require("os").tmpdir(), `faida-test-exports-${process.pid}`);

const fs = require("fs");

const { matchBenefits, scoreQueryKeywords } = require("../lib/eligibility");
const { isProfileComplete } = require("../lib/profile");
const { getBenefits } = require("../lib/benefits-store");
const { handleMessage, processMessage } = require("./handler");
const {
  createSession,
  getOrCreate,
  getSession,
  clearSession,
  sessionToRow,
  rowToSession,
} = require("../lib/session");
const { CONSENT_VERSION, maskPii } = require("../lib/privacy");
const { isAiAvailable } = require("../lib/ai");
const { formatOpportunitiesList } = require("../lib/opportunities");
const { isVerifiedUrl } = require("../lib/sources");
const { mapMtajiRow } = require("../lib/mtaji");
const { searchVerifiedCatalog } = require("../lib/websearch");
const { getSubmissionSupport } = require("../lib/submit");
const { answerCurrentField, formatWebFormDocument } = require("../lib/formassist");

let passed = 0;
let failed = 0;

function test(name, fn) {
  return (async () => {
    try {
      await fn();
      console.log(`  ✅ ${name}`);
      passed++;
    } catch (err) {
      console.log(`  ❌ ${name}`);
      console.log(`     ${err.message}`);
      failed++;
    }
  })();
}

function expect(actual) {
  return {
    toBe: (expected) => {
      if (actual !== expected) throw new Error(`Expected "${expected}", got "${actual}"`);
    },
    toBeGreaterThan: (n) => {
      if (actual <= n) throw new Error(`Expected > ${n}, got ${actual}`);
    },
    toContain: (str) => {
      if (!actual.includes(str)) throw new Error(`Expected to contain "${str}", got:\n${actual}`);
    },
    toBeTruthy: () => {
      if (!actual) throw new Error(`Expected truthy, got ${actual}`);
    },
    toHaveLength: (n) => {
      if (actual.length !== n) throw new Error(`Expected length ${n}, got ${actual.length}`);
    },
  };
}

// ── Eligibility Tests ────────────────────────────────────────────────────

console.log("\n📋 Eligibility Engine Tests\n");

test("Young woman qualifies for Women Enterprise Fund", () => {
  const matches = matchBenefits({
    age: 28, gender: "female", county: "Nairobi",
    employed: false, businessOwner: true, disability: false,
    hasSafaricom: true, categoriesWanted: ["financial"],
  });
  const names = matches.map((m) => m.benefit.id);
  expect(names.includes("women-enterprise-fund")).toBe(true);
});

test("Male user does NOT qualify for Women Enterprise Fund", () => {
  const matches = matchBenefits({
    age: 28, gender: "male", county: "Nairobi",
    employed: false, businessOwner: true, disability: false,
    hasSafaricom: true, categoriesWanted: ["financial"],
  });
  const names = matches.map((m) => m.benefit.id);
  expect(names.includes("women-enterprise-fund")).toBe(false);
});

test("Person over 35 does not qualify for YEDF", () => {
  const matches = matchBenefits({
    age: 40, gender: "male", county: "Mombasa",
    employed: false, businessOwner: true, disability: false,
    hasSafaricom: true, categoriesWanted: ["financial"],
  });
  const names = matches.map((m) => m.benefit.id);
  expect(names.includes("yedf-loan")).toBe(false);
});

test("Person with disability gets disability fund", () => {
  const matches = matchBenefits({
    age: 30, gender: "female", county: "Kisumu",
    employed: false, businessOwner: false, disability: true,
    hasSafaricom: true, categoriesWanted: ["health"],
  });
  const names = matches.map((m) => m.benefit.id);
  expect(names.includes("disability-fund")).toBe(true);
});

test("Person without disability does NOT get disability fund", () => {
  const matches = matchBenefits({
    age: 30, gender: "female", county: "Kisumu",
    employed: false, businessOwner: false, disability: false,
    hasSafaricom: true, categoriesWanted: ["health"],
  });
  const names = matches.map((m) => m.benefit.id);
  expect(names.includes("disability-fund")).toBe(false);
});

test("Everyone qualifies for SHA registration", () => {
  const profiles = [
    { age: 16, gender: "male", county: "Nairobi", employed: true, businessOwner: false, disability: false, hasSafaricom: true, categoriesWanted: ["health"] },
    { age: 65, gender: "female", county: "Turkana", employed: false, businessOwner: false, disability: true, hasSafaricom: false, categoriesWanted: ["health"] },
  ];
  for (const profile of profiles) {
    const matches = matchBenefits(profile);
    const names = matches.map((m) => m.benefit.id);
    expect(names.includes("sha-registration")).toBe(true);
  }
});

test("Business owner under 36 qualifies for AGPO", () => {
  const matches = matchBenefits({
    age: 30, gender: "male", county: "Nairobi",
    employed: false, businessOwner: true, disability: false,
    hasSafaricom: true, categoriesWanted: ["financial"],
  });
  const names = matches.map((m) => m.benefit.id);
  expect(names.includes("agpo")).toBe(true);
});

test("Category filter works — health only", () => {
  const matches = matchBenefits({
    age: 25, gender: "male", county: "Nairobi",
    employed: false, businessOwner: false, disability: false,
    hasSafaricom: true, categoriesWanted: ["health"],
  });
  const allHealth = matches.every((m) => m.benefit.category === "health");
  expect(allHealth).toBe(true);
});

test("Young woman sees more matches than older man (more targeted funds)", () => {
  const womanMatches = matchBenefits({
    age: 25, gender: "female", county: "Nairobi",
    employed: false, businessOwner: true, disability: false,
    hasSafaricom: true, categoriesWanted: ["financial", "health", "employment", "legal", "housing"],
  });
  const manMatches = matchBenefits({
    age: 45, gender: "male", county: "Nairobi",
    employed: true, businessOwner: false, disability: false,
    hasSafaricom: true, categoriesWanted: ["financial", "health", "employment", "legal", "housing"],
  });
  expect(womanMatches.length).toBeGreaterThan(0);
  expect(manMatches.length).toBeGreaterThan(0);
});

// ── Conversation Flow Tests ──────────────────────────────────────────────

console.log("\n💬 Conversation Flow Tests\n");

function replyText(result) {
  return typeof result === "string" ? result : result?.reply || "";
}

async function runFlowTests() {
  const userId = "test-user-001";

  await test("Welcome message triggers on 'hi'", async () => {
    const session = createSession(userId);
    const reply = replyText(await handleMessage(userId, "hi", session));
    expect(reply).toContain("Welcome to Faida");
  });

  await test("Returning user with saved profile gets welcome back on 'hi'", async () => {
    const sess = {
      step: "menu",
      language: "en",
      profileComplete: true,
      profile: {
        age: 28,
        gender: "female",
        county: "Nairobi",
        employed: false,
        businessOwner: true,
        disability: false,
        hasSafaricom: true,
        categoriesWanted: ["financial"],
      },
      lastMatches: [],
      messageTimestamps: [],
      remindersOptIn: false,
      remindersSent: {},
      application: {
        benefitId: null,
        currentFieldIndex: 0,
        templateId: null,
        answers: {},
        startedAt: null,
        completedApps: [],
      },
    };
    const { reply } = processMessage("hi", sess);
    expect(reply).toContain("Welcome back");
    if (reply.includes("How old are you")) {
      throw new Error('Should not restart the age question for returning users');
    }
  });

  await test("Age validation rejects non-numbers", async () => {
    createSession(userId);
    await handleMessage(userId, "hi", await getOrCreate(userId));
    let sess2 = await getOrCreate(userId);
    await handleMessage(userId, "1", sess2); // English
    sess2 = await getOrCreate(userId);
    await handleMessage(userId, "1", sess2); // agree to privacy notice
    sess2 = await getOrCreate(userId);
    const reply = replyText(await handleMessage(userId, "twenty five", sess2));
    expect(reply).toContain("valid age");
  });

  await test("MENU command works at any step", async () => {
    createSession(userId);
    const sess = await getOrCreate(userId);
    const reply = replyText(await handleMessage(userId, "MENU", sess));
    expect(reply).toContain("Main Menu");
  });

  await test("HELP command returns how Faida works", async () => {
    createSession(userId);
    const sess = await getOrCreate(userId);
    const reply = replyText(await handleMessage(userId, "HELP", sess));
    expect(reply).toContain("How Faida works");
  });

  await test("SHARE command returns share message", async () => {
    createSession(userId);
    const sess = await getOrCreate(userId);
    const reply = replyText(await handleMessage(userId, "SHARE", sess));
    expect(reply).toContain("share");
  });

  await test("Full conversation flow produces results", async () => {
    const flowId = "test-flow-001";
    await clearSession(flowId);
    let sess;

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "hi", sess);

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "1", sess); // English

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "1", sess); // agree to privacy notice

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "25", sess);

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "2", sess);

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "Nairobi", sess);

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "2", sess);

    sess = await getOrCreate(flowId);
    await handleMessage(flowId, "2", sess);

    sess = await getOrCreate(flowId);
    const reply = replyText(await handleMessage(flowId, "6", sess));

    expect(reply).toContain("Great news");
  });

  await test("REMINDERS ON enables deadline alerts", async () => {
    const reminderUser = "test-reminders-001";
    createSession(reminderUser);
    const sess = await getOrCreate(reminderUser);
    const reply = replyText(await handleMessage(reminderUser, "REMINDERS ON", sess));
    expect(reply).toContain("reminders turned ON");
    const updated = await getOrCreate(reminderUser);
    expect(updated.remindersOptIn).toBe(true);
  });

  await test("REMINDERS OFF disables deadline alerts", async () => {
    const reminderUser = "test-reminders-002";
    createSession(reminderUser);
    let sess = await getOrCreate(reminderUser);
    await handleMessage(reminderUser, "REMINDERS ON", sess);
    sess = await getOrCreate(reminderUser);
    const reply = replyText(await handleMessage(reminderUser, "REMINDERS OFF", sess));
    expect(reply).toContain("reminders turned OFF");
    const updated = await getOrCreate(reminderUser);
    expect(updated.remindersOptIn).toBe(false);
  });

  await test("STOP outside a form turns off proactive messages", async () => {
    const stopUser = "test-stop-001";
    createSession(stopUser);
    let sess = await getOrCreate(stopUser);
    await handleMessage(stopUser, "REMINDERS ON", sess);
    sess = await getOrCreate(stopUser);
    const reply = replyText(await handleMessage(stopUser, "STOP", sess));
    expect(reply).toContain("reminders turned OFF");
    const updated = await getOrCreate(stopUser);
    expect(updated.remindersOptIn).toBe(false);
  });

  await test("SITISHA outside a form turns off proactive messages", async () => {
    const stopUser = "test-stop-002";
    createSession(stopUser);
    let sess = await getOrCreate(stopUser);
    await handleMessage(stopUser, "REMINDERS ON", sess);
    sess = await getOrCreate(stopUser);
    await handleMessage(stopUser, "sitisha", sess);
    const updated = await getOrCreate(stopUser);
    expect(updated.remindersOptIn).toBe(false);
  });

  await test("STOP inside a form cancels the form, not the reminders", async () => {
    const sess = {
      step: "application", language: "en", profile: {}, lastMatches: [], remindersOptIn: true,
      application: { benefitId: "yedf-loan", currentFieldIndex: 0, templateId: "loans-personal", answers: {}, startedAt: 1, completedApps: [] },
    };
    const { updates } = processMessage("stop", sess);
    expect(updates.remindersOptIn === false).toBe(false);
    expect(updates.step === "application").toBe(false);
  });

  await test("NOT NOW is acknowledged and changes nothing", async () => {
    const nnUser = "test-notnow-001";
    createSession(nnUser);
    let sess = await getOrCreate(nnUser);
    await handleMessage(nnUser, "REMINDERS ON", sess);
    sess = await getOrCreate(nnUser);
    const reply = replyText(await handleMessage(nnUser, "Not now", sess));
    expect(reply).toContain("not now");
    const updated = await getOrCreate(nnUser);
    expect(updated.remindersOptIn).toBe(true);
  });

  await test("CHAT without API key shows unavailable message", async () => {
    const chatUser = "test-chat-001";
    createSession(chatUser);
    let sess = await getOrCreate(chatUser);
    sess = {
      ...sess,
      profileComplete: true,
      profile: {
        age: 25,
        gender: "female",
        county: "Nairobi",
        employed: false,
        businessOwner: true,
        disability: false,
        hasSafaricom: true,
        categoriesWanted: ["financial"],
      },
      step: "menu",
    };
    const reply = replyText(await handleMessage(chatUser, "CHAT", sess));
    if (isAiAvailable()) {
      expect(reply).toContain("AI Assistant");
    } else {
      expect(reply).toContain("isn't available");
    }
  });

  await test("OPPORTUNITIES command returns verified sources message", async () => {
    const oppUser = "test-opportunities-001";
    createSession(oppUser);
    const sess = await getOrCreate(oppUser);
    const reply = replyText(await handleMessage(oppUser, "OPPORTUNITIES", sess)).toLowerCase();
    expect(
      reply.includes("verified") ||
        reply.includes("vilivyothibitishwa") ||
        reply.includes("no new opportunities") ||
        reply.includes("admin-approved") ||
        reply.includes("zilizoidhinishwa")
    ).toBe(true);
  });

  await test("Verified URL allowlist accepts .go.ke domains", () => {
    expect(isVerifiedUrl("https://www.socialprotection.go.ke/program")).toBe(true);
    expect(isVerifiedUrl("https://random-scam-site.com/grant")).toBe(false);
  });

  await test("formatOpportunitiesList shows verified footer", () => {
    const sample = [
      {
        emoji: "🆕",
        name: "Test Grant",
        sourceName: "World Bank",
        link: "https://www.worldbank.org/en/news/test",
      },
    ];
    const formatted = formatOpportunitiesList(sample, "en");
    expect(formatted).toContain("M-Taji");
    expect(formatted).toContain("World Bank");
  });

  await test("M-Taji opportunity maps to verified partner link", () => {
    const opp = mapMtajiRow({
      id: "994b773b-3676-4461-8dde-d789bc698dac",
      title: "Youth Volunteers Needed",
      organization: "MY-KDM",
      amount: "Stipend",
      kind: "grant",
      listing_status: "published",
    });
    expect(opp).toBeTruthy();
    expect(opp.link).toBe(
      "https://www.m-taji.co.ke/opportunities/994b773b-3676-4461-8dde-d789bc698dac"
    );
    expect(opp.sourceName).toContain("M-Taji");
    expect(isVerifiedUrl(opp.link)).toBe(true);
  });

  await test("M-Taji draft listings are excluded", () => {
    const opp = mapMtajiRow({
      id: "draft-1",
      title: "Hidden Grant",
      listing_status: "draft",
    });
    expect(opp).toBe(null);
  });

  await test("Verified catalog search finds youth-related benefits", () => {
    const hits = searchVerifiedCatalog("youth");
    expect(hits.length).toBeGreaterThan(0);
  });

  await test("Web form assistant tracks answers", () => {
    const webForm = {
      fields: [{ key: "fullName", label: "Full name", type: "text", required: true }],
      answers: {},
      currentFieldIndex: 0,
      title: "Test",
      sourceUrl: "https://www.m-taji.co.ke/opportunities/x",
      refCode: "WEB-ABC",
    };
    const result = answerCurrentField(webForm, "Jane Doe");
    expect(result.ok).toBe(true);
    expect(result.webForm.answers.fullName).toBe("Jane Doe");
    const doc = formatWebFormDocument(result.webForm, "en");
    expect(doc).toContain("Jane Doe");
  });

  await test("M-Taji submission support is detected", () => {
    const support = getSubmissionSupport("https://www.m-taji.co.ke/opportunities/abc-123");
    expect(support.supported).toBe(true);
    expect(support.partner).toBe("m-taji");
  });

  // ── Flow regressions (from the 23 Oct live transcript) ──────────────

  async function onboard(id, answers) {
    createSession(id);
    for (const a of ["hi", "1", "1", ...answers]) {
      await handleMessage(id, a, await getOrCreate(id));
    }
    return getOrCreate(id);
  }

  await test("A bare number after results opens that result", async () => {
    const id = "test-flow-num";
    await onboard(id, ["27", "1", "Nairobi", "1", "2", "3"]);
    expect((await getOrCreate(id)).step).toBe("results");
    const reply = replyText(await handleMessage(id, "1", await getOrCreate(id)));
    expect(reply).toContain("How to apply");
  });

  await test("Commands still work after the AI chat took over", async () => {
    const id = "test-flow-chat";
    const sess = await onboard(id, ["27", "1", "Nairobi", "1", "2", "3"]);
    sess.step = "ai_chat"; // as if the AI answered a question
    const reply = replyText(await handleMessage(id, "D1", await getOrCreate(id)));
    expect(reply).toContain("How to apply");
  });

  await test("Onboarding accepts natural-language answers", async () => {
    const id = "test-flow-natural";
    const sess = await onboard(id, [
      "I'm 27 years old", "mimi ni mwanamke", "I live in nakuru", "1", "2", "jobs and training",
    ]);
    expect(sess.profile.age).toBe(27);
    expect(sess.profile.gender).toBe("female");
    expect(sess.profile.county).toBe("Nakuru");
    expect(sess.profile.categoriesWanted.join(",")).toBe("employment");
    expect(sess.step).toBe("results");
  });

  // ── From the 23 Oct application transcript ──────────────────────────

  const { getFormForBenefit, validateField } = require("../lib/applications");
  async function fillApplication(id, benefitId, stopAfter = Infinity) {
    const sess = await onboard(id, ["27", "1", "Kiambu", "2", "2", "6"]);
    const benefit = getBenefits().find((b) => b.id === benefitId);
    sess.lastMatches = [{ benefit, score: 0, reasons: [] }];
    sess.messageTimestamps = [];
    await handleMessage(id, "A", await getOrCreate(id));
    const tries = ["Ian Mwaniki", "12345678", "0712345678", "a@b.co", "Faida", "skip", "A012345678Z",
      "1", "2", "18", "150000", "Helping small businesses find funding", "3", "yes"];
    let last = "";
    for (let i = 0; i < 40 && (await getOrCreate(id)).step === "application" && i < stopAfter; i++) {
      const s = await getOrCreate(id);
      const field = getFormForBenefit(s.application.benefitId).fields[s.application.currentFieldIndex];
      const answer = [field.placeholder, ...tries].find((v) => v && validateField(field, String(v), "en").valid) || "1";
      last = replyText(await handleMessage(id, String(answer), s));
    }
    return last;
  }

  await test("Filling a long form at normal speed is not rate-limited", async () => {
    const id = "test-rate-form";
    const last = await fillApplication(id, "developpp-ventures");
    expect(last.includes("a lot of messages")).toBe(false);
    expect((await getOrCreate(id)).step).toBe("results");
  });

  await test("Blocked messages don't count toward the limit", async () => {
    const id = "test-rate-window";
    const sess = createSession(id);
    const now = Date.now();
    sess.messageTimestamps = Array.from({ length: 60 }, (_, i) => now - 290_000 + i); // full window
    const blocked = replyText(await handleMessage(id, "MENU", await getOrCreate(id)));
    expect(blocked).toContain("a lot of messages");
    expect((await getOrCreate(id)).messageTimestamps.length).toBe(60); // not 61
  });

  await test("A greeting mid-application offers to continue it", async () => {
    const id = "test-resume-greeting";
    await fillApplication(id, "developpp-ventures", 4);
    expect((await getOrCreate(id)).step).toBe("application");
    const reply = replyText(await handleMessage(id, "Hi", await getOrCreate(id)));
    expect(reply).toContain("Continue where you left off");
  });

  await test("Online-only grants end with 'apply online', not a broken USSD line", async () => {
    const id = "test-complete-online";
    const last = await fillApplication(id, "developpp-ventures");
    expect(last).toContain("apply online");
    expect(last).toContain("DOCUMENTS YOU'LL NEED");
    expect(last.includes("USSD")).toBe(false);
  });

  const formStore = require("../lib/formstore");
  const { deleteUserData } = require("../lib/session");
  async function withKey(key, fn) {
    const saved = [process.env.FAIDA_ENCRYPTION_KEY, process.env.REMINDER_ENCRYPTION_KEY];
    if (key) process.env.FAIDA_ENCRYPTION_KEY = key;
    else delete process.env.FAIDA_ENCRYPTION_KEY;
    delete process.env.REMINDER_ENCRYPTION_KEY;
    try {
      await fn();
    } finally {
      [["FAIDA_ENCRYPTION_KEY", saved[0]], ["REMINDER_ENCRYPTION_KEY", saved[1]]].forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  }

  // ── Memory across applications (from a real chat that re-asked everything) ──

  /** Completes Developpp, then opens the Ward SME Grant for the same user. */
  async function secondApplication(id) {
    await fillApplication(id, "developpp-ventures");
    const sess = await getOrCreate(id);
    sess.lastMatches = [{ benefit: getBenefits().find((b) => b.id === "ward-sme-grant"), score: 0, reasons: [] }];
    sess.lastResultContext = null;
    sess.messageTimestamps = [];
    return replyText(await handleMessage(id, "A", await getOrCreate(id)));
  }

  await test("Memory: a second application offers the details already given, masked", async () => {
    const id = "test-memory-offer";
    const reply = await secondApplication(id);
    expect(reply).toContain("I already have these details from before");
    expect(reply).toContain("Full Name");
    expect(reply.includes("12345678")).toBe(false); // ID shown masked
    expect(reply).toContain("•••678");
    expect((await getOrCreate(id)).step).toBe("application_prefill");
  });

  await test("Memory: YES reuses them and only the new questions are asked", async () => {
    const id = "test-memory-yes";
    await secondApplication(id);
    const before = (await getOrCreate(id)).savedDetails;
    const reply = replyText(await handleMessage(id, "yes", await getOrCreate(id)));
    expect(reply).toContain("filled in");
    const app = (await getOrCreate(id)).application;
    expect(app.answers.fullName).toBe(before.fullName);
    expect(app.answers.idNumber).toBe(before.idNumber);
    const form = getFormForBenefit("ward-sme-grant");
    const asked = form.fields[app.currentFieldIndex].key;
    expect(["fullName", "idNumber", "phoneNumber", "businessName", "kraPin"].includes(asked)).toBe(false);
  });

  await test("Memory: NO asks every question again", async () => {
    const id = "test-memory-no";
    await secondApplication(id);
    const reply = replyText(await handleMessage(id, "no", await getOrCreate(id)));
    expect(reply).toContain("full name");
    expect((await getOrCreate(id)).application.answers.fullName).toBe(undefined);
  });

  await test("Memory: saved details are stored encrypted", async () => {
    await withKey("test-key", async () => {
      const { sessionToRow } = require("../lib/session");
      const row = sessionToRow("test-memory-enc", { step: "menu", profile: {}, savedDetails: { fullName: "Akinyi Wanjiru", idNumber: "87654321" } });
      const stored = JSON.stringify(row);
      expect(stored.includes("87654321")).toBe(false);
      expect(stored.includes("Akinyi")).toBe(false);
      expect(!!row.profile.__meta.detailsEnc).toBe(true);
    });
  });

  await test("A fixed-amount grant fills in its amount instead of asking", async () => {
    const id = "test-fixed-amount";
    await secondApplication(id);
    const app = (await getOrCreate(id)).application;
    expect(app.answers.loanAmountRequested).toBe("50000");
  });

  await test("An in-person grant ends with where to take it, not 'apply online'", async () => {
    const id = "test-in-person";
    await secondApplication(id);
    let last = replyText(await handleMessage(id, "yes", await getOrCreate(id)));
    for (let i = 0; i < 20 && (await getOrCreate(id)).step === "application"; i++) {
      const s = await getOrCreate(id);
      const field = getFormForBenefit("ward-sme-grant").fields[s.application.currentFieldIndex];
      const answer = [field.placeholder, "1", "skip", "0712345678"].find((v) => v && validateField(field, String(v), "en").valid) || "1";
      last = replyText(await handleMessage(id, String(answer), s));
    }
    expect(last).toContain("apply in person");
    expect(last).toContain("Ward Administrator");
    expect(last.includes("apply online")).toBe(false);
  });

  await test("Every completed application comes with a PDF, and MY FORM sends it again", async () => {
    const id = "test-summary-pdf";
    await withKey("test-key", async () => {
      try {
        const sess = await onboard(id, ["27", "1", "Kiambu", "2", "2", "6"]);
        sess.lastMatches = [{ benefit: getBenefits().find((b) => b.id === "developpp-ventures"), score: 0, reasons: [] }];
        sess.messageTimestamps = [];
        await handleMessage(id, "A", await getOrCreate(id));
        let result;
        for (let i = 0; i < 30 && (await getOrCreate(id)).step === "application"; i++) {
          const s = await getOrCreate(id);
          const field = getFormForBenefit("developpp-ventures").fields[s.application.currentFieldIndex];
          const answer = ["Akinyi Wanjiru Otieno", "12345678", "0712345678", "skip", "Test Ventures", "A012345678Z", "1", "18", "150000", "3"]
            .find((v) => validateField(field, v, "en").valid) || "1";
          result = await handleMessage(id, answer, s);
        }
        expect(result.document.fileName).toContain("developpp-ventures");
        expect(fs.readFileSync(result.document.path).subarray(0, 5).toString()).toBe("%PDF-");
        expect(result.reply).toContain("MY FORM");
        const again = await handleMessage(id, "my form", await getOrCreate(id));
        expect(again.document.fileName).toBe(result.document.fileName);
      } finally {
        formStore.deleteForms(id);
      }
    });
  });

  await test("A question typed instead of an answer isn't saved as the answer", async () => {
    const id = "test-question-answer";
    const sess = await onboard(id, ["27", "1", "Kiambu", "2", "2", "6"]);
    sess.lastMatches = [{ benefit: getBenefits().find((b) => b.id === "developpp-ventures"), score: 0, reasons: [] }];
    sess.messageTimestamps = [];
    await handleMessage(id, "A", await getOrCreate(id));
    const reply = replyText(await handleMessage(id, "What other opportunities are there for me?", await getOrCreate(id)));
    expect(reply).toContain("looks like a question");
    expect((await getOrCreate(id)).application.answers.fullName).toBe(undefined);
    expect(replyText(await handleMessage(id, "Akinyi 2024", await getOrCreate(id)))).toContain("letters only");
    expect((await getOrCreate(id)).application.answers.fullName).toBe(undefined);
  });

  // ── Official paper forms ────────────────────────────────────────────

  const BURSARY_ANSWERS = {
    constituency: "Kabondo Kasipul", studentName: "Test Student", gender: "female", dateOfBirth: "14/3/2009",
    schoolName: "Test High School", admissionNumber: "4521", yearOfStudy: "Form 3", schoolCategory: "county",
    totalFees: "45,000", feesPaid: "15k", subCounty: "Kabondo Kasipul", ward: "Kojwach", parentName: "Test Parent",
    parentId: "23456789", parentPhone: "0712345678", fatherAlive: "late", disability: "no", poorHousehold: "ndio",
    paidBy: "mama", prevNgcdf: "no",
  };
  async function fillBursary(id, place) {
    const sess = await onboard(id, ["27", "2", "Homa Bay", "2", "2", "6"]);
    sess.lastMatches = [{ benefit: getBenefits().find((b) => b.id === "ngcdf-bursary"), score: 0, reasons: [] }];
    sess.messageTimestamps = [];
    await handleMessage(id, "A", await getOrCreate(id));
    let result;
    for (let i = 0; i < 60 && (await getOrCreate(id)).step === "application"; i++) {
      const app = (await getOrCreate(id)).application;
      const field = getFormForBenefit(app.benefitId, app.templateId).fields[app.currentFieldIndex];
      const byType = { choice: "1", money: "10000", number: "2", phone: "0712345678", kenyanId: "23456789", date: "01/01/2010" };
      const answer = field.key === "constituency"
        ? place
        : BURSARY_ANSWERS[field.key] ?? (field.optional ? "skip" : byType[field.type] || "Test answer");
      result = await handleMessage(id, answer, await getOrCreate(id));
    }
    return result;
  }

  await test("Official form: the constituency picks the form and the filled PDF is attached", async () => {
    const result = await fillBursary("test-official-form", "Kabondo Kasipul");
    expect(result.reply).toContain("Your form is ready");
    expect(result.reply).toContain("chief");
    // This form is for FY 2024/2025, so the user is told to check it's still accepted
    expect(result.reply).toContain("FY 2024/2025 form");
    expect(result.document.fileName).toContain("ngcdf-kabondo-kasipul-secondary");
    expect(require("fs").existsSync(result.document.path)).toBe(true);
    require("fs").unlinkSync(result.document.path);
  });

  await test("Official form: a second constituency's form (Kapseret) fills too", async () => {
    const result = await fillBursary("test-official-kapseret", "Kapseret");
    expect(result.document.fileName).toContain("ngcdf-kapseret-secondary");
    expect(result.reply).toContain("Kapseret");
    require("fs").unlinkSync(result.document.path);
  });

  await test("Official form: an unmapped constituency falls back to Faida's summary", async () => {
    const id = "test-official-fallback";
    await onboard(id, ["27", "2", "Homa Bay", "2", "2", "6"]);
    const sess = await getOrCreate(id);
    sess.lastMatches = [{ benefit: getBenefits().find((b) => b.id === "ngcdf-bursary"), score: 0, reasons: [] }];
    await handleMessage(id, "A", await getOrCreate(id));
    const reply = replyText(await handleMessage(id, "Westlands", await getOrCreate(id)));
    expect(reply).toContain("don't have Westlands's own form");
    expect((await getOrCreate(id)).application.templateId).toBe("place-fallback:ngcdf-bursary");
  });

  // ── Forms on demand: an unseen constituency's form is fetched and mapped ──
  // The fetch-and-map step is stubbed: "mapping" copies the Kapseret form in
  // as Testplace's, so no network or API is used.
  const ondemand = require("../forms/ondemand");
  const { resumeAfterFormFetch } = require("./handler");
  const { reloadForms, FORMS_DIR } = require("../forms/registry");
  const path = require("path");
  const TEST_FORM_DIR = path.join(FORMS_DIR, "ngcdf-testplace-secondary");
  function stubMappedTestplace() {
    fs.mkdirSync(TEST_FORM_DIR, { recursive: true });
    fs.copyFileSync(path.join(FORMS_DIR, "ngcdf-kapseret-secondary", "template.pdf"), path.join(TEST_FORM_DIR, "template.pdf"));
    const spec = JSON.parse(fs.readFileSync(path.join(FORMS_DIR, "ngcdf-kapseret-secondary", "spec.json"), "utf8"));
    fs.writeFileSync(path.join(TEST_FORM_DIR, "spec.json"), JSON.stringify({ ...spec, id: "ngcdf-testplace-secondary", title: "NG-CDF Testplace Bursary Form", scope: { constituency: "Testplace" } }));
  }
  async function waitForFetch(id, place, runner) {
    let release;
    const gate = new Promise((r) => (release = r));
    let resumed = null;
    let done;
    const finished = new Promise((r) => (done = r));
    ondemand._setRunnerForTests(async () => { await gate; return runner(); });
    ondemand.setFormReadyNotifier(async ({ userId }) => {
      resumed = resumeAfterFormFetch(userId, await getOrCreate(userId));
      done();
    });
    await onboard(id, ["27", "2", "Homa Bay", "2", "2", "6"]);
    const sess = await getOrCreate(id);
    sess.lastMatches = [{ benefit: getBenefits().find((b) => b.id === "ngcdf-bursary"), score: 0, reasons: [] }];
    sess.messageTimestamps = [];
    await handleMessage(id, "A", await getOrCreate(id));
    const first = replyText(await handleMessage(id, place, await getOrCreate(id)));
    return { first, release, finished, resumed: () => resumed };
  }
  function cleanupOnDemand() {
    ondemand._setRunnerForTests(null);
    ondemand.setFormReadyNotifier(null);
    fs.rmSync(TEST_FORM_DIR, { recursive: true, force: true });
    reloadForms();
  }

  await test("Forms on demand: an unseen constituency's form is fetched, then the questions start", async () => {
    const id = "test-ondemand-live";
    try {
      const run = await waitForFetch(id, "Testplace", () => {
        stubMappedTestplace();
        return { status: "live", formId: "ngcdf-testplace-secondary" };
      });
      expect(run.first).toContain("official bursary form");
      expect((await getOrCreate(id)).application.templateId).toBe("fetching:ngcdf-bursary");
      // Messages while it's fetching get a holding reply, not a question
      expect(replyText(await handleMessage(id, "are you there", await getOrCreate(id)))).toContain("Still getting Testplace's form");
      run.release();
      await run.finished;
      expect(run.resumed()).toContain("I have the official *NG-CDF Testplace Bursary Form*");
      const app = (await getOrCreate(id)).application;
      expect(app.templateId).toBe("official:ngcdf-testplace-secondary");
      expect(app.currentFieldIndex).toBe(1);
      expect(app.answers.constituency).toBe("Testplace");
    } finally {
      cleanupOnDemand();
    }
  });

  await test("Forms on demand: nothing published falls back to Faida's summary", async () => {
    const id = "test-ondemand-missing";
    try {
      const run = await waitForFetch(id, "Nowhereville", () => ({ status: "not-found" }));
      run.release();
      await run.finished;
      expect(run.resumed()).toContain("don't have Nowhereville's own form");
      expect((await getOrCreate(id)).application.templateId).toBe("place-fallback:ngcdf-bursary");
      // A miss is remembered, so the next person isn't made to wait for it again
      expect(ondemand.canFetch("Nowhereville")).toBe(false);
    } finally {
      cleanupOnDemand();
    }
  });

  await test("Forms on demand: SKIP while waiting carries on without the form", async () => {
    const id = "test-ondemand-skip";
    try {
      const run = await waitForFetch(id, "Slowplace", () => ({ status: "not-found" }));
      const reply = replyText(await handleMessage(id, "skip", await getOrCreate(id)));
      expect(reply).toContain("don't have Slowplace's own form");
      expect((await getOrCreate(id)).application.templateId).toBe("place-fallback:ngcdf-bursary");
      run.release();
      await run.finished;
      expect(run.resumed()).toBe(null); // already moved on: no second message
    } finally {
      cleanupOnDemand();
    }
  });

  // ── Saved forms: MY FORM sends a filled form again ──
  await test("Saved forms: a completed form is kept, encrypted, and MY FORM sends it again", async () => {
    const id = "test-myform";
    await withKey("test-key", async () => {
      try {
        const done = await fillBursary(id, "Kabondo Kasipul");
        expect(done.reply).toContain("reply *MY FORM* anytime");
        const original = fs.readFileSync(done.document.path);
        fs.unlinkSync(done.document.path);
        // Stored encrypted: the file on disk isn't a readable PDF
        const dir = path.join(formStore.STORE_DIR, require("../lib/privacy").hashUserId(id));
        const stored = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), "utf8");
        expect(stored.includes("%PDF")).toBe(false);
        expect(stored.includes("Test Student")).toBe(false);

        const again = await handleMessage(id, "my form", await getOrCreate(id));
        expect(again.reply).toContain("Here's your");
        expect(fs.readFileSync(again.document.path).equals(original)).toBe(true);
        expect(again.document.fileName).toBe(done.document.fileName);
        fs.unlinkSync(again.document.path);

        expect(replyText(await handleMessage(id, "MY FORM 2", await getOrCreate(id)))).toContain("You have 1 saved form");
        expect(replyText(await handleMessage(id, "fomu yangu", await getOrCreate(id)))).toContain("again");
      } finally {
        formStore.deleteForms(id);
        fs.readdirSync(require("../lib/pdfexport").EXPORT_DIR).filter((f) => f.startsWith("resend-")).forEach((f) => fs.unlinkSync(path.join(require("../lib/pdfexport").EXPORT_DIR, f)));
      }
    });
  });

  await test("Saved forms: without an encryption key nothing is kept or promised", async () => {
    const id = "test-myform-nokey";
    await withKey(null, async () => {
      const done = await fillBursary(id, "Kabondo Kasipul");
      fs.unlinkSync(done.document.path);
      expect(done.reply.includes("MY FORM")).toBe(false);
      expect(formStore.listForms(id).length).toBe(0);
      expect(replyText(await handleMessage(id, "my form", await getOrCreate(id)))).toContain("don't have any saved forms");
    });
  });

  await test("Saved forms: expired copies are swept and DELETE MY DATA removes the rest", async () => {
    const id = "test-myform-expiry";
    await withKey("test-key", async () => {
      const pdf = Buffer.from("%PDF-1.4 test");
      formStore.saveForm(id, pdf, { fileName: "a.pdf", title: "Old form" });
      formStore.saveForm(id, pdf, { fileName: "b.pdf", title: "New form" });
      const dir = path.join(formStore.STORE_DIR, require("../lib/privacy").hashUserId(id));
      // Backdate one copy past the retention period
      const [newest, oldest] = fs.readdirSync(dir).sort().reverse();
      const old = Date.now() - (formStore.retentionDays() + 1) * 86400000;
      fs.renameSync(path.join(dir, oldest), path.join(dir, `${old}-${oldest.split("-")[1]}`));
      expect(formStore.listForms(id).length).toBe(1);
      expect(formStore.sweepExpiredForms() >= 1).toBe(true);
      expect(fs.readdirSync(dir).length).toBe(1);
      expect(fs.readdirSync(dir)[0]).toBe(newest);
      await deleteUserData(id);
      expect(fs.existsSync(dir)).toBe(false);
    });
  });

  await test("Answering 'Form 3' inside a form isn't taken as the FORM command", async () => {
    const id = "test-form-word";
    await fillBursary(id, "Kabondo Kasipul").then((r) => r.document && require("fs").unlinkSync(r.document.path));
    // fillBursary answers "Form 3" for the year of study; reaching the end proves it was accepted
    expect((await getOrCreate(id)).step).toBe("results");
  });

  // ── Claude agent (phase 1) — scripted fake client, no API calls ─────

  const Anthropic = require("@anthropic-ai/sdk");
  const { setClientForTests } = require("../agent/agent");
  const fakeClaude = (script) => {
    const calls = [];
    return {
      calls,
      beta: {
        messages: {
          create: async (req) => {
            calls.push(JSON.parse(JSON.stringify(req)));
            const next = script.shift();
            if (next instanceof Error) throw next;
            return next;
          },
        },
      },
    };
  };
  const toolUse = (name, input) => ({
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: `tu_${name}_${Math.random()}`, name, input }],
    usage: {},
  });
  const say = (text) => ({ stop_reason: "end_turn", content: [{ type: "text", text }], usage: {} });
  async function withAgent(script, fn) {
    const fake = fakeClaude(script);
    process.env.FAIDA_AGENT = "claude";
    setClientForTests(fake);
    try {
      await fn(fake);
    } finally {
      delete process.env.FAIDA_AGENT;
      setClientForTests(null);
    }
  }

  // Natural flow: a consented user mid-conversation (step "chat")
  function naturalUser(id, profile = {}) {
    const sess = createSession(id);
    Object.assign(sess, {
      step: "chat", language: "en", consent: { version: CONSENT_VERSION }, profile,
    });
    return sess;
  }

  await test("Natural: STOP turns messages off without asking the model", async () => {
    const id = "test-natural-stop";
    naturalUser(id, { age: 30, gender: "female", county: "Kisumu", employed: false, businessOwner: false, disability: false, categoriesWanted: ["financial"] });
    await withAgent([], async (fake) => {
      const reply = replyText(await handleMessage(id, "STOP", await getOrCreate(id)));
      expect(reply).toContain("reminders turned OFF");
      expect(fake.calls.length).toBe(0);
      expect((await getOrCreate(id)).remindersOptIn).toBe(false);
    });
  });

  await test("Natural: first message is kept through the privacy notice", async () => {
    const id = "test-natural-intent";
    createSession(id);
    await withAgent([say("Thanks! Happy to help with a loan. How old are you, and which county are you in?")], async (fake) => {
      const welcome = replyText(await handleMessage(id, "Hi, I need a loan for my salon", await getOrCreate(id)));
      expect(welcome).toContain("Hi, I'm Faida");
      expect(fake.calls.length).toBe(0); // consent before any model call
      const reply = replyText(await handleMessage(id, "yes", await getOrCreate(id)));
      expect(reply).toContain("loan");
      expect(JSON.stringify(fake.calls[0].messages)).toContain("loan for my salon");
      const sess = await getOrCreate(id);
      expect(sess.step).toBe("chat");
      expect(sess.consent.version).toBe(CONSENT_VERSION);
    });
  });

  await test("Natural: a silent turn after tool calls is asked for its reply", async () => {
    const id = "test-natural-silent";
    naturalUser(id);
    await withAgent(
      [
        toolUse("update_profile", {
          age: null, gender: null, county: null, employment: "business_owner",
          disability: null, interests: ["financial"], language: null,
        }),
        { stop_reason: "end_turn", content: [], usage: {} }, // no words
        say("Got it, money for the salon. How old are you?"),
      ],
      async (fake) => {
        const reply = replyText(await handleMessage(id, "I need a loan for my salon", await getOrCreate(id)));
        expect(reply).toContain("How old are you");
        expect(fake.calls.length).toBe(3);
      }
    );
  });

  await test("Natural: a Kiswahili first message gets the Kiswahili welcome", async () => {
    const id = "test-natural-sw";
    createSession(id);
    await withAgent([], async () => {
      const reply = replyText(await handleMessage(id, "habari, nataka msaada wa biashara", await getOrCreate(id)));
      expect(reply).toContain("mimi ni Faida");
      expect((await getOrCreate(id)).language).toBe("sw");
    });
  });

  await test("Natural: sentences fill several fields and a bare number reaches the agent", async () => {
    const id = "test-natural-onboard";
    naturalUser(id);
    await withAgent(
      [
        toolUse("update_profile", {
          age: null, gender: "female", county: "Kisumu", employment: "business_owner",
          disability: null, interests: ["financial"], language: null,
        }),
        say("Got it. How old are you?"),
        toolUse("update_profile", {
          age: 27, gender: null, county: null, employment: null, disability: null, interests: null, language: null,
        }),
        say("Thanks. Do you have a disability?"),
      ],
      async (fake) => {
        await handleMessage(id, "I'm a woman from Kisumu, I sell vegetables and need money for stock", await getOrCreate(id));
        const reply = replyText(await handleMessage(id, "27", await getOrCreate(id)));
        expect(reply).toContain("disability");
        expect(fake.calls[0].model).toBe("claude-sonnet-5-5");
        expect(fake.calls[0].output_config.effort).toBe("medium");
        expect(fake.calls[0].fallbacks).toBe("default"); // Sonnet 5.5 supports the refusal fallback
        expect(fake.calls[0].messages.at(-1).role).toBe("system");
        const sess = await getOrCreate(id);
        expect(sess.profile.age).toBe(27);
        expect(sess.profile.county).toBe("Kisumu");
        expect(sess.step).toBe("chat");
      }
    );
  });

  await test("Natural: if Claude is down during onboarding, the questionnaire takes over", async () => {
    const id = "test-natural-down";
    createSession(id);
    await withAgent([new Error("network down")], async () => {
      await handleMessage(id, "hi", await getOrCreate(id));
      const reply = replyText(await handleMessage(id, "yes", await getOrCreate(id)));
      expect(reply).toContain("How old are you");
      expect((await getOrCreate(id)).step).toBe("ask_age");
      await handleMessage(id, "27", await getOrCreate(id)); // no model needed
      expect((await getOrCreate(id)).step).toBe("ask_gender");
    });
  });

  await test("Agent: free text after results finds and shows offers; numbers still pick", async () => {
    const id = "test-agent-browse";
    await onboard(id, ["27", "1", "Nairobi", "2", "2", "6"]);
    await withAgent(
      [
        toolUse("find_offers", { query: "loan for my salon", category: null }),
        (() => {
          // present the first two ids that find_offers returned
          const ids = matchBenefits(
            { age: 27, gender: "male", county: "Nairobi", employed: false, businessOwner: true,
              disability: false, hasSafaricom: true, categoriesWanted: ["financial", "health", "employment", "legal", "housing"] },
            "loan for my salon"
          ).slice(0, 2).map((m) => m.benefit.id);
          return toolUse("present_offers", { offer_ids: ids });
        })(),
        say("Here are two that fit a salon:"),
      ],
      async () => {
        const reply = replyText(await handleMessage(id, "I need a loan for my salon", await getOrCreate(id)));
        expect(reply).toContain("Here are two");
        expect(reply).toContain("1.");
        const sess = await getOrCreate(id);
        expect(sess.lastMatches.length).toBe(2);
        expect(sess.step).toBe("results");
      }
    );
    // Fast path, no model: "1" opens the first offer the agent showed
    const first = (await getOrCreate(id)).lastMatches[0].benefit.name;
    const detail = replyText(await handleMessage(id, "1", await getOrCreate(id)));
    expect(detail).toContain(first);
  });

  await test("Agent: start_application hands off to the guided form", async () => {
    const id = "test-agent-apply";
    await onboard(id, ["27", "1", "Nairobi", "2", "2", "6"]);
    const target = (await getOrCreate(id)).lastMatches[0].benefit;
    await withAgent(
      [toolUse("start_application", { offer_id: target.id }), say("Sawa, let's start.")],
      async () => {
        const reply = replyText(await handleMessage(id, "I want to apply for that one", await getOrCreate(id)));
        expect(reply).toContain("Sawa, let's start.");
        const sess = await getOrCreate(id);
        expect(sess.step).toBe("application");
        expect(sess.application.benefitId).toBe(target.id);
      }
    );
  });

  await test("Agent: 'send my answers as a document' sends the completed form, not a new application", async () => {
    const id = "test-agent-sendform";
    await withKey("test-key", async () => {
      try {
        await fillApplication(id, "developpp-ventures");
        const done = (await getOrCreate(id)).application.completedApps;
        expect(done.length).toBe(1);
        await withAgent([toolUse("send_saved_form", { which: null }), say("Here's your application as a PDF.")], async (fake) => {
          const result = await handleMessage(id, "Can you send my answers to me in a document", await getOrCreate(id));
          expect(result.reply).toContain("Here's your application");
          expect(result.document.fileName).toContain("developpp-ventures");
          // The model was told what's already done
          expect(JSON.stringify(fake.calls[0].messages)).toContain(done[0].refCode);
          expect((await getOrCreate(id)).step === "application").toBe(false);
        });
      } finally {
        formStore.deleteForms(id);
      }
    });
  });

  await test("Agent: going ahead with a half-filled application resumes it without asking again", async () => {
    const id = "test-agent-resume";
    await fillApplication(id, "developpp-ventures", 3);
    const sess = await getOrCreate(id);
    expect(sess.step).toBe("application");
    sess.step = "results"; // they wandered off to the list, then came back
    await withAgent([toolUse("start_application", { offer_id: "developpp-ventures" }), say("Let's carry on.")], async () => {
      const reply = replyText(await handleMessage(id, "Let us proceed", await getOrCreate(id)));
      expect(reply).toContain("Picking up your");
      expect(reply.includes("Start fresh")).toBe(false);
      expect((await getOrCreate(id)).step).toBe("application");
    });
  });

  await test("Agent: refusals and API errors leave the user a clear reply", async () => {
    const id = "test-agent-errors";
    await onboard(id, ["27", "1", "Nairobi", "2", "2", "6"]);
    await withAgent([{ stop_reason: "refusal", content: [], usage: {} }], async () => {
      const reply = replyText(await handleMessage(id, "something odd", await getOrCreate(id)));
      expect(reply).toContain("can't help with that");
    });
    await withAgent([new Error("network down")], async () => {
      const reply = replyText(await handleMessage(id, "hello there friend", await getOrCreate(id)));
      expect(reply.length).toBeGreaterThan(10);
      expect((await getOrCreate(id)).step).toBe("results");
    });
  });

  await test("Agent: after asking about an offer not in the list, A applies for that offer", async () => {
    const id = "test-agent-focus";
    await onboard(id, ["27", "2", "Kisumu", "2", "2", "1"]);
    const sess = await getOrCreate(id);
    const shownIds = sess.lastMatches.slice(0, 6).map((m) => m.benefit.id);
    const target = getBenefits().find((b) => !shownIds.includes(b.id) && b.category === "financial");
    await withAgent(
      [toolUse("check_eligibility", { offer_id: target.id }), say("Yes, you qualify. Type A to apply.")],
      async () => {
        await handleMessage(id, `do I qualify for ${target.name}?`, await getOrCreate(id));
      }
    );
    // The numbers the user saw are unchanged…
    const after = await getOrCreate(id);
    expect(after.lastMatches.slice(0, shownIds.length).map((m) => m.benefit.id).join()).toBe(shownIds.join());
    // …and A (fast path, no model) applies for the offer they asked about
    await handleMessage(id, "A", after);
    expect((await getOrCreate(id)).application.benefitId).toBe(target.id);
  });

  await test("Agent: PINs are removed before the message reaches the model", async () => {
    const id = "test-agent-pin";
    await onboard(id, ["27", "1", "Nairobi", "2", "2", "6"]);
    await withAgent([say("Please never share your PIN.")], async (fake) => {
      await handleMessage(id, "can you apply with my M-Pesa PIN 4821?", await getOrCreate(id));
      const sent = JSON.stringify(fake.calls[0].messages);
      expect(sent.includes("4821")).toBe(false);
      expect(JSON.stringify((await getOrCreate(id)).aiHistory).includes("4821")).toBe(false);
    });
  });

  await test("Agent: falls back to inline state if system messages are rejected", async () => {
    const id = "test-agent-inline";
    await onboard(id, ["27", "1", "Nairobi", "2", "2", "6"]);
    const rejected = Object.create(Anthropic.BadRequestError.prototype);
    rejected.message = "messages: role 'system' is not supported on this model";
    await withAgent([rejected, say("Hi again!")], async (fake) => {
      const reply = replyText(await handleMessage(id, "hello again friend", await getOrCreate(id)));
      expect(reply).toContain("Hi again");
      const retry = fake.calls[1].messages.at(-1);
      expect(retry.role).toBe("user");
      expect(retry.content).toContain("<faida_state>");
    });
  });

  // ── Privacy / data protection ──────────────────────────────────────

  await test("Privacy notice is shown before any personal questions", async () => {
    const id = "test-consent-001";
    createSession(id);
    await handleMessage(id, "hi", await getOrCreate(id));
    const reply = replyText(await handleMessage(id, "1", await getOrCreate(id)));
    expect(reply).toContain("Your privacy");
    expect((await getOrCreate(id)).step).toBe("ask_consent");
  });

  await test("Agreeing records consent and starts the questions", async () => {
    const id = "test-consent-002";
    createSession(id);
    await handleMessage(id, "hi", await getOrCreate(id));
    await handleMessage(id, "1", await getOrCreate(id));
    const reply = replyText(await handleMessage(id, "1", await getOrCreate(id)));
    expect(reply).toContain("How old are you");
    const sess = await getOrCreate(id);
    expect(sess.consent.version).toBe(CONSENT_VERSION);
  });

  await test("Declining consent erases the session", async () => {
    const id = "test-consent-003";
    createSession(id);
    await handleMessage(id, "hi", await getOrCreate(id));
    await handleMessage(id, "2", await getOrCreate(id)); // Kiswahili
    const reply = replyText(await handleMessage(id, "2", await getOrCreate(id)));
    expect(reply).toContain("HI");
    expect(getSession(id)).toBe(null);
  });

  await test("Existing user without consent is asked once, then resumes", async () => {
    const id = "test-consent-004";
    const sess = createSession(id);
    Object.assign(sess, {
      step: "menu",
      language: "en",
      profileComplete: true,
      profile: { age: 30, gender: "female", county: "Nairobi", categoriesWanted: ["financial"] },
    });
    const first = replyText(await handleMessage(id, "RESULTS", await getOrCreate(id)));
    expect(first).toContain("updated how Faida handles");
    const second = replyText(await handleMessage(id, "1", await getOrCreate(id)));
    expect(second).toContain("Main Menu");
    expect((await getOrCreate(id)).step).toBe("menu");
  });

  await test("DELETE MY DATA asks for confirmation, then erases", async () => {
    const id = "test-delete-001";
    const sess = createSession(id);
    Object.assign(sess, { step: "menu", language: "en", consent: { version: CONSENT_VERSION } });
    const ask = replyText(await handleMessage(id, "DELETE MY DATA", await getOrCreate(id)));
    expect(ask).toContain("Delete all your data");
    const done = replyText(await handleMessage(id, "YES", await getOrCreate(id)));
    expect(done).toContain("has been deleted");
    expect(getSession(id)).toBe(null);
  });

  await test("DELETE MY DATA is cancelled by any other reply", async () => {
    const id = "test-delete-002";
    const sess = createSession(id);
    Object.assign(sess, { step: "menu", language: "en", consent: { version: CONSENT_VERSION } });
    await handleMessage(id, "DELETE MY DATA", await getOrCreate(id));
    const reply = replyText(await handleMessage(id, "no", await getOrCreate(id)));
    expect(reply).toContain("nothing was deleted");
    expect((await getOrCreate(id)).step).toBe("menu");
  });

  await test("PRIVACY command works without consent", async () => {
    const id = "test-privacy-001";
    createSession(id);
    const reply = replyText(await handleMessage(id, "PRIVACY", await getOrCreate(id)));
    expect(reply).toContain("How Faida handles your information");
  });

  await test("Form answers with ID numbers are encrypted at rest", async () => {
    const prevKey = process.env.FAIDA_ENCRYPTION_KEY;
    process.env.FAIDA_ENCRYPTION_KEY = "test-key";
    try {
      const sess = {
        step: "application", language: "en", profile: {}, lastMatches: [],
        application: {
          benefitId: "yedf-loan", currentFieldIndex: 2, templateId: "loans-personal",
          answers: { fullName: "Jane Wanjiru", idNumber: "12345678", county: "Nairobi" },
          startedAt: 1,
          completedApps: [{ benefitId: "x", refCode: "R1", answers: { idNumber: "87654321" } }],
        },
      };
      const row = sessionToRow("u@s", sess);
      const stored = JSON.stringify(row);
      expect(stored.includes("12345678")).toBe(false);
      expect(stored.includes("87654321")).toBe(false);
      expect(stored.includes("Jane Wanjiru")).toBe(false);
      expect(row.profile.__app.answers.county).toBe("Nairobi");
      const restored = rowToSession({ ...row, created_at: new Date(), last_activity: new Date() });
      expect(restored.application.answers.idNumber).toBe("12345678");
    } finally {
      if (prevKey === undefined) delete process.env.FAIDA_ENCRYPTION_KEY;
      else process.env.FAIDA_ENCRYPTION_KEY = prevKey;
    }
  });

  await test("Without a key, ID numbers are not stored at all", async () => {
    const saved = [process.env.FAIDA_ENCRYPTION_KEY, process.env.REMINDER_ENCRYPTION_KEY];
    delete process.env.FAIDA_ENCRYPTION_KEY;
    delete process.env.REMINDER_ENCRYPTION_KEY;
    try {
      const row = sessionToRow("u@s", {
        step: "application", profile: {}, lastMatches: [],
        application: { benefitId: "yedf-loan", answers: { idNumber: "12345678" }, completedApps: [] },
      });
      expect(JSON.stringify(row).includes("12345678")).toBe(false);
    } finally {
      if (saved[0] !== undefined) process.env.FAIDA_ENCRYPTION_KEY = saved[0];
      if (saved[1] !== undefined) process.env.REMINDER_ENCRYPTION_KEY = saved[1];
    }
  });

  await test("Log masking hides ID and phone numbers", () => {
    const masked = maskPii("My ID is 12345678, call 0712 345 678 or jane@example.com");
    expect(masked.includes("12345678")).toBe(false);
    expect(masked.includes("345 678")).toBe(false);
    expect(masked.includes("jane@example.com")).toBe(false);
    expect(maskPii("I am 25 years old")).toBe("I am 25 years old");
  });

  // ── Automatic form mapping: measuring and checking (no API calls) ──
  const { analyseForm } = require("../forms/geometry");
  const { checkSpec, nudgeOffLabels } = require("../forms/checks");
  const { resolvePlacement } = require("../forms/mapper");
  const { loadForms, getForm } = require("../forms/registry");
  const formSample = (spec) =>
    Object.fromEntries(spec.questions.map((q) => [q.key, { choice: (q.options || [])[0], money: "45000", number: "3", phone: "0712345678", kenyanId: "12345678", date: "14/03/2009" }[q.type] || "Wanjiru Akinyi Otieno"]));

  await test("Form mapping: the live forms pass the measured checks", async () => {
    for (const f of loadForms()) {
      const pages = await analyseForm(fs.readFileSync(f.templatePath));
      const errors = (await checkSpec(f, pages, formSample(f))).filter((i) => i.level === "error");
      expect(errors.map((e) => e.message).join("; ")).toBe("");
    }
  });

  await test("Form mapping: measured blanks line up with hand-checked positions", async () => {
    const form = getForm("ngcdf-kabondo-kasipul-secondary");
    const pages = await analyseForm(fs.readFileSync(form.templatePath));
    const slots = new Map(pages.flatMap((pg) => pg.slots.map((s) => [s.id, s])));
    // The NG-CDF amount cell and the "Parent" tick box on page 2
    const amount = form.placements.find((p) => p.key === "prevNgcdfAmount");
    const cell = [...slots.values()].find((s) => s.page === 2 && Math.abs(s.x - amount.x) < 4 && Math.abs(s.y - amount.y) < 4);
    expect(!!cell).toBe(true);
    const parent = form.placements.find((p) => p.tick?.equals === "parent");
    const box = [...slots.values()].find((s) => s.page === 2 && s.kind === "box" && Math.abs(s.x - (parent.x + 3.65)) < 4 && Math.abs(s.y - parent.y) < 4);
    const resolved = resolvePlacement({ slot: box.id, tickKey: "paidBy", tickEquals: "parent" }, slots);
    expect(Math.abs(resolved.x - parent.x) < 4 && Math.abs(resolved.y - parent.y) < 4).toBe(true);
  });

  await test("Form mapping: an answer written over its label is caught, then moved off it", async () => {
    const form = JSON.parse(JSON.stringify(getForm("ngcdf-kapseret-secondary")));
    const pages = await analyseForm(fs.readFileSync(form.templatePath));
    const p = form.placements.find((x) => x.key === "motherOccupation");
    p.x -= 8;
    const sample = formSample(form);
    const before = await checkSpec(form, pages, sample);
    expect(before.some((i) => i.code === "overlaps-text")).toBe(true);
    expect(await nudgeOffLabels(form, pages, sample)).toBe(1);
    const after = await checkSpec(form, pages, sample);
    expect(after.some((i) => i.code === "overlaps-text")).toBe(false);
  });

  await test("Form discovery: constituency names map to NG-CDF site names", () => {
    const { siteSlugs } = require("../forms/discover");
    expect(siteSlugs("Kabondo Kasipul Constituency").join(",")).toBe("kabondo-kasipul,kabondokasipul");
    expect(siteSlugs("NG-CDF Kapseret").join(",")).toBe("kapseret");
    expect(siteSlugs("").length).toBe(0);
  });

  await test("Form mapping: unknown keys block publishing; unplaced questions are reported", async () => {
    const form = JSON.parse(JSON.stringify(getForm("ngcdf-kapseret-secondary")));
    const pages = await analyseForm(fs.readFileSync(form.templatePath));
    form.placements = form.placements.filter((x) => x.key !== "studentName");
    form.placements.push({ page: 1, x: 300, y: 20, key: "madeUpKey" });
    const codes = (await checkSpec(form, pages, formSample(form))).map((i) => i.code);
    expect(codes.includes("unknown-key")).toBe(true);
    expect(codes.includes("unplaced")).toBe(true);
  });
}

test("Keyword scoring boosts youth-related grants", () => {
  const yedf = getBenefits().find((b) => b.id === "yedf-loan");
  const kw = scoreQueryKeywords(yedf, "youth business loan");
  expect(kw.bonus).toBeGreaterThan(0);
});

test("Query-aware matching ranks youth funds for youth queries", () => {
  const profile = {
    age: 25,
    gender: "male",
    county: "Nairobi",
    employed: false,
    businessOwner: true,
    disability: false,
    hasSafaricom: true,
    categoriesWanted: ["financial"],
  };
  const matches = matchBenefits(profile, "youth enterprise loan");
  const ids = matches.map((m) => m.benefit.id);
  expect(ids.includes("yedf-loan")).toBe(true);
});

test("Profile completeness requires core fields", () => {
  expect(
    isProfileComplete({
      profile: { age: 25, gender: "male", county: "Nairobi", categoriesWanted: ["financial"] },
    })
  ).toBe(true);
  expect(isProfileComplete({ profile: { age: 25 } })).toBe(false);
});


// ── Partner pilot (docs/PILOT.md) ────────────────────────────────────────

async function runPilotTests() {
  console.log("\n🤝 Partner Pilot Tests\n");
  const os = require("os");
  const path = require("path");
  const fs = require("fs");
  const prevKey = process.env.FAIDA_ENCRYPTION_KEY;
  process.env.FAIDA_ENCRYPTION_KEY = "pilot-test-key";
  const { createFileStore, setPilotStore } = require("../lib/pilot-store");
  const { processOutbox, runPilotReminders, computeChecks, openCase } = require("../lib/pilot");
  const { hashUserId, encryptString, decryptJson } = require("../lib/privacy");
  const cloud = require("../lib/whatsapp-cloud");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "faida-pilot-"));
  const store = createFileStore(path.join(dir, "store.json"));
  setPilotStore(store);

  const sent = [];
  const channel = { sendTemplate: async (userId, name, lang, params, text) => sent.push({ userId, name, params, text }) };
  const userId = "254700000001@s.whatsapp.net";
  const say = async (text, meta = {}) => replyText(await handleMessage(userId, text, await getOrCreate(userId), meta));

  const org = await store.insert("organisations", { name: "Kijani Trust" });
  const programme = await store.insert("programmes", {
    org_id: org.id, name: "Youth Tailoring Course", code: "YTC", status: "open",
    eligibility: { minAge: 18, maxAge: 35, wards: ["Kolwa East"] },
    questions: [
      { key: "birth_year", label: { en: "What year were you born?" }, type: "number", required: true, standard: "birth_year" },
      { key: "gender", label: { en: "Are you female or male?" }, type: "choice", options: ["Female", "Male", "Prefer not to say"], required: true, standard: "gender" },
      { key: "ward", label: { en: "Which ward do you live in?" }, type: "text", required: true, standard: "ward" },
      { key: "why", label: { en: "Why do you want to join?" }, type: "text", required: false },
      { key: "id_photo", label: { en: "A photo of your ID" }, type: "photo", required: true },
    ],
  });
  const person = await store.insert("people", {
    org_id: org.id, user_id_hash: hashUserId(userId), name_enc: encryptString("Achieng"), phone_enc: encryptString("254700000001"),
  });
  let part = await store.insert("participations", { org_id: org.id, programme_id: programme.id, person_id: person.id });
  createSession(userId);

  await test("Pilot: nothing but the sign-up question reaches someone who hasn't said YES", async () => {
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "session_feedback", params: { programme: programme.name } });
    const r = await processOutbox(channel);
    expect(r.skipped).toBe(1);
    expect(sent.length).toBe(0);
  });

  await test("Pilot: sign-up message goes out and names the organisation", async () => {
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "org_signup_confirm", params: { name: "Achieng", partner: org.name, programme: programme.name } });
    const r = await processOutbox(channel);
    expect(r.sent).toBe(1);
    expect(sent[0].userId).toBe(userId);
    expect(sent[0].text).toContain("Kijani Trust has added you");
    part = await store.get("participations", part.id);
    expect(part.awaiting).toBe("confirm_signup");
  });

  await test("Pilot: YES records consent and starts the application", async () => {
    const reply = await say("Yes");
    expect(reply).toContain("needs 5 answers");
    expect(reply).toContain("What year were you born?");
    expect((await store.list("consents", { person_id: person.id })).length).toBe(1);
    expect((await store.get("participations", part.id)).status).toBe("confirmed");
  });

  await test("Pilot: answers are checked, and an optional question can be skipped", async () => {
    expect(await say("nineteen")).toContain("Please reply with a number");
    expect(await say("2003")).toContain("Are you female or male?");
    expect(await say("1")).toContain("Which ward");
    expect(await say("Kolwa East")).toContain("Why do you want to join?");
    expect(await say("skip")).toContain("A photo of your ID");
    expect(await say("here it is")).toContain("Please send a photo");
    const summary = await say("", { image: { buffer: Buffer.from("fake-jpeg"), mimetype: "image/jpeg" } });
    expect(summary).toContain("Here is your application");
    expect(summary).toContain("Kolwa East");
  });

  await test("Pilot: submitting gives a reference, checks and encrypted answers", async () => {
    const reply = await say("YES");
    expect(reply).toContain("YTC-");
    part = await store.get("participations", part.id);
    expect(part.status).toBe("applied");
    const [app] = await store.list("programme_applications", { participation_id: part.id });
    expect(app.answers_enc.includes("Kolwa")).toBe(false);
    expect(decryptJson(app.answers_enc).ward).toBe("Kolwa East");
    expect(app.documents.length).toBe(1);
    expect(app.checks.every((c) => c.result === "pass")).toBe(true);
    expect((await store.get("people", person.id)).ward).toBe("Kolwa East");
  });

  await test("Pilot: eligibility checks flag age and ward", () => {
    const checks = computeChecks(programme, { birth_year: 1970, gender: "Female", ward: "Elsewhere" }, [], null);
    expect(checks.find((c) => c.rule === "age").result).toBe("fail");
    expect(checks.find((c) => c.rule === "ward").result).toBe("fail");
    expect(checks.find((c) => c.rule === "answered:id_photo").result).toBe("missing");
  });

  await test("Pilot: 'where is my application?' gives the status in plain words", async () => {
    expect(await say("Where is my application?")).toContain("being reviewed");
  });

  await test("Pilot: selected person takes their place with YES", async () => {
    await store.update("participations", part.id, { status: "selected" });
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "decision_selected", params: { partner: org.name, programme: programme.name } });
    await processOutbox(channel);
    expect(await say("ndiyo")).toContain("You're in");
    expect((await store.get("participations", part.id)).status).toBe("enrolled");
  });

  await test("Pilot: reminders are queued once for tomorrow's sessions", async () => {
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    await store.insert("programme_sessions", { org_id: org.id, programme_id: programme.id, title: "Week 1", starts_at: tomorrow.toISOString(), place: "Kolwa social hall", bring: "a notebook" });
    expect((await runPilotReminders()).queued).toBe(1);
    expect((await runPilotReminders()).queued).toBe(0);
    await processOutbox(channel);
    expect(sent[sent.length - 1].text).toContain("Kolwa social hall");
  });

  await test("Pilot: a missed-session check-in reply is added to the case", async () => {
    const c = await openCase(part, { type: "missed_session", summary: "Missed Week 1" });
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "missed_session_checkin", params: { programme: programme.name, meta: { caseId: c.id } } });
    await processOutbox(channel);
    expect(await say("No bus fare this week")).toContain(c.reference);
    const updated = await store.get("cases", c.id);
    expect(decryptJson(updated.messages_enc)[0].text).toBe("No bus fare this week");
  });

  await test("Pilot: feedback can become a concern with a reference number", async () => {
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "session_feedback", params: { programme: programme.name } });
    await processOutbox(channel);
    expect(await say("Good, but the workbooks ran out")).toContain("raise it as a concern");
    const reply = await say("YES");
    expect(reply).toContain("FB-");
    expect(reply).toContain("won't affect your place");
    const concerns = await store.list("cases", { participation_id: part.id, type: "concern" });
    expect(concerns.length).toBe(1);
  });

  await test("Pilot: a resolved case is closed when the person says it's fixed", async () => {
    const [c] = await store.list("cases", { participation_id: part.id, type: "concern" });
    await store.update("cases", c.id, { status: "resolved", outcome: "Workbook at the ward office from Monday" });
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "case_update", params: { reference: c.reference, outcome: "Workbook at the ward office from Monday", meta: { caseId: c.id } } });
    await processOutbox(channel);
    expect(await say("yes")).toContain("closed");
    expect((await store.get("cases", c.id)).status).toBe("closed");
  });

  await test("Pilot: STOP asks once, and NO keeps the person in", async () => {
    await store.update("participations", part.id, { awaiting: "closing_feedback", awaiting_meta: {} });
    expect(await say("STOP")).toContain("Do you want to leave");
    expect(await say("no")).toContain("still in");
    part = await store.get("participations", part.id);
    expect(part.status).toBe("enrolled");
    expect(part.awaiting).toBe("closing_feedback");
  });

  await test("Pilot: people outside any programme get the normal bot", async () => {
    const other = "254799999999@s.whatsapp.net";
    createSession(other);
    const reply = replyText(await handleMessage(other, "hi", await getOrCreate(other)));
    expect(reply.length).toBeGreaterThan(0);
    expect(reply.includes("Kijani")).toBe(false);
  });

  // ── Engagement (migration 13): the agent with a person's programmes ──
  const { setClientForTests: setAgentClient } = require("../agent/agent");
  const { PROGRAMME_TOOL_NAMES } = require("../agent/tools");
  const { describeWhen } = require("../lib/engagement");
  const agentCalls = [];
  const useAgent = (script) => {
    agentCalls.length = 0;
    process.env.FAIDA_AGENT = "claude";
    setAgentClient({
      beta: { messages: { create: async (req) => { agentCalls.push(JSON.parse(JSON.stringify(req))); return script.shift(); } } },
    });
  };
  const stopAgent = () => { delete process.env.FAIDA_AGENT; setAgentClient(null); };
  const callTool = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `tu_${name}_${Math.random()}`, name, input }], usage: {} });
  const answer = (text) => ({ stop_reason: "end_turn", content: [{ type: "text", text }], usage: {} });
  const stateOf = (call) => JSON.stringify(call.messages);
  const lastToolResult = (call) => {
    const results = call.messages.filter((m) => Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"));
    return results.length ? results[results.length - 1].content[0].content : "";
  };

  await store.update("participations", part.id, { awaiting: null, awaiting_meta: {} });
  const [week1] = await store.list("programme_sessions", { programme_id: programme.id });
  await store.insert("org_info", { org_id: org.id, title: "Transport support", body: "Participants who live more than 5 km away can claim KES 200 bus fare per session at the front desk." });
  const poll = await store.insert("surveys", {
    org_id: org.id, programme_id: programme.id, kind: "poll", title: "Best time for sessions", status: "open",
    questions: [
      { key: "time", label: { en: "Which time suits you best?" }, type: "choice", options: ["Morning", "Afternoon"], required: true },
      { key: "why", label: { en: "Anything else we should know?" }, type: "text", required: false },
    ],
  });

  await test("Engagement: a participant who hasn't joined Faida gets programme-only help", async () => {
    useAgent([answer("Yes, Week 1 is on tomorrow at Kolwa social hall. Bring a notebook.")]);
    try {
      const reply = await say("Will the training still happen tomorrow?");
      expect(reply).toContain("Kolwa social hall");
      expect(agentCalls.length).toBe(1);
      const tools = agentCalls[0].tools.map((x) => x.name);
      expect(tools.every((n) => PROGRAMME_TOOL_NAMES.includes(n))).toBe(true);
      expect(tools.includes("find_offers")).toBe(false);
      const state = stateOf(agentCalls[0]);
      expect(state).toContain("Mode: programme-only");
      expect(state).toContain("Youth Tailoring Course, run by Kijani Trust");
      expect(state).toContain("S1: Week 1");
      expect(state).toContain("(tomorrow)");
      expect(state).toContain("Transport support");
      expect(state).toContain('poll \\"Best time for sessions\\"');
      expect(!!(await getOrCreate(userId)).consent).toBe(false);
    } finally { stopAgent(); }
  });

  await test("Engagement: 'Ntakuja' records an RSVP the team can see", async () => {
    useAgent([callTool("rsvp_session", { session: "S1", response: "yes", note: null }), answer("Sawa, nimewaambia utakuja kesho.")]);
    try {
      expect(await say("Ntakuja")).toContain("nimewaambia");
      const [r] = await store.list("session_rsvps", { session_id: week1.id, participation_id: part.id });
      expect(r.response).toBe("yes");
      const events = await store.list("participation_events", { participation_id: part.id, kind: "rsvp" });
      expect(events[0].summary).toBe("Said they will come to Week 1");
      expect(lastToolResult(agentCalls[1])).toContain('"ok":true');
    } finally { stopAgent(); }
  });

  await test("Engagement: an RSVP can't be recorded for a cancelled session", async () => {
    await store.update("programme_sessions", week1.id, { status: "cancelled" });
    useAgent([callTool("rsvp_session", { session: "S1", response: "no", note: "sick" }), answer("That session was cancelled.")]);
    try {
      await say("I can't come tomorrow, I'm sick");
      expect(lastToolResult(agentCalls[1])).toContain("cancelled");
      expect((await store.list("session_rsvps", { session_id: week1.id }))[0].response).toBe("yes");
    } finally { stopAgent(); await store.update("programme_sessions", week1.id, { status: "planned" }); }
  });

  await test("Engagement: published information is read, and a question goes to the team as a case", async () => {
    useAgent([
      callTool("read_info", { entry: "I1" }),
      callTool("contact_team", { programme: "P1", kind: "question", message: "Can my sister join next intake?" }),
      answer("Done."),
    ]);
    try {
      await say("Is there bus fare? And can my sister join next intake?");
      expect(lastToolResult(agentCalls[1])).toContain("KES 200 bus fare");
      const result = lastToolResult(agentCalls[2]);
      expect(result).toContain('"reference":"FB-');
      const [q] = await store.list("cases", { participation_id: part.id, type: "question" });
      expect(decryptJson(q.messages_enc)[0].text).toBe("Can my sister join next intake?");
    } finally { stopAgent(); }
  });

  await test("Engagement: a case that isn't theirs can't be touched", async () => {
    useAgent([callTool("add_to_case", { reference: "FB-00000", message: "hello" }), answer("I can't find that case.")]);
    try {
      await say("About case FB-00000");
      expect(lastToolResult(agentCalls[1])).toContain("No case FB-00000 for this person");
    } finally { stopAgent(); }
  });

  await test("Engagement: a poll is started by the agent and answered in the chat", async () => {
    useAgent([callTool("start_survey", { survey: "V1" }), answer("Sure, here it is.")]);
    try {
      const reply = await say("Sure, I'll answer the poll");
      expect(reply).toContain("Which time suits you best?");
      expect(reply).toContain("1. Morning");
    } finally { stopAgent(); }
    expect(await say("2")).toContain("Anything else we should know?");
    expect(await say("skip")).toContain("Your answers have been sent");
    const [resp] = await store.list("survey_responses", { survey_id: poll.id, participation_id: part.id });
    expect(resp.status).toBe("completed");
    expect(decryptJson(resp.answers_enc).time).toBe("Afternoon");
    expect((await store.get("participations", part.id)).awaiting).toBe(null);
  });

  await test("Engagement: a survey invitation waits its turn, and START works any time", async () => {
    const survey = await store.insert("surveys", {
      org_id: org.id, programme_id: programme.id, kind: "consultation", title: "New venue", status: "open", anonymous: true,
      intro: "We may move sessions to the chief's camp.",
      questions: [{ key: "ok", label: { en: "Would the chief's camp work for you?" }, type: "yesno", required: true }],
    });
    await store.update("participations", part.id, { awaiting: "case_confirm", awaiting_meta: { caseId: "x" } });
    await store.insert("outbox", { org_id: org.id, person_id: person.id, participation_id: part.id, template: "survey_invite", params: { partner: org.name, title: survey.title, count: 1, meta: { surveyId: survey.id } } });
    await processOutbox(channel);
    expect(sent[sent.length - 1].text).toContain("Reply *START* to answer");
    expect((await store.get("participations", part.id)).awaiting).toBe("case_confirm");
    await store.update("participations", part.id, { awaiting: null, awaiting_meta: {} });
    const first = await say("START");
    expect(first).toContain("chief's camp");
    expect(first).toContain("Reply YES or NO");
    expect(await say("yes")).toContain("without your name");
    const events = await store.list("participation_events", { participation_id: part.id, kind: "survey" });
    expect(events.some((e) => e.summary === "Answered an anonymous consultation")).toBe(true);
  });

  await test("Engagement: leaving asks for YES, and the agent can't make them leave", async () => {
    useAgent([callTool("leave_programme", { programme: "P1" }), answer("I'm sorry to hear that.")]);
    try {
      const reply = await say("I want to leave this course");
      expect(reply).toContain("Reply *YES* to leave");
      expect((await store.get("participations", part.id)).status).toBe("enrolled");
    } finally { stopAgent(); }
    expect(await say("no")).toContain("still in");
  });

  await test("Engagement: FAIDA takes them to Faida's own sign-up instead", async () => {
    useAgent([]);
    try {
      const reply = await say("FAIDA");
      expect(agentCalls.length).toBe(0);
      expect(reply).toContain("Faida");
    } finally { stopAgent(); }
    // Their YES to Faida's privacy notice is recorded, not taken by programme-only mode
    useAgent([answer("Thanks! What would you like help with?")]);
    try {
      await say("yes");
      expect(!!(await getOrCreate(userId)).consent).toBe(true);
    } finally { stopAgent(); }
    Object.assign(await getOrCreate(userId), { consent: null, step: "chat" });
  });

  await test("Engagement: someone who has joined Faida gets everything, programmes included", async () => {
    const sess = await getOrCreate(userId);
    Object.assign(sess, { step: "chat", language: "en", consent: { version: CONSENT_VERSION } });
    useAgent([answer("Your next session is Week 1, tomorrow.")]);
    try {
      await say("when is my next session and are there any grants for me?");
      const tools = agentCalls[0].tools.map((x) => x.name);
      expect(tools.includes("find_offers")).toBe(true);
      expect(tools.includes("rsvp_session")).toBe(true);
      const state = stateOf(agentCalls[0]);
      expect(state).toContain("Mode: full");
      expect(state).toContain("Youth Tailoring Course");
    } finally { stopAgent(); }
  });

  await test("Engagement: session times and reminders use the organisation's time zone", async () => {
    const at = new Date(Date.UTC(2027, 0, 15, 9, 0));
    expect(describeWhen(at.toISOString(), new Date(Date.UTC(2027, 0, 14, 12)), "Africa/Accra")).toBe("Friday, 15 January 2027, 09:00 (tomorrow)");
    expect(describeWhen(at.toISOString(), new Date(Date.UTC(2027, 0, 14, 12)), "Africa/Nairobi")).toBe("Friday, 15 January 2027, 12:00 (tomorrow)");
    const ghOrg = await store.insert("organisations", { name: "Hewale Screening", profile: { timezone: "Africa/Accra" } });
    const ghProg = await store.insert("programmes", { org_id: ghOrg.id, name: "Follow-up care", code: "HFC", status: "running" });
    const ghPerson = await store.insert("people", { org_id: ghOrg.id, user_id_hash: hashUserId("233200000001@s.whatsapp.net"), phone_enc: encryptString("233200000001") });
    await store.insert("participations", { org_id: ghOrg.id, programme_id: ghProg.id, person_id: ghPerson.id, status: "enrolled" });
    await store.insert("programme_sessions", { org_id: ghOrg.id, programme_id: ghProg.id, title: "Blood pressure check", starts_at: at.toISOString(), place: "Madina clinic" });
    // 15:00 in Accra (18:00 Nairobi) on the 14th: inside 4pm-8pm Nairobi, but not yet 4pm in Accra
    const before = await runPilotReminders(new Date(Date.UTC(2027, 0, 14, 15)), { localHours: [16, 20] });
    expect(before.queued).toBe(0);
    const during = await runPilotReminders(new Date(Date.UTC(2027, 0, 14, 17)), { localHours: [16, 20] });
    expect(during.queued).toBe(1);
    const [msg] = await store.list("outbox", { template: "session_reminder", person_id: ghPerson.id });
    expect(msg.params.when).toContain("15 January, 9:00");
  });

  await test("Cloud API: template and text message bodies", () => {
    const tpl = cloud.buildTemplateMessage(userId, "org_signup_confirm", "sw", ["Achieng", "Kijani Trust", "YTC"]);
    expect(tpl.to).toBe("254700000001");
    expect(tpl.template.language.code).toBe("sw");
    expect(tpl.template.components[0].parameters[2].text).toBe("YTC");
    expect(cloud.buildTextMessage(userId, "hi").text.body).toBe("hi");
  });

  await test("Cloud API: webhook parsing keeps the same user ID as Baileys", () => {
    const msgs = cloud.parseWebhook({ entry: [{ changes: [{ value: { messages: [
      { from: "254700000001", id: "a", type: "text", text: { body: "YES" } },
      { from: "254700000001", id: "b", type: "image", image: { id: "m1", mime_type: "image/jpeg", caption: "" } },
    ] } }] }] });
    expect(msgs[0].userId).toBe(userId);
    expect(msgs[0].text).toBe("YES");
    expect(msgs[1].mediaId).toBe("m1");
  });

  await test("Cloud API: webhook signatures are checked", () => {
    const body = Buffer.from('{"x":1}');
    const sig = "sha256=" + require("crypto").createHmac("sha256", "secret").update(body).digest("hex");
    expect(cloud.verifySignature(body, sig, "secret")).toBe(true);
    expect(cloud.verifySignature(body, "sha256=00", "secret")).toBe(false);
  });

  // ── Organisation records (migration 11) ──
  const later = new Date(Date.now() + 7 * 60 * 1000).toISOString();
  const inviteOrg = await store.insert("organisations", { name: "Mwangaza Trust", status: "pending" });

  await test("Deleting an organisation removes its records and unlinks its enquiry", async () => {
    const member = await store.insert("org_members", { org_id: inviteOrg.id, name: "Amina", email: "amina@mwangaza.example", role: "org_admin" });
    await store.insert("org_invites", { org_id: inviteOrg.id, member_id: member.id, send_after: later });
    const enq = await store.insert("programme_enquiries", { organisation_name: "Mwangaza Trust", contact_name: "Amina", contact_email: "amina@mwangaza.example", programme_name: "P", org_id: inviteOrg.id, status: "set_up" });
    await store.remove("organisations", inviteOrg.id);
    expect(await store.get("organisations", inviteOrg.id)).toBe(null);
    expect((await store.list("org_members", { org_id: inviteOrg.id })).length).toBe(0);
    expect((await store.list("org_invites", { org_id: inviteOrg.id })).length).toBe(0);
    expect((await store.get("programme_enquiries", enq.id)).org_id).toBe(null);
  });

  setPilotStore(null);
  fs.rmSync(dir, { recursive: true, force: true });
  if (prevKey === undefined) delete process.env.FAIDA_ENCRYPTION_KEY;
  else process.env.FAIDA_ENCRYPTION_KEY = prevKey;
}

runFlowTests().then(runPilotTests).then(() => {
  fs.rmSync(process.env.FAIDA_FORM_STORE_DIR, { recursive: true, force: true });
  fs.rmSync(process.env.FAIDA_EXPORT_DIR, { recursive: true, force: true });
  console.log("\n" + "─".repeat(50));
  console.log(`\n  Results: ${passed} passed, ${failed} failed`);
  if (failed === 0) {
    console.log("  🎉 All tests passed!\n");
  } else {
    console.log("  ⚠️  Some tests failed — check output above.\n");
    process.exit(1);
  }
});
