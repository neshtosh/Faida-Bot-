import { getPilotStore } from "@/lib/pilot/store";
import { isEncryptionConfigured } from "@/lib/pilot/crypto";
import { isOrgAuthConfigured } from "@/lib/pilot/orgSupabase";
import { functionsConfigured } from "@/lib/pilot/functions";
import Link from "next/link";
import { CreateOrgForm } from "@/components/org/CreateOrgForm";
import { labelOf, ORG_KINDS } from "@/lib/pilot/kinds";
import { ORG_STATUS } from "@/lib/pilot/format";

export const dynamic = "force-dynamic";

export default async function OrganisationsPage({ searchParams }: { searchParams: { msg?: string } }) {
  const store = getPilotStore();
  const orgs = store ? await store.list("organisations", {}, { orderBy: "created_at", desc: true }) : [];
  const [members, programmes] = store
    ? await Promise.all([store.list("org_members"), store.list("programmes")])
    : [[], []];
  const warnings = [
    !store && "The pilot needs Supabase in production: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY and run migration 09_pilot.sql.",
    !isEncryptionConfigured() && "FAIDA_ENCRYPTION_KEY isn't set. Set it to the same value as the bot's, or partners can't sign people up.",
    !isOrgAuthConfigured() && "SUPABASE_ANON_KEY isn't set, so partner staff can't sign in (Supabase Auth).",
    !functionsConfigured() && "FAIDA_FUNCTIONS_SECRET isn't set, so this dashboard can't call the Edge Functions that add and manage organisations.",
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Partner organisations</h1>
        <p className="text-slate-600 mt-1">
          Organisations running programmes on Faida (docs/PILOT.md). Their staff use their own workspace at <code>/org</code>.
          {store ? <span className="text-slate-500"> Data store: {store.kind}.</span> : null}
        </p>
      </div>
      {searchParams.msg ? <p role="status" className="rounded-md border border-brand-200 bg-brand-50 p-3 text-sm text-brand-800">{searchParams.msg}</p> : null}
      {warnings.map((w) => <p key={w} role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{w}</p>)}
      <section className="card p-5 space-y-4">
        <h2 className="font-semibold">Add an organisation</h2>
        <CreateOrgForm />
      </section>
      <section className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr><th className="px-4 py-2 font-medium">Organisation</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Type</th><th className="px-4 py-2 font-medium">Staff</th><th className="px-4 py-2 font-medium">Programmes</th></tr>
          </thead>
          <tbody>
            {orgs.length ? orgs.map((o) => (
              <tr key={o.id} className="border-t border-slate-100">
                <td className="px-4 py-2"><Link className="font-medium text-brand-700 hover:underline" href={`/organisations/${o.id}`}>{o.name}</Link></td>
                <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${(ORG_STATUS[o.status] || ORG_STATUS.active).cls}`}>{(ORG_STATUS[o.status] || ORG_STATUS.active).label}</span></td>
                <td className="px-4 py-2">{labelOf(ORG_KINDS, o.kind)}</td>
                <td className="px-4 py-2">{members.filter((m) => m.org_id === o.id && m.active).length}</td>
                <td className="px-4 py-2">{programmes.filter((p) => p.org_id === o.id).length}</td>
              </tr>
            )) : (
              <tr><td className="px-4 py-6 text-slate-500" colSpan={5}>No partner organisations yet.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
