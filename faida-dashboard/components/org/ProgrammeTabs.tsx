"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function ProgrammeTabs({ base, tabs }: { base: string; tabs: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 -mb-px" aria-label="Programme sections">
      {tabs.map((t) => {
        const href = `${base}${t.href}`;
        const active = t.href ? path.startsWith(href) : path === base;
        return (
          <Link
            key={t.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap px-3 py-2 text-sm border-b-2 ${active ? "border-brand-600 text-brand-700 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
