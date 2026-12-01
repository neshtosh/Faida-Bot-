/**
 * Faida Verified Sources
 * ──────────────────────────────────────────────────────────
 * Allowlist of trusted domains and official RSS feeds used when
 * pulling live opportunities from the web. Links outside this
 * list are never shown to users.
 */

/** Official domain suffixes and hostnames allowed for opportunity links. */
const VERIFIED_DOMAINS = [
  "go.ke",
  "or.ke",
  "ac.ke",
  "worldbank.org",
  "usaid.gov",
  "mastercardfdn.org",
  "tonyelumelufoundation.org",
  "safaricom.co.ke",
  "equitybank.co.ke",
  "kcbgroup.com",
  "developpp.vc",
  "undp.org",
  "un.org",
  "widu.africa",
  "startup.google.com",
  "m-taji.co.ke",
  "spark.co.ke",
  "grow.google",
];

/**
 * Official RSS/Atom feeds to poll for new announcements. Each entry:
 * { id, name, url, keywords }. The World Bank news feed (404) and USAID
 * press releases (403; the agency largely closed in 2025) were removed in
 * December 2026; add a feed back here once its URL is confirmed working.
 */
const VERIFIED_FEEDS = [];

/**
 * Returns true if a URL belongs to a verified source domain.
 */
function isVerifiedUrl(urlString) {
  if (!urlString || typeof urlString !== "string") return false;

  try {
    const host = new URL(urlString).hostname.toLowerCase();
    return VERIFIED_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
  } catch (_) {
    return false;
  }
}

/**
 * Returns the configured verified RSS feeds.
 */
function getVerifiedFeeds() {
  return VERIFIED_FEEDS;
}

module.exports = { VERIFIED_DOMAINS, VERIFIED_FEEDS, isVerifiedUrl, getVerifiedFeeds };
