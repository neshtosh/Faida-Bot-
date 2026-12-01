import Link from "next/link";
import { getPilotStore } from "@/lib/pilot/store";
import { listEnquiries } from "@/lib/pilot/enquiries";
import { labelOf, ORG_KINDS } from "@/lib/pilot/kinds";
import { fmtDateTime } from "@/lib/pilot/format";

export const dynamic = "force-dynamic";

const ENQUIRY_STATUS: Record<string, { label: string; cls: string }> = {
  new: { label: "New", cls: "bg-amber-50 text-amber-800" },
  contacted: { label: "Contacted", cls: "bg-blue-50 text-blue-700" },
  set_up: { label: "Set up", cls: "bg-brand-50 text-brand-700" },
  declined: { label: "Declined", cls: "bg-slate-100 text-slate-600" },
};

export default async function EnquiriesPage({ searchParams }: { searchParams: { status?: string } }) {
  const store = getPilotStore();
  const status = searchParams.status && ENQUIRY_STATUS[searchParams.status] ? searchParams.status : undefined;
  const rows = store ? await listEnquiries(status) : [];
  const all = store ? await listEnquiries() : [];
  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Programme enquiries</h1>
        <p className="text-slate-600 mt-1">From the “Tell us about your programme” form on the site (<code>/tell-us</code>). Open one to set the partner up.</p>
      </div>
      {!store ? <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Enquiries need Supabase in production: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY and run migration 10_programme_enquiries.sql.</p> : null}
      <div className="flex flex-wrap gap-2 text-sm">
        <Link href="/enquiries" className={`rounded-full px-3 py-1 border ${!status ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 bg-white"}`}>All {all.length}</Link>
        {Object.entries(ENQUIRY_STATUS).map(([k, v]) => (
          <Link key={k} href={`/enquiries?status=${k}`} className={`rounded-full px-3 py-1 border ${status === k ? "bg-slate-900 text-white border-slate-900" : "border-slate-200 bg-white"}`}>{v.label} {all.filter((e) => e.status === k).length}</Link>
        ))}
      </div>
      <section className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr><th className="px-4 py-2 font-medium">Received</th><th className="px-4 py-2 font-medium">Organisation</th><th className="px-4 py-2 font-medium">Programme</th><th className="px-4 py-2 font-medium">Contact</th><th className="px-4 py-2 font-medium">Status</th></tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
                <td className="px-4 py-2"><Link className="font-medium text-brand-700 hover:underline" href={`/enquiries/${e.id}`}>{e.organisation_name}</Link><div className="text-xs text-slate-500">{labelOf(ORG_KINDS, e.organisation_kind)}</div></td>
                <td className="px-4 py-2">{e.programme_name}</td>
                <td className="px-4 py-2">{e.contact_name}<div className="text-xs text-slate-500">{e.contact_email}</div></td>
                <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ENQUIRY_STATUS[e.status]?.cls}`}>{ENQUIRY_STATUS[e.status]?.label}</span></td>
              </tr>
            )) : <tr><td colSpan={5} className="px-4 py-6 text-slate-500">No enquiries{status ? " with this status" : " yet"}.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
