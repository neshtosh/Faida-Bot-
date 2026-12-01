/**
 * Forms on demand
 * ──────────────────────────────────────────────────────────
 * When someone names a constituency Faida has no form for, the bot fetches
 * that constituency's official form and maps it while they wait (about 2–3
 * minutes), then picks the application up again with the form's own
 * questions. Every form is mapped once and stored in forms/<id>/; the next
 * person from that constituency gets it immediately.
 *
 * Only forms that pass the automatic checks are used. If nothing is
 * published, the map is held for review, or the daily limit is reached,
 * the user carries on with Faida's own summary instead.
 *
 *   FAIDA_FORMS_ON_DEMAND=off      turn it off
 *   FAIDA_FORM_MAPS_PER_DAY=10     at most this many new mappings a day
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { logger } = require("../lib/logger");
const { findLatestForm, downloadForm, siteSlugs } = require("./discover");
const { FORMS_DIR, reloadForms } = require("./registry");

const MISS_TTL_MS = 24 * 60 * 60 * 1000; // don't look a missing form up again for a day
const STALE_MS = 15 * 60 * 1000;

const jobs = new Map(); // site slug → { startedAt, users: Set }
const misses = new Map(); // site slug → time it came up empty
let mapsToday = { day: "", count: 0 };
let notifier = null;
let runner = null; // tests replace the fetch-and-map step

function enabled() {
  if (runner) return true;
  return process.env.FAIDA_FORMS_ON_DEMAND !== "off" && !!process.env.ANTHROPIC_API_KEY && process.env.NODE_ENV !== "test";
}

const keyFor = (place) => siteSlugs(place)[0] || "";

function dailyLimit() {
  return Number(process.env.FAIDA_FORM_MAPS_PER_DAY || 10);
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

/** True if it's worth fetching this place's form now. */
function canFetch(place) {
  const key = keyFor(place);
  if (!enabled() || !key) return false;
  if (jobs.has(key)) return true;
  const missedAt = misses.get(key);
  if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return false;
  if (mapsToday.day === today() && mapsToday.count >= dailyLimit()) return false;
  return true;
}

function isPending(place) {
  const job = jobs.get(keyFor(place));
  return !!job && Date.now() - job.startedAt < STALE_MS;
}

/** "kabondo-kasipul" → "Kabondo Kasipul" */
function placeName(slug) {
  return slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** A form already stored for this exact PDF (live or held). */
function storedForm(sha256) {
  if (!fs.existsSync(FORMS_DIR)) return null;
  for (const id of fs.readdirSync(FORMS_DIR)) {
    for (const [file, live] of [["spec.json", true], ["spec.draft.json", false]]) {
      const p = path.join(FORMS_DIR, id, file);
      if (!fs.existsSync(p)) continue;
      try {
        if (JSON.parse(fs.readFileSync(p, "utf8")).source?.sha256 === sha256) return { id, live };
      } catch { /* unreadable spec: ignore */ }
    }
  }
  return null;
}

/** Finds, downloads and maps a constituency's form. Returns { status, formId? }. */
async function fetchAndMap(place, offerId) {
  const found = await findLatestForm(place);
  if (!found) return { status: "not-found" };
  const bytes = await downloadForm(found.url);
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  const stored = storedForm(sha256);
  if (stored) return { status: stored.live ? "live" : "needs-review", formId: stored.id };

  if (mapsToday.day !== today()) mapsToday = { day: today(), count: 0 };
  if (mapsToday.count >= dailyLimit()) return { status: "limit" };
  mapsToday.count++;

  // Loaded here so the bot doesn't pull in the PDF tooling until it's needed
  const { mapForm } = require("./mapper");
  const { createAnthropicClient } = require("../lib/anthropic-client");
  const formId = `ngcdf-${found.slug}-${/secondary/i.test(found.title + found.url) ? "secondary" : "bursary"}`;
  const result = await mapForm({
    client: createAnthropicClient(),
    pdfBytes: bytes,
    formId,
    offerId,
    place: placeName(found.slug),
    sourceUrl: found.url,
    previewDir: path.join(FORMS_DIR, "..", "data", "form-previews"),
  });
  return { status: result.status, formId, reasons: result.report.reasons };
}

/**
 * Starts (or joins) the fetch for a place. When it finishes, the notifier is
 * called once per waiting user with { userId, place, status, formId }.
 */
function requestForm(place, userId, offerId) {
  const key = keyFor(place);
  if (!key) return;
  const existing = jobs.get(key);
  if (existing) {
    existing.users.add(userId);
    return;
  }
  const job = { startedAt: Date.now(), users: new Set([userId]) };
  jobs.set(key, job);
  logger.info({ event: "form_fetch_start", place: key }, "Fetching official form on demand");

  (runner || fetchAndMap)(place, offerId)
    .catch((err) => {
      logger.warn({ event: "form_fetch_failed", place: key, err: err.message }, "On-demand form fetch failed");
      return { status: "failed" };
    })
    .then(async (outcome) => {
      if (outcome.status === "live") reloadForms();
      else misses.set(key, Date.now());
      logger.info({ event: "form_fetch_done", place: key, status: outcome.status, formId: outcome.formId, reasons: outcome.reasons }, "On-demand form fetch finished");
      jobs.delete(key);
      for (const uid of job.users) {
        try {
          await notifier?.({ userId: uid, place, ...outcome });
        } catch (err) {
          logger.warn({ event: "form_fetch_notify_failed", err: err.message }, "Couldn't tell a user their form is ready");
        }
      }
    });
}

/** index.js registers how to reach a user when their form is ready. */
function setFormReadyNotifier(fn) {
  notifier = fn;
}

/** Tests: replace the fetch-and-map step (null restores it) and clear state. */
function _setRunnerForTests(fn) {
  runner = fn;
  jobs.clear();
  misses.clear();
  mapsToday = { day: "", count: 0 };
}

module.exports = { canFetch, isPending, requestForm, setFormReadyNotifier, _setRunnerForTests };
