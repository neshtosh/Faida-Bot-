/** Types of organisation (opportunity matrix §2), shared by the public form and admin. */
export const ORG_KINDS: [string, string][] = [
  ["county", "County, ward or constituency"],
  ["national", "National programme or agency"],
  ["ngo", "NGO, community or faith group"],
  ["foundation", "Foundation or development partner"],
  ["sacco", "SACCO, co-operative, bank or insurer"],
  ["employer", "Employer, college or training provider"],
  ["other", "Other"],
];

/** What the programme offers (opportunity matrix §3, grouped). */
export const PROGRAMME_TYPES: [string, string][] = [
  ["training", "Training, course or apprenticeship"],
  ["grant", "Grant, fund or loan"],
  ["bursary", "Bursary or scholarship"],
  ["cash", "Cash transfer or relief"],
  ["jobs", "Jobs or internships"],
  ["health", "Health campaign or service"],
  ["farm", "Farm inputs or support"],
  ["other", "Something else"],
];

/** How people take part today (opportunity matrix §5). */
export const APPLY_CHANNELS: [string, string][] = [
  ["paper", "Paper forms"],
  ["office", "In person at an office"],
  ["online", "An online form or portal"],
  ["ussd", "USSD"],
  ["whatsapp", "WhatsApp or phone calls"],
  ["field", "Field officers or community meetings"],
  ["none", "No process yet"],
];

/** What the partner wants Faida to do (docs/PILOT.md §3). */
export const WANTS: [string, string][] = [
  ["reach", "Reach and sign up the people it's for"],
  ["applications", "Take applications and check them"],
  ["sessions", "Run sessions, attendance and reminders"],
  ["feedback", "Handle feedback, concerns and cases"],
  ["reports", "Report reach and outcomes, e.g. for funders"],
];

export function labelOf(list: [string, string][], value: string): string {
  return list.find(([v]) => v === value)?.[1] || value;
}
