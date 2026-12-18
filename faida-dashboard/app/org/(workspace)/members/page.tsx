import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { listMembers } from "@/lib/pilot/service";
import { ROLE_LABELS, type OrgRole } from "@/lib/pilot/roles";
import { orgTimeZone } from "@/lib/pilot/time";
import { fmtDateTime } from "@/lib/pilot/format";
import { resendMemberInviteAction, updateMemberAction } from "../../actions";
import { AddMemberForm } from "@/components/org/AddMemberForm";
import { Badge, Flash, Section } from "@/components/org/ui";

const WHAT_ROLES_DO: [OrgRole, string][] = [
  ["org_admin", "Everything, including the team."],
  ["programme_manager", "Set up programmes, sign people up, decide, run sessions and cases, see reports."],
  ["field_officer", "Sign people up, mark attendance, handle cases. No decisions or reports."],
  ["me_viewer", "Reports only: totals, never names."],
];

export default async function MembersPage({ searchParams }: { searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("members");
  const tz = orgTimeZone(ctx.org);
  const members = await listMembers(ctx);
  const toggle = (memberId: string, field: string, value: boolean, label: string) => (
    <form action={updateMemberAction}>
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="field" value={field} />
      <input type="hidden" name="value" value={String(value)} />
      <button className="text-xs text-brand-700 hover:underline" type="submit">{label}</button>
    </form>
  );
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Team</h1>
        <p className="text-sm text-slate-600">Who can use {ctx.org.name}&apos;s workspace, and what they can do.</p>
      </div>
      <Flash searchParams={searchParams} />
      <Section title="People">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500"><tr><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 font-medium">Role</th><th className="py-2 pr-3 font-medium">Safeguarding</th><th className="py-2 pr-3 font-medium">Last sign-in</th><th className="py-2 font-medium">Account</th></tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="border-t border-slate-100">
                  <td className="py-2 pr-3"><div className="font-medium">{m.name}</div><div className="text-xs text-slate-500">{m.email}</div></td>
                  <td className="py-2 pr-3">{ROLE_LABELS[m.role as OrgRole]}</td>
                  <td className="py-2 pr-3">{m.safeguarding ? <Badge tone="green">Allowed</Badge> : <span className="text-slate-400">No</span>} {toggle(m.id, "safeguarding", !m.safeguarding, m.safeguarding ? "Remove" : "Allow")}</td>
                  <td className="py-2 pr-3 text-slate-500">
                    {m.last_login_at ? fmtDateTime(m.last_login_at, tz) : (
                      <span className="space-y-1 block">
                        <Badge tone="amber">Invite sent</Badge>
                        <form action={resendMemberInviteAction}>
                          <input type="hidden" name="memberId" value={m.id} />
                          <button className="block text-xs text-brand-700 hover:underline" type="submit">Send a new invite</button>
                        </form>
                      </span>
                    )}
                  </td>
                  <td className="py-2">{m.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Deactivated</Badge>} {m.id !== ctx.member.id ? toggle(m.id, "active", !m.active, m.active ? "Deactivate" : "Reactivate") : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="grid gap-1 text-xs text-slate-600 md:grid-cols-2">
          {WHAT_ROLES_DO.map(([r, d]) => <div key={r}><dt className="inline font-semibold">{ROLE_LABELS[r]}:</dt> <dd className="inline">{d}</dd></div>)}
        </dl>
      </Section>
      <Section title="Add someone">
        <AddMemberForm />
      </Section>
    </>
  );
}
