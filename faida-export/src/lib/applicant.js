/**
 * Applicant details that carry over
 * ──────────────────────────────────────────────────────────
 * Facts about the person, their business or their child (name, ID, phone,
 * KRA PIN, school…) don't change between applications, so once given they
 * are offered again instead of asked again. Answers that belong to one
 * application (amount wanted, what the money is for) never carry over.
 *
 * The saved details live on the session as `savedDetails`, are encrypted
 * at rest (src/lib/session.js) and are erased by DELETE MY DATA.
 */

const REUSABLE_KEYS = new Set([
  // Person
  "fullName", "idNumber", "phoneNumber", "email", "county", "ward", "constituency", "mpesaNumber",
  // Business
  "businessName", "businessRegNo", "kraPin", "businessSector", "businessAge", "monthlyRevenue",
  "employeesCount", "pitchDeckUrl", "bankName", "bankAccountNumber",
  // Group
  "groupName", "groupRegNo", "groupMembersCount",
  // Household / disability
  "householdMembers", "dependantsCount", "disabilityType", "ncpwdCertNumber",
  // Student (official bursary forms use these keys too)
  "studentName", "studentIdNumber", "institutionName", "admissionNumber", "courseLevel",
  "parentGuardianName", "parentGuardianId", "gender", "dateOfBirth", "schoolName", "nemisNumber",
  "subCounty", "location", "subLocation", "village", "parentName", "parentId", "parentPhone",
  "fatherName", "motherName", "guardianName", "guardianRelation", "guardianOccupation",
]);

// Shown masked when offered back: only the last few characters
const MASKED_KEYS = new Set([
  "idNumber", "phoneNumber", "mpesaNumber", "kraPin", "bankAccountNumber", "ncpwdCertNumber",
  "studentIdNumber", "parentGuardianId", "parentId", "parentPhone",
]);

/** The reusable part of a set of answers. */
function pickReusable(answers) {
  const out = {};
  for (const [key, value] of Object.entries(answers || {})) {
    if (REUSABLE_KEYS.has(key) && value !== undefined && value !== null && value !== "") out[key] = value;
  }
  return out;
}

/** "••••428" for identifiers, the value itself otherwise. */
function maskValue(key, value) {
  const s = String(value);
  if (!MASKED_KEYS.has(key) || s.length <= 3) return s;
  return "•".repeat(Math.min(6, s.length - 3)) + s.slice(-3);
}

module.exports = { REUSABLE_KEYS, pickReusable, maskValue };
