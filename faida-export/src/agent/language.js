/**
 * Language detection for the natural flow
 * ──────────────────────────────────────────────────────────
 * Picks English or Kiswahili from how the user writes, so there's no
 * language menu. Only words that are clearly Kiswahili count (not
 * "na", "ya", which also turn up in Sheng and English chat).
 */

const SWAHILI_WORDS = new Set([
  "habari", "mambo", "niaje", "sasa", "jambo", "hujambo", "shikamoo", "asante", "ahsante",
  "nina", "nataka", "naomba", "naishi", "nimezaliwa", "sina", "sijui", "ninaishi", "ninatafuta",
  "mimi", "wewe", "yangu", "wangu", "kwangu", "biashara", "kazi", "msaada", "pesa", "mkopo",
  "ndio", "ndiyo", "hapana", "sawa", "tafadhali", "je", "nini", "gani", "wapi", "lini", "vipi",
  "miaka", "mwanamke", "mwanaume", "ulemavu", "nyumba", "afya", "shule", "kaunti", "ruzuku",
  "fursa", "nisaidie", "unaweza", "kiswahili",
]);

const ENGLISH_HINTS = /\b(english|in english)\b/i;

/**
 * Returns "sw" or "en" when the text gives a clear signal, else null
 * (short replies like "yes" or "27" leave the current language alone).
 */
function detectLanguage(text) {
  const t = (text || "").toLowerCase();
  if (ENGLISH_HINTS.test(t)) return "en";
  const words = t.replace(/[^a-z\s']/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const sw = words.filter((w) => SWAHILI_WORDS.has(w)).length;
  if (sw >= 1 && (sw >= 2 || words.length <= 3 || sw / words.length >= 0.2)) return "sw";
  if (words.length >= 3) return "en";
  return null;
}

module.exports = { detectLanguage };
