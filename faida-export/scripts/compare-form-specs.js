/**
 * Compare two maps of the same form
 * ──────────────────────────────────────────────────────────
 * Usage: node scripts/compare-form-specs.js <expected spec.json> <actual spec.json>
 *
 * Scores an automatic map against a known-good one: for each expected
 * placement (by answer key, or tick option), how far away the nearest
 * matching placement is. Keys are matched by name, so differently named
 * keys count as missing; the question lists are compared separately.
 */

const fs = require("fs");

const [expectedPath, actualPath] = process.argv.slice(2);
if (!expectedPath || !actualPath) {
  console.error("Usage: node scripts/compare-form-specs.js <expected spec.json> <actual spec.json>");
  process.exit(1);
}
const expected = JSON.parse(fs.readFileSync(expectedPath, "utf8"));
const actual = JSON.parse(fs.readFileSync(actualPath, "utf8"));

const id = (p) => (p.tick ? `${p.tick.key}=${p.tick.equals}` : p.key);
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9=]/g, "");

const rows = [];
const used = new Set();
for (const e of expected.placements) {
  const candidates = actual.placements
    .map((a, i) => ({ a, i }))
    .filter(({ a, i }) => !used.has(i) && a.page === e.page && norm(id(a)) === norm(id(e)));
  const best = candidates
    .map((c) => ({ ...c, d: Math.hypot(c.a.x - e.x, c.a.y - e.y) }))
    .sort((m, n) => m.d - n.d)[0];
  if (best) used.add(best.i);
  rows.push({ what: id(e), page: e.page, d: best ? best.d : null, dx: best ? best.a.x - e.x : null, dy: best ? best.a.y - e.y : null });
}

const within = (n) => rows.filter((r) => r.d !== null && r.d <= n).length;
const missing = rows.filter((r) => r.d === null);
const extra = actual.placements.filter((_, i) => !used.has(i));
const eq = new Set(expected.questions.map((q) => norm(q.key)));
const aq = new Set(actual.questions.map((q) => norm(q.key)));

console.log(`Placements: ${rows.length} expected, ${actual.placements.length} in the new map`);
console.log(`  within 3pt: ${within(3)}   within 6pt: ${within(6)}   within 12pt: ${within(12)}   not matched by key: ${missing.length}`);
console.log(`Questions: ${[...eq].filter((k) => aq.has(k)).length}/${eq.size} expected keys present; ${[...aq].filter((k) => !eq.has(k)).length} new keys`);
for (const r of rows.filter((r) => r.d !== null && r.d > 6)) {
  console.log(`  off  p${r.page} ${r.what}: dx ${r.dx.toFixed(1)} dy ${r.dy.toFixed(1)}`);
}
for (const r of missing) console.log(`  missing p${r.page} ${r.what}`);
for (const a of extra) console.log(`  extra   p${a.page} ${id(a)} at ${a.x},${a.y}`);
