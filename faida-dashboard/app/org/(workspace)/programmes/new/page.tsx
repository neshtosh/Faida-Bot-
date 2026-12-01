import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { createProgrammeAction } from "../../../actions";
import { ProgrammeForm } from "@/components/org/ProgrammeForm";
import { Flash } from "@/components/org/ui";

export default async function NewProgrammePage({ searchParams }: { searchParams: { err?: string } }) {
  await requireOrgContext("setup");
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold text-slate-900">New programme</h1>
        <p className="text-sm text-slate-600">Set it up once. You can change it later, and nothing goes to anyone until you sign people up.</p>
      </div>
      <Flash searchParams={searchParams} />
      <ProgrammeForm action={createProgrammeAction} submitLabel="Create programme" />
    </>
  );
}
