"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CalendarCheck, Eye, FolderOpen, MessageCircleQuestion, TrendingUp, Truck, Users } from "lucide-react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import { isAccountant } from "@/lib/roles";
import { getAccountantQuestionLabels } from "@/lib/accountantQuestions/labels";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { BOOKKEEPING_ROUTES, bookkeepingTabOf, type BookkeepingTab } from "@/lib/bookkeeping/nav";
import { useAccountantQuestionCounts } from "./accountantQuestions/questionsApi";
import { DataFreshnessStrip } from "./DataFreshnessStrip";
import { BookkeepingReadOnlyContext } from "./bookkeeping/readOnly";

const TABS: Array<{ key: BookkeepingTab; href: string; Icon: typeof Users; compact?: boolean }> = [
  { key: "today", href: BOOKKEEPING_ROUTES.today, Icon: CalendarCheck },
  { key: "clients", href: BOOKKEEPING_ROUTES.clients, Icon: Users },
  { key: "suppliers", href: BOOKKEEPING_ROUTES.suppliers, Icon: Truck },
  { key: "documents", href: BOOKKEEPING_ROUTES.docsSales, Icon: FolderOpen },
  { key: "results", href: BOOKKEEPING_ROUTES.results, Icon: TrendingUp },
  /** Icon + badge only (label from lg up), so the row still fits a phone. */
  { key: "questions", href: BOOKKEEPING_ROUTES.questions, Icon: MessageCircleQuestion, compact: true },
];

export default function BookkeepingLayoutClient({
  children,
  role,
}: {
  children: ReactNode;
  role: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { t, locale } = useLanguageStore();
  const B = getBookkeepingLabels(locale);
  const accountant = isAccountant(role);
  // Badge = what waits for this user: open questions for the accountant, answered ones for the owner.
  const { data: questionCounts } = useAccountantQuestionCounts(true);
  const questionsBadge = questionCounts
    ? accountant
      ? questionCounts.counts.open
      : questionCounts.counts.answered
    : 0;
  const onQuestions = pathname.startsWith(BOOKKEEPING_ROUTES.questions);
  // The firm card belongs to «Поставщики» when opened from there.
  const baseTab = bookkeepingTabOf(pathname);
  const activeTab: BookkeepingTab | null =
    baseTab === "clients" && pathname.startsWith("/admin/bookkeeping/settlements/") && search?.get("from") === "suppliers"
      ? "suppliers"
      : baseTab;

  return (
    <div>
      <div
        className="z-10 border-b md:sticky border-gray-200/80 bg-white/95 shadow-sm backdrop-blur-md supports-[backdrop-filter]:bg-white/90"
        style={{ top: "var(--admin-header-h, 7.5rem)" }}
      >
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <h1 className="text-base font-bold tracking-tight text-gray-900 sm:text-xl">
              {t.admin.navBookkeeping}
            </h1>
            <p className="mt-0.5 hidden text-sm text-gray-500 sm:block">
              {B.subtitle}
            </p>
          </div>

          <nav
            className="inline-flex w-full overflow-x-auto rounded-xl border border-gray-200 bg-gray-50 p-1 sm:w-auto lg:shrink-0"
            aria-label={t.admin.navBookkeeping}
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.key;
              const Icon = tab.Icon;
              const compact = tab.compact === true;
              const badge = compact ? questionsBadge : 0;
              const label = B.tabs[tab.key];
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  className={cn(
                    "inline-flex min-h-10 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[11px] sm:min-h-0 min-[380px]:text-xs font-medium transition-all sm:flex-none sm:px-4 sm:text-sm",
                    compact && "min-w-11 flex-none px-2.5 sm:px-2.5 lg:px-4",
                    active
                      ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200/80"
                      : "text-gray-500 hover:text-gray-800",
                  )}
                  aria-current={active ? "page" : undefined}
                  aria-label={compact ? label : undefined}
                  title={compact ? label : undefined}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      compact ? "block" : "hidden sm:block",
                      active ? "text-amber-700" : "text-gray-400",
                    )}
                    aria-hidden
                  />
                  <span className={cn("whitespace-nowrap", compact && "hidden lg:inline")}>{label}</span>
                  {badge > 0 ? (
                    <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold leading-[18px] text-white">
                      {badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
      <DataFreshnessStrip />
      {accountant && !onQuestions ? (
        <div className="mx-auto w-full max-w-[1600px] px-3 pt-3 sm:px-5">
          <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {getAccountantQuestionLabels(locale).readOnlyBanner}
          </p>
        </div>
      ) : null}
      <BookkeepingReadOnlyContext.Provider value={accountant}>{children}</BookkeepingReadOnlyContext.Provider>
    </div>
  );
}
