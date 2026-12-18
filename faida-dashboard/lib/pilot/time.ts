/**
 * Organisation time zones (twin of faida-export/src/lib/timezone.js).
 * Each organisation keeps an IANA time zone in organisations.profile.timezone,
 * set on its profile page; programme times are entered and shown in it.
 */
import type { Row } from "./store";

export const DEFAULT_TZ = "Africa/Nairobi";

/** Time zones offered on the profile page, by country. */
export const TIME_ZONES: { value: string; label: string }[] = [
  { value: "Africa/Nairobi", label: "Kenya (East Africa Time)" },
  { value: "Africa/Kampala", label: "Uganda (East Africa Time)" },
  { value: "Africa/Dar_es_Salaam", label: "Tanzania (East Africa Time)" },
  { value: "Africa/Addis_Ababa", label: "Ethiopia (East Africa Time)" },
  { value: "Africa/Mogadishu", label: "Somalia (East Africa Time)" },
  { value: "Africa/Juba", label: "South Sudan (Central Africa Time)" },
  { value: "Africa/Kigali", label: "Rwanda (Central Africa Time)" },
  { value: "Africa/Lusaka", label: "Zambia (Central Africa Time)" },
  { value: "Africa/Blantyre", label: "Malawi (Central Africa Time)" },
  { value: "Africa/Maputo", label: "Mozambique (Central Africa Time)" },
  { value: "Africa/Johannesburg", label: "South Africa (South Africa Standard Time)" },
  { value: "Africa/Lagos", label: "Nigeria (West Africa Time)" },
  { value: "Africa/Douala", label: "Cameroon (West Africa Time)" },
  { value: "Africa/Accra", label: "Ghana (GMT)" },
  { value: "Africa/Abidjan", label: "Côte d'Ivoire (GMT)" },
  { value: "Africa/Dakar", label: "Senegal (GMT)" },
  { value: "Africa/Freetown", label: "Sierra Leone (GMT)" },
  { value: "Africa/Cairo", label: "Egypt (Eastern European Time)" },
];

export function isValidTimeZone(tz: unknown): tz is string {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The organisation's time zone, or Nairobi when unset or invalid. */
export function orgTimeZone(org: Row | null | undefined): string {
  const tz = org?.profile?.timezone;
  return isValidTimeZone(tz) ? tz : DEFAULT_TZ;
}

/** Short label for a time zone, e.g. "Ghana (GMT)". */
export function timeZoneLabel(tz: string): string {
  return TIME_ZONES.find((z) => z.value === tz)?.label || tz;
}

/** Minutes the zone is ahead of UTC at that instant. */
function offsetMinutes(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return (Date.UTC(+m.year, +m.month - 1, +m.day, +m.hour, +m.minute, +m.second) - at.getTime()) / 60000;
}

/** A local date ("2027-01-15") and time ("09:00") in `tz`, as a UTC instant. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const naive = new Date(`${date}T${time}:00Z`);
  let utc = new Date(naive.getTime() - offsetMinutes(naive, tz) * 60000);
  const second = offsetMinutes(utc, tz); // around a clock change, the offset at the real instant wins
  utc = new Date(naive.getTime() - second * 60000);
  return utc;
}
