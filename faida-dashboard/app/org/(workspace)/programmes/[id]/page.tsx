import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { failedMessages, programmeOverview } from "@/lib/pilot/service";
import { can } from "@/lib/pilot/roles";
import { orgTimeZone } from "@/lib/pilot/time";
import { fmtDate, fmtDateTime, PROGRAMME_STATUS } from "@/lib/pilot/format";
import { setProgrammeStatusAction } from "../../../actions";
import { Empty, Flash, Section, Stat } from "@/components/org/ui";

export default async function ProgrammeOverviewPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext();
  const tz = orgTimeZone(ctx.org);
  const o = await programmeOverview(ctx, params.id);
  const failed = can(ctx.member.role, "people") ? await failedMessages(ctx, params.id) : [];
  const base = `/org/programmes/${params.id}`;
  const p = o.programme;
  const attention = [
    o.counts.toDecide && can(ctx.member.role, "decide") && { href: `${base}/applications`, text: `${o.counts.toDecide} application${o.counts.toDecide === 1 ? "" : "s"} to decide${o.applicationsWithGaps ? `, ${o.applicationsWithGaps} with gaps in the automatic checks` : ""}` },
    o.openCases && can(ctx.member.role, "cases") && { href: `${base}/cases`, text: `${o.openCases} open case${o.openCases === 1 ? "" : "s"}` },
    o.counts.awaitingYes && can(ctx.member.role, "people") && { href: `${base}/people`, text: `${o.counts.awaitingYes} signed up but not yet confirmed. Field officers can remind them in person.` },
    failed.length && { href: `${base}/people`, text: `${failed.length} WhatsApp message${failed.length === 1 ? "" : "s"} could not be sent. Check the phone numbers.` },
  ].filter(Boolean) as { href: string; text: string }[];

  return (
    <>
      <Flash searchParams={searchParams} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
        <Stat label="Signed up" value={o.counts.signedUp} />
        <Stat label="Waiting for YES" value={o.counts.awaitingYes} />
        <Stat label="Applying" value={o.counts.applying} />
        <Stat label="To decide" value={o.counts.toDecide} />
        <Stat label="Selected" value={o.counts.selected} hint="Not yet taken their place" />
        <Stat label="Taking part" value={o.counts.enrolled} />
        <Stat label="Completed" value={o.counts.completed} />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Needs attention">
          {attention.length ? (
            <ul className="space-y-2 text-sm">
              {attention.map((a) => <li key={a.text}><Link className="text-brand-700 hover:underline" href={a.href}>{a.text}</Link></li>)}
            </ul>
          ) : <Empty>Nothing waiting on you.</Empty>}
        </Section>
        <Section title="Coming up">
          {o.upcoming.length ? (
            <ul className="space-y-2 text-sm">
              {o.upcoming.map((s) => <li key={s.id}><Link className="text-brand-700 hover:underline" href={`${base}/sessions/${s.id}`}>{s.title}</Link> · {fmtDateTime(s.starts_at, tz)} · {s.place}</li>)}
            </ul>
          ) : <Empty>No sessions planned.</Empty>}
          <p className="text-xs text-slate-500">Applications {p.opens_at ? `open ${fmtDate(p.opens_at, tz)}` : "have no opening date"}{p.closes_at ? ` and close ${fmtDate(p.closes_at, tz)}` : ""}.{p.places ? ` ${p.places} places.` : ""}</p>
        </Section>
      </div>

      {can(ctx.member.role, "setup") && p.status !== "closed" ? (
        <Section title="Programme status">
          <p className="text-sm text-slate-600">Now: <strong>{PROGRAMME_STATUS[p.status]}</strong>. Faida reminds people with unfinished applications only while the programme is open.</p>
          <div className="flex flex-wrap gap-2">
            {(["open", "selecting", "running"] as const).filter((st) => st !== p.status).map((st) => (
              <form key={st} action={setProgrammeStatusAction}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="status" value={st} />
                <button className="btn-secondary" type="submit">Mark as {PROGRAMME_STATUS[st].toLowerCase()}</button>
              </form>
            ))}
            <Link className="btn-secondary" href={`${base}/setup#close`}>Close the programme…</Link>
          </div>
        </Section>
      ) : null}
    </>
  );
}
