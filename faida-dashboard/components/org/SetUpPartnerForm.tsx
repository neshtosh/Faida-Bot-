"use client";

import { useFormState, useFormStatus } from "react-dom";
import { setUpPartnerAction, type SetUpState } from "@/app/(admin)/enquiries/actions";

function Submit() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" type="submit" disabled={pending}>{pending ? "Setting up…" : "Set up this partner"}</button>;
}

export function SetUpPartnerForm({ id }: { id: string }) {
  const [state, action] = useFormState<SetUpState, FormData>(setUpPartnerAction, {});
  if (state.tempPassword) {
    return (
      <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-1">
        <p className="font-semibold">{state.organisation} is set up, with a draft programme: {state.programme}.</p>
        <p>Send these to them privately. The password is shown only once. They sign in at <code>/org/login</code>, check the draft under Setup, open it, and start signing people up.</p>
        <p>Email: <code>{state.email}</code></p>
        <p>Temporary password: <code className="font-semibold">{state.tempPassword}</code></p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      {state.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{state.error}</p> : null}
      <p className="text-sm text-slate-600">Creates the organisation, an admin account for the person who wrote in, and a draft programme with who qualifies, documents, places and dates filled in from their answers.</p>
      <Submit />
    </form>
  );
}
