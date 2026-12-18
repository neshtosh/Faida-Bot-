import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { can } from "@/lib/pilot/roles";
import { APPLY_CHANNELS, labelOf, ORG_KINDS, WANTS } from "@/lib/pilot/kinds";
import { orgTimeZone, TIME_ZONES } from "@/lib/pilot/time";
import { fmtDate } from "@/lib/pilot/format";
import { updateProfileAction } from "../../actions";
import { Badge, Flash, Section } from "@/components/org/ui";

type Search = { msg?: string; err?: string; welcome?: string };

export default async function ProfilePage({ searchParams }: { searchParams: Search }) {
  const { org, member } = await requireOrgContext();
  const p = (org.profile || {}) as Record<string, any>;
  const canEdit = can(member.role, "profile");
  const yesNo = (x: string) => (x === "yes" ? "Yes" : x === "no" ? "No" : "Not answered");
  const told: [string, string][] = [
    ["How people take part now", (p.apply_today || []).map((x: string) => labelOf(APPLY_CHANNELS, x)).join(", ") || "Not answered"],
    ["You have a list of people", `${yesNo(p.has_list)}${p.list_size ? ` (about ${p.list_size})` : ""}`],
    ["Your programme has sessions", yesNo(p.has_sessions)],
    ["You want Faida to", (p.wants || []).map((x: string) => labelOf(WANTS, x)).join("; ") || "Not answered"],
    ["Anything else", p.anything_else || "—"],
  ];
  const field = (name: string, label: string, opts: { type?: string; hint?: string } = {}) => (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" name={name} type={opts.type || "text"} defaultValue={name === "name" ? org.name : name === "contact_phone" && /^\d{9,15}$/.test(p[name] || "") ? `+${p[name]}` : p[name] || ""} disabled={!canEdit} required={name === "name"} />
      {opts.hint ? <span className="mt-1 block text-xs text-slate-500">{opts.hint}</span> : null}
    </label>
  );
  return (
    <>
      {searchParams.welcome ? (
        <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-1">
          <p className="font-semibold">Welcome to Faida, {String(member.name).split(/\s+/)[0]}.</p>
          <p>This is {org.name}&apos;s profile, filled in from the form you sent. Check it, then go to <Link className="underline font-medium" href="/org">Programmes</Link> to review the draft programme and open it for applications.</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{org.name}</h1>
          <p className="text-sm text-slate-600">{labelOf(ORG_KINDS, org.kind)} · on Faida since {fmtDate(org.created_at, orgTimeZone(org))}</p>
        </div>
        <Badge tone="green">Active</Badge>
      </div>
      <Flash searchParams={searchParams} />
      <form action={updateProfileAction} className="space-y-6">
        <Section title="Organisation">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Name")}
            <label className="block">
              <span className="label">Type</span>
              <select className="input" name="kind" defaultValue={org.kind} disabled={!canEdit}>
                {ORG_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="label">About your organisation</span>
              <textarea className="input" name="about" rows={3} defaultValue={p.about || ""} disabled={!canEdit} placeholder="A sentence or two on what you do and who you serve" />
            </label>
            {field("website", "Website (optional)")}
          </div>
        </Section>
        <Section title="Where you work">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("area", "County, region or area")}
            {field("wards", "Wards or locations", { hint: "Separate them with commas." })}
            <label className="block">
              <span className="label">Time zone</span>
              <select className="input" name="timezone" defaultValue={orgTimeZone(org)} disabled={!canEdit}>
                {TIME_ZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
              </select>
              <span className="text-xs text-slate-500">Session times, reminders and closing dates use it.</span>
            </label>
          </div>
        </Section>
        <Section title="Main contact">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("contact_name", "Name")}
            {field("contact_role", "Role")}
            {field("contact_email", "Email", { type: "email" })}
            {field("contact_phone", "Phone")}
          </div>
        </Section>
        {canEdit ? <button className="btn-primary" type="submit">Save profile</button> : <p className="text-sm text-slate-500">Only your organisation&apos;s admin can change the profile.</p>}
      </form>
      {p.enquiry_id ? (
        <Section title="What you told us when you signed up">
          <dl className="divide-y divide-slate-100 text-sm">
            {told.map(([k, v]) => <div key={k} className="grid gap-1 py-2 sm:grid-cols-3 sm:gap-3"><dt className="text-slate-500">{k}</dt><dd className="sm:col-span-2 whitespace-pre-wrap">{v}</dd></div>)}
          </dl>
        </Section>
      ) : null}
    </>
  );
}
