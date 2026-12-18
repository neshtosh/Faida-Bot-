import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getProgramme, listSessions } from "@/lib/pilot/service";
import { can } from "@/lib/pilot/roles";
import { orgTimeZone, timeZoneLabel } from "@/lib/pilot/time";
import { fmtDateTime } from "@/lib/pilot/format";
import { createSessionAction } from "../../../../actions";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

export default async function SessionsPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("attendance");
  const tz = orgTimeZone(ctx.org);
  const programme = await getProgramme(ctx, params.id);
  const sessions = await listSessions(ctx, params.id);
  return (
    <>
      <Flash searchParams={searchParams} />
      <Section title="Sessions">
        {sessions.length ? (
          <ul className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <li key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link className="font-medium text-brand-700 hover:underline" href={`/org/programmes/${params.id}/sessions/${s.id}`}>{s.title}</Link>
                  <div className="text-sm text-slate-600">{fmtDateTime(s.starts_at, tz)} · {s.place || "No place set"}{s.bring ? ` · Bring: ${s.bring}` : ""}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={s.status === "held" ? "green" : "slate"}>{s.status === "held" ? "Held" : "Planned"}</Badge>
                  <Link className="btn-secondary px-3 py-1.5" href={`/org/programmes/${params.id}/sessions/${s.id}`}>Attendance</Link>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>No sessions yet.</Empty>}
      </Section>
      {can(ctx.member.role, "setup") && programme.status !== "closed" ? (
        <Section title="Add a session">
          <p className="text-sm text-slate-600">Everyone who has taken their place gets a reminder the day before, between 4pm and 8pm.</p>
          <form action={createSessionAction} className="grid gap-3 md:grid-cols-3">
            <input type="hidden" name="programmeId" value={params.id} />
            <label className="md:col-span-3"><span className="label">Title</span><input className="input" name="title" required placeholder="Week 1: measuring and cutting" /></label>
            <label><span className="label">Date</span><input className="input" type="date" name="date" required /></label>
            <label><span className="label">Time ({timeZoneLabel(tz)})</span><input className="input" type="time" name="time" required defaultValue="09:00" /></label>
            <label><span className="label">Place</span><input className="input" name="place" placeholder="Kolwa social hall" /></label>
            <label className="md:col-span-3"><span className="label">What to bring (optional)</span><input className="input" name="bring" placeholder="your ID and a notebook" /></label>
            <div className="md:col-span-3"><button className="btn-primary" type="submit">Add session</button></div>
          </form>
        </Section>
      ) : null}
    </>
  );
}
