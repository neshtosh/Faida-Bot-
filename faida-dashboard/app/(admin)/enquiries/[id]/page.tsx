import Link from "next/link";
import { notFound } from "next/navigation";
import { getPilotStore, type Row } from "@/lib/pilot/store";
import { APPLY_CHANNELS, labelOf, ORG_KINDS, PROGRAMME_TYPES, WANTS } from "@/lib/pilot/kinds";
import { fmtDate, fmtDateTime } from "@/lib/pilot/format";
import { updateEnquiryAction } from "../actions";
import { SetUpPartnerForm } from "@/components/org/SetUpPartnerForm";

export const dynamic = "force-dynamic";

const STAGES: Record<string, string> = { running: "Running already", planned: "Planned, with dates", idea: "Still being designed" };

export default async function EnquiryPage({ params, searchParams }: { params: { id: string }; searchParams: { saved?: string } }) {
  const store = getPilotStore();
  const e = store ? await store.get("programme_enquiries", params.id) : null;
  if (!e) notFound();
  const d = (e.details || {}) as Row;
  const yesNo = (x: string) => (x === "yes" ? "Yes" : x === "no" ? "No" : "Not answered");
  const rows: [string, React.ReactNode][] = [
    ["What it offers", labelOf(PROGRAMME_TYPES, d.programme_type)],
    ["Description", <span key="d" className="whitespace-pre-wrap">{d.description}</span>],
    ["Stage", STAGES[d.stage] || "—"],
    ["Places", d.places ?? "—"],
    ["Applications", `${d.opens_at ? `open ${fmtDate(d.opens_at)}` : "no opening date"}${d.closes_at ? `, close ${fmtDate(d.closes_at)}` : ""}`],
    ["Area", d.area || "—"],
    ["Wards", d.wards || "Any"],
    ["Age", d.min_age || d.max_age ? `${d.min_age || "?"}–${d.max_age || "?"}` : "Any"],
    ["Gender", d.gender === "female" ? "Women only" : d.gender === "male" ? "Men only" : "Anyone"],
    ["Other conditions", d.other_conditions || "—"],
    ["Documents", d.documents ? <span key="doc" className="whitespace-pre-wrap">{d.documents}</span> : "—"],
    ["How people apply now", (d.apply_today || []).map((x: string) => labelOf(APPLY_CHANNELS, x)).join(", ") || "—"],
    ["Has a list of people", `${yesNo(d.has_list)}${d.list_size ? ` (about ${d.list_size})` : ""}`],
    ["Has sessions", yesNo(d.has_sessions)],
    ["Wants Faida to", (d.wants || []).map((x: string) => labelOf(WANTS, x)).join("; ") || "—"],
    ["Anything else", d.anything_else ? <span key="ae" className="whitespace-pre-wrap">{d.anything_else}</span> : "—"],
  ];
  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <Link href="/enquiries" className="text-sm text-slate-500 hover:underline">← Programme enquiries</Link>
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{e.programme_name}</h1>
        <p className="text-slate-600">{e.organisation_name} · {labelOf(ORG_KINDS, e.organisation_kind)} · received {fmtDateTime(e.created_at)}</p>
      </div>
      {searchParams.saved ? <p role="status" className="rounded-md border border-brand-200 bg-brand-50 p-3 text-sm text-brand-800">Saved.</p> : null}
      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card p-5 lg:col-span-3">
          <h2 className="font-semibold mb-3">Their answers</h2>
          <dl className="divide-y divide-slate-100 text-sm">
            {rows.map(([k, v]) => <div key={k} className="grid grid-cols-3 gap-3 py-2"><dt className="text-slate-500">{k}</dt><dd className="col-span-2">{v}</dd></div>)}
          </dl>
        </section>
        <div className="lg:col-span-2 space-y-6">
          <section className="card p-5 space-y-1 text-sm">
            <h2 className="font-semibold mb-2">Contact</h2>
            <p className="font-medium">{e.contact_name}{e.contact_role ? `, ${e.contact_role}` : ""}</p>
            <p><a className="text-brand-700 hover:underline" href={`mailto:${e.contact_email}`}>{e.contact_email}</a></p>
            {e.contact_phone ? <p><a className="text-brand-700 hover:underline" href={`tel:+${e.contact_phone}`}>+{e.contact_phone}</a> · <a className="text-brand-700 hover:underline" href={`https://wa.me/${e.contact_phone}`} target="_blank" rel="noreferrer">WhatsApp</a></p> : null}
          </section>
          <section className="card p-5 space-y-3">
            <h2 className="font-semibold">Set up</h2>
            {e.status === "set_up" ? (
              e.org_id ? (
                <p className="text-sm text-slate-600">
                  Set up. The organisation, its admin and a draft programme exist. Manage the invite email and the account there.{" "}
                  <Link className="font-medium text-brand-700 hover:underline" href={`/organisations/${e.org_id}`}>Manage the organisation</Link>
                </p>
              ) : <p className="text-sm text-slate-600">Set up, but the organisation has since been deleted.</p>
            ) : <SetUpPartnerForm id={e.id} />}
          </section>
          <section className="card p-5 space-y-3">
            <h2 className="font-semibold">Status and notes</h2>
            {e.status !== "set_up" ? (
              <div className="flex flex-wrap gap-2">
                {(["new", "contacted", "declined"] as const).filter((s) => s !== e.status).map((s) => (
                  <form key={s} action={updateEnquiryAction}>
                    <input type="hidden" name="id" value={e.id} />
                    <input type="hidden" name="status" value={s} />
                    <button className="btn-secondary" type="submit">Mark as {s}</button>
                  </form>
                ))}
              </div>
            ) : null}
            <form action={updateEnquiryAction} className="space-y-2">
              <input type="hidden" name="id" value={e.id} />
              <textarea className="input" name="notes" rows={4} defaultValue={e.notes} placeholder="Notes for the Faida team" />
              <button className="btn-secondary" type="submit">Save notes</button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
