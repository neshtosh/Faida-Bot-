/**
 * Organisation time zones
 * ──────────────────────────────────────────────────────────
 * Each organisation keeps its time zone in organisations.profile.timezone
 * (an IANA name such as Africa/Accra), set on its profile page in the
 * dashboard. Programme times (sessions, reminders, closing dates) use it.
 * Default: Africa/Nairobi. The dashboard twin is lib/pilot/time.ts.
 */

const DEFAULT_TZ = "Africa/Nairobi";

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch (_) {
    return false;
  }
}

/** The organisation's time zone, or Nairobi when unset or invalid. */
function orgTimeZone(org) {
  const tz = org && org.profile && org.profile.timezone;
  return isValidTimeZone(tz) ? tz : DEFAULT_TZ;
}

/** "2026-12-19": the calendar day of `date` in `tz`. */
function dayKey(date, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

module.exports = { DEFAULT_TZ, isValidTimeZone, orgTimeZone, dayKey };
