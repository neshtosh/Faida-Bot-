/**
 * Map a new official form automatically
 * ──────────────────────────────────────────────────────────
 * Usage:
 *   node scripts/map-form.js <form.pdf> <formId> <offerId> "<constituency>" <sourceUrl> [--force] [--forms-dir <dir>]
 *   node scripts/map-form.js --approve <formId>
 *
 * Measures the form, has Claude map it, checks the result by measurement
 * and by looking at the filled pages, and fixes what's off. A clean result
 * goes live (forms/<id>/spec.json); anything doubtful is held as
 * spec.draft.json with the reasons in mapping.json, for --approve after a
 * look at the preview in data/form-previews/. See forms/README.md.
 */

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createAnthropicClient } = require("../src/lib/anthropic-client");
const { mapForm, approveForm } = require("../src/forms/mapper");
const { FORMS_DIR } = require("../src/forms/registry");

const ROOT = path.join(__dirname, "..");

function option(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return null;
  const [, value] = args.splice(i, 2);
  return value;
}

async function main() {
  const args = process.argv.slice(2);
  const approve = option(args, "--approve");
  const formsDir = option(args, "--forms-dir") || FORMS_DIR;
  const force = args.includes("--force");
  const [pdfPath, formId, offerId, place, sourceUrl] = args.filter((a) => a !== "--force");

  if (approve) {
    approveForm(approve, { formsDir });
    console.log(`${approve} is live. Restart the bot (pm2 restart faida) to load it.`);
    return;
  }
  if (!pdfPath || !formId || !offerId || !place) {
    console.error('Usage: node scripts/map-form.js <form.pdf> <formId> <offerId> "<constituency>" <sourceUrl> [--force]');
    console.error("       node scripts/map-form.js --approve <formId>");
    process.exit(1);
  }

  const pdfBytes = fs.readFileSync(pdfPath);
  const livePath = path.join(formsDir, formId, "spec.json");
  if (fs.existsSync(livePath) && !force) {
    const live = JSON.parse(fs.readFileSync(livePath, "utf8"));
    const hash = crypto.createHash("sha256").update(pdfBytes).digest("hex");
    if (live.source?.sha256 === hash) {
      console.log(`${formId} is already live for this exact PDF. Use --force to map it again.`);
      return;
    }
  }

  const started = Date.now();
  const result = await mapForm({
    client: createAnthropicClient(),
    pdfBytes,
    formId,
    offerId,
    place,
    sourceUrl,
    formsDir,
    previewDir: path.join(ROOT, "data", "form-previews"),
    log: (line) => console.log(line),
  });
  const secs = Math.round((Date.now() - started) / 1000);
  const u = result.report.usage;
  console.log(`\n${result.status === "live" ? "LIVE" : "HELD FOR REVIEW"}: ${formId} (${secs}s, ${u.input_tokens || 0} in / ${u.output_tokens || 0} out tokens)`);
  for (const r of result.report.reasons) console.log(`  - ${r}`);
  console.log(`Preview: ${path.relative(ROOT, result.previewPath)}`);
  if (result.status === "live") console.log("Restart the bot (pm2 restart faida) to load it.");
  else console.log(`Check the preview, then: node scripts/map-form.js --approve ${formId}`);
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
