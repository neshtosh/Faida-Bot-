/**
 * Find and map new official bursary forms
 * ──────────────────────────────────────────────────────────
 * Usage:
 *   node scripts/discover-forms.js "<Constituency>" ["<Constituency>" …] [--dry]
 *   node scripts/discover-forms.js --refresh [--dry]
 *
 * Looks up each constituency's newest bursary form on its NG-CDF site. If
 * it's new, or differs from the form Faida has mapped, it's downloaded and
 * mapped automatically (scripts/map-form.js explains what happens then).
 * --refresh checks every constituency that already has a form, e.g. weekly
 * so each new cycle's form replaces the old one. --dry only reports.
 */

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createAnthropicClient } = require("../src/lib/anthropic-client");
const { findLatestForm, downloadForm, siteSlugs } = require("../src/forms/discover");
const { mapForm } = require("../src/forms/mapper");
const { FORMS_DIR } = require("../src/forms/registry");

const ROOT = path.join(__dirname, "..");
const OFFER_ID = "ngcdf-bursary";

/** Existing forms for this offer, by constituency. */
function mappedForms() {
  const out = [];
  if (!fs.existsSync(FORMS_DIR)) return out;
  for (const id of fs.readdirSync(FORMS_DIR)) {
    for (const file of ["spec.json", "spec.draft.json"]) {
      const p = path.join(FORMS_DIR, id, file);
      if (!fs.existsSync(p)) continue;
      const spec = JSON.parse(fs.readFileSync(p, "utf8"));
      if ((spec.offerIds || []).includes(OFFER_ID)) out.push({ id, place: spec.scope?.constituency, sha256: spec.source?.sha256, live: file === "spec.json" });
      break;
    }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const known = mappedForms();
  const places = args.includes("--refresh") ? [...new Set(known.map((f) => f.place).filter(Boolean))] : args.filter((a) => !a.startsWith("--"));
  if (!places.length) {
    console.error('Usage: node scripts/discover-forms.js "<Constituency>" … [--dry]   or   --refresh [--dry]');
    process.exit(1);
  }

  const client = dry ? null : createAnthropicClient();
  const summary = [];
  for (const place of places) {
    const found = await findLatestForm(place).catch((err) => ({ error: err.message }));
    if (!found || found.error) {
      console.log(`${place}: no bursary form found${found?.error ? ` (${found.error})` : ""}`);
      summary.push([place, "not found"]);
      continue;
    }
    console.log(`${place}: ${found.title || "form"} (${found.date?.slice(0, 10)}) ${found.url}`);
    const bytes = await downloadForm(found.url).catch((err) => {
      console.log(`  download failed: ${err.message}`);
      return null;
    });
    if (!bytes) {
      summary.push([place, "download failed"]);
      continue;
    }
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    const existing = known.find((f) => f.place && siteSlugs(f.place)[0] === siteSlugs(place)[0]);
    if (existing?.sha256 === sha256) {
      console.log(`  up to date (${existing.id}${existing.live ? "" : ", awaiting approval"})`);
      summary.push([place, "up to date"]);
      continue;
    }
    if (dry) {
      console.log(`  ${existing ? `changed since ${existing.id} was mapped` : "new"}, would map it`);
      summary.push([place, existing ? "changed" : "new"]);
      continue;
    }
    const formId = existing?.id || `ngcdf-${found.slug}-${/secondary/i.test(found.title + found.url) ? "secondary" : "bursary"}`;
    const result = await mapForm({
      client,
      pdfBytes: bytes,
      formId,
      offerId: OFFER_ID,
      place,
      sourceUrl: found.url,
      previewDir: path.join(ROOT, "data", "form-previews"),
      log: (line) => console.log(`  ${line}`),
    }).catch((err) => ({ status: "failed", error: err.message }));
    console.log(`  → ${result.status}${result.error ? `: ${result.error}` : ""}`);
    for (const r of result.report?.reasons || []) console.log(`    - ${r}`);
    summary.push([place, result.status]);
  }

  console.log("\nSummary:");
  for (const [place, status] of summary) console.log(`  ${place}: ${status}`);
  if (summary.some(([, s]) => s === "live")) console.log("Restart the bot (pm2 restart faida) to load the new forms.");
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
