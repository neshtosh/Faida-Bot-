/**
 * Form geometry
 * ──────────────────────────────────────────────────────────
 * Reads where things actually are on an official PDF so answers can be
 * placed by measurement instead of by estimate:
 *   - text runs (printed labels), with their boxes
 *   - drawn lines (underlines, table rules) and small boxes (tick boxes)
 *   - "slots": the blanks an applicant writes in — dotted or underscored
 *     runs of text, drawn underlines, tick boxes, "( )" brackets and
 *     empty table cells — each with an id, a writing baseline and a width.
 *
 * All coordinates are PDF points from the bottom-left of the page.
 */

const path = require("path");
const { pathToFileURL } = require("url");

const ROOT = path.join(__dirname, "..", "..");

let pdfjsPromise = null;
function loadPdfjs() {
  pdfjsPromise ||= import(pathToFileURL(path.join(ROOT, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).href);
  return pdfjsPromise;
}

async function openPdf(bytes) {
  const pdfjs = await loadPdfjs();
  return pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    verbosity: 0,
    // Needed to draw the standard fonts (Faida writes answers in Helvetica)
    standardFontDataUrl: path.join(ROOT, "node_modules/pdfjs-dist/standard_fonts").split(path.sep).join("/") + "/",
  }).promise;
}

const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Straight horizontal/vertical segments and rectangles drawn on a page. */
async function extractShapes(page, OPS) {
  const ops = await page.getOperatorList();
  const segs = [];
  const rects = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.constructPath) {
      const paintOp = args[0];
      const data = args[1]?.[0];
      if (!data || typeof data.length !== "number") continue;
      const filled = paintOp === OPS.fill || paintOp === OPS.eoFill || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke;
      // Walk the path into subpaths of points
      const subpaths = [];
      let cur = null;
      for (let k = 0; k < data.length;) {
        const op = data[k++];
        if (op === 0) { cur = [apply(ctm, data[k++], data[k++])]; subpaths.push(cur); }
        else if (op === 1) { cur?.push(apply(ctm, data[k++], data[k++])); }
        else if (op === 2) { k += 4; cur?.push(apply(ctm, data[k++], data[k++])); }
        else if (op === 3) { if (cur?.length) cur.push(cur[0]); }
        else break;
      }
      for (const pts of subpaths) {
        if (pts.length < 2) continue;
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
        const w = box.x1 - box.x0;
        const h = box.y1 - box.y0;
        // A filled thin rectangle is a rule, same as a stroked line
        if (filled && h < 2.5 && w > 8) { segs.push({ dir: "h", x0: box.x0, x1: box.x1, y: (box.y0 + box.y1) / 2 }); continue; }
        if (filled && w < 2.5 && h > 8) { segs.push({ dir: "v", y0: box.y0, y1: box.y1, x: (box.x0 + box.x1) / 2 }); continue; }
        if (pts.length >= 4 && w > 2.5 && h > 2.5) { rects.push(box); }
        for (let k = 1; k < pts.length; k++) {
          const [ax, ay] = pts[k - 1];
          const [bx, by] = pts[k];
          if (Math.abs(ay - by) < 0.5 && Math.abs(ax - bx) > 8) segs.push({ dir: "h", x0: Math.min(ax, bx), x1: Math.max(ax, bx), y: ay });
          else if (Math.abs(ax - bx) < 0.5 && Math.abs(ay - by) > 8) segs.push({ dir: "v", y0: Math.min(ay, by), y1: Math.max(ay, by), x: ax });
        }
      }
    }
  }
  return { segs: mergeSegments(segs), rects };
}

/** Joins collinear touching segments (tables are often drawn cell by cell). */
function mergeSegments(segs) {
  const out = [];
  const hs = segs.filter((s) => s.dir === "h").sort((a, b) => a.y - b.y || a.x0 - b.x0);
  for (const s of hs) {
    const last = out.find((o) => o.dir === "h" && Math.abs(o.y - s.y) < 0.8 && s.x0 <= o.x1 + 1.5 && s.x1 >= o.x0 - 1.5);
    if (last) { last.x0 = Math.min(last.x0, s.x0); last.x1 = Math.max(last.x1, s.x1); }
    else out.push({ ...s });
  }
  const vs = segs.filter((s) => s.dir === "v").sort((a, b) => a.x - b.x || a.y0 - b.y0);
  for (const s of vs) {
    const last = out.find((o) => o.dir === "v" && Math.abs(o.x - s.x) < 0.8 && s.y0 <= o.y1 + 1.5 && s.y1 >= o.y0 - 1.5);
    if (last) { last.y0 = Math.min(last.y0, s.y0); last.y1 = Math.max(last.y1, s.y1); }
    else out.push({ ...s });
  }
  return out;
}

const BLANK_RUN = /[._…]{4,}|_{2,}/g;
const BRACKETS = /\([\s_.…]{0,14}\)|\[[\s_.…]{0,14}\]/g;
const BOX_GLYPHS = /[□☐▢❑]/g;

/**
 * Relative glyph widths (Helvetica's), used to split one text item into its
 * label and its dotted blank: "Name ……… Address ………" is often a single item.
 */
async function glyphWidths() {
  const { PDFDocument, StandardFonts } = require("pdf-lib");
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const cache = new Map();
  return (ch) => {
    if (!cache.has(ch)) {
      let w = 0.5;
      try { w = font.widthOfTextAtSize(ch, 1) || 0.5; } catch { /* not in WinAnsi */ }
      cache.set(ch, w);
    }
    return cache.get(ch);
  };
}

/** Text runs with boxes, plus blanks that are typed into the text itself. */
function readText(items, widthOf) {
  const runs = [];
  const textSlots = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const [a, b, , d, e, f] = it.transform;
    if (Math.abs(b) > 0.01) continue; // rotated text: ignore
    const size = Math.abs(d) || Math.abs(a) || it.height || 10;
    const x0 = e;
    const x1 = e + it.width;
    // x at character index, sharing the item's real width by glyph width
    const chars = it.str.split(""); // UTF-16 units, matching regex indexes
    const cum = [0];
    for (const ch of chars) cum.push(cum[cum.length - 1] + widthOf(ch));
    const scale = cum[cum.length - 1] ? it.width / cum[cum.length - 1] : 0;
    const at = (idx) => x0 + cum[Math.min(idx, chars.length)] * scale;

    // Split the run into printed text and typed blanks (dots/underscores)
    let last = 0;
    const pieces = [];
    for (const m of it.str.matchAll(BLANK_RUN)) {
      if (m.index > last) pieces.push({ text: it.str.slice(last, m.index), from: last, to: m.index });
      textSlots.push({ kind: "dots", x0: at(m.index), x1: at(m.index + m[0].length), y: f, size });
      last = m.index + m[0].length;
    }
    if (last < it.str.length) pieces.push({ text: it.str.slice(last), from: last, to: it.str.length });
    for (const p of pieces) {
      if (!p.text.trim()) continue;
      const lead = p.text.length - p.text.trimStart().length;
      const trail = p.text.length - p.text.trimEnd().length;
      const text = p.text.trim();
      if (/^[^\p{L}\p{N}([]+$/u.test(text) && !/[)\]]/.test(text)) continue; // stray "_", ":", "-"
      // x of a run cut out of a longer item is estimated from glyph widths
      runs.push({ text, x0: at(p.from + lead), x1: at(p.to - trail), y: f, y0: f - size * 0.22, y1: f + size * 0.75, size, estimated: pieces.length > 1 });
    }
    for (const m of it.str.matchAll(BRACKETS)) {
      textSlots.push({ kind: "brackets", x0: at(m.index), x1: at(m.index + m[0].length), y: f, size });
    }
    for (const m of it.str.matchAll(BOX_GLYPHS)) {
      textSlots.push({ kind: "box", x0: at(m.index), x1: at(m.index + 1), y: f, y0: f - size * 0.1, y1: f + size * 0.75, size });
    }
  }
  // "Male (" + ")" as separate items: the gap between them is a tick slot
  for (const a of runs) {
    if (!/[([]$/.test(a.text)) continue;
    const b = runs
      .filter((r) => Math.abs(r.y - a.y) <= 2 && r.x0 > a.x1 - 1 && r.x0 - a.x1 <= 40)
      .sort((m, n) => m.x0 - n.x0)[0];
    if (!b || !/^[)\]]/.test(b.text)) continue;
    // "( ____ )": the underscores are the inside of the brackets, not a line to write on
    for (let k = textSlots.length - 1; k >= 0; k--) {
      const t = textSlots[k];
      if (t.kind === "dots" && Math.abs(t.y - a.y) <= 2 && t.x0 >= a.x1 - 2 && t.x1 <= b.x0 + 2) textSlots.splice(k, 1);
    }
    textSlots.push({ kind: "brackets", x0: a.x1 - a.size * 0.33, x1: b.x0 + b.size * 0.33, y: a.y, size: a.size });
  }
  return { runs, textSlots };
}

/** Is there printed text inside this rectangle? */
function hasText(runs, x0, x1, y0, y1) {
  return runs.some((r) => r.x1 > x0 + 1 && r.x0 < x1 - 1 && r.y1 > y0 + 1 && r.y0 < y1 - 1);
}

/** Builds the list of writable slots on a page. */
function findSlots(pageNo, runs, textSlots, segs, rects) {
  const slots = [];
  const add = (s) => slots.push({ id: `p${pageNo}-${slots.length + 1}`, page: pageNo, ...s });

  // A blank inside brackets is a tick box, not a line to write on
  const brackets = textSlots.filter((t) => t.kind === "brackets");
  const inBrackets = (x0, x1, y) => brackets.some((b) => Math.abs(b.y - y) <= 3 && x0 >= b.x0 - 2 && x1 <= b.x1 + 2);
  for (const t of textSlots) {
    if (t.kind === "dots" && inBrackets(t.x0, t.x1, t.y)) continue;
    // "__NATIONAL": a blank too short to write in is where the tick goes
    if (t.kind === "dots" && t.x1 - t.x0 < 18) add({ kind: "box", x: (t.x0 + t.x1) / 2, y: t.y, width: t.x1 - t.x0 });
    // Write a little above the dots so they underline the answer instead of crossing it
    else if (t.kind === "dots") add({ kind: "line", x: t.x0 + 1, y: t.y + 3, width: t.x1 - t.x0 - 2, dotted: true });
    else if (t.kind === "brackets") add({ kind: "box", x: (t.x0 + t.x1) / 2, y: t.y, width: t.x1 - t.x0 });
    else add({ kind: "box", x: (t.x0 + t.x1) / 2, y: t.y, width: t.x1 - t.x0 });
  }

  // Small squares: tick boxes
  const tickBoxes = rects.filter((r) => {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    return w >= 5 && w <= 22 && h >= 5 && h <= 22 && Math.abs(w - h) < 6;
  });
  for (const r of tickBoxes) {
    if (slots.some((s) => s.kind === "box" && Math.abs(s.x - (r.x0 + r.x1) / 2) < 3 && Math.abs(s.y - r.y0) < 6)) continue;
    add({ kind: "box", x: (r.x0 + r.x1) / 2, y: r.y0 + (r.y1 - r.y0) * 0.2, width: r.x1 - r.x0, height: r.y1 - r.y0 });
  }

  const hs = segs.filter((s) => s.dir === "h");
  const vs = segs.filter((s) => s.dir === "v");

  // Table cells: between two horizontal rules, bounded by vertical rules
  const cellRows = [];
  const ys = [...new Set(hs.map((h) => Math.round(h.y)))].sort((a, b) => a - b);
  for (let i = 0; i < ys.length - 1; i++) {
    const yb = ys[i], yt = ys[i + 1];
    const gap = yt - yb;
    if (gap < 9 || gap > 60) continue;
    const xsHere = vs
      .filter((v) => v.y0 <= yb + 1.5 && v.y1 >= yt - 1.5)
      .map((v) => v.x)
      .sort((a, b) => a - b);
    const uniq = xsHere.filter((x, k) => k === 0 || x - xsHere[k - 1] > 3);
    for (let k = 0; k < uniq.length - 1; k++) {
      const cx0 = uniq[k], cx1 = uniq[k + 1];
      if (cx1 - cx0 < 12) continue;
      if (hasText(runs, cx0, cx1, yb, yt)) continue;
      const inner = slots.some((s) => s.x > cx0 && s.x < cx1 && s.y > yb && s.y < yt);
      if (inner) continue;
      cellRows.push(yb);
      add({ kind: "cell", x: cx0 + 4, y: yb + Math.max(2.5, (gap - 8) / 2), width: cx1 - cx0 - 8, height: gap });
    }
  }

  // Underlines: horizontal rules not part of a table, with clear space above
  for (const h of hs) {
    const w = h.x1 - h.x0;
    if (w < 25) continue;
    const isTableRule = vs.some((v) => Math.abs(v.y0 - h.y) < 2 || Math.abs(v.y1 - h.y) < 2) && vs.some((v) => v.x > h.x0 + 2 && v.x < h.x1 - 2 && (Math.abs(v.y0 - h.y) < 2 || Math.abs(v.y1 - h.y) < 2));
    if (isTableRule) continue;
    if (hasText(runs, h.x0, h.x1, h.y + 1, h.y + 9)) {
      // Text sits on this line (it's an underlined label) — take the free part to the right, if any
      const onLine = runs.filter((r) => r.x1 > h.x0 && r.x0 < h.x1 && r.y0 < h.y + 9 && r.y1 > h.y + 1);
      const end = Math.max(...onLine.map((r) => r.x1));
      if (h.x1 - end > 25) add({ kind: "line", x: end + 3, y: h.y + 2, width: h.x1 - end - 5 });
      continue;
    }
    if (inBrackets(h.x0, h.x1, h.y + 1)) continue;
    add({ kind: "line", x: h.x0 + 2, y: h.y + 2, width: w - 4 });
  }
  for (const s of slots) {
    s.x = Math.round(s.x * 10) / 10;
    s.y = Math.round(s.y * 10) / 10;
    s.width = Math.round(s.width * 10) / 10;
  }
  return slots;
}

/**
 * Everything measurable about a form: per page { page, width, height, runs, slots, segs }.
 */
async function analyseForm(pdfBytes) {
  const pdfjs = await loadPdfjs();
  const doc = await openPdf(pdfBytes);
  const widthOf = await glyphWidths();
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { width, height } = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const { runs, textSlots } = readText(tc.items, widthOf);
    const { segs, rects } = await extractShapes(page, pdfjs.OPS);
    const slots = findSlots(p, runs, textSlots, segs, rects);
    pages.push({ page: p, width, height, runs, segs, rects, slots });
  }
  await doc.destroy();
  return pages;
}

/** Text lines for the prompt: printed labels, then the slots in reading order. */
function describePage(pg) {
  const lines = new Map();
  for (const r of pg.runs) {
    const y = Math.round(r.y);
    const key = [...lines.keys()].find((k) => Math.abs(k - y) <= 3) ?? y;
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(r);
  }
  const text = [...lines.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([y, rs]) => `y=${y}: ` + rs.sort((a, b) => a.x0 - b.x0).map((r) => `[${Math.round(r.x0)}-${Math.round(r.x1)}] ${r.text}`).join("  "))
    .join("\n");
  const slots = [...pg.slots]
    .sort((a, b) => b.y - a.y || a.x - b.x)
    .map((s) => `${s.id} ${s.kind} x=${Math.round(s.x)} y=${Math.round(s.y)} w=${Math.round(s.width)}`)
    .join("\n");
  return { text, slots };
}

/** Renders pages to PNG buffers (for the visual check). */
async function renderPages(pdfBytes, { scale = 1.6, pages: only } = {}) {
  const { createCanvas } = require("@napi-rs/canvas");
  const doc = await openPdf(pdfBytes);
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    if (only && !only.includes(p)) continue;
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale });
    const canvas = createCanvas(vp.width, vp.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, vp.width, vp.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    out.push({ page: p, png: canvas.toBuffer("image/png"), scale, height: vp.height / scale });
  }
  await doc.destroy();
  return out;
}

module.exports = { analyseForm, describePage, renderPages, hasText };
