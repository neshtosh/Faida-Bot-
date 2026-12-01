"use client";

import Link from "next/link";

/** Anything that couldn't be opened: missing, another organisation's, or a server problem. */
export default function WorkspaceError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card p-6 space-y-3 max-w-lg">
      <h1 className="text-lg font-semibold text-slate-900">We couldn&apos;t open that</h1>
      <p className="text-sm text-slate-600">It may not exist, it may belong to another organisation, or something went wrong on our side.</p>
      <div className="flex gap-2">
        <Link className="btn-primary" href="/org">Back to programmes</Link>
        <button className="btn-secondary" type="button" onClick={() => reset()}>Try again</button>
      </div>
    </div>
  );
}
