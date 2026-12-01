import type { Row } from "@/lib/pilot/store";
import { questionsToForm } from "@/lib/pilot/service";

const STANDARD = [
  { key: "ward", label: "Ward", hint: "Needed for ward eligibility and the report by ward" },
  { key: "birth_year", label: "Year of birth", hint: "Needed for age eligibility and the report by age" },
  { key: "gender", label: "Gender", hint: "For the report by gender" },
  { key: "disability", label: "Disability (optional for them to answer)", hint: "For the report by disability" },
];

/** Programme setup: who qualifies, what Faida asks in the chat, dates and places. */
export function ProgrammeForm({ action, programme, submitLabel }: { action: (fd: FormData) => Promise<void>; programme?: Row; submitLabel: string }) {
  const e = (programme?.eligibility || {}) as Row;
  const q = programme ? questionsToForm(programme.questions || []) : { standard: ["ward", "birth_year", "gender"], extra: "", documents: "" };
  return (
    <form action={action} className="space-y-6">
      {programme ? <input type="hidden" name="id" value={programme.id} /> : null}
      <section className="card p-5 grid gap-4 md:grid-cols-2">
        <h2 className="md:col-span-2 text-base font-semibold">The programme</h2>
        <label className="md:col-span-1">
          <span className="label">Name</span>
          <input className="input" name="name" required defaultValue={programme?.name} placeholder="Youth Tailoring Course" />
        </label>
        <label>
          <span className="label">Short code</span>
          <input className="input" name="code" defaultValue={programme?.code} placeholder="YTC" maxLength={6} />
          <span className="hint">Starts each reference number, e.g. YTC-7K2A.</span>
        </label>
        <label className="md:col-span-2">
          <span className="label">What it offers (English)</span>
          <textarea className="input" name="description" rows={2} defaultValue={programme?.description} />
        </label>
        <label className="md:col-span-2">
          <span className="label">What it offers (Kiswahili, optional)</span>
          <textarea className="input" name="description_sw" rows={2} defaultValue={programme?.description_sw} />
        </label>
        <label>
          <span className="label">Places</span>
          <input className="input" name="places" type="number" min={1} defaultValue={programme?.places ?? ""} />
          <span className="hint">Faida stops you selecting more than this.</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">Applications open</span>
            <input className="input" name="opens_at" type="date" defaultValue={programme?.opens_at ?? ""} />
          </label>
          <label>
            <span className="label">Applications close</span>
            <input className="input" name="closes_at" type="date" defaultValue={programme?.closes_at ?? ""} />
            <span className="hint">Unfinished applications get a reminder the day before.</span>
          </label>
        </div>
      </section>

      <section className="card p-5 grid gap-4 md:grid-cols-2">
        <h2 className="md:col-span-2 text-base font-semibold">Who qualifies</h2>
        <p className="md:col-span-2 text-sm text-slate-600">Faida checks each application against these rules and shows the result next to it. Your team makes every decision.</p>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">Minimum age</span>
            <input className="input" name="minAge" type="number" min={0} defaultValue={e.minAge ?? ""} />
          </label>
          <label>
            <span className="label">Maximum age</span>
            <input className="input" name="maxAge" type="number" min={0} defaultValue={e.maxAge ?? ""} />
          </label>
        </div>
        <label>
          <span className="label">Gender</span>
          <select className="input" name="gender" defaultValue={e.gender || "any"}>
            <option value="any">Anyone</option>
            <option value="female">Women only</option>
            <option value="male">Men only</option>
          </select>
        </label>
        <label className="md:col-span-2">
          <span className="label">Wards (comma-separated)</span>
          <input className="input" name="wards" defaultValue={(e.wards || []).join(", ")} placeholder="Kolwa East, Kolwa Central" />
          <span className="hint">Leave empty if the programme is open to any ward.</span>
        </label>
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="text-base font-semibold">What Faida asks in the chat</h2>
        <fieldset className="grid gap-2 md:grid-cols-2">
          <legend className="label">Standard questions</legend>
          {STANDARD.map((s) => (
            <label key={s.key} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="standard" value={s.key} defaultChecked={q.standard.includes(s.key)} className="mt-1" />
              <span>
                {s.label}
                <span className="block text-xs text-slate-500">{s.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="block">
          <span className="label">Other questions, one per line</span>
          <textarea className="input font-mono" name="extra" rows={3} defaultValue={q.extra} placeholder={"Why do you want to join?\nWhich days can you attend? | Weekdays, Weekends, Both\nWhat do you do now? || Unafanya nini sasa?"} />
          <span className="hint">Add “ | a, b, c” for a choice. Add “ || Kiswahili wording” for the Kiswahili version.</span>
        </label>
        <label className="block">
          <span className="label">Documents, one per line (each is a photo)</span>
          <textarea className="input font-mono" name="documents" rows={2} defaultValue={q.documents} placeholder={"A photo of your ID || Picha ya kitambulisho chako"} />
        </label>
      </section>

      <button className="btn-primary" type="submit">{submitLabel}</button>
    </form>
  );
}
