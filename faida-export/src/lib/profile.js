/**
 * Faida User Profile Helpers
 * ──────────────────────────────────────────────────────────
 * Checks profile completeness and builds match input for the
 * eligibility engine.
 */

/**
 * Returns true when the user has completed the onboarding questionnaire.
 */
function isProfileComplete(session) {
  const p = session?.profile || {};
  return !!(
    session?.profileComplete ||
    (p.age &&
      p.gender !== undefined &&
      p.county &&
      Array.isArray(p.categoriesWanted) &&
      p.categoriesWanted.length > 0)
  );
}

/**
 * Converts session profile to eligibility engine input shape.
 */
function buildMatchProfile(session) {
  const p = session?.profile || {};
  return {
    age: p.age || 30,
    gender: p.gender || "unknown",
    county: p.county || "Unknown",
    employed: !!p.employed,
    businessOwner: !!p.businessOwner,
    disability: !!p.disability,
    hasSafaricom: p.hasSafaricom !== false,
    categoriesWanted: p.categoriesWanted || [],
  };
}

/**
 * Questionnaire steps where free-text should not trigger AI chat.
 */
const QUESTIONNAIRE_STEPS = new Set([
  "welcome",
  "ask_language",
  "ask_consent",
  "ask_age",
  "ask_gender",
  "ask_county",
  "ask_employment",
  "ask_disability",
  "ask_categories",
]);

/**
 * Returns true if the user is still in the onboarding questionnaire.
 */
function isInQuestionnaire(step) {
  return QUESTIONNAIRE_STEPS.has(step);
}

// ── Lenient parsing of free-text onboarding answers ──────────────────
// Lets people answer the way they talk ("I'm 27", "mimi ni mwanamke",
// "I live in Nakuru") instead of only with the exact number or word.

const KENYA_COUNTIES = [
  "Mombasa", "Kwale", "Kilifi", "Tana River", "Lamu", "Taita Taveta", "Garissa",
  "Wajir", "Mandera", "Marsabit", "Isiolo", "Meru", "Tharaka Nithi", "Embu",
  "Kitui", "Machakos", "Makueni", "Nyandarua", "Nyeri", "Kirinyaga", "Murang'a",
  "Kiambu", "Turkana", "West Pokot", "Samburu", "Trans Nzoia", "Uasin Gishu",
  "Elgeyo Marakwet", "Nandi", "Baringo", "Laikipia", "Nakuru", "Narok", "Kajiado",
  "Kericho", "Bomet", "Kakamega", "Vihiga", "Bungoma", "Busia", "Siaya", "Kisumu",
  "Homa Bay", "Migori", "Kisii", "Nyamira", "Nairobi",
];

/** Lowercase, drop apostrophes/hyphens, collapse spaces. */
function normalizeWords(text) {
  return ` ${(text || "").toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
}

/** "I'm 27 years old" → 27. Returns null if no plausible age. */
function parseAge(text) {
  const nums = (text || "").match(/\d{1,3}/g);
  if (!nums || nums.length !== 1) return null;
  const age = parseInt(nums[0], 10);
  return age >= 1 && age <= 110 ? age : null;
}

/** "I'm a man" / "mwanamke" → "male" | "female", else null. */
function parseGender(text) {
  const t = normalizeWords(text);
  const female = /\s(female|woman|women|girl|lady|f|mwanamke|msichana|kike)\s/.test(t);
  const male = /\s(male|man|men|boy|guy|m|mwanaume|mvulana|kiume)\s/.test(t);
  if (female && !male) return "female";
  if (male && !female) return "male";
  return null;
}

/** "I live in nairobi" → "Nairobi". Returns null if no county is named. */
function parseCounty(text) {
  const t = normalizeWords(text);
  const found = KENYA_COUNTIES.filter((c) => t.includes(normalizeWords(c)));
  // Prefer the longest name ("Homa Bay" over a shorter accidental hit)
  return found.sort((a, b) => b.length - a.length)[0] || null;
}

const CATEGORY_WORDS = {
  financial: ["financial", "finance", "money", "grant", "grants", "loan", "loans", "fund", "funding", "pesa", "fedha", "mkopo", "tender", "tenders", "bursary", "capital"],
  health: ["health", "medical", "hospital", "afya", "sha", "insurance", "clinic"],
  employment: ["job", "jobs", "work", "employment", "training", "kazi", "ajira", "internship", "skills", "course"],
  legal: ["legal", "lawyer", "law", "court", "kisheria", "sheria"],
  housing: ["housing", "house", "home", "nyumba", "rent"],
};

/** "jobs and training" → ["employment"]; "everything" → all five. */
function parseCategories(text) {
  const t = normalizeWords(text);
  if (/\s(all|everything|any|zote|kila kitu|yote)\s/.test(t)) return Object.keys(CATEGORY_WORDS);
  return Object.entries(CATEGORY_WORDS)
    .filter(([, words]) => words.some((w) => t.includes(` ${w} `)))
    .map(([cat]) => cat);
}

module.exports = {
  isProfileComplete,
  buildMatchProfile,
  isInQuestionnaire,
  QUESTIONNAIRE_STEPS,
  KENYA_COUNTIES,
  parseAge,
  parseGender,
  parseCounty,
  parseCategories,
};
