"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** Sections of the library page: client / common artwork and own pieces for roll leftovers. */
export function LibrarySectionTabs({ active }: { active: "files" | "fillers" }) {
  const d = useLanguageStore((s) => s.t.lfFillers);
  const tab = (key: "files" | "fillers", href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === key ? "page" : undefined}
      data-testid={`library-tab-${key}`}
      className={cn(
        "-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition-colors",
        active === key ? "border-amber-600 text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800",
      )}
    >
      {label}
    </Link>
  );
  return (
    <nav className="mb-4 flex gap-1 border-b border-gray-200">
      {tab("files", "/admin/library", d.tabLibrary)}
      {tab("fillers", "/admin/library?tab=fillers", d.tabFillers)}
    </nav>
  );
}
