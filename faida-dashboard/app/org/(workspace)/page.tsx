import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { listProgrammes, programmeOverview } from "@/lib/pilot/service";
import { can } from "@/lib/pilot/roles";
import { PROGRAMME_STATUS } from "@/lib/pilot/format";
import { Badge, Empty, Flash } from "@/components/org/ui";

export default async function OrgHome({ searchParams }: { searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext();
  const programmes = await listProgrammes(ctx);
  const overviews = await Promise.all(programmes.map((p) => programmeOverview(ctx, p.id)));

  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Programmes</h1>
          <p className="text-sm text-slate-600">What needs attention today, programme by programme.</p>
        </div>
        {can(ctx.member.role, "setup") ? <Link href="/org/programmes/new" className="btn-primary">＋ New programme</Link> : null}
      </div>
      <Flash searchParams={searchParams} />
      {!programmes.length ? (
        <div className="card p-6"><Empty>No programmes yet. {can(ctx.member.role, "setup") ? "Create one to start signing people up." : "Ask your programme manager to create one."}</Empty></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {overviews.map((o) => (
            <Link key={o.programme.id} href={`/org/programmes/${o.programme.id}`} className="card p-5 block hover:border-brand-300">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold text-slate-900">{o.programme.name}</h2>
                <Badge tone={o.programme.status === "closed" ? "slate" : "green"}>{PROGRAMME_STATUS[o.programme.status]}</Badge>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-slate-500 text-xs">Signed up</dt><dd className="font-semibold">{o.counts.signedUp}</dd></div>
                <div><dt className="text-slate-500 text-xs">Taking part</dt><dd className="font-semibold">{o.counts.enrolled}</dd></div>
                <div><dt className="text-slate-500 text-xs">Completed</dt><dd className="font-semibold">{o.counts.completed}</dd></div>
              </dl>
              <ul className="mt-3 space-y-1 text-sm text-slate-700">
                {o.counts.toDecide ? <li>• {o.counts.toDecide} application{o.counts.toDecide === 1 ? "" : "s"} to decide</li> : null}
                {o.openCases ? <li>• {o.openCases} open case{o.openCases === 1 ? "" : "s"}</li> : null}
                {o.counts.awaitingYes ? <li>• {o.counts.awaitingYes} waiting for their YES</li> : null}
                {!o.counts.toDecide && !o.openCases && !o.counts.awaitingYes ? <li className="text-slate-500">Nothing waiting on you.</li> : null}
              </ul>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
