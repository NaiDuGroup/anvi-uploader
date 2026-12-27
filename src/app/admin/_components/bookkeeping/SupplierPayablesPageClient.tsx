"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronRight, Copy, CreditCard, Landmark, Pencil, Search, X as XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { useDebounce } from "@/hooks/useDebounce";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { firmCardHref, BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";
import { getPayablesLabels, type PayablesLabels } from "@/lib/bookkeeping/supplierLabels";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import {
  bulkSelectableIds,
  idsAtConfidence,
  splitPendingByStart,
  selectedInvoicesAmount,
  selectionTotal,
  sortPayables,
  transferRequestedInvoices,
  type PayableInvoice,
  type PayableSupplier,
  type PayablesSort,
  type PendingPayment,
} from "@/lib/bookkeeping/payables";
import type { PayablesResponse } from "@/lib/bookkeeping/payablesLoad";
import { bankDetailsText } from "@/lib/efactura/parseBankAccount";
import { isAccountant, isSuperAdmin } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { SupplierPaymentDialog } from "./SupplierPaymentDialog";
import { getSupplierPaymentLabels, type SupplierPaymentLabels } from "@/lib/bookkeeping/supplierPaymentLabels";
import { ErrorLine, LoadingBlock, StatTile, useMoney } from "./ui";
import { docDate } from "./PurchaseReviewPageClient";
import { supplierReasonText } from "@/lib/settlements/supplierReasonText";

export const PAYABLES_API = "/api/admin/bookkeeping/payables";
const PAGE = 40;
const THRESHOLDS = [95, 90, 80, 70, 60, 50] as const;
/** «transfer» = «Попросили перечислить» (Telegram bot, `?transfer=1` from «Из Telegram»). */
type Filter = "all" | "due" | "transfer";

function confidenceTone(n: number): string {
  if (n >= 90) return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  if (n >= 70) return "bg-sky-50 text-sky-800 ring-sky-200";
  if (n >= 50) return "bg-amber-50 text-amber-800 ring-amber-200";
  return "bg-gray-100 text-gray-700 ring-gray-200";
}

/**
 * «Поставщики → Кому мы должны / К оплате»: per supplier the debt, the unpaid
 * invoices behind it (days waiting, «пора платить» by the supplier term),
 * selection for payment orders (stage 4) and «Оплаты на подтверждение».
 */
export default function SupplierPayablesPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const P = getPayablesLabels(locale);
  const money = useMoney(locale);
  const B = getBookkeepingLabels(locale);
  const readOnly = isAccountant(role) || !isSuperAdmin(role);
  const params = useSearchParams();
  const { data, error, mutate } = useSWR<PayablesResponse>(PAYABLES_API, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  const [filter, setFilter] = useState<Filter>(() =>
    params?.get("transfer") === "1" ? "transfer" : params?.get("filter") === "due" ? "due" : "all",
  );
  const [sort, setSort] = useState<PayablesSort>("days");
  const [query, setQuery] = useState(() => params?.get("q") ?? "");
  const debounced = useDebounce(query, 200);
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** «Оплатить ещё раз»: invoices «похоже, уже оплачена» the person chose to pay anyway. */
  const [payAgain, setPayAgain] = useState<Set<string>>(new Set());
  const [againAsk, setAgainAsk] = useState<PayableInvoice | null>(null);
  /** Confirm / reject the suggested payment of an invoice («похоже, уже оплачена»). */
  const [decideBusy, setDecideBusy] = useState<string | null>(null);
  const [oldDecide, setOldDecide] = useState<PayableInvoice | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const SP = getSupplierPaymentLabels(locale);

  const suppliers = useMemo(() => data?.suppliers ?? [], [data]);
  // Not in our debt (advance / zero) but with invoices unpaid by links: folded block, not in the totals.
  const prepaid = useMemo(() => data?.prepaid ?? [], [data]);
  const selectable = useMemo(() => [...suppliers, ...prepaid], [suppliers, prepaid]);
  const transferIds = useMemo(() => transferRequestedInvoices(selectable).map((i) => i.id), [selectable]);
  const filtered = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    const match = (s: PayableSupplier) => !q || s.name.toLowerCase().includes(q) || s.idno.includes(q);
    if (filter === "transfer") {
      // Suppliers in our debt and those with an advance alike: the request is per invoice.
      return sortPayables(selectable.filter((s) => s.invoices.some((i) => i.transferRequest) && match(s)), sort);
    }
    const list = suppliers.filter((s) => (filter === "all" || s.dueCount > 0) && match(s));
    return sortPayables(list, sort);
  }, [suppliers, selectable, filter, sort, debounced]);
  const prepaidFiltered = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    return sortPayables(
      prepaid.filter((s) => !q || s.name.toLowerCase().includes(q) || s.idno.includes(q)),
      "days",
    );
  }, [prepaid, debounced]);
  const sel = useMemo(() => selectionTotal(selectable, selected), [selectable, selected]);
  // Invoices that went into a payment order meanwhile drop out of the selection.
  const selectedIds = useMemo(
    () => selectable.flatMap((s) => s.invoices.filter((i) => selected.has(i.id) && !i.order).map((i) => i.id)),
    [selectable, selected],
  );

  // «?transfer=1» (from «Из Telegram»): the requested invoices are pre-selected once (not those in
  // an order, closed by an advance or «похоже, уже оплачена» — the same rule as the supplier checkbox).
  const preselected = useRef(false);
  useEffect(() => {
    if (!data || preselected.current || params?.get("transfer") !== "1") return;
    preselected.current = true;
    const ids = bulkSelectableIds(transferRequestedInvoices([...data.suppliers, ...data.prepaid]));
    if (ids.length > 0) setSelected(new Set(ids));
  }, [data, params]);

  // «#pending» (from «Сегодня»): scroll once loaded.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!data || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === "#pending") {
      window.setTimeout(() => document.getElementById("pending")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    }
  }, [data]);

  if (error && !data) return <ErrorLine text={P.pending.error} />;
  if (!data) return <LoadingBlock />;

  const s = data.summary;
  const visible = filtered.slice(0, limit);
  const toggle = (ids: string[], on: boolean) => {
    setSelected((cur) => {
      const next = new Set(cur);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
    // Unticked: «оплатить ещё раз» has to be chosen again.
    if (!on) {
      setPayAgain((cur) => {
        if (!ids.some((id) => cur.has(id))) return cur;
        const next = new Set(cur);
        for (const id of ids) next.delete(id);
        return next;
      });
    }
  };

  async function decide(inv: PayableInvoice, kind: "confirm" | "reject") {
    const sp = inv.seemsPaid;
    if (!sp) return;
    setDecideBusy(inv.id);
    try {
      // A stored suggestion: confirm / reject it. Only an unlinked payment citing the number: the
      // server runs the supplier's automatic matching first, then confirms / rejects its suggestion.
      const res =
        sp.allocationIds.length > 0
          ? await fetch(`/api/admin/settlements/supplier-match/${kind}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ids: sp.allocationIds }),
            })
          : await fetch("/api/admin/bookkeeping/payables/seems-paid", {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-no-error-toast": "1" },
              body: JSON.stringify({ invoiceId: inv.id, paymentId: sp.paymentId, action: kind }),
            });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message ?? "");
      }
      toast.success(kind === "confirm" ? P.seemsPaid.confirmed : P.seemsPaid.rejected);
      toggle([inv.id], false);
      await mutate();
    } catch (e) {
      // Server texts are Russian (as the other bookkeeping errors); otherwise the page's own.
      toast.error(e instanceof Error && e.message ? e.message : P.pending.error);
      await mutate();
    } finally {
      setDecideBusy(null);
    }
  }
  const seemsActions = {
    readOnly,
    busyId: decideBusy,
    payAgain,
    onPayAgain: (inv: PayableInvoice) => setAgainAsk(inv),
    onDecide: (inv: PayableInvoice, kind: "confirm" | "reject") =>
      kind === "confirm" && inv.seemsPaid?.beforeStart ? setOldDecide(inv) : void decide(inv, kind),
  };

  return (
    <div className={cn("space-y-4", sel.count > 0 && "pb-44 sm:pb-20")}>
      <div className="max-w-3xl">
        <h1 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">{P.title}</h1>
        <p className="mt-1 text-sm text-gray-600">{P.intro}</p>
      </div>
      {data.maibPayments.waiting.count > 0 ? (
        <Link
          href={BOOKKEEPING_ROUTES.suppliersOrders}
          className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"
        >
          <span>{SP.waitingLine(data.maibPayments.waiting.count, money(data.maibPayments.waiting.total))}</span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
      ) : null}

      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label={P.tiles.owed}
          value={money(s.owed)}
          sub={B.common.companies(s.owedCount)}
          tone="text-rose-700"
          active={filter === "all"}
          onClick={() => {
            setFilter("all");
            setLimit(PAGE);
          }}
        />
        <StatTile
          label={P.tiles.due(data.termDays)}
          value={money(s.due)}
          sub={B.common.companies(s.dueCount)}
          tone="text-amber-700"
          active={filter === "due"}
          onClick={() => {
            setFilter("due");
            setSort("days");
            setLimit(PAGE);
          }}
        />
        <StatTile label={P.tiles.overpaid} value={money(s.overpaid)} sub={B.common.companies(s.overpaidCount)} tone="text-violet-700" />
        <button
          type="button"
          className="text-left"
          onClick={() => document.getElementById("pending")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          <StatTile label={P.tiles.pending} value={String(data.pending.filter((g) => !g.beforeStart).length)} tone="text-sky-700" />
        </button>
      </div>

      <TermLine days={data.termDays} canEdit={!readOnly} P={P} onSaved={() => void mutate()} />

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:pb-0">
          {(transferIds.length > 0 || filter === "transfer" ? (["all", "due", "transfer"] as const) : (["all", "due"] as const)).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                setFilter(f);
                setLimit(PAGE);
              }}
              aria-pressed={filter === f}
              className={cn(
                "mx-0.5 shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium ring-1 transition md:py-1",
                filter === f ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-600 ring-gray-200 hover:text-gray-900",
              )}
            >
              {f === "transfer" ? P.transfer.filter : P.chips[f]}{" "}
              <span className="opacity-60">{f === "all" ? s.owedCount : f === "due" ? s.dueCount : transferIds.length}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="grid grid-cols-2 rounded-lg bg-gray-100 p-1">
            {(["days", "amount"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setSort(k)}
                aria-pressed={sort === k}
                className={cn(
                  "min-h-9 rounded-md px-3 py-1 text-xs font-medium md:min-h-0",
                  sort === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
                )}
              >
                {k === "days" ? P.sortDays : P.sortAmount}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE);
              }}
              placeholder={P.search}
              className="h-10 pl-8 md:h-9"
              aria-label={P.search}
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white py-10 text-center text-sm text-gray-500">
          {filter === "due" ? P.emptyDue : filter === "transfer" ? P.transfer.empty : P.empty}
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((sup) => (
            <SupplierCard
              key={sup.idno}
              s={sup}
              P={P}
              money={money}
              selected={selected}
              onToggle={toggle}
              onlyDue={filter === "due"}
              onlyTransfer={filter === "transfer"}
              SP={SP}
              seems={seemsActions}
            />
          ))}
        </ul>
      )}
      {filtered.length > limit ? (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" className="min-h-10 md:min-h-0" onClick={() => setLimit(limit + PAGE)}>
            {P.showMore(Math.min(PAGE, filtered.length - limit))}
          </Button>
        </div>
      ) : null}

      {prepaidFiltered.length > 0 && filter !== "transfer" ? (
        <details
          className="rounded-xl border border-violet-200 bg-violet-50/30"
          data-testid="prepaid-invoices"
          open={debounced.trim() !== "" && filtered.length === 0 ? true : undefined}
        >
          <summary className="min-h-10 cursor-pointer px-3 py-2 text-sm font-medium text-violet-900 md:min-h-0">
            {P.prepaid.title(prepaidFiltered.length)}
          </summary>
          <div className="space-y-3 border-t border-violet-200 px-3 pb-3">
            <p className="mt-2 text-xs text-violet-900">{P.prepaid.hint}</p>
            <ul className="space-y-3">
              {prepaidFiltered.map((sup) => (
                <SupplierCard
                  key={sup.idno}
                  s={sup}
                  P={P}
                  money={money}
                  selected={selected}
                  onToggle={toggle}
                  onlyDue={false}
                  SP={SP}
                  seems={seemsActions}
                />
              ))}
            </ul>
          </div>
        </details>
      ) : null}

      <PendingSection
        pending={data.pending}
        startDate={data.cutoverStart}
        P={P}
        money={money}
        readOnly={readOnly}
        onChanged={() => void mutate()}
      />

      <p className="text-xs text-gray-500">
        <Link href={BOOKKEEPING_ROUTES.docsBalances} className="text-sky-700 hover:underline">
          {B.book.balancesLink}
        </Link>
      </p>

      {sel.count > 0 ? (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur sm:bottom-0">
          <div className="mx-auto flex max-w-[1600px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm font-semibold text-gray-900">{P.selected(sel.count, money(sel.total))}</span>
            <span className="grid grid-cols-2 gap-2 sm:flex">
              <Button variant="outline" size="sm" className="min-h-10 md:min-h-0" onClick={() => setSelected(new Set())}>
                <XIcon className="mr-1 h-4 w-4" aria-hidden />
                {P.clear}
              </Button>
              <span title={!data.maibPayments.configured ? SP.notConfigured : readOnly ? SP.list.readOnly : undefined} className="min-w-0">
                <Button
                  size="sm"
                  className="h-auto min-h-10 w-full whitespace-normal py-1.5 leading-tight md:min-h-0"
                  disabled={readOnly || !data.maibPayments.configured}
                  aria-describedby={!data.maibPayments.configured ? "maib-hint" : undefined}
                  onClick={() => setPayOpen(true)}
                >
                  <Landmark className="mr-1 hidden h-4 w-4 shrink-0 sm:inline" aria-hidden />
                  {SP.create}
                </Button>
                {!data.maibPayments.configured ? (
                  <span id="maib-hint" className="sr-only">
                    {SP.notConfigured}
                  </span>
                ) : null}
              </span>
            </span>
          </div>
        </div>
      ) : null}

      <AdminConfirmDialog
        open={againAsk !== null}
        title={againAsk ? P.seemsPaid.againTitle(againAsk.document) : ""}
        description={
          againAsk?.seemsPaid
            ? P.seemsPaid.againText(
                docDate(againAsk.seemsPaid.paymentDate),
                againAsk.seemsPaid.paymentAmount != null ? money(againAsk.seemsPaid.paymentAmount) : "—",
              )
            : ""
        }
        confirmLabel={P.seemsPaid.againConfirm}
        cancelLabel={P.term.cancel}
        initialFocus="cancel"
        onConfirm={() => {
          const inv = againAsk;
          if (!inv) return;
          setPayAgain((cur) => new Set(cur).add(inv.id));
          setSelected((cur) => new Set(cur).add(inv.id));
          setAgainAsk(null);
        }}
        onClose={() => setAgainAsk(null)}
      />

      <AdminConfirmDialog
        open={oldDecide !== null}
        title={P.pending.oldConfirmTitle}
        description={P.pending.oldConfirmText(data.cutoverStart ? docDate(data.cutoverStart) : "")}
        confirmLabel={P.seemsPaid.confirm}
        cancelLabel={P.term.cancel}
        confirmVariant="default"
        initialFocus="cancel"
        busy={oldDecide !== null && decideBusy === oldDecide.id}
        onConfirm={() => {
          const inv = oldDecide;
          if (!inv) return;
          void decide(inv, "confirm").finally(() => setOldDecide(null));
        }}
        onClose={() => {
          if (!decideBusy) setOldDecide(null);
        }}
      />

      <SupplierPaymentDialog
        open={payOpen}
        invoiceIds={selectedIds}
        payAgainIds={selectedIds.filter((id) => payAgain.has(id))}
        L={SP}
        money={money}
        onClose={(changed) => {
          setPayOpen(false);
          if (changed) {
            setSelected(new Set());
            setPayAgain(new Set());
            void mutate();
          }
        }}
      />
    </div>
  );
}

function SupplierCard({
  s,
  P,
  money,
  selected,
  onToggle,
  onlyDue,
  onlyTransfer = false,
  SP,
  seems,
}: {
  s: PayableSupplier;
  P: PayablesLabels;
  money: (n: number) => string;
  selected: ReadonlySet<string>;
  onToggle: (ids: string[], on: boolean) => void;
  onlyDue: boolean;
  /** «Попросили перечислить» filter: only the requested invoices. */
  onlyTransfer?: boolean;
  SP: SupplierPaymentLabels;
  seems: SeemsActions;
}) {
  const invoices = onlyDue ? s.invoices.filter((i) => i.due) : onlyTransfer ? s.invoices.filter((i) => i.transferRequest) : s.invoices;
  // Invoices in an active maib payment order cannot be selected again.
  // The supplier checkbox picks only the invoices the balance still owes: a row the
  // balance closes with our advance («закрыта авансом») is picked by hand, one by one,
  // so «select the supplier» never turns into an order far above the debt. A row our
  // payment already seems to pay («похоже, уже оплачена») is paid only via «Оплатить ещё раз».
  const ids = bulkSelectableIds(invoices);
  const picked = ids.filter((id) => selected.has(id));
  const all = ids.length > 0 && picked.length === ids.length;

  async function copy() {
    const chosen = s.invoices.filter((i) => selected.has(i.id));
    const sum = selectedInvoicesAmount(chosen);
    const text = bankDetailsText({
      name: s.name,
      idno: s.idno,
      account: s.bank,
      labels: P.details,
      amount: chosen.length > 0 ? sum.toFixed(2) : null,
      purpose: chosen.length > 0 ? P.details.purposeText(chosen.map((i) => `${i.document} din ${docDate(i.issueDate)}`).join(", ")) : null,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success(P.copied);
    } catch {
      toast.error(P.copyFailed);
    }
  }

  return (
    <li className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex flex-col gap-2 border-b border-gray-100 p-3 sm:flex-row sm:items-start sm:justify-between">
        <label className="flex min-w-0 cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-gray-900"
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = picked.length > 0 && !all;
            }}
            disabled={ids.length === 0}
            onChange={(e) => onToggle(ids, e.target.checked)}
            aria-label={`${P.selectAll}: ${s.name}`}
          />
          <span className="min-w-0">
            <span className="block break-words font-medium text-gray-900">{s.name}</span>
            <span className="block text-xs text-gray-500">
              {s.idno}
              {s.oldestDays !== null ? ` · ${P.oldest(s.oldestDays)}` : ""}
            </span>
            <span className={cn("mt-0.5 block break-all text-xs", s.bank ? "text-gray-500" : "text-amber-700")}>
              {s.bank ? `${s.bank.iban}${s.bank.bankName ? ` · ${s.bank.bankName}` : ""}` : P.noIban}
            </span>
          </span>
        </label>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
          <span className="text-right">
            {typeof s.advance === "number" ? (
              <span className="block text-xs font-medium text-violet-800">
                {s.advance > 0.005 ? P.prepaid.advance(money(s.advance)) : P.prepaid.zero}
              </span>
            ) : (
              <span className="block whitespace-nowrap text-base font-semibold tabular-nums text-rose-700">{money(s.owed)}</span>
            )}
            {s.dueAmount > 0 ? (
              <span className="block whitespace-nowrap text-xs font-medium text-amber-700">
                {P.dueBadge}: {money(s.dueAmount)}
              </span>
            ) : null}
          </span>
          {/* Wraps on a narrow phone instead of pushing «Карточка» past the edge. */}
          <span className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" className="min-h-10 flex-1 sm:h-8 sm:min-h-0" onClick={() => void copy()}>
              <Copy className="mr-1 h-4 w-4" aria-hidden />
              {P.copy}
            </Button>
            <Button size="sm" variant="ghost" className="min-h-10 flex-1 sm:h-8 sm:min-h-0 sm:flex-none" asChild>
              <Link href={firmCardHref(s.idno, "suppliers", "supplier-match")} aria-label={`${P.card}: ${s.name}`}>
                {P.card}
                <ChevronRight className="ml-0.5 h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </span>
        </div>
      </div>
      {invoices.length > 0 ? (
        <ul className="divide-y divide-gray-50">
          {invoices.map((i) => {
            const sp = i.seemsPaid ?? null;
            const again = sp !== null && seems.payAgain.has(i.id);
            return (
            <li key={i.id} data-covered={i.coveredByAdvance ? "1" : undefined} data-seems-paid={sp ? "1" : undefined}>
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50/70",
                  i.coveredByAdvance && "bg-gray-50/60 text-gray-500",
                )}
                title={i.coveredByAdvance ? P.covered.hint : undefined}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-gray-900 disabled:opacity-40"
                  checked={selected.has(i.id) && !i.order}
                  // «Похоже, уже оплачена»: ticked only through «Оплатить ещё раз» (can always be unticked).
                  disabled={Boolean(i.order) || (sp !== null && !again && !selected.has(i.id))}
                  onChange={(e) => onToggle([i.id], e.target.checked)}
                  aria-label={i.document}
                  title={sp && !again ? P.seemsPaid.hint : undefined}
                />
                <span className="min-w-0 flex-1">
                  <span className={cn("font-medium", i.coveredByAdvance ? "text-gray-500" : "text-gray-900")}>{i.document}</span>
                  {i.order ? (
                    <span className="ml-1.5 inline-block whitespace-nowrap rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                      {SP.inOrderChip(i.order.status)}
                    </span>
                  ) : null}
                  <span className="text-gray-500"> · {docDate(i.issueDate)}</span>{" "}
                  {i.beforeStart ? (
                    <span
                      className="ml-1 inline-block whitespace-nowrap rounded-full bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600"
                      title={P.beforeStartHint}
                    >
                      {P.beforeStartChip}
                    </span>
                  ) : null}{" "}
                  {i.transferRequest ? (
                    <span
                      className="ml-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 ring-1 ring-sky-200"
                      title={P.transfer.hint}
                      data-testid="transfer-chip"
                    >
                      <Landmark className="h-3 w-3" aria-hidden />
                      {P.transfer.chip(i.transferRequest.byName, docDate(i.transferRequest.at))}
                    </span>
                  ) : null}{" "}
                  {i.days !== null ? (
                    <span className={cn("ml-1.5 whitespace-nowrap text-xs", i.due ? "font-medium text-amber-700" : "text-gray-500")}>
                      {P.days(i.days)}
                      {i.due ? ` · ${P.dueBadge}` : ""}
                    </span>
                  ) : null}
                  {i.coveredByAdvance && !sp ? <span className="block text-xs text-violet-700">{P.covered.note}</span> : null}
                  {again ? (
                    <span className="ml-1.5 inline-block whitespace-nowrap rounded-full bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 ring-1 ring-rose-200">
                      {P.seemsPaid.payAgainChosen}
                    </span>
                  ) : null}
                </span>
                {i.coveredByAdvance ? (
                  <span className="shrink-0 whitespace-nowrap text-right tabular-nums">
                    <span className="font-semibold text-gray-400">{money(0)}</span>
                    <span className="block text-[11px] text-gray-400">{P.covered.unpaid(money(i.left))}</span>
                  </span>
                ) : (
                <span className="shrink-0 whitespace-nowrap text-right tabular-nums">
                  <span className="font-semibold text-gray-900">{money(i.toPay)}</span>
                  {Math.abs(i.toPay - i.total) >= 0.005 ? (
                    <span className="block text-[11px] text-gray-400">{P.partOf(money(i.toPay), money(i.total))}</span>
                  ) : null}
                </span>
                )}
              </label>
              {sp ? <SeemsPaidLine inv={i} sp={sp} P={P} money={money} seems={seems} again={again} /> : null}
            </li>
            );
          })}
        </ul>
      ) : null}
      {s.withoutInvoice > 0.005 && !onlyDue && !onlyTransfer ? (
        <p className="border-t border-gray-50 px-3 py-2 text-xs text-gray-500">{P.withoutInvoice(money(s.withoutInvoice))}</p>
      ) : null}
    </li>
  );
}

interface SeemsActions {
  readOnly: boolean;
  /** Invoice whose suggested payment is being confirmed / rejected. */
  busyId: string | null;
  payAgain: ReadonlySet<string>;
  onPayAgain: (inv: PayableInvoice) => void;
  onDecide: (inv: PayableInvoice, kind: "confirm" | "reject") => void;
}

/** «Похоже, уже оплачена: платёж … — подтвердите» with confirm / reject / «Оплатить ещё раз». */
function SeemsPaidLine({
  inv,
  sp,
  P,
  money,
  seems,
  again,
}: {
  inv: PayableInvoice;
  sp: NonNullable<PayableInvoice["seemsPaid"]>;
  P: PayablesLabels;
  money: (n: number) => string;
  seems: SeemsActions;
  again: boolean;
}) {
  const T = P.seemsPaid;
  const locale = useLanguageStore((st) => st.locale);
  const doc = sp.paymentKind === "bank" && sp.paymentDocument && sp.paymentDocument !== "—" ? sp.paymentDocument : null;
  const busy = seems.busyId !== null;
  return (
    <div className="mx-3 mb-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900 ring-1 ring-amber-200" title={T.hint}>
      <p className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0">
          <span className="font-medium">
            {T.note(docDate(sp.paymentDate), sp.paymentAmount != null ? money(sp.paymentAmount) : "—", doc, sp.more)}
          </span>
          {sp.reason ? <span className="block text-amber-800/80">{supplierReasonText(sp.reason, locale)}</span> : null}
        </span>
      </p>
      {!seems.readOnly ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <>
              <Button size="sm" className="min-h-10 flex-1 sm:h-8 sm:min-h-0 sm:flex-none" disabled={busy} onClick={() => seems.onDecide(inv, "confirm")}>
                <Check className="mr-1 h-4 w-4" aria-hidden />
                {T.confirm}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="min-h-10 flex-1 bg-white sm:h-8 sm:min-h-0 sm:flex-none"
                disabled={busy}
                onClick={() => seems.onDecide(inv, "reject")}
              >
                <XIcon className="mr-1 h-4 w-4" aria-hidden />
                {T.reject}
              </Button>
          </>
          {!again && !inv.order ? (
            <Button
              size="sm"
              variant="ghost"
              className="min-h-10 flex-1 text-rose-700 hover:bg-rose-50 hover:text-rose-800 sm:h-8 sm:min-h-0 sm:flex-none"
              disabled={busy}
              onClick={() => seems.onPayAgain(inv)}
            >
              {T.payAgain}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TermLine({ days, canEdit, P, onSaved }: { days: number; canEdit: boolean; P: PayablesLabels; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(String(days));
  const [busy, setBusy] = useState(false);
  async function save() {
    const n = Number(text);
    if (!Number.isInteger(n) || n < 1 || n > 365) {
      toast.error(P.term.invalid);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/bookkeeping/supplier-term", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: n }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(P.term.saved);
      setEditing(false);
      onSaved();
    } catch {
      toast.error(P.pending.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
      {editing ? (
        <>
          <Input
            type="number"
            min={1}
            max={365}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="h-10 w-24 md:h-8"
            aria-label={P.term.label(days)}
          />
          <Button size="sm" className="min-h-10 md:min-h-0" onClick={() => void save()} disabled={busy}>
            <Check className="mr-1 h-4 w-4" aria-hidden />
            {P.term.save}
          </Button>
          <Button size="sm" variant="ghost" className="min-h-10 md:min-h-0" onClick={() => setEditing(false)} disabled={busy}>
            {P.term.cancel}
          </Button>
        </>
      ) : (
        <>
          <span>{P.term.label(days)}</span>
          <span className="text-xs text-gray-400">{P.term.hint}</span>
          {canEdit ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-sky-700"
              onClick={() => {
                setText(String(days));
                setEditing(true);
              }}
            >
              <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden />
              {P.term.edit}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

function PendingSection({
  pending: allPending,
  startDate,
  P,
  money,
  readOnly,
  onChanged,
}: {
  pending: PendingPayment[];
  /** «Дата начала учёта», YYYY-MM-DD. */
  startDate: string | null;
  P: PayablesLabels;
  money: (n: number) => string;
  readOnly: boolean;
  onChanged: () => void;
}) {
  const T = P.pending;
  const locale = useLanguageStore((st) => st.locale);
  const [min, setMin] = useState<number>(80);
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  /** An old payment (before the start) waiting for the explicit «изменит входящее сальдо» confirm. */
  const [oldConfirm, setOldConfirm] = useState<PendingPayment | null>(null);
  const { current: pending, old } = splitPendingByStart(allPending);
  const startText = startDate ? docDate(startDate) : "";
  const eligible = pending.filter((g) => g.confidence >= min);
  const eligibleSum = eligible.reduce((t, g) => t + Math.round(g.amount * 100), 0) / 100;
  const list = showAll ? pending : pending.slice(0, 25);

  const renderRow = (g: PendingPayment, isOld: boolean) => (
        <li key={g.key} className="flex flex-col gap-2 py-2.5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 text-sm">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-gray-900">{g.name}</span>
              <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1", confidenceTone(g.confidence))}>
                {T.confidence(g.confidence)}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-gray-600">
              {docDate(g.paymentDate)} · {T.paymentOf(g.paymentAmount != null ? money(g.paymentAmount) : "—")}
              {g.paymentKind === "card" ? (
                <span className="ml-1 inline-flex items-center gap-0.5 text-gray-500">
                  <CreditCard className="h-3 w-3" aria-hidden />
                  {T.card}
                </span>
              ) : g.paymentDocument && g.paymentDocument !== "—" ? (
                ` · п/п ${g.paymentDocument}`
              ) : null}
            </div>
            <div className="mt-0.5 text-xs text-gray-600">
              →{" "}
              {g.invoices.map((i, k) => (
                <span key={i.id}>
                  {k > 0 ? ", " : ""}
                  <span className="font-medium text-gray-800">{i.document ?? "—"}</span>
                  {i.date ? ` ${docDate(i.date)}` : ""} · {money(i.amount)}
                </span>
              ))}
            </div>
            {g.reason ? <div className="mt-0.5 text-xs text-gray-400">{supplierReasonText(g.reason, locale)}</div> : null}
          </div>
          {!readOnly ? (
            <div className="flex shrink-0 gap-2">
              <Button size="sm" className="min-h-10 flex-1 md:h-8 md:min-h-0" disabled={busy !== null} onClick={() => (isOld ? setOldConfirm(g) : void act(g, "confirm"))}>
                <Check className="mr-1 h-4 w-4" aria-hidden />
                {T.confirm}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="min-h-10 flex-1 md:h-8 md:min-h-0"
                disabled={busy !== null}
                onClick={() => void act(g, "reject")}
              >
                <XIcon className="mr-1 h-4 w-4" aria-hidden />
                {T.reject}
              </Button>
            </div>
          ) : null}
        </li>
  );

  async function act(g: PendingPayment, kind: "confirm" | "reject") {
    setBusy(g.key);
    try {
      const res = await fetch(`/api/admin/settlements/supplier-match/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: g.allocationIds }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const r = (await res.json()) as { done: number; skipped: number };
      toast.success(kind === "confirm" ? T.done(r.done, r.skipped) : T.rejected);
      onChanged();
    } catch {
      toast.error(T.error);
    } finally {
      setBusy(null);
    }
  }

  async function bulk() {
    setBusy("bulk");
    setBulkError(null);
    try {
      const res = await fetch("/api/admin/bookkeeping/supplier-allocations/bulk-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: idsAtConfidence(pending, min), minConfidence: min }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const r = (await res.json()) as { done: number; skipped: number };
      setBulkOpen(false);
      toast.success(T.done(r.done, r.skipped));
      onChanged();
    } catch {
      setBulkError(T.error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="pending" className="scroll-mt-40 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
            {T.title}
            {pending.length > 0 ? (
              <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-sky-800">{pending.length}</span>
            ) : null}
          </h2>
          <p className="mt-0.5 text-sm text-gray-500">{T.hint}</p>
        </div>
        {!readOnly && pending.length > 0 ? (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <MenuSelect<number>
              value={min}
              options={THRESHOLDS.map((t) => ({ value: t, label: `≥ ${t}%` }))}
              onChange={setMin}
              ariaLabel={T.threshold}
              title={T.threshold}
              className="sm:w-28"
              buttonClassName="min-h-10 text-sm md:min-h-9"
            />
            <Button size="sm" className="min-h-10 md:min-h-9" disabled={eligible.length === 0 || busy !== null} onClick={() => setBulkOpen(true)}>
              <Check className="mr-1 h-4 w-4" aria-hidden />
              {T.bulk(min, eligible.length)}
            </Button>
          </div>
        ) : null}
      </div>
      {pending.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">{T.empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100">
          {list.map((g) => renderRow(g, false))}
        </ul>
      )}
      {!showAll && pending.length > list.length ? (
        <Button variant="outline" size="sm" className="mt-2 min-h-10 w-full md:min-h-0 md:w-auto" onClick={() => setShowAll(true)}>
          {T.showAll(pending.length)}
        </Button>
      ) : null}

      {old.length > 0 ? (
        <details className="mt-3 rounded-lg border border-amber-200 bg-amber-50/40">
          <summary className="min-h-10 cursor-pointer px-3 py-2 text-sm font-medium text-amber-900 md:min-h-0">
            {T.oldTitle(startText, old.length)}
          </summary>
          <div className="border-t border-amber-200 px-3 pb-2">
            <p className="mt-2 text-xs text-amber-900">{T.oldWarning(startText)}</p>
            <ul className="mt-1 divide-y divide-amber-100">{old.map((g) => renderRow(g, true))}</ul>
          </div>
        </details>
      ) : null}

      <AdminConfirmDialog
        open={oldConfirm !== null}
        title={T.oldConfirmTitle}
        description={T.oldConfirmText(startText)}
        confirmLabel={T.confirm}
        cancelLabel={P.term.cancel}
        confirmVariant="default"
        initialFocus="cancel"
        busy={oldConfirm !== null && busy === oldConfirm.key}
        onConfirm={() => {
          const g = oldConfirm;
          if (!g) return;
          void act(g, "confirm").finally(() => setOldConfirm(null));
        }}
        onClose={() => {
          if (!busy) setOldConfirm(null);
        }}
      />

      <AdminConfirmDialog
        open={bulkOpen}
        title={T.bulkTitle(eligible.length, money(eligibleSum))}
        description={T.bulkText(min)}
        confirmLabel={T.bulkApply}
        cancelLabel={P.term.cancel}
        confirmVariant="default"
        tone="positive"
        initialFocus="cancel"
        busy={busy === "bulk"}
        error={bulkError}
        onConfirm={() => void bulk()}
        onClose={() => {
          if (busy !== "bulk") setBulkOpen(false);
        }}
      />
    </section>
  );
}
