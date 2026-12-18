import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getSessionWithAttendance } from "@/lib/pilot/service";
import { fmtDateTime } from "@/lib/pilot/format";
import { orgTimeZone } from "@/lib/pilot/time";
import { markAttendanceAction, markHeldAction } from "../../../../../actions";
import { Badge, Empty, Flash } from "@/components/org/ui";

const MARKS = [
  { value: "present", label: "Present", on: "bg-brand-600 text-white border-brand-600" },
  { value: "absent", label: "Absent", on: "bg-red-600 text-white border-red-600" },
  { value: "excused", label: "Excused", on: "bg-slate-700 text-white border-slate-700" },
] as const;

/** Attendance, laid out for a field officer's phone. */
export default async function SessionPage({ params, searchParams }: { params: { id: string; sid: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("attendance");
  const { session, enrolled, rsvpCounts } = await getSessionWithAttendance(ctx, params.sid);
  const tz = orgTimeZone(ctx.org);
  const marked = enrolled.filter((e) => e.mark).length;
  return (
    <div className="max-w-xl space-y-4">
      <Link href={`/org/programmes/${params.id}/sessions`} className="text-sm text-slate-500 hover:underline">← Sessions</Link>
      <div>
        <h2 className="text-xl font-semibold text-slate-900">{session.title}</h2>
        <p className="text-sm text-slate-600">{fmtDateTime(session.starts_at, tz)} · {session.place}</p>
        <p className="text-sm text-slate-600">
          Replies in the chat: <strong>{rsvpCounts.yes}</strong> coming, <strong>{rsvpCounts.no}</strong> can&apos;t come, {Math.max(enrolled.length - rsvpCounts.yes - rsvpCounts.no, 0)} haven&apos;t said.
        </p>
        <p className="text-sm text-slate-600">{marked} of {enrolled.length} marked. Marking someone absent opens a case, and Faida asks them what&apos;s stopping them.</p>
      </div>
      <Flash searchParams={searchParams} />
      {enrolled.length ? (
        <ul className="card divide-y divide-slate-100">
          {enrolled.map((e) => (
            <li key={e.participation.id} className="p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-900">{e.name}</span>
                {e.rsvp ? <Badge tone={e.rsvp.response === "yes" ? "green" : "amber"}>{e.rsvp.response === "yes" ? "Said they're coming" : "Said they can't come"}</Badge> : null}
              </div>
              {e.rsvp?.note ? <p className="text-sm text-slate-600">“{e.rsvp.note}”</p> : null}
              <div className="grid grid-cols-3 gap-2">
                {MARKS.map((m) => (
                  <form key={m.value} action={markAttendanceAction}>
                    <input type="hidden" name="programmeId" value={params.id} />
                    <input type="hidden" name="sessionId" value={params.sid} />
                    <input type="hidden" name="participationId" value={e.participation.id} />
                    <input type="hidden" name="status" value={m.value} />
                    <button
                      type="submit"
                      aria-pressed={e.mark === m.value}
                      className={`w-full min-h-11 rounded-md border px-2 py-2 text-sm font-medium ${e.mark === m.value ? m.on : "bg-white text-slate-700 border-slate-300"}`}
                    >
                      {m.label}
                    </button>
                  </form>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : <div className="card p-4"><Empty>Nobody has taken their place yet.</Empty></div>}
      {session.status !== "held" ? (
        <form action={markHeldAction} className="card p-4 space-y-3">
          <input type="hidden" name="programmeId" value={params.id} />
          <input type="hidden" name="sessionId" value={params.sid} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="askFeedback" defaultChecked /> Ask everyone present how it went</label>
          <button className="btn-primary w-full" type="submit">Mark session as held</button>
        </form>
      ) : <p className="text-sm text-slate-600">This session has been marked as held.</p>}
    </div>
  );
}
