import Link from "next/link";
import { notFound } from "next/navigation";
import { getPilotStore } from "@/lib/pilot/store";
import { getOrganisationOverview } from "@/lib/pilot/onboarding";
import { labelOf, ORG_KINDS } from "@/lib/pilot/kinds";
import { fmtDateTime, ORG_STATUS, PROGRAMME_STATUS } from "@/lib/pilot/format";
import { ROLE_LABELS, type OrgRole } from "@/lib/pilot/roles";
import { manageOrganisationAction } from "../actions";

export const dynamic = "force-dynamic";

function Op({ id, op, label, tone = "secondary" }: { id: string; op: string; label: string; tone?: "secondary" | "primary" | "danger" }) {
  const cls = tone === "primary" ? "btn-primary" : tone === "danger" ? "btn-secondary text-red-700 border-red-200" : "btn-secondary";
  return (
    <form action={manageOrganisationAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="op" value={op} />
      <button className={cls} type="submit">{label}</button>
    </form>
  );
}

export default async function OrganisationPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const o = getPilotStore() ? await getOrganisationOverview(params.id) : null;
  if (!o) notFound();
  const { org, members, programmes, invite, enquiry } = o;
  const p = (org.profile || {}) as Record<string, any>;
  const status = ORG_STATUS[org.status] || ORG_STATUS.active;
  const admins = members.filter((m) => m.role === "org_admin");
  const invitee = invite ? members.find((m) => m.id === invite.member_id) : null;
  const to = invitee ? ` to ${invitee.email}` : "";
  const inviteState = !invite
    ? "No invite yet."
    : invite.status === "accepted"
      ? `Accepted ${fmtDateTime(invite.accepted_at)}. Their admin has set a password.`
      : invite.status === "scheduled"
        ? `Scheduled for ${fmtDateTime(invite.send_after)}${to}.${org.status === "suspended" ? " Waiting while the organisation is suspended." : ""}`
        : invite.status === "held"
          ? "Held. It won't go out until you release it."
          : invite.status === "sent"
            ? `Sent ${fmtDateTime(invite.sent_at)}${to}. The link works for 24 hours.`
            : `Couldn't be sent: ${invite.error || "unknown error"}. Send a new one.`;
  const waitingAdmin = admins.some((m) => !m.last_login_at) && invite?.status !== "accepted";
  const profileRows: [string, string][] = [
    ["Contact", [p.contact_name, p.contact_role].filter(Boolean).join(", ") || "—"],
    ["Email", p.contact_email || "—"],
    ["Phone", p.contact_phone ? `+${String(p.contact_phone).replace(/^\+/, "")}` : "—"],
    ["Area", p.area || "—"],
    ["Wards", p.wards || "—"],
    ["About", p.about || "—"],
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <Link href="/organisations" className="text-sm text-slate-500 hover:underline">← Partner organisations</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{org.name}</h1>
          <p className="text-slate-600">{labelOf(ORG_KINDS, org.kind)} · added {fmtDateTime(org.created_at)}{enquiry ? <> · from <Link className="text-brand-700 hover:underline" href={`/enquiries/${enquiry.id}`}>their enquiry</Link></> : null}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${status.cls}`}>{status.label}</span>
      </div>
      {searchParams.err ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{searchParams.err}</p> : null}
      {searchParams.msg ? <p role="status" className="rounded-md border border-brand-200 bg-brand-50 p-3 text-sm text-brand-800">{searchParams.msg}</p> : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3 space-y-6">
          <section className="card p-5">
            <h2 className="font-semibold mb-3">Profile</h2>
            <dl className="divide-y divide-slate-100 text-sm">
              {profileRows.map(([k, v]) => <div key={k} className="grid grid-cols-3 gap-3 py-2"><dt className="text-slate-500">{k}</dt><dd className="col-span-2 whitespace-pre-wrap break-words">{v}</dd></div>)}
            </dl>
          </section>
          <section className="card p-5">
            <h2 className="font-semibold mb-3">Staff</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {members.map((m) => (
                <li key={m.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span><span className="font-medium">{m.name}</span> · {m.email}</span>
                  <span className="text-slate-500">{ROLE_LABELS[m.role as OrgRole]}{m.last_login_at ? ` · last in ${fmtDateTime(m.last_login_at)}` : " · hasn't signed in yet"}{!m.active ? " · deactivated" : ""}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="card p-5">
            <h2 className="font-semibold mb-3">Programmes</h2>
            {programmes.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {programmes.map((pr) => <li key={pr.id} className="py-2 flex justify-between gap-2"><span className="font-medium">{pr.name}</span><span className="text-slate-500">{PROGRAMME_STATUS[pr.status] || pr.status}</span></li>)}
              </ul>
            ) : <p className="text-sm text-slate-500">No programmes.</p>}
          </section>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <section className="card p-5 space-y-3">
            <h2 className="font-semibold">Invite email</h2>
            <p className="text-sm text-slate-700">{inviteState}</p>
            <div className="flex flex-wrap gap-2">
              {invite && ["scheduled", "held"].includes(invite.status) ? <Op id={org.id} op="send_now" label="Send now" tone="primary" /> : null}
              {invite?.status === "scheduled" ? <Op id={org.id} op="hold" label="Hold" /> : null}
              {invite?.status === "held" ? <Op id={org.id} op="release" label="Release" /> : null}
              {waitingAdmin && invite && !["scheduled", "held"].includes(invite.status) ? <Op id={org.id} op="resend" label="Send a new invite" /> : null}
            </div>
          </section>

          <section className="card p-5 space-y-3">
            <h2 className="font-semibold">Account</h2>
            {org.status === "suspended" ? (
              <>
                <p className="text-sm text-slate-700">Suspended {fmtDateTime(org.suspended_at)}. Their staff can&apos;t sign in, and their invites and WhatsApp messages are waiting.</p>
                <Op id={org.id} op="reactivate" label="Reactivate" tone="primary" />
              </>
            ) : (
              <>
                <p className="text-sm text-slate-700">Suspending stops their staff signing in and holds their invites and WhatsApp messages. You can reactivate them at any time.</p>
                <Op id={org.id} op="suspend" label="Suspend" />
              </>
            )}
          </section>

          <section className="card p-5 space-y-3 border-red-200">
            <h2 className="font-semibold text-red-800">Delete</h2>
            <p className="text-sm text-slate-700">Deletes the organisation and everything in it: staff accounts, programmes, people, applications, attendance and cases. This can&apos;t be undone. Their enquiry is kept, marked declined.</p>
            <form action={manageOrganisationAction} className="space-y-2">
              <input type="hidden" name="id" value={org.id} />
              <input type="hidden" name="op" value="delete" />
              <label className="block">
                <span className="label">Type <strong>{org.name}</strong> to confirm</span>
                <input className="input" name="confirm_name" autoComplete="off" required />
              </label>
              <button className="btn-secondary text-red-700 border-red-200" type="submit">Delete organisation</button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
