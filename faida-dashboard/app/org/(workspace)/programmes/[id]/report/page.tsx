import { orgTimeZone } from "@/lib/pilot/time";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { programmeReport, suppress, STAGE_LABELS, SUPPRESS_BELOW, type Stage } from "@/lib/pilot/service";
import { CASE_TYPES, fmtDateTime } from "@/lib/pilot/format";
import { Empty, Flash, Section } from "@/components/org/ui";

const STAGES = Object.keys(STAGE_LABELS) as Stage[];

export default async function ReportPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("report");
  const tz = orgTimeZone(ctx.org);
  const r = await programmeReport(ctx, params.id);
  const top = r.funnel.signed_up || 1;
  return (
    <>
      <Flash searchParams={searchParams} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">Totals only, never names. In the breakdowns, counts from 1 to {SUPPRESS_BELOW - 1} show as &ldquo;&lt;{SUPPRESS_BELOW}&rdquo;.</p>
        <a className="btn-secondary" href={`/api/org/programmes/${params.id}/report`}>⬇ Download CSV</a>
      </div>

      <Section title="From sign-up to completion">
        <ol className="space-y-2">
          {STAGES.map((st) => (
            <li key={st} className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3 text-sm">
              <span className="text-slate-700">{STAGE_LABELS[st]}</span>
              <span className="h-3 rounded bg-slate-100 overflow-hidden" aria-hidden><span className="block h-full bg-brand-500" style={{ width: `${(r.funnel[st] / top) * 100}%` }} /></span>
              <span className="text-right font-semibold tabular-nums">{r.funnel[st]}</span>
            </li>
          ))}
        </ol>
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Why people didn't go on">
          {r.notSelectedReasons.length || r.dropReasons.length ? (
            <ul className="space-y-1 text-sm">
              {r.dropReasons.map(([reason, n]) => <li key={reason} className="flex justify-between gap-3"><span>{reason}</span><span className="tabular-nums">{suppress(n)}</span></li>)}
              {r.notSelectedReasons.map(([reason, n]) => <li key={reason} className="flex justify-between gap-3"><span>Not selected: {reason}</span><span className="tabular-nums">{suppress(n)}</span></li>)}
            </ul>
          ) : <Empty>Nobody has dropped out.</Empty>}
        </Section>
        <Section title="Cases">
          <p className="text-sm">{r.totalCases} in total, {r.openCases} still open.{r.medianDaysToResolve != null ? ` Median time to resolve: ${r.medianDaysToResolve.toFixed(1)} days.` : ""}</p>
          {r.caseTypes.length ? (
            <ul className="space-y-1 text-sm">{r.caseTypes.map(([t, n]) => <li key={t} className="flex justify-between"><span>{CASE_TYPES[t] || t}</span><span className="tabular-nums">{n}</span></li>)}</ul>
          ) : null}
        </Section>
      </div>

      <Section title="Attendance">
        {r.sessionRows.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500"><tr><th className="py-1 pr-3 font-medium">Session</th><th className="py-1 pr-3 font-medium">Present</th><th className="py-1 pr-3 font-medium">Absent</th><th className="py-1 font-medium">Excused</th></tr></thead>
            <tbody>
              {r.sessionRows.map((s) => (
                <tr key={s.session.id} className="border-t border-slate-100"><td className="py-1 pr-3">{s.session.title} <span className="text-slate-500">· {fmtDateTime(s.session.starts_at, tz)}</span></td><td className="py-1 pr-3 tabular-nums">{s.present}</td><td className="py-1 pr-3 tabular-nums">{s.absent}</td><td className="py-1 tabular-nums">{s.excused}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No sessions yet.</Empty>}
      </Section>

      {r.breakdowns.map((b) => (
        <Section key={b.dimension} title={`By ${b.dimension.toLowerCase()}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr><th className="py-1 pr-3 font-medium">{b.dimension}</th>{STAGES.map((st) => <th key={st} className="py-1 pr-3 font-medium">{STAGE_LABELS[st]}</th>)}</tr>
              </thead>
              <tbody>
                {b.rows.map((g) => (
                  <tr key={g.value} className="border-t border-slate-100"><td className="py-1 pr-3">{g.value}</td>{STAGES.map((st) => <td key={st} className="py-1 pr-3 tabular-nums">{suppress(g.counts[st])}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ))}
    </>
  );
}
