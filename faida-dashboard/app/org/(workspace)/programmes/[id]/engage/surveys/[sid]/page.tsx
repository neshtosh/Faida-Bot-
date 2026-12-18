import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { can } from "@/lib/pilot/roles";
import { fmtDate, fmtDateTime } from "@/lib/pilot/format";
import { orgTimeZone } from "@/lib/pilot/time";
import { ANONYMOUS_MIN, AUDIENCE, SURVEY_KINDS, surveyQuestionsToText, surveyResults } from "@/lib/pilot/engagement";
import { closeSurveyAction, deleteSurveyAction, saveSurveyAction, sendSurveyAction } from "../../../../../../actions";
import { Badge, Empty, Flash, Section, Stat } from "@/components/org/ui";

export default async function SurveyPage({ params, searchParams }: { params: { id: string; sid: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext();
  const role = ctx.member.role;
  if (!can(role, "engage") && !can(role, "report")) return <p className="text-sm text-slate-600">You don&apos;t have access to this page.</p>;
  const edit = can(role, "engage");
  const tz = orgTimeZone(ctx.org);
  const r = await surveyResults(ctx, params.sid);
  const s = r.survey;
  const hidden = s.anonymous && r.completed < ANONYMOUS_MIN;
  const hidden_ = (n: number) => `Written answers appear once ${ANONYMOUS_MIN} people have answered (${n} so far), so nobody can be identified.`;

  return (
    <div className="space-y-4">
      <Link href={`/org/programmes/${params.id}/engage`} className="text-sm text-slate-500 hover:underline">← Engage</Link>
      <Flash searchParams={searchParams} />
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold text-slate-900">{s.title}</h2>
        <Badge tone={s.status === "open" ? "green" : "slate"}>{s.status === "draft" ? "Draft" : s.status === "open" ? "Open" : "Closed"}</Badge>
        {s.anonymous ? <Badge tone="blue">Anonymous</Badge> : null}
      </div>
      <p className="text-sm text-slate-600">
        {SURVEY_KINDS[s.kind]?.label} · {AUDIENCE[s.audience]?.label}
        {s.sent_at ? ` · Sent ${fmtDateTime(s.sent_at, tz)}` : ""}{s.closes_at ? ` · Closes ${fmtDate(s.closes_at, tz)}` : ""}
      </p>

      {s.status === "draft" && edit ? (
        <>
          <Section title="Check it, then send it">
            <p className="text-sm text-slate-600">
              Everyone in the audience gets a WhatsApp invitation and answers whenever suits them (they reply START, or tell Faida they&apos;d like to answer).
              Once it&apos;s sent, the questions can&apos;t change.
            </p>
            <div className="flex flex-wrap gap-2">
              <form action={sendSurveyAction}>
                <input type="hidden" name="programmeId" value={params.id} />
                <input type="hidden" name="surveyId" value={s.id} />
                <button className="btn-primary" type="submit">Send it now</button>
              </form>
              <form action={deleteSurveyAction}>
                <input type="hidden" name="programmeId" value={params.id} />
                <input type="hidden" name="surveyId" value={s.id} />
                <button className="btn-danger" type="submit">Delete draft</button>
              </form>
            </div>
          </Section>
          <Section title="Edit">
            <form action={saveSurveyAction} className="space-y-3">
              <input type="hidden" name="programmeId" value={params.id} />
              <input type="hidden" name="surveyId" value={s.id} />
              <fieldset className="flex flex-wrap gap-4 text-sm">
                {Object.entries(SURVEY_KINDS).map(([k, v]) => (
                  <label key={k} className="flex items-center gap-2"><input type="radio" name="kind" value={k} defaultChecked={s.kind === k} /> {v.label}</label>
                ))}
              </fieldset>
              <label className="block"><span className="label">Title</span><input className="input" name="title" required defaultValue={s.title} /></label>
              <label className="block"><span className="label">Introduction (optional)</span><textarea className="input min-h-20" name="intro" defaultValue={s.intro} /></label>
              <label className="block"><span className="label">Introduction in Kiswahili (optional)</span><textarea className="input min-h-16" name="intro_sw" defaultValue={s.intro_sw} /></label>
              <label className="block">
                <span className="label">Questions, one per line</span>
                <textarea className="input min-h-28 font-mono text-sm" name="questions" required defaultValue={surveyQuestionsToText(s.questions)} />
                <span className="text-xs text-slate-500">&ldquo;| option, option&rdquo; for a choice, &ldquo;|| Kiswahili&rdquo; for a translation, &ldquo;(optional)&rdquo; to let people skip.</span>
              </label>
              <div className="grid gap-3 md:grid-cols-2">
                <label><span className="label">Who gets it</span>
                  <select className="input" name="audience" defaultValue={s.audience}>
                    {Object.entries(AUDIENCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </label>
                <label><span className="label">Closes on (optional)</span><input className="input" type="date" name="closes_at" defaultValue={s.closes_at || ""} /></label>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="anonymous" defaultChecked={s.anonymous} /> Anonymous</label>
              <button className="btn-primary" type="submit">Save changes</button>
            </form>
          </Section>
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Invited" value={r.invited} />
            <Stat label="Answered" value={r.completed} />
            <Stat label="Response rate" value={r.invited ? `${Math.round((r.completed / r.invited) * 100)}%` : "—"} />
          </div>
          {r.questions.map((q, i) => (
            <Section key={q.key} title={`${i + 1}. ${q.label}`}>
              <p className="text-sm text-slate-500">{q.answered} answered</p>
              {q.counts ? (
                <ul className="space-y-2">
                  {q.counts.map((c) => {
                    const pct = q.answered ? Math.round((c.n / q.answered) * 100) : 0;
                    return (
                      <li key={c.option}>
                        <div className="flex justify-between text-sm"><span>{c.option}</span><span className="font-medium">{c.n} ({pct}%)</span></div>
                        <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-brand-600" style={{ width: `${pct}%` }} /></div>
                      </li>
                    );
                  })}
                </ul>
              ) : q.textsHidden ? <p className="text-sm text-slate-600">{hidden_(r.completed)}</p> : q.texts && q.texts.length ? (
                <ul className="space-y-2">
                  {q.texts.map((t, k) => (
                    <li key={k} className="rounded-md bg-slate-50 p-2 text-sm">
                      “{t.text}”{t.name ? <span className="text-slate-500">: {t.name}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : <Empty>No answers yet.</Empty>}
            </Section>
          ))}
          <div className="flex flex-wrap gap-2">
            <a className="btn-secondary" href={`/api/org/surveys/${s.id}/csv`}>Download answers (CSV)</a>
            {s.status === "open" && edit ? (
              <form action={closeSurveyAction}>
                <input type="hidden" name="programmeId" value={params.id} />
                <input type="hidden" name="surveyId" value={s.id} />
                <button className="btn-danger" type="submit">Close it</button>
              </form>
            ) : null}
          </div>
          {hidden ? <p className="text-xs text-slate-500">{hidden_(r.completed)} The CSV follows the same rule.</p> : null}
        </>
      )}
    </div>
  );
}
