/**
 * Form map checks
 * ──────────────────────────────────────────────────────────
 * Measures a form map against the form's real geometry (src/forms/geometry.js)
 * before it can go live. Errors block publishing; warnings are reported.
 *
 *   unknown-key     a placement writes an answer no question asks for
 *   bad-option      a tick is for an option the question doesn't offer
 *   unplaced        a question is asked but never written on the form (warning;
 *                   the mapper drops it rather than ask for nothing)
 *   off-page        an answer runs off the page
 *   overlaps-text   an answer would be written over printed text
 *   shared-slot     two different answers land in the same blank
 *   tick-no-box     a tick isn't in a box or brackets (warning)
 *   shrunk          the sample answer only fits in very small text (warning)
 */

const { PDFDocument, StandardFonts } = require("pdf-lib");
const { computeValues, formatValue, fitText, DEFAULT_SIZE } = require("./fill");

const TICK_W = 7.3; // "X" in Helvetica-Bold 11pt
const TICK_H = 8;

function overlap(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 1.5 && h > 1.5 ? { w, h } : null;
}

/** The box an answer will occupy, as drawn by fill.js. */
async function measurer() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  return (p, value) => {
    if (p.tick) {
      const k = (p.size || 11) / 11;
      return { x0: p.x, x1: p.x + TICK_W * k, y0: p.y, y1: p.y + TICK_H * k, size: p.size || 11 };
    }
    const raw = formatValue(value ?? p.default, p.format).replace(/[^\x20-\x7E -ÿ]/g, "");
    if (!raw) return null;
    const { text, size } = fitText(font, raw, p.size || DEFAULT_SIZE, p.maxWidth || 200);
    return { x0: p.x, x1: p.x + font.widthOfTextAtSize(text, size), y0: p.y - size * 0.2, y1: p.y + size * 0.7, size };
  };
}

/**
 * Returns [{ level: "error"|"warn", code, index, message }].
 * `sample` is a full set of fictional answers used to measure text widths.
 */
async function checkSpec(spec, pages, sample) {
  const issues = [];
  const add = (level, code, index, message) => issues.push({ level, code, index, message });
  const questions = new Map(spec.questions.map((q) => [q.key, q]));
  const known = new Set([...questions.keys(), ...Object.keys(spec.computed || {})]);
  const values = computeValues(spec, sample);
  const measure = await measurer();

  spec.placements.forEach((p, i) => {
    const key = p.tick ? p.tick.key : p.key;
    if (!known.has(key)) add("error", "unknown-key", i, `#${i} writes "${key}", which no question asks for`);
    if (p.tick) {
      const q = questions.get(p.tick.key);
      if (q && !(q.options || []).includes(p.tick.equals)) add("error", "bad-option", i, `#${i} ticks "${p.tick.equals}", not an option of ${p.tick.key}`);
    }
  });

  for (const q of spec.questions) {
    const placed = spec.placements.some((p) => (p.tick ? p.tick.key : p.key) === q.key);
    if (!placed) add("warn", "unplaced", null, `Question "${q.key}" isn't written anywhere on the form`);
  }

  const slotUse = new Map();
  spec.placements.forEach((p, i) => {
    const pg = pages[p.page - 1];
    if (!pg) return add("error", "off-page", i, `#${i} is on page ${p.page}, which doesn't exist`);
    // Ticks are checked as if ticked; text with the sample answer
    const box = measure(p, p.tick ? "X" : values[p.key]);
    if (!box) return;
    if (box.x0 < 0 || box.y0 < 0 || box.x1 > pg.width + 0.5 || box.y1 > pg.height) {
      add("error", "off-page", i, `#${i} (${p.tick ? p.tick.equals : p.key}) runs off page ${p.page}`);
    }
    // A tick inside a drawn box or brackets is where it belongs, whatever is printed nearby
    const tickSlot = p.tick && pg.slots.find((s) => (s.kind === "box" || s.kind === "cell") && Math.abs((s.kind === "cell" ? s.x + s.width / 2 : s.x) - (box.x0 + box.x1) / 2) <= Math.max(5, s.width / 2) && Math.abs(s.y - p.y) <= 6);
    // Runs cut out of a longer item have estimated edges: allow a few points
    const hits = tickSlot ? [] : pg.runs.filter((r) => {
      const o = overlap(box, r);
      return o && (!r.estimated || o.w > 4);
    });
    if (hits.length) {
      add("error", "overlaps-text", i, `#${i} (${p.tick ? `${p.tick.key}=${p.tick.equals}` : p.key}) covers printed text "${hits.map((h) => h.text).join(" ").slice(0, 60)}" on page ${p.page}`);
    }
    if (p.tick) {
      if (!tickSlot) add("warn", "tick-no-box", i, `#${i} (${p.tick.key}=${p.tick.equals}) isn't inside a measured box`);
    } else if (box.size < 7) {
      add("warn", "shrunk", i, `#${i} (${p.key}) only fits at ${box.size}pt`);
    }
    if (p.slot) {
      const key = p.tick ? `${p.tick.key}=${p.tick.equals}` : p.key;
      const prev = slotUse.get(p.slot);
      if (prev && prev.key !== key && !(p.tick && prev.tick)) add("error", "shared-slot", i, `#${i} (${key}) and #${prev.index} (${prev.key}) both use ${p.slot}`);
      else slotUse.set(p.slot, { key, index: i, tick: !!p.tick });
    }
  });

  return issues;
}

/**
 * Fixes what can be fixed by measurement alone: an answer that starts on top
 * of its own label moves to just after it. Returns the number of moves.
 */
async function nudgeOffLabels(spec, pages, sample) {
  const values = computeValues(spec, sample);
  const measure = await measurer();
  let moved = 0;
  for (const p of spec.placements) {
    if (p.tick) continue;
    const pg = pages[p.page - 1];
    const box = pg && measure(p, values[p.key]);
    if (!box) continue;
    const label = pg.runs
      .filter((r) => r.x0 < p.x && r.x1 > p.x - 0.5 && overlap(box, r))
      .sort((a, b) => b.x1 - a.x1)[0];
    if (!label) continue;
    const shift = label.x1 + 2 - p.x;
    if (shift <= 0 || shift > 20) continue;
    p.x = Math.round((label.x1 + 2) * 10) / 10;
    if (p.maxWidth) p.maxWidth = Math.round(p.maxWidth - shift);
    moved++;
  }
  return moved;
}

/**
 * "Alive/Dead", "YES/NO" printed as words to circle, with no box: an X can't
 * go there. Every tick for that question becomes the chosen word, written on
 * the blank beside the words (or just after them). Returns the number of
 * questions converted.
 */
async function ticksOverWordsToText(spec, pages) {
  const measure = await measurer();
  const converted = new Map(); // "key|page" → new placement
  for (const p of spec.placements) {
    if (!p.tick) continue;
    const pg = pages[p.page - 1];
    if (!pg) continue;
    const box = measure(p, "X");
    const inSlot = pg.slots.some((s) => (s.kind === "box" || s.kind === "cell") && Math.abs((s.kind === "cell" ? s.x + s.width / 2 : s.x) - (box.x0 + box.x1) / 2) <= Math.max(5, s.width / 2) && Math.abs(s.y - p.y) <= 6);
    if (inSlot) continue;
    const words = pg.runs.find((r) => overlap(box, r));
    const id = `${p.tick.key}|${p.page}`;
    if (!words || converted.has(id)) continue;
    const line = pg.slots
      .filter((s) => s.kind === "line" && Math.abs(s.y - words.y) <= 4 && s.x >= words.x1 - 2 && s.x - words.x1 < 60)
      .sort((a, b) => a.x - b.x)[0];
    converted.set(id, line
      ? { page: p.page, x: line.x, y: line.y, maxWidth: Math.max(20, Math.round(line.width)), slot: line.id, key: p.tick.key, format: "title" }
      : { page: p.page, x: Math.round((words.x1 + 3) * 10) / 10, y: Math.round(words.y * 10) / 10, maxWidth: 40, key: p.tick.key, format: "title" });
  }
  if (!converted.size) return 0;
  spec.placements = spec.placements.filter((p) => !(p.tick && converted.has(`${p.tick.key}|${p.page}`)));
  for (const np of converted.values()) {
    if (!spec.placements.some((p) => p.key === np.key && p.page === np.page)) spec.placements.push(np);
  }
  return converted.size;
}

module.exports = { checkSpec, nudgeOffLabels, ticksOverWordsToText };
