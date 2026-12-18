import { orgTimeZone } from "@/lib/pilot/time";
import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getProgramme, listParticipants } from "@/lib/pilot/service";
import { can } from "@/lib/pilot/roles";
import { maskPhone } from "@/lib/pilot/phone";
import { AWAITING, PARTICIPATION_STATUS, fmtDateTime } from "@/lib/pilot/format";
import { importAction, signUpAction } from "../../../../actions";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

export default async function PeoplePage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string; status?: string } }) {
  const ctx = await requireOrgContext("people");
  const tz = orgTimeZone(ctx.org);
  const programme = await getProgramme(ctx, params.id);
  const all = await listParticipants(ctx, params.id);
  const filter = searchParams.status && PARTICIPATION_STATUS[searchParams.status] ? searchParams.status : null;
  const rows = filter ? all.filter((r) => r.participation.status === filter) : all;
  const counts = Object.fromEntries(Object.keys(PARTICIPATION_STATUS).map((s) => [s, all.filter((r) => r.participation.status === s).length]));
  const open = programme.status !== "closed" && can(ctx.member.role, "signUp");
  const base = `/org/programmes/${params.id}/people`;

  return (
    <>
      <Flash searchParams={searchParams} />
      {open ? (
        <div className="grid gap-6 md:grid-cols-2">
          <Section title="Sign someone up">
            <p className="text-sm text-slate-600">Faida sends them a WhatsApp message that names your organisation and asks them to reply YES. Nothing else is sent until they do.</p>
            <form action={signUpAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="programmeId" value={params.id} />
              <label><span className="label">Full name</span><input className="input" name="name" required /></label>
              <label><span className="label">Phone</span><input className="input" name="phone" inputMode="tel" required placeholder="0712 345 678" /></label>
              <label><span className="label">Ward (optional)</span><input className="input" name="ward" /></label>
              <label>
                <span className="label">Language</span>
                <select className="input" name="language" defaultValue="en"><option value="en">English</option><option value="sw">Kiswahili</option></select>
              </label>
              <div className="sm:col-span-2"><button className="btn-primary" type="submit">Sign up</button></div>
            </form>
          </Section>
          <Section title="Sign up a list">
            <p className="text-sm text-slate-600">A CSV with columns <code>name, phone</code>, and optionally <code>ward, language</code> (en or sw). Use only people who have agreed to hear about this programme from you.</p>
            <form action={importAction} className="space-y-3">
              <input type="hidden" name="programmeId" value={params.id} />
              <label className="block"><span className="label">CSV file</span><input className="block text-sm" type="file" name="file" accept=".csv,text/csv" /></label>
              <label className="block"><span className="label">…or paste it</span><textarea className="input font-mono" name="csv" rows={3} placeholder={"name,phone,ward,language\nAchieng Otieno,0712345678,Kolwa East,sw"} /></label>
              <button className="btn-secondary" type="submit">Sign up everyone</button>
            </form>
          </Section>
        </div>
      ) : null}

      <Section title={`People (${all.length})`}>
        <div className="flex flex-wrap gap-2 text-xs">
          <Link href={base} className={`rounded-full px-3 py-1 border ${!filter ? "bg-slate-900 text-white border-slate-900" : "border-slate-200"}`}>All {all.length}</Link>
          {Object.entries(PARTICIPATION_STATUS).filter(([s]) => counts[s]).map(([s, v]) => (
            <Link key={s} href={`${base}?status=${s}`} className={`rounded-full px-3 py-1 border ${filter === s ? "bg-slate-900 text-white border-slate-900" : "border-slate-200"}`}>{v.label} {counts[s]}</Link>
          ))}
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium hidden sm:table-cell">Phone</th><th className="py-2 pr-3 font-medium">Ward</th><th className="py-2 pr-3 font-medium">Status</th><th className="py-2 pr-3 font-medium hidden md:table-cell">Faida is waiting for</th><th className="py-2 font-medium hidden md:table-cell">Updated</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = PARTICIPATION_STATUS[r.participation.status];
                  return (
                    <tr key={r.participation.id} className="border-t border-slate-100">
                      <td className="py-2 pr-3"><Link className="font-medium text-brand-700 hover:underline" href={`${base}/${r.participation.id}`}>{r.name}</Link></td>
                      <td className="py-2 pr-3 text-slate-600 whitespace-nowrap hidden sm:table-cell">{maskPhone(r.phone)}</td>
                      <td className="py-2 pr-3">{r.person.ward || "—"}</td>
                      <td className="py-2 pr-3"><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="py-2 pr-3 text-slate-600 hidden md:table-cell">{r.participation.awaiting ? AWAITING[r.participation.awaiting] || "—" : "—"}</td>
                      <td className="py-2 text-slate-500 hidden md:table-cell">{fmtDateTime(r.participation.updated_at, tz)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>No one here yet.</Empty>}
      </Section>
    </>
  );
}
