import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getProgramme, listParticipants } from "@/lib/pilot/service";
import { closeProgrammeAction, updateProgrammeAction } from "../../../../actions";
import { ProgrammeForm } from "@/components/org/ProgrammeForm";
import { Flash, Section } from "@/components/org/ui";

export default async function SetupPage({ params, searchParams }: { params: { id: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("setup");
  const programme = await getProgramme(ctx, params.id);
  const enrolled = (await listParticipants(ctx, params.id)).filter((r) => r.participation.status === "enrolled");
  const started = (await listParticipants(ctx, params.id)).some((r) => r.participation.reference_code);
  return (
    <>
      <Flash searchParams={searchParams} />
      {started ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Applications have started. Changing the questions affects only people who haven&apos;t answered them yet.</p> : null}
      {programme.status !== "closed" ? <ProgrammeForm action={updateProgrammeAction} programme={programme} submitLabel="Save changes" /> : null}

      {programme.status !== "closed" ? (
        <div id="close">
          <Section title="Close the programme">
            <p className="text-sm text-slate-600">Tick everyone who completed it. Everyone else taking part is recorded as not completing. Each person gets a closing message asking what difference the programme made.</p>
            <form action={closeProgrammeAction} className="space-y-3">
              <input type="hidden" name="id" value={programme.id} />
              {enrolled.length ? (
                <ul className="grid gap-1 sm:grid-cols-2">
                  {enrolled.map((r) => (
                    <li key={r.participation.id}>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="completed" value={r.participation.id} defaultChecked /> {r.name}</label>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-slate-500">Nobody is taking part yet.</p>}
              <button className="btn-danger" type="submit">Close the programme</button>
            </form>
          </Section>
        </div>
      ) : <p className="text-sm text-slate-600">This programme is closed.</p>}
    </>
  );
}
