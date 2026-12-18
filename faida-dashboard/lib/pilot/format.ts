/**
 * Display helpers. Times are shown in the organisation's time zone when one
 * is passed (orgTimeZone(ctx.org)), otherwise in Nairobi time (Faida's own admin pages).
 */
import { DEFAULT_TZ } from "./time";

export function fmtDateTime(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-KE", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

export function fmtDate(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-KE", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

export const PARTICIPATION_STATUS: Record<string, { label: string; tone: string }> = {
  invited: { label: "Waiting for YES", tone: "slate" },
  confirmed: { label: "Applying", tone: "blue" },
  applied: { label: "To decide", tone: "amber" },
  selected: { label: "Selected", tone: "blue" },
  not_selected: { label: "Not selected", tone: "slate" },
  enrolled: { label: "Taking part", tone: "green" },
  completed: { label: "Completed", tone: "green" },
  withdrawn: { label: "Left", tone: "red" },
  declined: { label: "Declined", tone: "red" },
};

export const PROGRAMME_STATUS: Record<string, string> = {
  draft: "Draft", open: "Open for applications", selecting: "Selecting", running: "Running", closed: "Closed",
};

export const CASE_TYPES: Record<string, string> = {
  missed_session: "Missed session", concern: "Concern", grievance: "Formal grievance",
  safeguarding: "Safeguarding", missing_document: "Information requested", question: "Question for the team",
};

export const CASE_STATUS: Record<string, { label: string; tone: string }> = {
  open: { label: "Open", tone: "amber" },
  in_progress: { label: "In progress", tone: "blue" },
  resolved: { label: "Resolved, waiting for their reply", tone: "green" },
  closed: { label: "Closed", tone: "slate" },
};

export const AWAITING: Record<string, string> = {
  confirm_signup: "their YES",
  answer: "their next answer",
  confirm_application: "them to send the application",
  accept_place: "them to take their place",
  case_reply: "a reply on a case",
  feedback: "session feedback",
  raise_concern: "whether to raise a concern",
  case_confirm: "whether the fix worked",
  closing_feedback: "closing feedback",
  confirm_leave: "whether they want to leave",
  survey_start: "whether to answer a survey",
  survey_answer: "their next survey answer",
  why: "",
};

/** Partner organisation status (migration 11_org_onboarding.sql). */
export const ORG_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "Waiting for invite", cls: "bg-amber-50 text-amber-800" },
  active: { label: "Active", cls: "bg-brand-50 text-brand-700" },
  suspended: { label: "Suspended", cls: "bg-red-50 text-red-700" },
};
