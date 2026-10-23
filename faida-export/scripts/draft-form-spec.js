/**
 * Draft a map for a new official form with Claude
 * ──────────────────────────────────────────────────────────
 * Usage:
 *   node scripts/draft-form-spec.js <form.pdf> <formId> <offerId> "<constituency>" <sourceUrl>
 *
 * Reads the issuing body's PDF, gives Claude the page itself plus every
 * printed label's exact position, and asks for the questions, where each
 * answer goes and what Faida must leave blank. Writes:
 *   forms/<formId>/template.pdf        the official form, unchanged
 *   forms/<formId>/spec.draft.json     the proposed map (NOT live yet)
 *   data/form-previews/<formId>.pdf    the form filled with sample answers
 *
 * Check the preview, fix positions in the draft, then rename it to
 * spec.json to make the form live. See forms/README.md.
 */

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");
const { createAnthropicClient } = require("../src/lib/anthropic-client");
const { fillForm } = require("../src/forms/fill");

const MODEL = process.env.FAIDA_FORMS_MODEL || "claude-sonnet-5-5";
const ROOT = path.join(__dirname, "..");

/** Every text run on every page, grouped into lines, with start/end x. */
async function extractLayout(pdfBytes) {
  const pdfjs = await import(pathToFileURL(path.join(ROOT, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).href);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfBytes), isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { width, height } = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const lines = new Map();
    for (const it of tc.items) {
      if (!it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      const key = [...lines.keys()].find((k) => Math.abs(k - y) <= 3) ?? y;
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push({ x0: Math.round(it.transform[4]), x1: Math.round(it.transform[4] + it.width), text: it.str });
    }
    const text = [...lines.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([y, runs]) => `y=${y}: ` + runs.sort((a, b) => a.x0 - b.x0).map((r) => `[${r.x0}-${r.x1}] ${r.text}`).join("  "))
      .join("\n");
    pages.push({ page: p, width: Math.round(width), height: Math.round(height), text });
  }
  return pages;
}

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const nullableNumber = { anyOf: [{ type: "number" }, { type: "null" }] };
const bilingual = {
  type: "object",
  properties: { en: { type: "string" }, sw: { type: "string" } },
  required: ["en", "sw"],
  additionalProperties: false,
};

const SPEC_TOOL = {
  name: "propose_form_spec",
  description: "Return the proposed map for this official form.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["title", "issuer", "financialYear", "validUntil", "returnTo", "questions", "placements", "leaveBlank", "documents", "sampleAnswers"],
    properties: {
      title: { type: "string" },
      issuer: { type: "string" },
      financialYear: nullableString,
      validUntil: { ...nullableString, description: "Last day the form is accepted (YYYY-MM-DD), from its deadline or financial year end" },
      returnTo: { ...bilingual, description: "Just the office or place, e.g. NG-CDF Kapseret office (Outspan)" },
      questions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "type", "options", "optional", "askIf", "label"],
          properties: {
            key: { type: "string", description: "camelCase; reuse the standard keys where they fit" },
            type: { type: "string", enum: ["text", "choice", "money", "number", "phone", "kenyanId", "date"] },
            options: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
            optional: { type: "boolean" },
            askIf: nullableString,
            label: bilingual,
          },
        },
      },
      placements: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["page", "x", "y", "key", "tickKey", "tickEquals", "maxWidth", "format"],
          properties: {
            page: { type: "integer" },
            x: { type: "number" },
            y: { type: "number" },
            key: { ...nullableString, description: "answer to write here (null for a tick)" },
            tickKey: { ...nullableString, description: "for tick boxes: the choice question" },
            tickEquals: { ...nullableString, description: "for tick boxes: the option that gets the X" },
            maxWidth: nullableNumber,
            format: { anyOf: [{ type: "string", enum: ["money", "upper", "title"] }, { type: "null" }] },
          },
        },
      },
      leaveBlank: { type: "array", items: bilingual, description: "What Faida can't fill and who completes it" },
      documents: { type: "array", items: bilingual, description: "Documents the form says to attach" },
      sampleAnswers: {
        type: "array",
        description: "Realistic fictional answers for a preview, one per question key",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "value"],
          properties: { key: { type: "string" }, value: { type: "string" } },
        },
      },
    },
  },
};

const INSTRUCTIONS = `You are mapping an official Kenyan application form so Faida can fill it for applicants over WhatsApp.

You get the PDF and, for each page, every printed text run with its exact position in PDF points (origin bottom-left; y is the text baseline; [x0-x1] is where the run starts and ends).

Produce:
1. questions: everything the APPLICANT can answer, in the order they appear, as short friendly questions in English and natural everyday Kiswahili. Reuse these standard keys where they fit: studentName, gender (choice male/female), dateOfBirth, schoolName, admissionNumber, yearOfStudy, schoolCategory, nemisNumber, schoolCode, totalFees, feesPaid, subCounty, ward, location, subLocation, village, parentName, parentId (kenyanId), parentPhone (phone), fatherName, fatherAlive (choice alive/dead), motherName, motherAlive, guardianName, guardianRelation, guardianOccupation, disability, poorHousehold (choice yes/no), paidBy, siblingsCount, prevNgcdf, incomeFather, incomeMother. Choice options are plain lowercase words ("single parent", not "singleParent"). Mark things applicants may not know as optional. Use askIf ("key" or "key=value") for follow-ups that only apply sometimes. Skip anything for officials, schools, chiefs or committees.
2. placements: where each answer is written. x = just after the label's end (x1 + 3) or at the start of the blank line or box; y = the label's baseline + 1. maxWidth = space available before the next label or the page margin. For tick boxes and "( )" choices, one placement per option with tickKey/tickEquals, positioned inside the box or brackets. If the same answer appears in several places (e.g. a name repeated in a declaration), place it each time. Use format "money" for amounts.
3. leaveBlank: each part Faida must NOT fill (signatures, stamps, chief/school/committee sections), saying who completes it.
4. documents: attachments the form asks for.
5. sampleAnswers: fictional but realistic values for every question, for a preview.

Be precise with coordinates: they decide whether text lands on the line.`;

async function main() {
  const [pdfPath, formId, offerId, place, sourceUrl] = process.argv.slice(2);
  if (!pdfPath || !formId || !offerId || !place) {
    console.error('Usage: node scripts/draft-form-spec.js <form.pdf> <formId> <offerId> "<constituency>" <sourceUrl>');
    process.exit(1);
  }

  const pdfBytes = fs.readFileSync(pdfPath);
  const layout = await extractLayout(pdfBytes);
  const layoutText = layout.map((p) => `### Page ${p.page} (${p.width}x${p.height})\n${p.text}`).join("\n\n");

  console.log(`Asking ${MODEL} to map ${path.basename(pdfPath)} (${layout.length} pages)…`);
  const client = createAnthropicClient();
  const messages = [
    {
      role: "user",
      content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBytes.toString("base64") } },
        { type: "text", text: `${INSTRUCTIONS}\n\nThe form is for "${place}". Text positions:\n\n${layoutText}\n\nCall propose_form_spec with your map.` },
      ],
    },
  ];
  const stream = client.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    output_config: { effort: "high" },
    tools: [SPEC_TOOL],
    tool_choice: { type: "auto" },
    messages,
  });
  const response = await stream.finalMessage();
  const call = response.content.find((b) => b.type === "tool_use" && b.name === "propose_form_spec");
  if (!call) throw new Error(`No map returned (stop_reason: ${response.stop_reason})`);
  const draft = call.input;

  const dir = path.join(ROOT, "forms", formId);
  fs.mkdirSync(dir, { recursive: true });
  const templatePath = path.join(dir, "template.pdf");
  fs.writeFileSync(templatePath, pdfBytes);

  const spec = {
    id: formId,
    title: draft.title,
    issuer: draft.issuer,
    offerIds: [offerId],
    scope: { constituency: place },
    financialYear: draft.financialYear,
    validUntil: draft.validUntil,
    source: {
      url: sourceUrl || null,
      fetchedAt: new Date().toISOString().slice(0, 10),
      sha256: crypto.createHash("sha256").update(pdfBytes).digest("hex"),
    },
    returnTo: draft.returnTo,
    questions: draft.questions.map(({ options, askIf, optional, ...q }) => ({
      ...q,
      ...(options ? { options } : {}),
      ...(optional ? { optional: true } : {}),
      ...(askIf ? { askIf } : {}),
    })),
    computed: draft.questions.some((q) => q.key === "totalFees") && draft.questions.some((q) => q.key === "feesPaid")
      ? { balance: "totalFees - feesPaid" }
      : {},
    placements: draft.placements.map((p) => ({
      page: p.page,
      x: Math.round(p.x),
      y: Math.round(p.y),
      ...(p.tickKey ? { tick: { key: p.tickKey, equals: p.tickEquals } } : { key: p.key }),
      ...(p.maxWidth ? { maxWidth: Math.round(p.maxWidth) } : {}),
      ...(p.format ? { format: p.format } : {}),
    })),
    leaveBlank: draft.leaveBlank,
    documents: draft.documents,
  };
  fs.writeFileSync(path.join(dir, "spec.draft.json"), JSON.stringify(spec, null, 2) + "\n");

  const sample = Object.fromEntries(draft.sampleAnswers.map((a) => [a.key, a.value]));
  const preview = await fillForm({ ...spec, templatePath }, sample, { refCode: "PREVIEW" });
  const previewDir = path.join(ROOT, "data", "form-previews");
  fs.mkdirSync(previewDir, { recursive: true });
  const previewPath = path.join(previewDir, `${formId}.pdf`);
  fs.renameSync(preview.path, previewPath);

  console.log(`Draft:   forms/${formId}/spec.draft.json (${spec.questions.length} questions, ${spec.placements.length} placements)`);
  console.log(`Preview: data/form-previews/${formId}.pdf`);
  console.log("Check the preview, fix positions, then rename the draft to spec.json.");
}

main().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
