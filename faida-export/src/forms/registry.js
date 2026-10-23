/**
 * Official form registry
 * ──────────────────────────────────────────────────────────
 * Each official form lives in faida-export/forms/<id>/ as the body's own
 * template.pdf plus spec.json (questions, where each answer goes on the
 * page, what Faida leaves blank, documents to attach). See forms/README.md.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { logger } = require("../lib/logger");

const FORMS_DIR = path.join(__dirname, "../../forms");
let cache = null;

/** Lowercase, letters only: "Kabondo-Kasipul" → "kabondo kasipul". */
function normalizePlace(text) {
  return (text || "").toLowerCase().replace(/[^a-z]+/g, " ").replace(/\b(constituency|ngcdf|ng cdf|cdf)\b/g, "").trim();
}

/** Loads every forms/<id>/spec.json whose template matches its recorded hash. */
function loadForms() {
  if (cache) return cache;
  cache = [];
  if (!fs.existsSync(FORMS_DIR)) return cache;
  for (const id of fs.readdirSync(FORMS_DIR)) {
    const dir = path.join(FORMS_DIR, id);
    const specPath = path.join(dir, "spec.json");
    const templatePath = path.join(dir, "template.pdf");
    if (!fs.existsSync(specPath) || !fs.existsSync(templatePath)) continue;
    try {
      const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
      const hash = crypto.createHash("sha256").update(fs.readFileSync(templatePath)).digest("hex");
      if (spec.source?.sha256 && spec.source.sha256 !== hash) {
        // Placements are tied to this exact file; a changed template needs re-mapping
        logger.warn({ event: "form_template_changed", formId: id }, "Form template hash mismatch — skipped");
        continue;
      }
      cache.push({ ...spec, templatePath });
    } catch (err) {
      logger.warn({ event: "form_spec_invalid", formId: id, err: err.message }, "Invalid form spec — skipped");
    }
  }
  return cache;
}

/**
 * True when the form's cycle is over (validUntil passed). Constituencies
 * reissue bursary forms every year, so an old one may not be accepted.
 */
function isExpired(spec, now = new Date()) {
  return !!spec?.validUntil && new Date(`${spec.validUntil}T23:59:59+03:00`) < now;
}

function getForm(formId) {
  return loadForms().find((f) => f.id === formId) || null;
}

/** Offers that have official forms (and need a place answer to pick one). */
function offerHasOfficialForms(offerId) {
  return loadForms().some((f) => f.offerIds.includes(offerId));
}

/**
 * Finds the official form for an offer and the place the user named
 * ("Kabondo Kasipul", "kasipul", "Oyugis — Kabondo Kasipul").
 */
function findForm(offerId, placeText) {
  const place = normalizePlace(placeText);
  if (!place) return null;
  return (
    loadForms().find((f) => {
      if (!f.offerIds.includes(offerId)) return false;
      const scope = normalizePlace(f.scope?.constituency || f.scope?.county);
      return scope && (place.includes(scope) || scope.split(" ").every((w) => place.includes(w)));
    }) || null
  );
}

/** Places that have a mapped form for this offer (for "we have forms for…"). */
function formPlaces(offerId) {
  return loadForms()
    .filter((f) => f.offerIds.includes(offerId))
    .map((f) => f.scope?.constituency || f.scope?.county)
    .filter(Boolean);
}

/** Forgets the loaded forms so a newly mapped one is picked up. */
function reloadForms() {
  cache = null;
  return loadForms();
}

module.exports = { loadForms, reloadForms, getForm, findForm, offerHasOfficialForms, formPlaces, isExpired, normalizePlace, FORMS_DIR };
