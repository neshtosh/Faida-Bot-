import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { can } from "@/lib/pilot/roles";
import { fmtDate } from "@/lib/pilot/format";
import { orgTimeZone } from "@/lib/pilot/time";
import { AUDIENCE, SURVEY_KINDS, listInfo, listSurveys } from "@/lib/pilot/engagement";
import { saveInfoAction, saveSurveyAction } from "../../../../actions";
import { Badge, Empty, Flash, Section } from "@/components/org/ui";

const SURVEY_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "slate" },
  open: { label: "Open", tone: "green" },
  closed: { label: "Closed", tone: "slate" },
};

/** Information people can ask Faida about, announcements, and polls, surveys and consultations. */
export default async function EngagePage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext();
  const role = ctx.member.role;
  if (!can(role, "engage") && !can(role, "report")) return <p className="text-sm text-slate-600">You don&apos;t have access to this page.</p>;
  const edit = can(role, "engage");
  const tz = orgTimeZone(ctx.org);
  const [info, surveys] = await Promise.all([listInfo(ctx, params.id), listSurveys(ctx, params.id)]);

  return (
    <>
      <Flash searchParams={searchParams} />

      <Section title="Information for your people">
        <p className="text-sm text-slate-600">
          What people often ask: member benefits, meeting dates, how things work, who to contact. Faida answers their questions from it in the chat,
          in their language, and passes anything it can&apos;t answer to your team as a question.
        </p>
        {info.length ? (
          <ul className="divide-y divide-slate-100">
            {info.map((row) => (
              <li key={row.id} className="py-3 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  {edit ? <Link className="font-medium text-brand-700 hover:underline" href={`/org/programmes/${params.id}/engage/info/${row.id}`}>{row.title}</Link> : <span className="font-medium">{row.title}</span>}
                  <p className="text-sm text-slate-600 line-clamp-2">{row.body}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone={row.status === "published" ? "green" : "slate"}>{row.status === "published" ? "Faida answers from it" : "Draft"}</Badge>
                  <Badge tone="slate">{row.programme_id ? "This programme" : "Everyone in your organisation"}</Badge>
                  {row.announced_at ? <Badge tone="blue">Sent {fmtDate(row.announced_at, tz)}</Badge> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing yet. Add what people ask about most.</Empty>}
      </Section>

      {edit ? (
        <Section title="Add information">
          <form action={saveInfoAction} className="space-y-3">
            <input type="hidden" name="programmeId" value={params.id} />
            <label className="block"><span className="label">Title</span><input className="input" name="title" required placeholder="Member benefits" /></label>
            <label className="block"><span className="label">The information</span><textarea className="input min-h-28" name="body" required placeholder="Members can borrow up to three times their savings for school fees. Dividends are paid every March." /></label>
            <label className="block"><span className="label">In Kiswahili (optional)</span><textarea className="input min-h-20" name="body_sw" /></label>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="scope" value="programme" defaultChecked /> For this programme</label>
              <label className="flex items-center gap-2"><input type="radio" name="scope" value="everyone" /> For everyone in your organisation</label>
            </fieldset>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="status" value="published" defaultChecked /> Publish: Faida answers from it</label>
              <label className="flex items-center gap-2"><input type="radio" name="status" value="draft" /> Save as a draft</label>
            </fieldset>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="announce" /> Also send it now as an announcement (people can reply with questions)</label>
            <button className="btn-primary" type="submit">Save</button>
          </form>
        </Section>
      ) : null}

      <Section title="Polls, surveys and consultations">
        <p className="text-sm text-slate-600">People answer in the chat, one question at a time, whenever suits them. Results build here as they answer.</p>
        {surveys.length ? (
          <ul className="divide-y divide-slate-100">
            {surveys.map(({ survey: s, completed, started }) => (
              <li key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link className="font-medium text-brand-700 hover:underline" href={`/org/programmes/${params.id}/engage/surveys/${s.id}`}>{s.title}</Link>
                  <div className="text-sm text-slate-600">
                    {SURVEY_KINDS[s.kind]?.label} · {(s.questions || []).length} question{(s.questions || []).length === 1 ? "" : "s"} · {AUDIENCE[s.audience]?.label}
                    {s.anonymous ? " · Anonymous" : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {s.status !== "draft" ? <span className="text-sm text-slate-700">{completed} answered{started ? `, ${started} in progress` : ""}</span> : null}
                  <Badge tone={SURVEY_STATUS[s.status]?.tone}>{SURVEY_STATUS[s.status]?.label}</Badge>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>None yet.</Empty>}
      </Section>

      {edit ? (
        <Section title="New poll, survey or consultation">
          <form action={saveSurveyAction} className="space-y-3">
            <input type="hidden" name="programmeId" value={params.id} />
            <fieldset className="flex flex-wrap gap-4 text-sm">
              {Object.entries(SURVEY_KINDS).map(([k, v]) => (
                <label key={k} className="flex items-center gap-2"><input type="radio" name="kind" value={k} defaultChecked={k === "poll"} /> {v.label} <span className="text-slate-500">({v.hint})</span></label>
              ))}
            </fieldset>
            <label className="block"><span className="label">Title</span><input className="input" name="title" required placeholder="Best time for sessions" /></label>
            <label className="block"><span className="label">Introduction (optional; for a consultation, the background people need)</span><textarea className="input min-h-20" name="intro" /></label>
            <label className="block"><span className="label">Introduction in Kiswahili (optional)</span><textarea className="input min-h-16" name="intro_sw" /></label>
            <label className="block">
              <span className="label">Questions, one per line</span>
              <textarea className="input min-h-28 font-mono text-sm" name="questions" required placeholder={"Which time suits you best? | Morning, Afternoon, Evening\nWhat should we change? (optional)\nWould you recommend the course? || Je, ungependekeza kozi hii? | Yes, No"} />
              <span className="text-xs text-slate-500">Add &ldquo;| option, option&rdquo; for a choice, &ldquo;|| Kiswahili&rdquo; for a translation, and &ldquo;(optional)&rdquo; to let people skip a question. Otherwise people answer in their own words.</span>
            </label>
            <div className="grid gap-3 md:grid-cols-2">
              <label><span className="label">Who gets it</span>
                <select className="input" name="audience" defaultValue="taking_part">
                  {Object.entries(AUDIENCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </label>
              <label><span className="label">Closes on (optional)</span><input className="input" type="date" name="closes_at" /></label>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="anonymous" /> Anonymous: your team never sees who gave which answers</label>
            <button className="btn-primary" type="submit">Save draft</button>
          </form>
        </Section>
      ) : null}
    </>
  );
}
