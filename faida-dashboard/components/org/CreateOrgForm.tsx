"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createOrganisationAction, type CreateOrgState } from "@/app/(admin)/organisations/actions";

const KINDS = [
  ["county", "County or ward"], ["national", "National programme or agency"], ["ngo", "NGO or community group"],
  ["foundation", "Foundation or development partner"], ["sacco", "SACCO, co-op, bank or insurer"],
  ["employer", "Employer, college or training provider"], ["other", "Other"],
];

function Submit() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" type="submit" disabled={pending}>{pending ? "Creating…" : "Create organisation"}</button>;
}

export function CreateOrgForm() {
  const [state, action] = useFormState<CreateOrgState, FormData>(createOrganisationAction, {});
  return (
    <div className="space-y-4">
      {state.tempPassword ? (
        <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-1">
          <p className="font-semibold">{state.org} is set up.</p>
          <p>Send these to their admin privately. The password is shown only once; they sign in at <code>/org/login</code>.</p>
          <p>Email: <code>{state.email}</code></p>
          <p>Temporary password: <code className="font-semibold">{state.tempPassword}</code></p>
        </div>
      ) : null}
      {state.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{state.error}</p> : null}
      <form action={action} className="grid gap-4 md:grid-cols-2">
        <label>
          <span className="label">Organisation name</span>
          <input className="input" name="name" required />
        </label>
        <label>
          <span className="label">Type</span>
          <select className="input" name="kind" defaultValue="ngo">
            {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>
          <span className="label">Their admin&apos;s name</span>
          <input className="input" name="adminName" required />
        </label>
        <label>
          <span className="label">Their admin&apos;s email</span>
          <input className="input" name="adminEmail" type="email" required />
        </label>
        <div className="md:col-span-2"><Submit /></div>
      </form>
    </div>
  );
}
