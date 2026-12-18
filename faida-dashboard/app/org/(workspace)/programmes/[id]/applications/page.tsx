import { orgTimeZone } from "@/lib/pilot/time";
import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getProgramme, listParticipants } from "@/lib/pilot/service";
import { requirePilotStore } from "@/lib/pilot/store";
import { PARTICIPATION_STATUS, fmtDateTime } from "@/lib/pilot/format";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

export default async function ApplicationsPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("decide");
  const tz = orgTimeZone(ctx.org);
  const programme = await getProgramme(ctx, params.id);
  const people = await listParticipants(ctx, params.id);
  const apps = await requirePilotStore().list("programme_applications", { programme_id: programme.id });
  const appByPart = new Map(apps.map((a) => [a.participation_id, a]));
  const submitted = people.filter((r) => r.participation.reference_code);
  const toDecide = submitted.filter((r) => r.participation.status === "applied");
  const decided = submitted.filter((r) => r.participation.status !== "applied");
  const taken = people.filter((r) => ["selected", "enrolled", "completed"].includes(r.participation.status)).length;

  const table = (rows: typeof submitted) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-slate-500">
          <tr><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium">Reference</th><th className="py-2 pr-3 font-medium">Automatic checks</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 font-medium">Sent</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const app = appByPart.get(r.participation.id);
            const checks = (app?.checks || []) as { result: string }[];
            const fail = checks.filter((c) => c.result === "fail").length;
            const missing = checks.filter((c) => c.result === "missing").length;
            const st = PARTICIPATION_STATUS[r.participation.status];
            return (
              <tr key={r.participation.id} className="border-t border-slate-100">
                <td className="py-2 pr-3"><Link className="font-medium text-brand-700 hover:underline" href={`/org/programmes/${params.id}/people/${r.participation.id}`}>{r.name}</Link></td>
                <td className="py-2 pr-3"><code>{r.participation.reference_code}</code></td>
                <td className="py-2 pr-3 space-x-1">
                  {!fail && !missing ? <Badge tone="green">All met</Badge> : null}
                  {fail ? <Badge tone="red">{fail} not met</Badge> : null}
                  {missing ? <Badge tone="amber">{missing} missing</Badge> : null}
                </td>
                <td className="py-2 pr-3"><Badge tone={st.tone}>{st.label}</Badge></td>
                <td className="py-2 text-slate-500">{fmtDateTime(app?.submitted_at, tz)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <Flash searchParams={searchParams} />
      <p className="text-sm text-slate-600">
        {programme.places ? `${taken} of ${programme.places} places filled. ` : ""}Open a name to see the answers, documents and checks, and to decide.
      </p>
      <Section title={`To decide (${toDecide.length})`}>{toDecide.length ? table(toDecide) : <Empty>Nothing to decide right now.</Empty>}</Section>
      <Section title={`Decided (${decided.length})`}>{decided.length ? table(decided) : <Empty>No decisions yet.</Empty>}</Section>
    </>
  );
}
