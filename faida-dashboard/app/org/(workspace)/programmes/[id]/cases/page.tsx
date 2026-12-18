import { orgTimeZone } from "@/lib/pilot/time";
import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { listCases, listMembers, listParticipants } from "@/lib/pilot/service";
import { CASE_STATUS, CASE_TYPES, fmtDateTime } from "@/lib/pilot/format";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

export default async function CasesPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string; show?: string } }) {
  const ctx = await requireOrgContext("cases");
  const tz = orgTimeZone(ctx.org);
  const { visible, hidden } = await listCases(ctx, params.id);
  const [people, members] = await Promise.all([listParticipants(ctx, params.id), listMembers(ctx)]);
  const nameOf = new Map(people.map((r) => [r.participation.id, r.name]));
  const memberOf = new Map(members.map((m) => [m.id, m.name]));
  const showAll = searchParams.show === "all";
  const rows = showAll ? visible : visible.filter((c) => c.status !== "closed");
  const ageDays = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

  return (
    <>
      <Flash searchParams={searchParams} />
      <Section
        title={showAll ? `All cases (${visible.length})` : `Open cases (${rows.length})`}
        actions={<Link className="text-sm text-brand-700 hover:underline" href={showAll ? "?" : "?show=all"}>{showAll ? "Hide closed" : "Show closed too"}</Link>}
      >
        {hidden ? <p className="text-xs text-slate-500">{hidden} safeguarding case{hidden === 1 ? " is" : "s are"} visible only to staff allowed to handle safeguarding.</p> : null}
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr><th className="py-2 pr-3 font-medium">Reference</th><th className="py-2 pr-3 font-medium">Type</th><th className="py-2 pr-3 font-medium">Person</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium">Assigned</th><th className="py-2 font-medium">Opened</th></tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100">
                    <td className="py-2 pr-3"><Link className="font-medium text-brand-700 hover:underline" href={`/org/programmes/${params.id}/cases/${c.id}`}>{c.reference}</Link></td>
                    <td className="py-2 pr-3">{CASE_TYPES[c.type]}</td>
                    <td className="py-2 pr-3">{nameOf.get(c.participation_id) || "—"}</td>
                    <td className="py-2 pr-3"><Badge tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Badge></td>
                    <td className="py-2 pr-3">{c.assignee_id ? memberOf.get(c.assignee_id) || "—" : <span className="text-slate-400">Nobody</span>}</td>
                    <td className="py-2 text-slate-500">{fmtDateTime(c.opened_at, tz)}{c.status !== "closed" && ageDays(c.opened_at) >= 2 ? <span className="ml-1 text-amber-700">({ageDays(c.opened_at)} days)</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No open cases.</Empty>}
      </Section>
    </>
  );
}
