"use client";

import { useFormState, useFormStatus } from "react-dom";
import { addMemberAction, type MemberFormState } from "@/app/org/actions";
import { ROLE_LABELS } from "@/lib/pilot/roles";

function Submit() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" type="submit" disabled={pending}>{pending ? "Adding…" : "Add to the team"}</button>;
}

export function AddMemberForm() {
  const [state, action] = useFormState<MemberFormState, FormData>(addMemberAction, {});
  return (
    <div className="space-y-4">
      {state.tempPassword ? (
        <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-1">
          <p className="font-semibold">Account created. Give them these privately; the password is shown only once.</p>
          <p>Email: <code>{state.email}</code></p>
          <p>Temporary password: <code className="font-semibold">{state.tempPassword}</code></p>
        </div>
      ) : null}
      {state.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{state.error}</p> : null}
      <form action={action} className="grid gap-3 md:grid-cols-2">
        <label><span className="label">Name</span><input className="input" name="name" required /></label>
        <label><span className="label">Email</span><input className="input" type="email" name="email" required /></label>
        <label>
          <span className="label">Role</span>
          <select className="input" name="role" defaultValue="field_officer">
            {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm md:mt-6"><input type="checkbox" name="safeguarding" /> May handle safeguarding cases</label>
        <div className="md:col-span-2"><Submit /></div>
      </form>
    </div>
  );
}
