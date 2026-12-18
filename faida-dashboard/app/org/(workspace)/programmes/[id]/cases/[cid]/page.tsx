import { orgTimeZone } from "@/lib/pilot/time";
import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getCase, listMembers } from "@/lib/pilot/service";
import { CASE_STATUS, CASE_TYPES, fmtDateTime } from "@/lib/pilot/format";
import { caseReplyAction, caseResolveAction, caseUpdateAction } from "../../../../../actions";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

export default async function CasePage({ params, searchParams }: { params: { id: string; cid: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("cases");
  const tz = orgTimeZone(ctx.org);
  const d = await getCase(ctx, params.cid);
  const members = (await listMembers(ctx)).filter((m) => m.active);
  const c = d.case;
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;
  const ids = <>{hidden("caseId", c.id)}{hidden("programmeId", params.id)}</>;

  return (
    <>
      <Flash searchParams={searchParams} />
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/org/programmes/${params.id}/cases`} className="text-sm text-slate-500 hover:underline">← Cases</Link>
        <h2 className="text-xl font-semibold text-slate-900">{c.reference}</h2>
        <Badge>{CASE_TYPES[c.type]}</Badge>
        <Badge tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Badge>
      </div>
      <p className="text-sm text-slate-600">
        <Link className="text-brand-700 hover:underline" href={`/org/programmes/${params.id}/people/${d.participation.id}`}>{d.name}</Link>
        {" · "}{c.summary} · opened {fmtDateTime(c.opened_at, tz)}
        {c.visibility === "authorised_only" ? " · Visible only to staff allowed to handle safeguarding" : ""}
      </p>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3 space-y-6">
          <Section title="Conversation">
            {d.messages.length ? (
              <ol className="space-y-3">
                {d.messages.map((m, i) => (
                  <li key={i} className={`rounded-lg p-3 text-sm ${m.from === "participant" ? "bg-slate-100" : "bg-brand-50 ml-6"}`}>
                    <div className="text-slate-900 whitespace-pre-wrap">{m.text}</div>
                    <div className="mt-1 text-xs text-slate-500">{m.from === "participant" ? d.name : m.by || "Staff"} · {fmtDateTime(m.at, tz)}</div>
                  </li>
                ))}
              </ol>
            ) : <Empty>No messages yet. Faida is waiting for their reply.</Empty>}
            {c.outcome ? <p className="text-sm"><strong>Outcome:</strong> {c.outcome}</p> : null}
          </Section>

          {c.status !== "closed" ? (
            <Section title="Reply or resolve">
              <form action={caseReplyAction} className="space-y-2">
                {ids}
                <label className="block"><span className="label">Reply (sent to them on WhatsApp)</span><textarea className="input" name="text" rows={2} required /></label>
                <button className="btn-secondary" type="submit">Send reply</button>
              </form>
              <form action={caseResolveAction} className="space-y-2 border-t border-slate-100 pt-4">
                {ids}
                <label className="block"><span className="label">Outcome (they&apos;re asked whether it fixed the problem)</span><textarea className="input" name="outcome" rows={2} required placeholder="Your workbook is at the ward office from Monday." /></label>
                <button className="btn-primary" type="submit">Mark resolved</button>
              </form>
            </Section>
          ) : null}
        </div>

        <div className="lg:col-span-2 space-y-6">
          <Section title="Handling">
            <form action={caseUpdateAction} className="space-y-2">
              {ids}
              <label className="block">
                <span className="label">Assigned to</span>
                <select className="input" name="assignee_id" defaultValue={c.assignee_id || ""}>
                  <option value="">Nobody</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <button className="btn-secondary" type="submit">Save</button>
            </form>
            <form action={caseUpdateAction} className="space-y-2 border-t border-slate-100 pt-4">
              {ids}
              <label className="block">
                <span className="label">Type</span>
                <select className="input" name="type" defaultValue={c.type}>
                  {Object.entries(CASE_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <span className="hint">Safeguarding hides the case from everyone except staff allowed to handle it.</span>
              </label>
              <button className="btn-secondary" type="submit">Change type</button>
            </form>
            {c.status !== "closed" ? (
              <form action={caseUpdateAction} className="border-t border-slate-100 pt-4">
                {ids}
                {hidden("status", "closed")}
                <button className="btn-secondary" type="submit">Close without messaging them</button>
              </form>
            ) : null}
          </Section>
        </div>
      </div>
    </>
  );
}
