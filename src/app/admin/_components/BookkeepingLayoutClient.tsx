"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Eye, MessageCircleQuestion, Scale } from "lucide-react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import { isAccountant } from "@/lib/roles";
import { getAccountantQuestionLabels } from "@/lib/accountantQuestions/labels";
import { useAccountantQuestionCounts } from "./accountantQuestions/questionsApi";
import { DataFreshnessStrip } from "./DataFreshnessStrip";

const TABS = [
  {
    href: "/admin/bookkeeping/reconciliation",
    labelKey: "bookkeepingTabReconciliation" as const,
    Icon: Scale,
    match: (p: string) =>
      p === "/admin/bookkeeping/reconciliation" ||
      p.startsWith("/admin/bookkeeping/reconciliation/"),
  },
  {
    href: "/admin/bookkeeping/sales",
    labelKey: "bookkeepingTabSales" as const,
    Icon: ArrowUpRight,
    match: (p: string) =>
      p === "/admin/bookkeeping/sales" ||
      p.startsWith("/admin/bookkeeping/sales/") ||
      p === "/admin/bookkeeping/fiscal-invoices" ||
      p.startsWith("/admin/bookkeeping/fiscal-invoices/"),
  },
  {
    href: "/admin/bookkeeping/purchases",
    labelKey: "bookkeepingTabPurchases" as const,
    Icon: ArrowDownLeft,
    match: (p: string) =>
      p === "/admin/bookkeeping/purchases" ||
      p.startsWith("/admin/bookkeeping/purchases/"),
  },
  {
    href: "/admin/bookkeeping/settlements",
    labelKey: "bookkeepingTabSettlements" as const,
    Icon: ArrowLeftRight,
    match: (p: string) =>
      p === "/admin/bookkeeping/settlements" ||
      p.startsWith("/admin/bookkeeping/settlements/"),
  },
  {
    href: "/admin/bookkeeping/questions",
    labelKey: "bookkeepingTabQuestions" as const,
    Icon: MessageCircleQuestion,
    match: (p: string) =>
      p === "/admin/bookkeeping/questions" ||
      p.startsWith("/admin/bookkeeping/questions/"),
    /** Phones: icon + badge only, so five tabs still fit one row. */
    compact: true,
  },
];

export default function BookkeepingLayoutClient({
  children,
  role,
}: {
  children: ReactNode;
  role: string;
}) {
  const pathname = usePathname();
  const { t, locale } = useLanguageStore();
  const accountant = isAccountant(role);
  // Badge = what waits for this user: open questions for the accountant, answered ones for the owner.
  const { data: questionCounts } = useAccountantQuestionCounts(true);
  const questionsBadge = questionCounts
    ? accountant
      ? questionCounts.counts.open
      : questionCounts.counts.answered
    : 0;
  const onQuestions = pathname.startsWith("/admin/bookkeeping/questions");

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
              {t.admin.bookkeepingSubtitle}
            </p>
          </div>

          <nav
            className="inline-flex w-full overflow-x-auto rounded-xl border border-gray-200 bg-gray-50 p-1 sm:w-auto"
            aria-label={t.admin.navBookkeeping}
          >
            {TABS.map((tab) => {
              const active = tab.match(pathname);
              const Icon = tab.Icon;
              const compact = "compact" in tab && tab.compact;
              const badge = compact ? questionsBadge : 0;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={cn(
                    "inline-flex min-h-10 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[11px] sm:min-h-0 min-[380px]:text-xs font-medium transition-all sm:flex-none sm:px-4 sm:text-sm",
                    compact && "min-w-11 flex-none px-2.5",
                    active
                      ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200/80"
                      : "text-gray-500 hover:text-gray-800",
                  )}
                  aria-current={active ? "page" : undefined}
                  aria-label={compact ? t.admin[tab.labelKey] : undefined}
                  title={compact ? t.admin[tab.labelKey] : undefined}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      compact ? "block" : "hidden sm:block",
                      active ? "text-amber-700" : "text-gray-400",
                    )}
                    aria-hidden
                  />
                  <span className={cn("whitespace-nowrap", compact && "hidden sm:inline")}>{t.admin[tab.labelKey]}</span>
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
      {children}
    </div>
  );
}
