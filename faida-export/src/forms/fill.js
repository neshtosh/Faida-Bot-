/**
 * Official form filler
 * ──────────────────────────────────────────────────────────
 * Writes a user's answers onto the issuing body's own PDF at the mapped
 * positions (flat forms) and ticks the right boxes. Nothing on the form
 * itself is changed. The output goes to data/pdf-exports and is deleted
 * after it's sent on WhatsApp.
 */

const fs = require("fs");
const path = require("path");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const { EXPORT_DIR } = require("../lib/pdfexport");

// Dark blue, like pen ink, so filled answers stand out from the printed form
const INK = rgb(0.06, 0.16, 0.48);
const DEFAULT_SIZE = 10;
const MIN_SIZE = 6;

function formatValue(value, format) {
  if (value === undefined || value === null || value === "") return "";
  const s = String(value);
  switch (format) {
    case "money": {
      const n = Number(s);
      return Number.isFinite(n) ? n.toLocaleString("en-KE") : s;
    }
    case "upper":
      return s.toUpperCase();
    case "title":
      return s.charAt(0).toUpperCase() + s.slice(1);
    default:
      return s;
  }
}

/** Computes derived values like "balance": "totalFees - feesPaid". */
function computeValues(spec, answers) {
  const out = { ...answers };
  for (const [key, expr] of Object.entries(spec.computed || {})) {
    const m = expr.match(/^(\w+)\s*-\s*(\w+)$/);
    if (!m) continue;
    const a = Number(answers[m[1]]);
    const b = Number(answers[m[2]]);
    if (Number.isFinite(a) && Number.isFinite(b)) out[key] = String(Math.max(0, a - b));
  }
  return out;
}

/** Largest font size (down to MIN_SIZE) at which the text fits the space. */
function fitText(font, text, size, maxWidth) {
  let s = size;
  while (s > MIN_SIZE && font.widthOfTextAtSize(text, s) > maxWidth) s -= 0.5;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t, s) > maxWidth) t = t.slice(0, -1);
  return { text: t, size: s };
}

/**
 * Fills a form. Returns { path, fileName, filled, skipped }, or { bytes, filled,
 * skipped } with bytesOnly (previews and checks, nothing written to disk).
 */
async function fillForm(spec, answers, { refCode = "", bytesOnly = false } = {}) {
  const pdf = await PDFDocument.load(fs.readFileSync(spec.templatePath));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  const values = computeValues(spec, answers);
  let filled = 0;
  const skipped = [];

  for (const p of spec.placements) {
    const page = pages[p.page - 1];
    if (!page) continue;

    if (p.tick) {
      if (values[p.tick.key] === p.tick.equals) {
        page.drawText("X", { x: p.x, y: p.y, size: p.size || 11, font: bold, color: INK });
        filled++;
      }
      continue;
    }

    // Sanitize to WinAnsi: standard PDF fonts can't draw every character
    const raw = formatValue(values[p.key] ?? p.default, p.format).replace(/[^\x20-\x7E -ÿ]/g, "");
    if (!raw) {
      skipped.push(p.key);
      continue;
    }
    const { text, size } = fitText(font, raw, p.size || DEFAULT_SIZE, p.maxWidth || 200);
    page.drawText(text, { x: p.x, y: p.y, size, font, color: INK });
    filled++;
  }

  pdf.setTitle(spec.title);
  pdf.setProducer("Faida");
  const bytes = await pdf.save();
  if (bytesOnly) return { bytes, filled, skipped };

  if (!fs.existsSync(EXPORT_DIR)) fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const safeRef = (refCode || "form").replace(/[^\w-]/g, "");
  const fileName = `${spec.id}-${safeRef}.pdf`;
  const outPath = path.join(EXPORT_DIR, `${safeRef}-${Date.now()}-${spec.id}.pdf`);
  fs.writeFileSync(outPath, bytes);
  return { path: outPath, fileName, filled, skipped };
}

module.exports = { fillForm, computeValues, formatValue, fitText, DEFAULT_SIZE };
