/**
 * Finding official forms
 * ──────────────────────────────────────────────────────────
 * Each NG-CDF constituency publishes its bursary form on its own site,
 * <constituency>.ngcdf.go.ke, which runs WordPress. Its media API lists
 * uploaded PDFs with their dates, so the newest bursary form can be found
 * without scraping pages. Only *.ngcdf.go.ke is ever contacted.
 */

const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 20000;

/** "Kabondo Kasipul" → ["kabondo-kasipul", "kabondokasipul"]. */
function siteSlugs(place) {
  const words = String(place || "")
    .toLowerCase()
    .replace(/\b(constituency|ng-?cdf|cdf)\b/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return [];
  return [...new Set([words.join("-"), words.join("")])];
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.json();
}

const isNgcdfUrl = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.hostname.endsWith(".ngcdf.go.ke");
  } catch {
    return false;
  }
};

/**
 * The newest bursary application form a constituency has published, or null.
 * `level` "secondary" skips forms that are only for universities/colleges.
 */
async function findLatestForm(place, { level = "secondary" } = {}) {
  for (const slug of siteSlugs(place)) {
    const base = `https://${slug}.ngcdf.go.ke`;
    let media;
    try {
      media = await getJson(`${base}/wp-json/wp/v2/media?search=bursary&mime_type=application/pdf&per_page=20&orderby=date&order=desc&_fields=date,source_url,title`);
    } catch {
      continue; // no site under this name; try the next spelling
    }
    const forms = (Array.isArray(media) ? media : [])
      .map((m) => ({ url: m.source_url, date: m.date, title: m.title?.rendered || "" }))
      .filter((m) => isNgcdfUrl(m.url))
      .filter((m) => /bursary/i.test(`${m.title} ${m.url}`) && /form|application/i.test(`${m.title} ${m.url}`))
      .filter((m) => level !== "secondary" || !/universit|tertiary|college|tvet/i.test(`${m.title} ${m.url}`) || /secondary/i.test(`${m.title} ${m.url}`))
      .sort((a, b) => {
        // Prefer forms that say they're for secondary schools, then the newest
        const sa = /secondary/i.test(`${a.title} ${a.url}`) ? 1 : 0;
        const sb = /secondary/i.test(`${b.title} ${b.url}`) ? 1 : 0;
        return sb - sa || String(b.date).localeCompare(String(a.date));
      });
    if (forms.length) return { site: base, slug, ...forms[0] };
  }
  return null;
}

/** Downloads a form PDF from an NG-CDF site (size-capped, must be a PDF). */
async function downloadForm(url) {
  if (!isNgcdfUrl(url)) throw new Error("Only NG-CDF sites are allowed");
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${res.status} downloading the form`);
  const length = Number(res.headers.get("content-length") || 0);
  if (length > MAX_BYTES) throw new Error("Form is too large");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("Form is too large");
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("Not a PDF");
  return bytes;
}

module.exports = { findLatestForm, downloadForm, siteSlugs };
