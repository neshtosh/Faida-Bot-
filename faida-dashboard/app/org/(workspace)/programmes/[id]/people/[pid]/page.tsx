import { orgTimeZone } from "@/lib/pilot/time";
import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getParticipant, listCases } from "@/lib/pilot/service";
import { can } from "@/lib/pilot/roles";
import { AWAITING, CASE_STATUS, CASE_TYPES, PARTICIPATION_STATUS, fmtDateTime } from "@/lib/pilot/format";
import { decideAction, requestInfoAction } from "../../../../../actions";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

const CHECK_TONE: Record<string, string> = { pass: "green", fail: "red", missing: "amber" };
const CHECK_LABEL: Record<string, string> = { pass: "Met", fail: "Not met", missing: "Missing" };

export default async function PersonPage({ params, searchParams }: { params: { id: string; pid: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("people");
  const tz = orgTimeZone(ctx.org);
  const d = await getParticipant(ctx, params.pid);
  const { visible: cases } = await listCases(ctx, params.id);
  const myCases = cases.filter((c) => c.participation_id === d.participation.id);
  const st = PARTICIPATION_STATUS[d.participation.status];
  const qs = (d.programme.questions || []) as Record<string, any>[];
  const docs = (d.application?.documents || []) as Record<string, any>[];
  const canDecide = can(ctx.member.role, "decide");
  const docHref = (ref: string) => `/api/org/documents?participation=${d.participation.id}&ref=${encodeURIComponent(ref)}`;

  return (
    <>
      <Flash searchParams={searchParams} />
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/org/programmes/${params.id}/people`} className="text-sm text-slate-500 hover:underline">← People</Link>
        <h2 className="text-xl font-semibold text-slate-900">{d.name}</h2>
        <Badge tone={st.tone}>{st.label}</Badge>
        {d.participation.reference_code ? <code className="text-sm text-slate-600">{d.participation.reference_code}</code> : null}
      </div>
      <p className="text-sm text-slate-600">
        {d.phone ? `+${d.phone}` : "No phone number"} · Ward: {d.person.ward || "not given"} · Messages in {d.person.language === "sw" ? "Kiswahili" : "English"}
        {d.participation.awaiting && AWAITING[d.participation.awaiting] ? ` · Faida is waiting for ${AWAITING[d.participation.awaiting]}` : ""}
      </p>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3 space-y-6">
          <Section title="Application">
            {!d.application ? <Empty>They haven&apos;t started applying yet.</Empty> : (
              <>
                <dl className="divide-y divide-slate-100 text-sm">
                  {qs.map((q) => {
                    const doc = docs.find((x) => x.key === q.key);
                    const v = d.answers[q.key];
                    return (
                      <div key={q.key} className="py-2 grid grid-cols-3 gap-3">
                        <dt className="text-slate-500">{q.label?.en}</dt>
                        <dd className="col-span-2">
                          {q.type === "photo" ? (doc ? <a className="text-brand-700 hover:underline" href={docHref(doc.ref)} target="_blank" rel="noreferrer">View photo</a> : <span className="text-slate-400">Not sent</span>)
                            : v === true ? "Yes" : v === false ? "No" : v == null ? <span className="text-slate-400">—</span> : String(v)}
                        </dd>
                      </div>
                    );
                  })}
                  {docs.filter((x) => String(x.key).startsWith("case:")).map((x) => (
                    <div key={x.ref} className="py-2 grid grid-cols-3 gap-3"><dt className="text-slate-500">Sent on {String(x.key).slice(5)}</dt><dd className="col-span-2"><a className="text-brand-700 hover:underline" href={docHref(x.ref)} target="_blank" rel="noreferrer">View photo</a></dd></div>
                  ))}
                </dl>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Automatic checks</h3>
                  <p className="text-xs text-slate-500 mb-2">Faida checks the answers against the programme&apos;s rules. Your team makes the decision.</p>
                  {(d.application.checks || []).length ? (
                    <ul className="space-y-1 text-sm">
                      {(d.application.checks as Record<string, string>[]).map((c) => (
                        <li key={c.rule} className="flex items-center gap-2"><Badge tone={CHECK_TONE[c.result]}>{CHECK_LABEL[c.result]}</Badge> {c.label}</li>
                      ))}
                    </ul>
                  ) : <Empty>Checks run when they send the application.</Empty>}
                </div>
              </>
            )}
          </Section>

          {canDecide && d.participation.status === "applied" ? (
            <Section title="Decide">
              <div className="grid gap-4 md:grid-cols-2">
                <form action={decideAction} className="space-y-2">
                  <input type="hidden" name="participationId" value={d.participation.id} />
                  <input type="hidden" name="programmeId" value={params.id} />
                  <input type="hidden" name="decision" value="selected" />
                  <label className="block"><span className="label">Note (optional)</span><input className="input" name="reason" /></label>
                  <button className="btn-primary" type="submit">Select</button>
                </form>
                <form action={decideAction} className="space-y-2">
                  <input type="hidden" name="participationId" value={d.participation.id} />
                  <input type="hidden" name="programmeId" value={params.id} />
                  <input type="hidden" name="decision" value="not_selected" />
                  <label className="block"><span className="label">Reason (they can ask for it)</span><input className="input" name="reason" required /></label>
                  <button className="btn-secondary" type="submit">Don&apos;t select</button>
                </form>
              </div>
              <form action={requestInfoAction} className="space-y-2 border-t border-slate-100 pt-4">
                <input type="hidden" name="participationId" value={d.participation.id} />
                <input type="hidden" name="programmeId" value={params.id} />
                <label className="block"><span className="label">Or ask them for something first</span><input className="input" name="request" placeholder="Please send a clearer photo of the back of your ID." required /></label>
                <button className="btn-secondary" type="submit">Send request</button>
              </form>
            </Section>
          ) : null}

          {d.decisions.length ? (
            <Section title="Decisions">
              <ul className="text-sm space-y-1">
                {d.decisions.map((x) => <li key={x.id}>{fmtDateTime(x.decided_at, tz)}: {x.decision === "selected" ? "Selected" : "Not selected"}{x.reason ? `. ${x.reason}` : ""}</li>)}
              </ul>
            </Section>
          ) : null}
        </div>

        <div className="lg:col-span-2 space-y-6">
          <Section title="Cases">
            {myCases.length ? (
              <ul className="space-y-2 text-sm">
                {myCases.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2">
                    <Link className="text-brand-700 hover:underline font-medium" href={`/org/programmes/${params.id}/cases/${c.id}`}>{c.reference}</Link>
                    <span>{CASE_TYPES[c.type]}</span>
                    <Badge tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Badge>
                  </li>
                ))}
              </ul>
            ) : <Empty>No cases.</Empty>}
          </Section>
          <Section title="Timeline">
            <ol className="space-y-3 text-sm">
              {d.timeline.map((e) => (
                <li key={e.id} className="border-l-2 border-slate-200 pl-3">
                  <div className="text-slate-900">{e.summary}</div>
                  {e.detail?.text ? <div className="text-slate-700 italic">“{e.detail.text}”</div> : null}
                  <div className="text-xs text-slate-500">{fmtDateTime(e.created_at, tz)} · {e.actorName}</div>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
