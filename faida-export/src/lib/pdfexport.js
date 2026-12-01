/**
 * Faida PDF Export
 * ──────────────────────────────────────────────────────────
 * Generates printable PDF files from filled web or benefit forms.
 */

const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const { logger } = require("./logger");

// FAIDA_EXPORT_DIR moves it (tests use a temporary folder)
const EXPORT_DIR = process.env.FAIDA_EXPORT_DIR || path.join(__dirname, "../../data/pdf-exports");

/**
 * Ensures the PDF export directory exists.
 */
function ensureExportDir() {
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
  }
}

/**
 * Builds a PDF file from form data and returns the file path.
 */
function generateFormPdf({ title, sourceUrl, refCode, fields, answers, lang = "en" }) {
  ensureExportDir();

  const safeRef = (refCode || "FAIDA").replace(/[^\w-]/g, "");
  const filePath = path.join(EXPORT_DIR, `${safeRef}-${Date.now()}.pdf`);
  const isSw = lang === "sw";

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: "A4" });
    const stream = fs.createWriteStream(filePath);

    doc.pipe(stream);

    doc.fontSize(18).text(isSw ? "Faida — Fomu Iliyojazwa" : "Faida — Pre-filled Form", { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(11).fillColor("#444444");
    doc.text(`${isSw ? "Kichwa" : "Title"}: ${title || "Application"}`);
    doc.text(`${isSw ? "Chanzo" : "Source"}: ${sourceUrl || "—"}`);
    doc.text(`${isSw ? "Msimbo wa kumbukumbu" : "Reference"}: ${refCode || "—"}`);
    doc.text(
      `${isSw ? "Tarehe" : "Date"}: ${new Date().toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}`
    );
    doc.moveDown();

    doc.fillColor("#000000").fontSize(13).text(isSw ? "Maelezo" : "Details", { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(11);

    for (const field of fields || []) {
      const val = answers?.[field.key];
      if (!val) continue;
      doc.font("Helvetica-Bold").text(`${field.label}:`, { continued: false });
      doc.font("Helvetica").text(String(val));
      doc.moveDown(0.3);
    }

    doc.moveDown();
    doc.fontSize(10).fillColor("#555555");
    doc.text(
      isSw
        ? "Uthibitisho: Nafanya uthibitisho kwamba taarifa hapo juu ni za kweli."
        : "Declaration: I declare that the information above is true and accurate."
    );
    doc.moveDown(2);
    doc.text(isSw ? "Sahihi: _________________________" : "Signature: _________________________");

    doc.end();

    stream.on("finish", () => {
      logger.info({ event: "pdf_generated", filePath, refCode }, "PDF generated");
      resolve(filePath);
    });
    stream.on("error", reject);
  });
}

/**
 * A completed application in Faida's own format, for offers without an
 * official form Faida can fill: the answers, documents to bring and where
 * to apply, ready to print or show. Returns the file path.
 */
function generateApplicationPdf({ benefit, answers, templateId, refCode, lang = "en", nextStep = "" }) {
  // Loaded here: documents.js pulls in the form templates
  const { getFieldLabel, humanizeValue } = require("./documents");
  const { BENEFIT_FORM_MAP } = require("./applications");
  ensureExportDir();

  const isSw = lang === "sw";
  const safeRef = (refCode || "FAIDA").replace(/[^\w-]/g, "");
  const filePath = path.join(EXPORT_DIR, `${safeRef}-${Date.now()}.pdf`);
  const template = BENEFIT_FORM_MAP._templates[templateId] || [];
  const keys = [...template.map((f) => f.key), ...Object.keys(answers).filter((k) => !template.some((f) => f.key === k))];
  const pairs = keys
    .filter((k) => !k.startsWith("__") && k !== "confirmTerms")
    .filter((k) => ![undefined, null, "", "SKIPPED"].includes(answers[k]))
    .map((k) => [getFieldLabel(k, lang), humanizeValue(k, answers[k], lang)]);
  const docs = String(benefit.documents || "")
    .split(/,|;|\n/)
    .map((d) => d.trim())
    .filter(Boolean);
  const date = new Date().toLocaleDateString(isSw ? "sw-KE" : "en-KE", { year: "numeric", month: "long", day: "numeric", timeZone: "Africa/Nairobi" });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: "A4" });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);
    doc.info.Title = `${benefit.name} — ${refCode}`;
    doc.info.Producer = "Faida";

    doc.font("Helvetica-Bold").fontSize(17).fillColor("#000000").text(benefit.name);
    doc.font("Helvetica").fontSize(10).fillColor("#444444");
    doc.text(`${isSw ? "Mtoa huduma" : "Provider"}: ${benefit.provider || "—"}`);
    doc.text(`${isSw ? "Msimbo wa kumbukumbu" : "Reference"}: ${refCode}    ${isSw ? "Tarehe" : "Date"}: ${date}`);
    doc.moveDown(0.8);

    doc.font("Helvetica-Bold").fontSize(12).fillColor("#000000").text(isSw ? "Majibu yako" : "Your answers");
    doc.moveDown(0.3);
    for (const [label, value] of pairs) {
      const y = doc.y;
      doc.font("Helvetica").fontSize(10).fillColor("#555555").text(label, 50, y, { width: 180 });
      const labelBottom = doc.y;
      doc.font("Helvetica").fontSize(11).fillColor("#0f2a7a").text(String(value), 240, y, { width: 305 });
      doc.y = Math.max(labelBottom, doc.y) + 4;
      doc.x = 50;
    }

    if (docs.length) {
      doc.moveDown(0.6);
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#000000").text(isSw ? "Nyaraka za kuambatisha" : "Documents to bring");
      doc.font("Helvetica").fontSize(10.5);
      for (const d of docs) doc.text(`[  ]  ${d}`);
    }

    // The chat's next-step text, minus its heading, emoji (the PDF font can't
    // draw them) and its pointer to "the PDF below"
    const howTo = String(nextStep || "")
      .split("\n")
      .filter((line) => !/next step|hatua inayofuata/i.test(line))
      .join("\n")
      .replace(/ \((the PDF below|PDF hapa chini)\)/g, "")
      .replace(/[*_]/g, "")
      .replace(/[^\t\n\x20-\x7e -ÿ–—‘’“”•]/g, "")
      .trim();
    if (howTo) {
      doc.moveDown(0.6);
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#000000").text(isSw ? "Jinsi ya kuomba" : "How to apply");
      doc.font("Helvetica").fontSize(10.5).text(howTo);
    }

    doc.moveDown(1);
    doc.fontSize(10).fillColor("#333333");
    const name = answers.fullName || answers.studentName || "";
    doc.text(
      isSw
        ? `Mimi, ${name || "____________________"}, nathibitisha kwamba taarifa zilizo hapo juu ni za kweli.`
        : `I, ${name || "____________________"}, declare that the information above is true and accurate.`
    );
    doc.moveDown(1.5);
    doc.text(`${isSw ? "Sahihi" : "Signature"}: _________________________     ${isSw ? "Tarehe" : "Date"}: ______________`);

    doc.moveDown(2);
    doc.fontSize(8.5).fillColor("#777777").text(
      isSw
        ? `Imeandaliwa na Faida. Hii si fomu rasmi ya ${benefit.provider || "mtoa huduma"}: nakili majibu haya kwenye fomu au tovuti yao.`
        : `Prepared by Faida. This is not ${benefit.provider || "the provider"}'s official form: copy these answers onto their form or website.`
    );

    doc.end();
    stream.on("finish", () => {
      logger.info({ event: "application_pdf_generated", refCode }, "Application PDF generated");
      resolve(filePath);
    });
    stream.on("error", reject);
  });
}

module.exports = { generateFormPdf, generateApplicationPdf, EXPORT_DIR };
