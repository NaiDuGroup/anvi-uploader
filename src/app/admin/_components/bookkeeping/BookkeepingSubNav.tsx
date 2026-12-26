"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { getBookkeepingLabels, type BookkeepingLabels } from "@/lib/bookkeeping/labels";
import { BOOKKEEPING_ROUTES as R } from "@/lib/bookkeeping/nav";
import { cn } from "@/lib/utils";

type Section = "clients" | "suppliers" | "documents";

type Item = { href: string; label: (L: BookkeepingLabels) => string; match: (p: string) => boolean };

const exact = (href: string) => (p: string) => p === href || p === `${href}/`;
const under = (href: string) => (p: string) => p === href || p.startsWith(`${href}/`);

const ITEMS: Record<Section, Item[]> = {
  clients: [
    { href: R.clients, label: (L) => L.sub.clientsDebts, match: exact(R.clients) },
    { href: R.clientsChecks, label: (L) => L.sub.clientsChecks, match: under(R.clientsChecks) },
  ],
  suppliers: [
    { href: R.suppliers, label: (L) => L.sub.suppliersDebts, match: (p) => under(R.suppliers)(p) && !under(R.suppliersOrders)(p) },
    { href: R.suppliersOrders, label: (L) => L.sub.suppliersOrders, match: under(R.suppliersOrders) },
    { href: R.suppliersReview, label: (L) => L.sub.suppliersReview, match: exact(R.suppliersReview) },
    {
      href: R.suppliersInvoices,
      label: (L) => L.sub.suppliersInvoices,
      // Invoices list, one invoice and the supplier mappings (reached from the list).
      match: (p) => under(R.suppliersReview)(p) && !exact(R.suppliersReview)(p) && !under(R.suppliersPayments)(p),
    },
    { href: R.suppliersPayments, label: (L) => L.sub.suppliersPayments, match: under(R.suppliersPayments) },
  ],
  documents: [
    { href: R.docsSales, label: (L) => L.sub.docsSales, match: under(R.docsSales) },
    { href: R.docsBank, label: (L) => L.sub.docsBank, match: under(R.docsBank) },
    { href: R.docsStatements, label: (L) => L.sub.docsStatements, match: under(R.docsStatements) },
    { href: R.docsBalances, label: (L) => L.sub.docsBalances, match: under(R.docsBalances) },
    { href: R.docsJournal, label: (L) => L.sub.docsJournal, match: under(R.docsJournal) },
    { href: R.docsTelegram, label: (L) => L.sub.docsTelegram, match: under(R.docsTelegram) },
  ],
};

/** Sub-pages of a «Бухгалтерия» tab: underlined links, one scrollable row on a phone. */
export default function BookkeepingSubNav({ section }: { section: Section }) {
  const pathname = usePathname();
  const locale = useLanguageStore((s) => s.locale);
  const L = getBookkeepingLabels(locale);
  return (
    <nav
      className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-gray-200 px-4 sm:mx-0 sm:flex-wrap sm:px-0"
      aria-label={L.tabs[section]}
    >
      {ITEMS[section].map((item) => {
        const active = item.match(pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors md:min-h-0",
              active ? "border-gold text-gray-900" : "border-transparent text-gray-500 hover:text-gray-900",
            )}
          >
            {item.label(L)}
          </Link>
        );
      })}
    </nav>
  );
}
