"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { CalendarClock, ChevronRight, Layers, Package, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { useDebounce } from "@/hooks/useDebounce";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { BOOKKEEPING_ROUTES as R } from "@/lib/bookkeeping/nav";
import { getSupplierReviewLabels, type SupplierReviewLabels } from "@/lib/bookkeeping/supplierLabels";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { EXPENSE_CATEGORIES, expenseCategoryLabels, type ExpenseCategory } from "@/lib/purchasing/expenseCategories";
import type { SupplierRuleMode } from "@/lib/purchasing/supplierRules";
import type {
  ApplyRuleResult,
  CutoffResult,
  PurchaseReviewResponse,
  ReviewSupplierRow,
  SupplierRuleDto,
} from "@/lib/purchasing/supplierRulesApply";
import { isAccountant } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { ErrorLine, LoadingBlock, useMoney } from "./ui";

export const PURCHASE_REVIEW_API = "/api/admin/bookkeeping/purchase-review";
const RULES_API = "/api/admin/bookkeeping/supplier-rules";
const CUTOFF_API = "/api/admin/bookkeeping/stock-start";
const PAGE = 60;

/** e-Factura document day (stored as UTC) → dd.mm.yyyy. */
export function docDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : "—";
}

type Action = { mode: SupplierRuleMode | null; category: ExpenseCategory | null };
type Pending = { key: string; name: string; action: Action; preview: ApplyRuleResult | null; openInvoices: number };

const RULE_TONE: Record<SupplierRuleMode, string> = {
  expense: "bg-amber-50 text-amber-800 ring-amber-200",
  stock: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  mixed: "bg-sky-50 text-sky-800 ring-sky-200",
};

function RuleChip({ rule, L, cats }: { rule: SupplierRuleDto | null; L: SupplierReviewLabels; cats: Record<ExpenseCategory, string> }) {
  if (!rule) return <span className="whitespace-nowrap text-xs text-gray-400">{L.noRule}</span>;
  return (
    <span className={cn("inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1", RULE_TONE[rule.mode])}>
      <span className="truncate">
        {L.modes[rule.mode]}
        {rule.expenseCategory && rule.mode !== "stock" ? `: ${cats[rule.expenseCategory]}` : ""}
      </span>
    </span>
  );
}

/**
 * «Разбор закупок по поставщикам»: one row per supplier with open purchase
 * invoices; a rule per supplier answers «что это было?» for all its lines.
 */
export default function PurchaseReviewPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getSupplierReviewLabels(locale);
  const B = getBookkeepingLabels(locale);
  const cats = expenseCategoryLabels(locale);
  const money = useMoney(locale);
  const router = useRouter();
  const readOnly = isAccountant(role);
  const { data, error, mutate } = useSWR<PurchaseReviewResponse>(PURCHASE_REVIEW_API, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  const [query, setQuery] = useState("");
  const debounced = useDebounce(query, 200);
  const [limit, setLimit] = useState(PAGE);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [cutoffOpen, setCutoffOpen] = useState(false);

  const rows = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    const list = data?.suppliers ?? [];
    if (!q) return list;
    return list.filter((r) => r.name.toLowerCase().includes(q) || (r.idno ?? "").includes(q));
  }, [data, debounced]);

  const categoryOptions = useMemo(
    () => EXPENSE_CATEGORIES.map((c) => ({ value: c, label: cats[c] })),
    [cats],
  );

  if (error && !data) return <ErrorLine text={L.error} />;
  if (!data) return <LoadingBlock />;

  async function post(body: Record<string, unknown>): Promise<ApplyRuleResult> {
    const res = await fetch(RULES_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as ApplyRuleResult;
  }

  async function ask(row: { key: string; name: string; openInvoices: number }, action: Action) {
    if (readOnly) return;
    setDialogError(null);
    setPending({ key: row.key, name: row.name, action, preview: null, openInvoices: row.openInvoices });
    try {
      const preview = await post({ key: row.key, mode: action.mode, expenseCategory: action.category, dryRun: true });
      // «Смешанный» with nothing to re-open changes nothing visible: save and open the invoices at once.
      if (action.mode === "mixed" && preview.reopened === 0) {
        setPending(null);
        await apply({ key: row.key, name: row.name, action, preview, openInvoices: row.openInvoices });
        return;
      }
      setPending((cur) => (cur && cur.key === row.key ? { ...cur, preview } : cur));
    } catch {
      setPending(null);
      toast.error(L.error);
    }
  }

  async function apply(p: Pending) {
    setBusy(true);
    setDialogError(null);
    try {
      const r = await post({ key: p.key, mode: p.action.mode, expenseCategory: p.action.category });
      // The row leaves the list at once (or keeps its open lines with the new rule); then a quiet refetch.
      await mutate(
        (cur) => {
          if (!cur) return cur;
          const suppliers = cur.suppliers
            .map((s) => (s.key === p.key ? { ...s, rule: r.rule } : s))
            .filter((s) => !(s.key === p.key && (p.action.mode === "expense" || (r.posted > 0 && r.posted >= s.openLines))));
          const totals = {
            invoices: suppliers.reduce((n, s) => n + s.openInvoices, 0),
            suppliers: suppliers.length,
            withoutRule: suppliers.filter((s) => !s.rule).length,
            lines: suppliers.reduce((n, s) => n + s.openLines, 0),
            sum: Math.round(suppliers.reduce((n, s) => n + s.total * 100, 0)) / 100,
          };
          return { ...cur, suppliers, totals };
        },
        { revalidate: true },
      );
      setPending(null);
      if (p.action.mode === "expense") toast.success(L.done.expense(r.ignoredByRule, r.invoices));
      else if (p.action.mode === "stock") toast.success(L.done.stock(r.posted));
      else if (p.action.mode === "mixed") toast.success(L.done.mixed);
      else toast.success(L.done.removed(r.reopened));
      if (p.action.mode === "mixed" && !p.key.startsWith("name:")) {
        router.push(`${R.suppliersInvoices}?supplier=${encodeURIComponent(p.key)}`);
      }
    } catch {
      setDialogError(L.error);
    } finally {
      setBusy(false);
    }
  }

  const t = data.totals;
  const visible = rows.slice(0, limit);
  const confirmTexts = pending ? confirmCopy(pending, L, cats) : null;

  const actions = (row: ReviewSupplierRow, phone = false) =>
    readOnly ? null : (
      <div className={cn("gap-1.5", phone ? "grid grid-cols-2" : "flex flex-wrap items-center justify-end")}>
        <MenuSelect<ExpenseCategory | "">
          value=""
          options={categoryOptions}
          placeholder={L.expenseMenu}
          onChange={(c) => c && void ask(row, { mode: "expense", category: c })}
          ariaLabel={`${L.expensePick}: ${row.name}`}
          title={L.expensePick}
          className={phone ? "w-full" : "w-40"}
          buttonClassName={cn("text-sm", phone ? "min-h-10" : "min-h-8")}
          popoverMinWidthPx={240}
        />
        <Button
          size="sm"
          variant="outline"
          className={cn(phone ? "min-h-10 w-full" : "h-8")}
          title={L.stockHint(row.confidentLines)}
          onClick={() => void ask(row, { mode: "stock", category: null })}
        >
          <Package className="mr-1 h-4 w-4" aria-hidden />
          {L.stock}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={cn("text-sky-700", phone ? "col-span-2 min-h-10 w-full" : "h-8")}
          title={L.mixedHint}
          onClick={() =>
            row.idno
              ? void ask(row, { mode: "mixed", category: row.rule?.expenseCategory ?? null })
              : router.push(R.suppliersInvoices)
          }
        >
          <Layers className="mr-1 h-4 w-4" aria-hidden />
          {L.mixed}
        </Button>
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">{L.title}</h1>
          <p className="mt-1 text-sm text-gray-600">{L.intro}</p>
        </div>
        <Link href={R.suppliersInvoices} className="inline-flex min-h-10 items-center gap-0.5 text-sm font-medium text-sky-700 hover:underline md:min-h-0">
          {L.allInvoices}
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>

      {/* Progress */}
      <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        {t.invoices > 0 ? (
          <>
            <p className="text-base font-semibold text-gray-900">{L.progress(t.invoices, t.suppliers)}</p>
            <p className="mt-0.5 text-sm text-gray-500">{L.progressSub(t.withoutRule, t.lines, money(t.sum))}</p>
            {t.suppliers > 0 ? (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden>
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${Math.round(((t.suppliers - t.withoutRule) / t.suppliers) * 100)}%` }}
                />
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-gray-600">{L.allDone}</p>
        )}
        <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-1.5 text-sm text-gray-600">
            <CalendarClock className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
            {data.stockStartDate ? L.cutoff.state(docDate(data.stockStartDate), data.cutoff.invoices) : L.cutoff.title}
          </span>
          {!readOnly ? (
            <Button size="sm" variant="outline" className="min-h-10 sm:min-h-0" onClick={() => setCutoffOpen(true)}>
              {data.stockStartDate ? L.cutoff.buttonSet(docDate(data.stockStartDate)) : L.cutoff.button}
            </Button>
          ) : null}
        </div>
      </section>

      {readOnly ? <p className="text-xs text-gray-500">{L.readOnly}</p> : null}

      {data.suppliers.length > 0 ? (
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            placeholder={L.search}
            className="h-10 pl-8 md:h-9"
            aria-label={L.search}
          />
        </div>
      ) : null}

      {/* Phone: cards */}
      <ul className="space-y-2 md:hidden">
        {visible.map((r) => (
          <li key={r.key} className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block break-words font-medium text-gray-900">{r.name}</span>
                <span className="block text-xs text-gray-500">{r.idno ?? "—"}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block whitespace-nowrap text-sm font-semibold tabular-nums text-gray-900">{money(r.total)}</span>
                <span className="block text-xs text-gray-500">
                  {B.common.invoices(r.openInvoices)} · {L.period(docDate(r.firstDate), docDate(r.lastDate))}
                </span>
              </span>
            </div>
            <SampleNames row={r} L={L} />
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <RuleChip rule={r.rule} L={L} cats={cats} />
              {r.confidentLines > 0 ? <span className="text-xs text-emerald-700">{L.confidentChip(r.confidentLines)}</span> : null}
            </div>
            {!readOnly ? <div className="mt-2 border-t border-gray-100 pt-2">{actions(r, true)}</div> : null}
          </li>
        ))}
      </ul>

      {/* Desktop: table */}
      {visible.length > 0 ? (
        <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
              <tr>
                <th className="px-3 py-3 text-left">{L.colSupplier}</th>
                <th className="px-3 py-3 text-right">{L.colInvoices}</th>
                <th className="hidden px-3 py-3 text-right lg:table-cell">{L.colLines}</th>
                <th className="px-3 py-3 text-right">{L.colSum}</th>
                <th className="hidden px-3 py-3 text-left xl:table-cell">{L.colPeriod}</th>
                <th className="px-3 py-3 text-left">{L.colRule}</th>
                {!readOnly ? <th className="px-3 py-3 text-right">{L.colActions}</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visible.map((r) => (
                <tr key={r.key} className="align-top hover:bg-gray-50/60">
                  <td className="max-w-[28rem] px-3 py-2.5">
                    <span className="block font-medium text-gray-900">{r.name}</span>
                    <span className="block text-xs text-gray-500">{r.idno ?? "—"}</span>
                    <SampleNames row={r} L={L} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-gray-900">{r.openInvoices}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-gray-600 lg:table-cell">{r.openLines}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-gray-900">{money(r.total)}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-gray-600 xl:table-cell">
                    {L.period(docDate(r.firstDate), docDate(r.lastDate))}
                  </td>
                  <td className="px-3 py-2.5">
                    <RuleChip rule={r.rule} L={L} cats={cats} />
                    {r.confidentLines > 0 ? <span className="mt-1 block text-xs text-emerald-700">{L.confidentChip(r.confidentLines)}</span> : null}
                  </td>
                  {!readOnly ? <td className="px-3 py-2.5">{actions(r)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {rows.length > limit ? (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" className="min-h-10 md:min-h-0" onClick={() => setLimit(limit + PAGE)}>
            {L.showMore(Math.min(PAGE, rows.length - limit))}
          </Button>
        </div>
      ) : null}

      <RulesSection data={data} L={L} cats={cats} readOnly={readOnly} onAsk={(r, a) => void ask({ key: r.key, name: r.name ?? r.key, openInvoices: 0 }, a)} />

      {pending ? (
        <AdminConfirmDialog
          open
          title={confirmTexts!.title}
          description={pending.preview ? `${confirmTexts!.text} ${L.confirm.undoNote}` : L.confirm.loading}
          confirmLabel={L.confirm.apply}
          cancelLabel={L.confirm.cancel}
          confirmVariant="default"
          tone="neutral"
          initialFocus="cancel"
          busy={busy || !pending.preview}
          error={dialogError}
          onConfirm={() => void apply(pending)}
          onClose={() => {
            if (!busy) setPending(null);
          }}
        />
      ) : null}

      {cutoffOpen ? (
        <CutoffDialog
          current={data.stockStartDate}
          L={L}
          onClose={() => setCutoffOpen(false)}
          onDone={async (r) => {
            setCutoffOpen(false);
            toast.success(L.cutoff.done(r.ignoredByCutoff, r.reopened));
            await mutate();
          }}
        />
      ) : null}
    </div>
  );
}

function SampleNames({ row, L }: { row: ReviewSupplierRow; L: SupplierReviewLabels }) {
  if (row.sampleNames.length === 0) return null;
  return (
    <span className="mt-1 block text-xs text-gray-500">
      <span className="text-gray-400">{L.sells} </span>
      {row.sampleNames.map((n, i) => (
        <span key={i}>
          {i > 0 ? " · " : ""}
          <span className="break-words">{n.length > 70 ? `${n.slice(0, 68)}…` : n}</span>
        </span>
      ))}
    </span>
  );
}

function confirmCopy(p: Pending, L: SupplierReviewLabels, cats: Record<ExpenseCategory, string>): { title: string; text: string } {
  const r = p.preview;
  const C = L.confirm;
  switch (p.action.mode) {
    case "expense":
      return {
        title: C.expenseTitle(p.name, p.action.category ? cats[p.action.category] : ""),
        text: r ? C.expenseText(r.invoices, r.ignoredByRule, r.reopened) : "",
      };
    case "stock":
      return { title: C.stockTitle(p.name), text: r ? C.stockText(r.posted, r.openLines + r.reopened, r.reopened) : "" };
    case "mixed":
      return { title: C.mixedTitle(p.name), text: r ? C.mixedText(r.reopened) : "" };
    default:
      return { title: C.removeTitle(p.name), text: r ? C.removeText(r.reopened) : "" };
  }
}

type RuleMenuValue = "" | "stock" | "mixed" | "remove" | `expense:${ExpenseCategory}`;

function RulesSection({
  data,
  L,
  cats,
  readOnly,
  onAsk,
}: {
  data: PurchaseReviewResponse;
  L: SupplierReviewLabels;
  cats: Record<ExpenseCategory, string>;
  readOnly: boolean;
  onAsk: (rule: SupplierRuleDto, action: Action) => void;
}) {
  if (data.rules.length === 0) return null;
  const options = [
    ...EXPENSE_CATEGORIES.map((c) => ({ value: `expense:${c}` as RuleMenuValue, label: `${L.modes.expense}: ${cats[c]}` })),
    { value: "stock" as RuleMenuValue, label: L.modes.stock },
    { value: "mixed" as RuleMenuValue, label: L.modes.mixed },
    { value: "remove" as RuleMenuValue, label: L.rules.remove },
  ];
  const pick = (rule: SupplierRuleDto, v: RuleMenuValue) => {
    if (!v) return;
    if (v === "remove") onAsk(rule, { mode: null, category: null });
    else if (v === "stock") onAsk(rule, { mode: "stock", category: null });
    else if (v === "mixed") onAsk(rule, { mode: "mixed", category: rule.expenseCategory });
    else onAsk(rule, { mode: "expense", category: v.slice("expense:".length) as ExpenseCategory });
  };
  return (
    <details className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <summary className="min-h-10 cursor-pointer text-base font-semibold text-gray-900 md:min-h-0">{L.rules.title(data.rules.length)}</summary>
      <p className="mt-1 text-sm text-gray-500">{L.rules.hint}</p>
      <ul className="mt-3 divide-y divide-gray-100">
        {data.rules.map((r) => (
          <li key={r.key} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="min-w-0">
              <span className="block break-words text-sm font-medium text-gray-900">{r.name ?? r.key}</span>
              <span className="block text-xs text-gray-500">
                {r.key.startsWith("name:") ? "—" : r.key} · {L.rules.colIgnored}: {L.rules.ignored(r.ignoredLines, r.invoices)}
                {r.updatedByName ? ` · ${L.rules.colUpdated}: ${r.updatedByName}` : ""} · {docDate(r.updatedAt)}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <RuleChip rule={r} L={L} cats={cats} />
              {!readOnly ? (
                <MenuSelect<RuleMenuValue>
                  value=""
                  options={options}
                  placeholder={L.rules.change}
                  onChange={(v) => pick(r, v)}
                  ariaLabel={`${L.rules.change}: ${r.name ?? r.key}`}
                  className="w-36"
                  buttonClassName="min-h-10 text-sm md:min-h-8"
                  popoverMinWidthPx={260}
                />
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function CutoffDialog({
  current,
  L,
  onClose,
  onDone,
}: {
  current: string | null;
  L: SupplierReviewLabels;
  onClose: () => void;
  onDone: (r: CutoffResult) => Promise<void>;
}) {
  const C = L.cutoff;
  const [day, setDay] = useState(current ?? "");
  const [preview, setPreview] = useState<CutoffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(value: string | null, dryRun: boolean): Promise<CutoffResult | null> {
    const res = await fetch(CUTOFF_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day: value, dryRun }),
    });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as CutoffResult;
  }

  async function changeDay(v: string) {
    setDay(v);
    setPreview(null);
    setErr(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    try {
      setPreview(await send(v, true));
    } catch {
      setErr(L.error);
    }
  }

  async function save(value: string | null) {
    setBusy(true);
    setErr(null);
    try {
      const r = await send(value, false);
      if (r) await onDone(r);
    } catch {
      setErr(L.error);
    } finally {
      setBusy(false);
    }
  }

  const cardRef = useRef<HTMLDivElement>(null);
  useDialogFocus(cardRef, { open: true, busy, initialFocus: "input" });
  useEscapeToClose(onClose, { disabled: busy });
  useBodyScrollLock(true);
  const canPortal = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!canPortal) return null;

  const changes = preview ? preview.ignoredByCutoff + preview.reopened : 0;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={C.title}>
      <div ref={cardRef} className="w-full max-w-md rounded-t-2xl border border-gray-200 bg-white p-5 shadow-xl sm:rounded-2xl">
        <h2 className="text-base font-semibold text-gray-900">{C.title}</h2>
        <p className="mt-1 text-sm text-gray-600">{C.text}</p>
        <label className="mt-4 block text-sm font-medium text-gray-700">
          {C.dateLabel}
          <Input type="date" value={day} onChange={(e) => void changeDay(e.target.value)} className="mt-1 h-11 md:h-9" />
        </label>
        <p className="mt-2 min-h-5 text-sm text-gray-600">
          {preview ? (changes > 0 ? C.preview(preview.invoices, preview.ignoredByCutoff, preview.reopened) : C.previewNone) : ""}
        </p>
        {err ? <p className="mt-2 text-sm text-rose-700">{err}</p> : null}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" className="min-h-10 sm:min-h-0" onClick={onClose} disabled={busy}>
            {C.cancel}
          </Button>
          {current ? (
            <Button variant="outline" className="min-h-10 sm:min-h-0" onClick={() => void save(null)} disabled={busy}>
              {C.clear}
            </Button>
          ) : null}
          <Button className="min-h-10 sm:min-h-0" onClick={() => void save(day)} disabled={busy || !preview || day === current}>
            {C.apply}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const noopSubscribe = () => () => {};
