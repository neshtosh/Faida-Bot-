"use client";

import Link from "next/link";
import { useFormState, useFormStatus } from "react-dom";
import { setUpPartnerAction, type SetUpState } from "@/app/(admin)/enquiries/actions";

function Submit() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" type="submit" disabled={pending}>{pending ? "Setting up…" : "Set up this partner"}</button>;
}

export function SetUpPartnerForm({ id }: { id: string }) {
  const [state, action] = useFormState<SetUpState, FormData>(setUpPartnerAction, {});
  if (state.orgId) {
    return (
      <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-1">
        <p className="font-semibold">{state.organisation} is set up, with a draft programme: {state.programme}.</p>
        <p>An invite is on its way to <code>{state.email}</code>. They choose their password from the link in it.</p>
        <p><Link className="underline font-medium" href={`/organisations/${state.orgId}`}>Manage {state.organisation}</Link></p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      {state.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{state.error}</p> : null}
      <p className="text-sm text-slate-600">Creates the organisation, an admin account for the person who wrote in, and a draft programme filled in from their answers, then emails them an invite at once.</p>
      <Submit />
    </form>
  );
}
