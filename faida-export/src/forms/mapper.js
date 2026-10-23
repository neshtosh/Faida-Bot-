/**
 * Automatic form mapping
 * ──────────────────────────────────────────────────────────
 * Turns an official PDF into a live form map with no one placing anything
 * by hand:
 *
 *   1. measure   geometry.js finds every blank on the form (dotted lines,
 *                underlines, boxes, brackets, empty table cells) with exact
 *                positions, and gives each one an id.
 *   2. draft     Claude reads the form and says which question goes in
 *                which blank. Positions come from the measured blank, not
 *                from Claude's estimate.
 *   3. check     checks.js measures the map against the page: nothing on
 *                top of printed text, every required question placed, every
 *                tick in a box. Answers sitting on their own label are
 *                moved off it automatically.
 *   4. review    the form is filled with fictional answers, rendered, and
 *                Claude looks at the pages and corrects anything that's off.
 *                Steps 3–4 repeat up to MAX_ROUNDS times.
 *   5. publish   clean checks + a confident visual pass → spec.json (live).
 *                Anything else → spec.draft.json and mapping.json for a
 *                person to approve.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { analyseForm, describePage, renderPages } = require("./geometry");
const { checkSpec, nudgeOffLabels, ticksOverWordsToText } = require("./checks");
const { fillForm, computeValues } = require("./fill");
const { FORMS_DIR } = require("./registry");

const MODEL = process.env.FAIDA_FORMS_MODEL || "claude-sonnet-5-5";
const MAX_ROUNDS = 3;
const MIN_CONFIDENCE = 0.8;
const RENDER_SCALE = 1.6;
const TICK_W = 7.3;

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const nullableNumber = { anyOf: [{ type: "number" }, { type: "null" }] };
const bilingual = {
  type: "object",
  properties: { en: { type: "string" }, sw: { type: "string" } },
  required: ["en", "sw"],
  additionalProperties: false,
};

const DRAFT_TOOL = {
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
          required: ["slot", "page", "x", "y", "maxWidth", "key", "tickKey", "tickEquals", "format"],
          properties: {
            slot: { ...nullableString, description: "id of the measured blank this goes in, e.g. p2-14" },
            page: { type: "integer" },
            x: { ...nullableNumber, description: "only when no slot fits" },
            y: { ...nullableNumber, description: "only when no slot fits (baseline)" },
            maxWidth: { ...nullableNumber, description: "only when no slot fits" },
            key: { ...nullableString, description: "answer to write here (null for a tick)" },
            tickKey: { ...nullableString, description: "for tick boxes: the choice question" },
            tickEquals: { ...nullableString, description: "for tick boxes: the option that gets the X" },
            format: { anyOf: [{ type: "string", enum: ["money", "upper", "title"] }, { type: "null" }] },
          },
        },
      },
      leaveBlank: { type: "array", items: bilingual, description: "What Faida can't fill and who completes it" },
      documents: { type: "array", items: bilingual, description: "Documents the form says to attach" },
      sampleAnswers: {
        type: "array",
        description: "Realistic fictional answers for a preview, one per question key; use full-length values (long names, full school names) so space problems show",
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

const REVIEW_TOOL = {
  name: "review_filled_form",
  description: "Report whether the filled form is correct, and how to fix each problem.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["verdict", "confidence", "fixes", "missing", "additions", "notes"],
    properties: {
      verdict: { type: "string", enum: ["pass", "needs_fixes", "unusable"] },
      confidence: { type: "number", description: "0 to 1: how sure you are the filled form would be accepted as correctly filled" },
      fixes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["index", "problem", "slot", "dx", "dy", "remove", "asText"],
          properties: {
            index: { type: "integer", description: "placement number (#)" },
            problem: { type: "string" },
            slot: { ...nullableString, description: "move it to this measured blank instead" },
            dx: { ...nullableNumber, description: "or shift right by this many PDF points (negative = left)" },
            dy: { ...nullableNumber, description: "or shift UP by this many PDF points (negative = down)" },
            remove: { type: "boolean", description: "true if this answer shouldn't be on the form at all" },
            asText: { type: "boolean", description: "for a tick drawn over printed words (\"Alive/Dead\"): write the chosen word in `slot` instead of ticking" },
          },
        },
      },
      missing: { type: "array", items: { type: "string" }, description: "applicant blanks still empty (label and page), i.e. not mapped to any question" },
      additions: {
        type: "array",
        description: "for each missing blank you can map: a question for it and the slot it's written in",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["slot", "key", "type", "options", "label", "sampleValue"],
          properties: {
            slot: { type: "string" },
            key: { type: "string", description: "camelCase; an existing question's key if that question's answer belongs here too" },
            type: { type: "string", enum: ["text", "choice", "money", "number", "phone", "kenyanId", "date"] },
            options: { anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }] },
            label: bilingual,
            sampleValue: { type: "string" },
          },
        },
      },
      notes: { type: "string" },
    },
  },
};

const STANDARD_KEYS = "studentName, gender (choice male/female), dateOfBirth, schoolName, admissionNumber, yearOfStudy, schoolCategory, nemisNumber, schoolCode, totalFees, feesPaid, subCounty, ward, location, subLocation, village, parentName, parentId (kenyanId), parentPhone (phone), fatherName, fatherAlive (choice alive/dead), motherName, motherAlive, guardianName, guardianRelation, guardianOccupation, disability, poorHousehold (choice yes/no), paidBy, siblingsCount, prevNgcdf, incomeFather, incomeMother";

const DRAFT_INSTRUCTIONS = `You are mapping an official Kenyan application form so Faida can fill it for applicants over WhatsApp.

You get the PDF and, per page:
- every printed text run with its position in PDF points (origin bottom-left; y is the baseline; [x0-x1] is where it starts and ends)
- every measured BLANK on the page: dotted/underscored lines, drawn underlines, tick boxes and brackets, empty table cells. Each has an id (e.g. p2-14), a kind, and its writing position.

Produce:
1. questions: everything the APPLICANT can answer, in the order they appear, as short friendly questions in English and natural everyday Kiswahili. Reuse these standard keys where they fit: ${STANDARD_KEYS}. Choice options are plain lowercase words ("single parent", not "singleParent"). Mark things applicants may not know as optional. Use askIf ("key" or "key=value") for follow-ups that only apply sometimes. Skip anything for officials, schools, chiefs or committees.
2. placements: for each answer, the slot id of the blank it is written in: the blank right after its label on the same line, or in a table the empty cell in that row and column. For ticks, one placement per option with tickKey/tickEquals, in the box/brackets/short blank that belongs to that option (usually right before or after the option's word). If the same answer appears in several places (e.g. a name repeated in a declaration), place it each time. Never put two different answers in one slot. Only if no measured blank fits, set slot null and give x/y/maxWidth yourself. Where a choice is printed as words to circle or strike out with no box (e.g. "Alive/Dead", "YES/NO"), don't tick over the words: write the chosen word in the blank beside them (a key placement, format "title"); if there's no blank, put the X just after the right word, never on it. format "money" for amounts; "upper" when the form asks for capital letters. The fee balance is worked out from totalFees and feesPaid: don't ask for it, place the key "balance".
3. leaveBlank: each part Faida must NOT fill (signatures, stamps, chief/school/committee sections), saying who completes it.
4. documents: attachments the form asks for.
5. sampleAnswers: fictional but realistic values for every question, at realistic full length.
6. validUntil from the stated deadline (or the end of the financial year if none). returnTo is just the office name.`;

const REVIEW_INSTRUCTIONS = `You are checking an official Kenyan form that Faida filled in automatically with fictional sample answers, before it's given to real applicants. The answers are in dark blue; everything else is the printed form.

The images are the filled pages at ${RENDER_SCALE}x scale (1 PDF point = ${RENDER_SCALE} pixels; image y runs downward, PDF y runs upward from the bottom).

Check every numbered placement:
- it's on the right blank for its label (not the neighbouring field's)
- it sits on its line or inside its box/cell, not on top of printed text, not floating far above or below
- ticks (X) are inside the box/brackets of the right option
- nothing runs off the page or into the next field

Then list in "missing" every blank the APPLICANT should fill that is still empty. Every mapped answer has a sample value, so an empty applicant blank means nothing was mapped to it: list it even if you think the sample just lacks a value. Leave out signatures, dates of signing, and anything for officials, schools or chiefs. For each missing blank you can, add it in "additions": a short friendly question (English and natural Kiswahili), the slot it's written in, and a fictional sample answer.

For each problem give a fix: preferably the slot id of the correct blank; otherwise dx/dy in PDF points (dy positive = up); or remove. A tick drawn over printed choice words ("Alive/Dead", "YES/NO") should become asText with the slot of the blank beside the words. Verdict "pass" only if the form would be accepted as neatly and correctly filled. Be strict: a wrong field is worse than a slightly misaligned one. Don't remove a placement only because this sample leaves it empty (e.g. an "other" answer); other applicants will need it.`;

/** Placement in the map's final form, positioned on its measured blank. */
function resolvePlacement(raw, slotsById) {
  const slot = raw.slot ? slotsById.get(raw.slot) : null;
  const tick = raw.tickKey ? { key: raw.tickKey, equals: raw.tickEquals } : null;
  const out = { page: slot ? slot.page : raw.page };
  if (slot) {
    if (tick) {
      const cx = slot.kind === "cell" || slot.kind === "line" ? slot.x + slot.width / 2 : slot.x;
      // Tight "( )" brackets: a smaller X that fits between them
      const size = slot.kind === "box" && slot.width < 9 ? 8 : null;
      out.x = round(cx - (size ? (TICK_W * size) / 11 : TICK_W) / 2);
      out.y = round(slot.y + (size ? 0.5 : 0));
      if (size) out.size = size;
    } else {
      out.x = round(slot.x);
      out.y = round(slot.y);
      out.maxWidth = Math.max(20, Math.round(slot.width));
    }
    out.slot = slot.id;
  } else {
    out.x = round(raw.x ?? 0);
    out.y = round(raw.y ?? 0);
    if (!tick && raw.maxWidth) out.maxWidth = Math.round(raw.maxWidth);
  }
  if (tick) out.tick = tick;
  else out.key = raw.key;
  if (raw.format) out.format = raw.format;
  return out;
}

const round = (n) => Math.round(n * 10) / 10;

/** A sample answer for every question, so every placement gets measured. */
function completeSample(spec, sample) {
  const out = { ...sample };
  for (const q of spec.questions) {
    if (out[q.key]) continue;
    out[q.key] = { choice: (q.options || [])[0], money: "45000", number: "3", phone: "0712345678", kenyanId: "12345678", date: "14/03/2009" }[q.type] || "Wanjiru Akinyi Otieno";
  }
  return out;
}

function addUsage(total, usage) {
  if (!usage) return;
  for (const k of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]) {
    total[k] = (total[k] || 0) + (usage[k] || 0);
  }
}

async function draft(client, pdfBytes, pages, place, usage) {
  const layout = pages
    .map((pg) => {
      const d = describePage(pg);
      return `### Page ${pg.page} (${Math.round(pg.width)}x${Math.round(pg.height)})\nPrinted text:\n${d.text}\n\nBlanks:\n${d.slots || "(none measured)"}`;
    })
    .join("\n\n");
  const response = await client.messages
    .stream({
      model: MODEL,
      max_tokens: 64000,
      output_config: { effort: "high" },
      tools: [DRAFT_TOOL],
      tool_choice: { type: "auto" },
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBytes.toString("base64") } },
            { type: "text", text: `${DRAFT_INSTRUCTIONS}\n\nThe form is for "${place}".\n\n${layout}\n\nCall propose_form_spec with your map.` },
          ],
        },
      ],
    })
    .finalMessage();
  addUsage(usage, response.usage);
  const call = response.content.find((b) => b.type === "tool_use" && b.name === "propose_form_spec");
  if (!call) throw new Error(`No map returned (stop_reason: ${response.stop_reason})`);
  return call.input;
}

async function review(client, spec, sample, pages, issues, usage) {
  const { bytes } = await fillForm(spec, sample, { refCode: "PREVIEW", bytesOnly: true });
  const used = [...new Set(spec.placements.map((p) => p.page))].sort((a, b) => a - b);
  const images = await renderPages(Buffer.from(bytes), { scale: RENDER_SCALE, pages: used });
  const values = computeValues(spec, sample); // includes worked-out values like balance
  const listing = spec.placements
    .map((p, i) => {
      const what = p.tick ? `tick ${p.tick.key}=${p.tick.equals}${sample[p.tick.key] === p.tick.equals ? " (ticked)" : " (not ticked in this sample)"}` : `${p.key} = "${values[p.key] ?? ""}"`;
      return `#${i} page ${p.page}: ${what} at x=${p.x} y=${p.y}${p.slot ? ` [${p.slot}]` : ""}`;
    })
    .join("\n");
  const blanks = pages
    .filter((pg) => used.includes(pg.page))
    .map((pg) => `### Page ${pg.page} blanks\n${describePage(pg).slots}`)
    .join("\n\n");
  const content = [];
  for (const img of images) {
    content.push({ type: "text", text: `Page ${img.page}:` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: img.png.toString("base64") } });
  }
  const measured = issues.length ? issues.map((i) => `- ${i.level}: ${i.message}`).join("\n") : "(none)";
  content.push({
    type: "text",
    text: `${REVIEW_INSTRUCTIONS}\n\nPlacements:\n${listing}\n\nProblems the measurements already found:\n${measured}\n\n${blanks}\n\nCall review_filled_form.`,
  });
  const response = await client.messages
    .stream({
      model: MODEL,
      max_tokens: 32000,
      output_config: { effort: "high" },
      tools: [REVIEW_TOOL],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content }],
    })
    .finalMessage();
  addUsage(usage, response.usage);
  const call = response.content.find((b) => b.type === "tool_use" && b.name === "review_filled_form");
  if (!call) throw new Error(`No review returned (stop_reason: ${response.stop_reason})`);
  return { ...call.input, previewBytes: bytes };
}

function applyFixes(spec, fixes, slotsById) {
  const remove = new Set();
  const added = [];
  let applied = 0;
  for (const f of fixes) {
    const p = spec.placements[f.index];
    if (!p) continue;
    if (f.remove) { remove.add(f.index); applied++; continue; }
    if (f.asText && p.tick && f.slot && slotsById.has(f.slot)) {
      // Every tick for this question becomes one written answer
      const key = p.tick.key;
      spec.placements.forEach((q, i) => { if (q.tick?.key === key && q.page === p.page) remove.add(i); });
      if (!added.some((a) => a.key === key && a.slot === f.slot)) added.push(resolvePlacement({ slot: f.slot, key, format: "title" }, slotsById));
      applied++;
      continue;
    }
    if (f.slot && slotsById.has(f.slot)) {
      const raw = { slot: f.slot, key: p.key, tickKey: p.tick?.key, tickEquals: p.tick?.equals, format: p.format };
      spec.placements[f.index] = resolvePlacement(raw, slotsById);
      applied++;
    } else if (f.dx || f.dy) {
      p.x = round(p.x + (f.dx || 0));
      p.y = round(p.y + (f.dy || 0));
      delete p.slot;
      applied++;
    }
  }
  spec.placements = spec.placements.filter((_, i) => !remove.has(i)).concat(added);
  return applied;
}

/** Blanks the review found unmapped: add their questions and placements. */
function addQuestions(spec, sample, additions, slotsById) {
  for (const a of additions) {
    if (!slotsById.has(a.slot)) continue;
    if (spec.placements.some((p) => p.slot === a.slot)) continue;
    if (!spec.questions.some((q) => q.key === a.key)) {
      // Added late, so applicants may skip it
      spec.questions.push({ key: a.key, type: a.type, label: a.label, ...(a.options ? { options: a.options } : {}), optional: true });
    }
    if (!sample[a.key]) sample[a.key] = a.sampleValue;
    spec.placements.push(resolvePlacement({ slot: a.slot, key: a.key, format: a.type === "money" ? "money" : null }, slotsById));
  }
}

/**
 * Maps a form end to end. Returns { status: "live"|"needs-review", spec,
 * report, dir }. Writes forms/<formId>/ (or under opts.formsDir).
 */
async function mapForm({ client, pdfBytes, formId, offerId, place, sourceUrl, formsDir = FORMS_DIR, previewDir, log = () => {} }) {
  const usage = {};
  const pages = await analyseForm(pdfBytes);
  const slotsById = new Map(pages.flatMap((pg) => pg.slots.map((s) => [s.id, s])));
  const textRuns = pages.reduce((n, pg) => n + pg.runs.length, 0);
  // A scan has no text layer: positions can't be measured, so a person always checks it
  const scanned = textRuns < 10 * pages.length;
  log(`Measured ${pages.length} pages: ${slotsById.size} blanks${scanned ? " (looks scanned)" : ""}`);

  log(`Drafting with ${MODEL}…`);
  const d = await draft(client, pdfBytes, pages, place, usage);
  const spec = {
    id: formId,
    title: d.title,
    issuer: d.issuer,
    offerIds: [offerId],
    scope: { constituency: place },
    financialYear: d.financialYear,
    validUntil: d.validUntil,
    source: {
      url: sourceUrl || null,
      fetchedAt: new Date().toISOString().slice(0, 10),
      sha256: crypto.createHash("sha256").update(pdfBytes).digest("hex"),
    },
    returnTo: d.returnTo,
    questions: d.questions.map(({ options, askIf, optional, ...q }) => ({
      ...q,
      ...(options ? { options } : {}),
      ...(optional ? { optional: true } : {}),
      ...(askIf ? { askIf } : {}),
    })),
    computed: d.questions.some((q) => q.key === "totalFees") && d.questions.some((q) => q.key === "feesPaid") ? { balance: "totalFees - feesPaid" } : {},
    placements: d.placements.map((p) => resolvePlacement(p, slotsById)),
    leaveBlank: d.leaveBlank,
    documents: d.documents,
  };
  const sample = completeSample(spec, Object.fromEntries(d.sampleAnswers.map((a) => [a.key, a.value])));
  log(`Draft: ${spec.questions.length} questions, ${spec.placements.length} placements (${spec.placements.filter((p) => p.slot).length} on measured blanks)`);

  const dir = path.join(formsDir, formId);
  fs.mkdirSync(dir, { recursive: true });
  spec.templatePath = path.join(dir, "template.pdf");
  fs.writeFileSync(spec.templatePath, pdfBytes);

  const rounds = [];
  let issues = [];
  let last = null;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const nudged = (await ticksOverWordsToText(spec, pages)) + (await nudgeOffLabels(spec, pages, sample));
    issues = await checkSpec(spec, pages, sample);
    last = await review(client, spec, sample, pages, issues, usage);
    const errors = issues.filter((i) => i.level === "error").length;
    rounds.push({ round, nudged, errors, warnings: issues.length - errors, verdict: last.verdict, confidence: last.confidence, fixes: last.fixes.map(({ index, problem }) => ({ index, problem })), missing: last.missing, added: (last.additions || []).map((a) => `${a.key} → ${a.slot}`), notes: last.notes });
    log(`Round ${round}: ${errors} measured errors, review "${last.verdict}" (${Math.round(last.confidence * 100)}%), ${last.fixes.length} fixes, ${(last.additions || []).length} added${nudged ? `, ${nudged} fixed by measurement` : ""}`);
    if (last.verdict === "unusable") break;
    const additions = last.additions || [];
    if (last.verdict === "pass" && errors === 0 && !last.fixes.length && !additions.length) break;
    if (!last.fixes.length && !additions.length) break;
    applyFixes(spec, last.fixes, slotsById);
    addQuestions(spec, sample, additions, slotsById);
    if (round === MAX_ROUNDS) {
      // Fixes from the last review haven't been checked yet
      await ticksOverWordsToText(spec, pages);
      await nudgeOffLabels(spec, pages, sample);
      issues = await checkSpec(spec, pages, sample);
      last = { ...last, verdict: "needs_fixes" };
    }
  }

  // A question with nowhere to write its answer isn't worth asking. (A
  // blank on the form that nothing fills is caught by the review's "missing".)
  const placedKeys = new Set(spec.placements.map((p) => (p.tick ? p.tick.key : p.key)));
  const usedInComputed = Object.values(spec.computed || {}).join(" ");
  const dropped = spec.questions.filter((q) => !placedKeys.has(q.key) && !usedInComputed.includes(q.key)).map((q) => q.key);
  if (dropped.length) {
    spec.questions = spec.questions.filter((q) => !dropped.includes(q.key));
    issues = await checkSpec(spec, pages, sample);
    log(`Dropped questions with no blank on the form: ${dropped.join(", ")}`);
  }

  const errors = issues.filter((i) => i.level === "error");
  const missing = last.missing || [];
  const live = !scanned && errors.length === 0 && !missing.length && last.verdict === "pass" && last.confidence >= MIN_CONFIDENCE;
  const status = live ? "live" : "needs-review";
  const reasons = [
    ...(scanned ? ["The form looks scanned, so positions couldn't be measured"] : []),
    ...errors.map((e) => e.message),
    ...missing.map((m) => `Not filled by any answer: ${m}`),
    ...(last.verdict !== "pass" ? [`Visual review: ${last.verdict}`] : []),
    ...(last.verdict === "pass" && last.confidence < MIN_CONFIDENCE ? [`Visual review confidence ${Math.round(last.confidence * 100)}%`] : []),
  ];

  delete spec.templatePath;
  const specFile = live ? "spec.json" : "spec.draft.json";
  fs.writeFileSync(path.join(dir, specFile), JSON.stringify(spec, null, 2) + "\n");
  if (live && fs.existsSync(path.join(dir, "spec.draft.json"))) fs.unlinkSync(path.join(dir, "spec.draft.json"));

  const report = {
    formId,
    status,
    reasons,
    model: MODEL,
    mappedAt: new Date().toISOString(),
    blanksMeasured: slotsById.size,
    rounds,
    warnings: issues.filter((i) => i.level === "warn").map((i) => i.message),
    droppedQuestions: dropped,
    missing: last.missing,
    sampleAnswers: sample,
    usage,
  };
  fs.writeFileSync(path.join(dir, "mapping.json"), JSON.stringify(report, null, 2) + "\n");

  let previewPath = null;
  if (previewDir) {
    const { bytes } = await fillForm({ ...spec, templatePath: path.join(dir, "template.pdf") }, sample, { refCode: "PREVIEW", bytesOnly: true });
    fs.mkdirSync(previewDir, { recursive: true });
    previewPath = path.join(previewDir, `${formId}.pdf`);
    fs.writeFileSync(previewPath, bytes);
  }
  return { status, spec, report, dir, previewPath };
}

/** A person approves a held map: the draft becomes the live spec. */
function approveForm(formId, { formsDir = FORMS_DIR, by = "admin" } = {}) {
  const dir = path.join(formsDir, formId);
  const draftPath = path.join(dir, "spec.draft.json");
  if (!fs.existsSync(draftPath)) throw new Error(`No draft waiting for ${formId}`);
  fs.renameSync(draftPath, path.join(dir, "spec.json"));
  const reportPath = path.join(dir, "mapping.json");
  if (fs.existsSync(reportPath)) {
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    report.status = "live";
    report.approvedBy = by;
    report.approvedAt = new Date().toISOString();
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  }
}

module.exports = { mapForm, approveForm, resolvePlacement };
