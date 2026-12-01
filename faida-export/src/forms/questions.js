/**
 * Official form questions
 * ──────────────────────────────────────────────────────────
 * Turns a form spec's question list into the guided-application field
 * format (key, label, placeholder, validate) and checks answers by type.
 */

const SKIP_WORDS = ["skip", "ruka", "none", "hakuna", "-", "n/a", "na", "sijui", "don't know", "dont know"];

const CHOICE_ALIASES = {
  male: ["m", "boy", "man", "mwanaume", "kiume", "mvulana"],
  female: ["f", "girl", "woman", "mwanamke", "kike", "msichana"],
  yes: ["y", "ndio", "ndiyo", "yeah", "yep"],
  no: ["n", "hapana", "la", "nope"],
  alive: ["living", "hai", "yu hai", "yuko hai"],
  dead: ["deceased", "died", "late", "amefariki", "marehemu"],
  parent: ["parents", "mzazi", "wazazi", "mother", "father", "mum", "dad", "mama", "baba"],
  guardian: ["mlezi"],
  sponsor: ["mfadhili", "well wisher", "well-wisher", "wellwisher", "church", "ngo"],
  national: ["kitaifa"],
  "extra county": ["extra-county", "extracounty"],
  county: ["kaunti", "county school"],
  private: ["kibinafsi", "binafsi"],
};

const PLACEHOLDERS = {
  money: "e.g. 45000",
  number: "e.g. 3",
  phone: "e.g. 0712345678",
  kenyanId: "e.g. 12345678",
  date: "e.g. 14/03/2010",
};

/** "totalOrphan" → "total orphan" for display. */
function humanize(option) {
  return String(option).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

/** Matches a free-text reply to one of a question's options. */
function matchChoice(value, options) {
  const v = value.trim().toLowerCase();
  const byNumber = /^\d+$/.test(v) ? options[parseInt(v, 10) - 1] : null;
  if (byNumber) return byNumber;
  for (const option of options) {
    const o = option.toLowerCase();
    // "single parent", "Single-Parent" and "singleParent" all match
    if (v === o || v.replace(/[^a-z0-9]/g, "") === o.replace(/[^a-z0-9]/g, "")) return option;
    if ((CHOICE_ALIASES[o] || []).includes(v)) return option;
  }
  // "Form 2" from "2" or "form two"
  const digits = v.match(/\d/);
  if (digits) {
    const hit = options.find((o) => o.toLowerCase().endsWith(` ${digits[0]}`));
    if (hit) return hit;
  }
  return null;
}

/** Validates one answer; returns { valid, value?, skip?, error? }. */
function validateAnswer(question, raw) {
  const value = String(raw || "").trim();
  // e.g. "no" to "Any disability?" leaves the form's default ("None")
  if ((question.noneIf || []).includes(value.toLowerCase())) return { valid: true, skip: true };
  if (!value || SKIP_WORDS.includes(value.toLowerCase())) {
    return question.optional
      ? { valid: true, skip: true }
      : { valid: false, error: "This one is needed for the form." };
  }

  switch (question.type) {
    case "choice": {
      const option = matchChoice(value, question.options);
      return option
        ? { valid: true, value: option }
        : { valid: false, error: `Please reply with one of: ${question.options.map(humanize).join(", ")}` };
    }
    case "money":
    case "number": {
      const n = Number(value.replace(/ksh|kes|shillings?|[,\s]/gi, "").replace(/k$/i, "000"));
      return Number.isFinite(n) && n >= 0
        ? { valid: true, value: String(Math.round(n)) }
        : { valid: false, error: "Please type a number, e.g. 45000" };
    }
    case "phone": {
      const digits = value.replace(/\D/g, "").replace(/^254/, "0");
      return /^0[17]\d{8}$/.test(digits)
        ? { valid: true, value: digits }
        : { valid: false, error: "Please type a Kenyan phone number, e.g. 0712345678" };
    }
    case "kenyanId": {
      const digits = value.replace(/\D/g, "");
      return /^\d{6,9}$/.test(digits)
        ? { valid: true, value: digits }
        : { valid: false, error: "Please type the ID number (6 to 9 digits)" };
    }
    case "date": {
      const m = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
      return m
        ? { valid: true, value: `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3]}` }
        : { valid: false, error: "Please type the date as DD/MM/YYYY, e.g. 14/03/2010" };
    }
    default:
      return value.length <= 200
        ? { valid: true, value }
        : { valid: false, error: "That's a bit long. Please shorten it." };
  }
}

/** True when a question should be asked, given earlier answers ("key" or "key=value"). */
function shouldAsk(question, answers) {
  if (!question.askIf) return true;
  const [key, equals] = question.askIf.split("=");
  const answer = answers[key];
  return equals === undefined ? !!answer : answer === equals;
}

/** Converts a spec question to the guided-application field shape. */
function toField(question) {
  const choiceHint = question.type === "choice"
    ? question.options.map((o, i) => `${i + 1} — ${humanize(o)}`).join("\n")
    : null;
  return {
    key: question.key,
    type: question.type,
    official: true,
    optional: !!question.optional,
    askIf: question.askIf,
    label: {
      en: question.label.en + (question.optional ? " (Optional — type SKIP to skip)" : ""),
      sw: question.label.sw + (question.optional ? " (Si lazima — andika SKIP kuruka)" : ""),
    },
    placeholder: choiceHint || PLACEHOLDERS[question.type] || "",
    validate: (v) => validateAnswer(question, v),
  };
}

module.exports = { validateAnswer, shouldAsk, toField, matchChoice };
