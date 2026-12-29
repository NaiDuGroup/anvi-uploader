"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowLeft, ChevronDown, Download, FileSpreadsheet, Loader2, Pencil } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { formatMoney, formatShortDate } from "@/lib/reconciliation/labels";
import { downloadPdf } from "@/lib/reconciliation/downloadActPdf";
import { WriteOffNote } from "./DebtWriteOff";
import { dayKeyOf } from "@/lib/shop/report/period";
import { actFileName } from "@/lib/settlements/http";
import { formatCutoverWindow, getSettlementLabels, type PeriodPreset, type SettlementLabels } from "@/lib/settlements/labels";
import type { LedgerCutover, OpeningBalanceDto, SettlementLedgerResponse } from "@/lib/settlements/types";
import { canSendDebtReminders, isAccountant, isSuperAdmin } from "@/lib/roles";
import type { ReminderContextResponse } from "@/lib/bookkeeping/reminderLoad";
import { getReminderLabels } from "@/lib/bookkeeping/reminderLabels";
import { ReminderContactsBlock, ReminderDialog, ReminderState, RemindButton, reminderApi } from "./bookkeeping/reminders";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import SupplierMatchPanel from "./SupplierMatchPanel";
import { PaperChips } from "./bookkeeping/PaperInvoice";
import SettlementsJournal from "./SettlementsJournal";
import { getSettlementExtraLabels } from "@/lib/settlements/checkLabels";
import { isPurchaseOnlyCategory, SERVICE_CATEGORIES } from "@/lib/settlements/categories";
import { balanceClass, CategorySelect, ledgerNote, ledgerOpening, type CategoryTarget } from "./SettlementsPageClient";
import CounterpartyQuestionsPanel from "./accountantQuestions/CounterpartyQuestionsPanel";
import { chisinauDaysSince } from "@/lib/settlements/debtAge";
import {
  entryColumn,
  invoiceColumnAmount,
  isStornoEntry,
  ledgerKindText,
  ledgerState,
  ledgerVerdict,
  statementCsvRows,
  toCsv,
} from "@/lib/settlements/simple";
import { getSimpleLabels, type SimpleLabels } from "@/lib/settlements/simpleLabels";
import { readOnlyTitle, useBookkeepingReadOnly } from "./bookkeeping/readOnly";
import { InvoiceSignChip } from "./bookkeeping/ui";

const PRESETS: PeriodPreset[] = ["all", "this_year", "last_year", "custom"];

function presetRange(preset: PeriodPreset, today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  if (preset === "this_year") return { from: `${y}-01-01`, to: today };
  if (preset === "last_year") return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  return { from: "", to: "" };
}

const ymd = (day: string) => formatShortDate(`${day}T12:00:00Z`);

export default function SettlementCardClient({ idno, role }: { idno: string; role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getSettlementLabels(locale);
  const C = L.cardPage;
  const X = getSettlementExtraLabels(locale);
  const S = getSimpleLabels(locale);
  const B = getBookkeepingLabels(locale);
  const fromSuppliers = useSearchParams()?.get("from") === "suppliers";
  const [journalKey, setJournalKey] = useState(0);
  const RL = getReminderLabels(locale);
  const [reminderOpen, setReminderOpen] = useState(false);
  const money = (n: number) => formatMoney(n.toFixed(2), "MDL", locale);
  const today = useMemo(() => dayKeyOf(new Date()), []);

  const [preset, setPreset] = useState<PeriodPreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  // Reversed dates are swapped right away (the server swaps them too).
  function setCustomRange(from: string, to: string) {
    if (from && to && from > to) [from, to] = [to, from];
    setCustomFrom(from);
    setCustomTo(to);
  }
  const range = preset === "custom" ? { from: customFrom, to: customTo } : presetRange(preset, today);
  const qs = new URLSearchParams();
  if (range.from) qs.set("from", range.from);
  if (range.to) qs.set("to", range.to);
  const query = qs.toString();
  const base = `/api/admin/settlements/${encodeURIComponent(idno)}`;

  const { data, error, isLoading, mutate } = useSWR<SettlementLedgerResponse>(
    `${base}${query ? `?${query}` : ""}`,
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const [savingCategory, setSavingCategory] = useState(false);
  async function saveCategory(row: CategoryTarget, value: string) {
    setSavingCategory(true);
    try {
      const res = await fetch("/api/admin/settlements/category", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idno: row.idno, category: value === "" ? null : value }),
      });
      if (!res.ok) throw new Error(String(res.status));
      await mutate();
      setJournalKey((k) => k + 1);
    } catch {
      toast.error(L.saveError);
    } finally {
      setSavingCategory(false);
    }
  }

  const [actLocale, setActLocale] = useState<"ru" | "ro">(locale === "ro" ? "ro" : "ru");
  const [downloading, setDownloading] = useState(false);
  async function downloadAct() {
    setDownloading(true);
    try {
      const p = new URLSearchParams(qs);
      p.set("locale", actLocale);
      const file = actFileName("act-sverki", data?.name === "—" ? null : data?.name, idno);
      await downloadPdf(`${base}/act?${p.toString()}`, `${file.ascii}.pdf`);
    } catch {
      toast.error(C.act.error);
    } finally {
      setDownloading(false);
    }
  }

  const hasPeriod = Boolean(range.from || range.to);
  const t = data?.totals;

  // «С какого числа»: only from the full ledger (a period cuts the old invoices off).
  const verdict = useMemo(
    () =>
      data && !hasPeriod
        ? ledgerVerdict(
            data.entries,
            data.balance,
            data.cutover
              ? { amount: data.cutover.openingAmount, asOfDate: data.cutover.partyStart }
              : data.openingBalance
                ? { amount: data.openingBalance.amount, asOfDate: data.openingBalance.asOfDate }
                : null,
          )
        : null,
    [data, hasPeriod],
  );

  // Hash links (#ledger, #questions) from «Кто кому должен» / «Проверить»: the content appears after loading.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!data || scrolled.current) return;
    scrolled.current = true;
    const hash = window.location.hash.slice(1);
    if (hash !== "ledger" && hash !== "questions") return;
    window.setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }, [data]);

  const cardState = data
    ? hasPeriod
      ? data.balance > 0.005
        ? "they_owe"
        : data.balance < -0.005
          ? "we_owe"
          : "settled"
      : ledgerState(data.totals, data.opening, data.balance, data.cutover?.openingSplit)
    : "settled";

  // «Напомнить» + «Контакты для напоминаний»: client-side parties only (not service categories, not the courier).
  const clientParty =
    !!data &&
    !(data.category && (SERVICE_CATEGORIES.has(data.category) || isPurchaseOnlyCategory(data.category))) &&
    (data.balance > 0.005 || data.totals.salesInvoiced > 0);
  const { data: reminder, mutate: mutateReminder } = useSWR<ReminderContextResponse>(
    clientParty ? reminderApi(idno) : null,
    fetcher,
    { revalidateOnFocus: false },
  );
  const canRemind = canSendDebtReminders(role) && !!reminder?.owes;

  // «Назад»: where the card was opened from, else the side the balance is on.
  const backToSuppliers = fromSuppliers || cardState === "we_owe" || cardState === "we_overpaid";

  function downloadCsv() {
    if (!data) return;
    const opening = ledgerOpening(data, L);
    const openingDate = data.period.from ?? opening.day;
    const rows = statementCsvRows(
      { entries: data.entries, opening: data.opening, openingDate },
      {
        header: S.card.csvHeader,
        kinds: L.ledgerKinds,
        storno: L.stornoKind,
        openingRow: hasPeriod ? C.openingRow : data.cutover ? opening.label : S.card.csvOpening,
      },
    );
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${actFileName("act-sverki", data.name === "—" ? null : data.name, idno).ascii}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="space-y-4">
      <Link
        href={backToSuppliers ? BOOKKEEPING_ROUTES.suppliers : BOOKKEEPING_ROUTES.clients}
        className="inline-flex min-h-10 items-center gap-1 text-sm text-gray-500 hover:text-gray-900 md:min-h-0"
      >
        <ArrowLeft className="h-4 w-4" />
        {backToSuppliers ? B.card.backSuppliers : B.card.backClients}
      </Link>

      {error && !data ? (
        <p className="rounded-lg border border-gray-200 bg-white px-3 py-6 text-center text-sm text-gray-500">
          {L.loadError}
        </p>
      ) : null}

      {isLoading && !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : null}

      {data ? (
        <>
          {/* Header */}
          <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <h2 className="break-words text-lg font-bold tracking-tight text-gray-900 sm:text-xl">{data.name}</h2>
              <div className="text-sm text-gray-500">IDNO {data.idno}</div>
              {data.cutover ? <CutoverLine c={data.cutover} L={L} money={money} locale={locale} /> : null}
              <div className="max-w-xs">
                <CategorySelect
                  row={{ idno: data.idno, category: data.category, categorySource: data.categorySource, autoCategory: data.autoCategory }}
                  L={L}
                  saving={savingCategory}
                  onChange={saveCategory}
                />
              </div>
            </div>
            <div className="sm:text-right">
              {data.category && SERVICE_CATEGORIES.has(data.category) ? (
                <>
                  <div className="text-xs text-gray-500">{C.serviceNoDebt}</div>
                  <div className="text-lg font-semibold tabular-nums text-gray-700 sm:text-xl">
                    {C.serviceMoved(
                      data.totals.paid ? money(data.totals.paid) : "",
                      data.totals.received ? money(data.totals.received) : "",
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs text-gray-500">{C.balanceToday}</div>
                  <div className={cn("text-xl font-semibold tabular-nums sm:text-2xl", balanceClass(data.balance))}>
                    {S.card.verdict(cardState, money(Math.abs(data.balance)))}
                  </div>
                  {verdict?.since && (cardState === "they_owe" || cardState === "we_owe") ? (
                    <div className="text-sm text-gray-500">
                      {S.card.since(formatShortDate(verdict.since), chisinauDaysSince(new Date(verdict.since), new Date()))}
                    </div>
                  ) : null}
                  {reminder?.owes ? (
                    <div className="mt-0.5">
                      <ReminderState last={reminder.last} showNever withWho />
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {/* Period + act */}
          <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
              <div className="-mx-0.5 grid grid-cols-2 gap-1 md:flex md:flex-wrap">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      if (p === "custom" && preset !== "custom") {
                        const r = presetRange(preset, today);
                        setCustomFrom(r.from);
                        setCustomTo(r.to);
                      }
                      setPreset(p);
                    }}
                    className={cn(
                      "mx-0.5 min-h-9 rounded-full px-3 py-2 text-xs font-medium ring-1 transition md:min-h-0 md:py-1",
                      preset === p
                        ? "bg-gray-900 text-white ring-gray-900"
                        : "bg-white text-gray-600 ring-gray-200 hover:text-gray-900",
                    )}
                  >
                    {C.presets[p]}
                  </button>
                ))}
              </div>
              {preset === "custom" ? (
                <div className="grid grid-cols-1 gap-2 text-xs text-gray-600 md:flex md:flex-wrap md:items-center">
                  <label className="flex items-center gap-2 md:gap-1">
                    {C.from}
                    <Input
                      type="date"
                      value={customFrom}
                      max={customTo || undefined}
                      onChange={(e) => setCustomRange(e.target.value, customTo)}
                      className="h-10 flex-1 text-xs md:h-8 md:w-[9.5rem] md:flex-none"
                    />
                  </label>
                  <label className="flex items-center gap-2 md:gap-1">
                    {C.to}
                    <Input
                      type="date"
                      value={customTo}
                      min={customFrom || undefined}
                      onChange={(e) => setCustomRange(customFrom, e.target.value)}
                      className="h-10 flex-1 text-xs md:h-8 md:w-[9.5rem] md:flex-none"
                    />
                  </label>
                </div>
              ) : null}
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin text-gray-400" /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden text-sm font-semibold text-gray-900 lg:inline">{B.card.actTitle}</span>
              <MenuSelect<"ru" | "ro">
                className="w-auto shrink-0"
                buttonClassName="h-10 rounded-md px-2 text-xs text-gray-800 shadow-none md:h-9"
                ariaLabel={C.act.lang}
                title={C.act.lang}
                value={actLocale}
                onChange={setActLocale}
                options={[
                  { value: "ru", label: "RU" },
                  { value: "ro", label: "RO" },
                ]}
              />
              <Button size="sm" onClick={downloadAct} disabled={downloading} className="h-10 flex-1 gap-1.5 md:h-9 md:flex-none">
                {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {C.act.download}
              </Button>
              <Button size="sm" variant="outline" onClick={downloadCsv} className="h-10 flex-1 gap-1.5 md:h-9 md:flex-none" title={S.card.csv}>
                <FileSpreadsheet className="h-4 w-4" />
                <span className="hidden sm:inline">{S.card.csv}</span>
                <span className="sm:hidden">CSV</span>
              </Button>
              {/* «Напомнить»: payment reminder (super admin; the party owes us). */}
              {canRemind ? (
                <RemindButton label={RL.remind} onClick={() => setReminderOpen(true)} className="flex-1 md:flex-none" />
              ) : null}
            </div>
          </div>

          {!hasPeriod &&
          data.entries.length === 0 &&
          !data.openingBalance &&
          !data.cutover?.openingAmount &&
          !data.cutover?.archive.length ? (
            <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-500">{C.notFound}</p>
          ) : null}

          {reminder ? (
            <ReminderContactsBlock
              idno={idno}
              contact={reminder.contact}
              suggestions={reminder.suggestions}
              defaultLang={reminder.settings.defaultLang}
              canEdit={canSendDebtReminders(role)}
              onSaved={async () => {
                await mutateReminder();
                setJournalKey((k) => k + 1);
              }}
            />
          ) : null}

          {reminderOpen ? (
            <ReminderDialog
              idno={idno}
              name={data.name}
              canSend={canSendDebtReminders(role)}
              onClose={() => setReminderOpen(false)}
              onChanged={() => {
                void mutateReminder();
                setJournalKey((k) => k + 1);
              }}
            />
          ) : null}

          {/* «Вопросы бухгалтеру»: this counterparty's open questions + «Спросить бухгалтера». */}
          <CounterpartyQuestionsPanel idno={data.idno} name={data.name === "—" ? null : data.name} role={role} />

          <OpeningBalancePanel
            idno={idno}
            value={data.openingBalance}
            firstDocumentDate={data.firstDocumentDate}
            cutover={data.cutover ?? null}
            L={L}
            money={money}
            onSaved={async (openingBalance) => {
              // Show the saved value right away, then wait for the recomputed balances.
              await mutate((d) => (d && openingBalance !== undefined ? { ...d, openingBalance } : d), { revalidate: false });
              // mutate() without data resolves only after the re-fetch (with data it doesn't wait).
              await mutate();
              setJournalKey((k) => k + 1);
            }}
          />

          {/* Totals */}
          {t ? (
            <div>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                <Tile label={C.totSalesInvoiced} value={money(t.salesInvoiced)} />
                <Tile label={C.totReceived} value={money(t.received)} />
                <Tile label={C.totPurchasesInvoiced} value={money(t.purchasesInvoiced)} />
                <Tile
                  label={C.totPaid}
                  value={money(t.paid)}
                  sub={[
                    t.paidByCard ? L.paidByCard(money(t.paidByCard)) : null,
                    t.paidByReceipt ? L.paidByReceipt(money(t.paidByReceipt)) : null,
                    t.paidByCash ? L.paidByCash(money(t.paidByCash)) : null,
                  ]}
                />
              </div>
              <p className="mt-1.5 text-xs text-gray-400">{C.totalsHint}</p>
            </div>
          ) : null}

          <LedgerTable
            data={data}
            L={L}
            S={S}
            money={money}
            hasPeriod={hasPeriod}
            canUndoWriteOff={isSuperAdmin(role)}
            onChanged={() => {
              setJournalKey((k) => k + 1);
              void mutate();
            }}
          />

          {data.cutover && data.cutover.archive.length > 0 ? (
            <ArchiveSection c={data.cutover} L={L} S={S} money={money} />
          ) : null}

          <SupplierMatchPanel
            idno={idno}
            X={X}
            money={money}
            readOnly={isAccountant(role)}
            supplierName={data.name}
            allowAddPaper={canAddPaperInvoice(data.category)}
            onChanged={() => {
              setJournalKey((k) => k + 1);
              // Cash marks change the ledger and the totals too.
              void mutate();
            }}
          />

          <SettlementsJournal X={X} money={money} idno={idno} refreshKey={journalKey} />
        </>
      ) : null}
    </div>
  );
}

/** «Добавить бумажную накладную»: not on a client / service party card (supplier, courier, unknown: yes). */
function canAddPaperInvoice(category: SettlementLedgerResponse["category"]): boolean {
  if (!category) return true;
  if (category === "customer") return false;
  return !SERVICE_CATEGORIES.has(category) || isPurchaseOnlyCategory(category);
}

/** «мы выставили / нам выставили / от них / от нас», storno named as such. */
function entryWho(e: { kind: SettlementLedgerResponse["entries"][number]["kind"]; amount: number }, S: SimpleLabels): string {
  const c = entryColumn(e);
  if (c.column === "invoice") {
    if (isStornoEntry(e)) return c.side === "ours" ? S.card.stornoOurs : S.card.stornoTheirs;
    return c.side === "ours" ? S.card.invoiceOurs : S.card.invoiceTheirs;
  }
  return c.side === "theirs" ? S.card.paymentTheirs : S.card.paymentOurs;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: Array<string | null> }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 shadow-sm">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="mt-0.5 text-base font-semibold tabular-nums text-gray-900 sm:text-lg">{value}</div>
      {sub?.filter(Boolean).map((s) => (
        <div key={s} className="text-[11px] text-gray-400">
          {s}
        </div>
      ))}
    </div>
  );
}

function LedgerTable({
  data,
  L,
  S,
  money,
  hasPeriod,
  canUndoWriteOff,
  onChanged,
}: {
  data: SettlementLedgerResponse;
  L: SettlementLabels;
  S: SimpleLabels;
  money: (n: number) => string;
  hasPeriod: boolean;
  canUndoWriteOff: boolean;
  onChanged: () => void;
}) {
  const C = L.cardPage;
  const signLabels = getBookkeepingLabels(useLanguageStore((s) => s.locale)).debtSplit;
  const showOpening = hasPeriod || data.opening !== 0 || !!data.cutover;
  const opening = ledgerOpening(data, L);
  const openingLabel = hasPeriod ? C.openingRow : opening.label;
  // The server's period: already normalized (reversed dates swapped).
  const openingDate = data.period.from ? ymd(data.period.from) : opening.day ? ymd(opening.day) : "";
  const closingDate = data.period.to ? ymd(data.period.to) : "";
  /** «Закрыть остаток» line: the calm note «Закрыто через кассу (ПКО) N · причина · дата» (+ «Отменить»). */
  const isClosing = (e: SettlementLedgerResponse["entries"][number]) => e.kind === "write_off" || e.kind === "cash_pko";
  const writeOffNote = (e: SettlementLedgerResponse["entries"][number]) =>
    isClosing(e) && e.writeOffInvoiceId ? (
      <WriteOffNote
        info={{
          id: e.writeOffInvoiceId,
          fullNumber: e.document,
          amount: Math.abs(e.amount).toFixed(2),
          reason: e.description,
          at: e.date,
          kind: e.kind,
        }}
        canUndo={canUndoWriteOff}
        onChanged={onChanged}
      />
    ) : null;
  /** Plain «Фактура» / «Оплата» cell: unsigned amount + whose it is. */
  const plain = (e: SettlementLedgerResponse["entries"][number], column: "invoice" | "payment") => {
    const c = entryColumn(e);
    if (c.column !== column) return null;
    const who = entryWho(e, S);
    return (
      <>
        <span className={cn("tabular-nums", e.amount > 0 ? "text-amber-700" : "text-rose-700")}>
          {money(column === "invoice" ? invoiceColumnAmount(e) : Math.abs(e.amount))}
        </span>
        <span className="block text-[10px] text-gray-400">{who}</span>
      </>
    );
  };

  return (
    <div id="ledger" className="scroll-mt-4">
      {/* Phone */}
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white shadow-sm md:hidden">
        {showOpening ? (
          <li className="flex justify-between gap-2 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-700">
            <span>
              {openingLabel} {openingDate}
            </span>
            <span className="tabular-nums">{money(data.opening)}</span>
          </li>
        ) : null}
        {data.entries.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-gray-500">{C.noMovements}</li>
        ) : (
          data.entries.map((e, i) => {
            const note = ledgerNote(e, L);
            const c = entryColumn(e);
            const who = entryWho(e, S);
            return (
              <li key={i} className="px-3 py-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">
                    {formatShortDate(e.date)} · {ledgerKindText(e, L)}
                    {e.paper ? <PaperChips pending={e.paperPending} className="ml-1 align-middle" /> : null}
                  </span>
                  <span className={cn("shrink-0 tabular-nums", balanceClass(e.amount))}>
                    {money(c.column === "invoice" ? invoiceColumnAmount(e) : Math.abs(e.amount))} <span className="text-gray-400">{who}</span>
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="min-w-0 break-words text-gray-800">
                    {e.document}
                    <InvoiceSignChip mark={e.signMark} labels={signLabels} className="ml-1" />
                  </span>
                  <span className="shrink-0 tabular-nums text-gray-500">{money(e.balance)}</span>
                </div>
                {isClosing(e) ? (
                  <div className="break-words">{writeOffNote(e)}</div>
                ) : note ? (
                  <div className="break-words text-gray-400">{note}</div>
                ) : null}
              </li>
            );
          })
        )}
        {hasPeriod ? (
          <li className="flex justify-between gap-2 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-700">
            <span>
              {C.closingRow} {closingDate}
            </span>
            <span className="tabular-nums">{money(data.closing)}</span>
          </li>
        ) : null}
      </ul>

      {/* Tablet / desktop: Дата | Документ | Вид | Описание | Фактура | Оплата | Остаток */}
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold text-gray-500">
            <tr>
              <th className="px-3 py-2.5 text-left">{L.colDate}</th>
              <th className="px-3 py-2.5 text-left">{L.colDocument}</th>
              <th className="px-3 py-2.5 text-left">{C.colKind}</th>
              <th className="px-3 py-2.5 text-left">{C.colDescription}</th>
              <th className="px-3 py-2.5 text-right">
                {S.card.colInvoice}
                <span className="block text-[10px] font-normal text-gray-400">{S.card.colInvoiceHint}</span>
              </th>
              <th className="px-3 py-2.5 text-right">
                {S.card.colPayment}
                <span className="block text-[10px] font-normal text-gray-400">{S.card.colPaymentHint}</span>
              </th>
              <th className="px-3 py-2.5 text-right">
                {L.colRunning}
                <span className="block text-[10px] font-normal text-gray-400">{S.card.colBalanceHint}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {showOpening ? (
              <tr className="bg-gray-50/70 font-medium text-gray-800">
                <td className="whitespace-nowrap px-3 py-2 text-gray-500">{openingDate}</td>
                <td className="px-3 py-2" colSpan={5}>
                  {openingLabel}
                </td>
                <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", balanceClass(data.opening))}>
                  {money(data.opening)}
                </td>
              </tr>
            ) : null}
            {data.entries.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-sm text-gray-500">
                  {C.noMovements}
                </td>
              </tr>
            ) : (
              data.entries.map((e, i) => {
                const note = ledgerNote(e, L);
                return (
                  <tr key={i} className="hover:bg-gray-50/60">
                    <td className="whitespace-nowrap px-3 py-1.5 text-gray-500">{formatShortDate(e.date)}</td>
                    <td className="max-w-[14rem] truncate whitespace-nowrap px-3 py-1.5 font-medium text-gray-900" title={e.document}>
                      {e.document}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-gray-500">
                      {ledgerKindText(e, L)}
                      {e.paper ? <PaperChips pending={e.paperPending} className="ml-1.5 align-middle" /> : null}
                    </td>
                    <td className="max-w-[24rem] truncate px-3 py-1.5 text-xs text-gray-500" title={note ?? undefined}>
                      <InvoiceSignChip mark={e.signMark} labels={signLabels} className="mr-1" />
                      {isClosing(e) ? writeOffNote(e) : note}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right">{plain(e, "invoice")}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right">{plain(e, "payment")}</td>
                    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", balanceClass(e.balance))}>
                      {money(e.balance)}
                    </td>
                  </tr>
                );
              })
            )}
            <tr className="border-t border-gray-200 text-xs font-medium text-gray-600">
              <td className="px-3 py-2" colSpan={4}>
                {C.turnoverRow}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {S.card.turnoverInvoices(money(data.totals.salesInvoiced), money(data.totals.purchasesInvoiced))}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {S.card.turnoverPayments(money(data.totals.received), money(data.totals.paid))}
              </td>
              <td />
            </tr>
            {hasPeriod ? (
              <tr className="bg-gray-50/70 font-medium text-gray-800">
                <td className="whitespace-nowrap px-3 py-2 text-gray-500">{closingDate}</td>
                <td className="px-3 py-2" colSpan={5}>
                  {C.closingRow}
                </td>
                <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", balanceClass(data.closing))}>
                  {money(data.closing)}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OpeningBalancePanel({
  idno,
  value,
  firstDocumentDate,
  cutover,
  L,
  money,
  onSaved,
}: {
  idno: string;
  value: OpeningBalanceDto | null;
  firstDocumentDate: string | null;
  cutover: LedgerCutover | null;
  L: SettlementLabels;
  money: (n: number) => string;
  /** Resolves once the card shows the saved state (editor stays busy until then). */
  onSaved: (openingBalance: OpeningBalanceDto | null | undefined) => Promise<void>;
}) {
  const O = L.cardPage.ob;
  const readOnly = useBookkeepingReadOnly();
  const locale = useLanguageStore((st) => st.locale);
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [side, setSide] = useState<"they" | "we">("they");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const url = `/api/admin/settlements/${encodeURIComponent(idno)}/opening-balance`;

  function startEdit() {
    // With a cutover the accountant's balance is «на дату начала учёта» (earlier dates are ignored).
    setDate(value?.asOfDate ?? cutover?.startDate ?? "2022-12-31");
    setAmount(value ? String(Math.abs(value.amount)) : "");
    setSide(value && value.amount < 0 ? "we" : "they");
    setNote(value?.note ?? "");
    setEditing(true);
  }

  async function save() {
    const n = Number(amount.replace(/\s/g, "").replace(",", "."));
    if (!date || !Number.isFinite(n) || n <= 0) {
      toast.error(O.invalid);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ asOfDate: date, amount: side === "we" ? -n : n, note }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json().catch(() => null)) as { openingBalance?: OpeningBalanceDto | null } | null;
      await onSaved(body && "openingBalance" in body ? (body.openingBalance ?? null) : undefined);
      setEditing(false);
      toast.success(O.saved);
    } catch {
      toast.error(O.error);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
      await onSaved(null);
      setConfirmOpen(false);
      setEditing(false);
      toast.success(O.removed);
    } catch {
      toast.error(O.error);
    } finally {
      setBusy(false);
    }
  }

  const firstDay = firstDocumentDate ? dayKeyOf(new Date(firstDocumentDate)) : null;
  const warnDate = editing ? date : value?.asOfDate;
  // With a cutover documents before the manual date go to the archive: nothing is counted twice.
  const warn = !cutover && firstDay && warnDate && warnDate >= firstDay;
  const ignored = cutover && warnDate && warnDate < cutover.startDate;

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium text-gray-900">{O.title}</div>
          {!editing ? (
            <div className="mt-0.5 text-sm">
              {value ? (
                <span className={cn("font-semibold tabular-nums", balanceClass(value.amount))}>
                  {L.cardPage.balanceText(value.amount, money)}{" "}
                  <span className="font-normal text-gray-500">{O.asOf(ymd(value.asOfDate))}</span>
                  {value.note ? <span className="font-normal text-gray-500"> · {value.note}</span> : null}
                </span>
              ) : (
                <span className="text-gray-400">{O.none}</span>
              )}
            </div>
          ) : null}
          <p className="mt-0.5 max-w-2xl text-xs text-gray-400">{O.hint}</p>
        </div>
        {!editing ? (
          <Button
            variant="outline"
            size="sm"
            onClick={startEdit}
            disabled={readOnly}
            title={readOnly ? readOnlyTitle(locale) : undefined}
            className="h-10 w-full gap-1.5 sm:w-auto md:h-9"
          >
            <Pencil className="h-3.5 w-3.5" />
            {value ? O.edit : O.add}
          </Button>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[auto_auto_auto_1fr_auto] lg:items-end">
          <label className="text-xs text-gray-600">
            {O.date}
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 h-9" />
          </label>
          <label className="text-xs text-gray-600">
            {O.side}
            <MenuSelect<"they" | "we">
              className="mt-1"
              buttonClassName="rounded-md px-2 text-sm text-gray-800 shadow-none"
              fitOptions
              ariaLabel={O.side}
              value={side}
              onChange={setSide}
              options={[
                { value: "they", label: O.theyOwe },
                { value: "we", label: O.weOwe },
              ]}
            />
          </label>
          <label className="text-xs text-gray-600">
            {O.amount}
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 h-9 tabular-nums"
              placeholder="0.00"
            />
          </label>
          <label className="text-xs text-gray-600">
            {O.note}
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="mt-1 h-9" />
          </label>
          <div className="flex flex-wrap gap-2 [&>button]:h-10 [&>button]:flex-1 md:[&>button]:h-9 md:[&>button]:flex-none">
            <Button size="sm" onClick={save} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {O.save}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={busy}>
              {O.cancel}
            </Button>
            {value ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmOpen(true)}
                disabled={busy}
                className="text-rose-700"
              >
                {O.remove}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {warn ? (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
          {O.afterFirstDoc(ymd(firstDay))}
        </p>
      ) : null}
      {ignored ? (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
          {L.cutover.manualIgnored(ymd(warnDate), ymd(cutover.startDate))}
        </p>
      ) : null}

      <AdminConfirmDialog
        open={confirmOpen}
        title={O.removeConfirm}
        description={value ? `${L.cardPage.balanceText(value.amount, money)} ${O.asOf(ymd(value.asOfDate))}` : ""}
        confirmLabel={O.remove}
        cancelLabel={O.cancel}
        busy={busy}
        onConfirm={remove}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}

/**
 * «Учёт с 01.01.2026. Входящее сальдо X: аванс/переплата прошлых лет Y +
 * неоплачено за окт–дек 2025 Z; списано старых неоплаченных W» / «… (вручную)».
 */
function CutoverLine({
  c,
  L,
  money,
  locale,
}: {
  c: LedgerCutover;
  L: SettlementLabels;
  money: (n: number) => string;
  locale: Parameters<typeof formatCutoverWindow>[2];
}) {
  const T = L.cutover;
  const amount = L.cardPage.balanceText(c.openingAmount, money);
  const b = c.breakdown;
  const text =
    c.openingSource === "manual" || !b
      ? T.openingManual(amount, ymd(c.partyStart))
      : `${T.openingAuto({
          amount,
          advance: money(Math.abs(b.advance)),
          window: formatCutoverWindow(c.windowStart, c.startDate, locale),
          unpaid: money(Math.abs(b.unpaidWindow)),
          writtenOff: money(b.writtenOffAbs),
        })}${b.linkedOld ? T.openingLinked(money(Math.abs(b.linkedOld)), ymd(c.startDate)) : ""}`;
  return (
    <div className="text-sm text-gray-600">
      <span className="font-medium text-gray-800">{T.since(ymd(c.partyStart))}.</span> {text}
    </div>
  );
}

/** «Архив до 01.01.2026»: documents before the party's start — visible, not counted (collapsed, grey). */
function ArchiveSection({
  c,
  L,
  S,
  money,
}: {
  c: LedgerCutover;
  L: SettlementLabels;
  S: SimpleLabels;
  money: (n: number) => string;
}) {
  const T = L.cutover;
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border border-gray-200 bg-gray-50/70 text-gray-500 shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm sm:px-4"
      >
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open ? "" : "-rotate-90")} aria-hidden />
        <span className="font-medium">{T.archiveTitle(ymd(c.partyStart), c.archive.length)}</span>
      </button>
      {open ? (
        <div className="border-t border-gray-200 px-3 pb-3 pt-2 sm:px-4">
          <p className="mb-2 text-xs text-gray-400">{T.archiveHint}</p>
          <ul className="divide-y divide-gray-200/70 text-xs">
            {c.archive.map((e, i) => {
              const col = entryColumn(e);
              const who = entryWho(e, S);
              const note = ledgerNote({ ...e, balance: 0 }, L);
              return (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                    <span className="whitespace-nowrap">{formatShortDate(e.date)}</span>
                    <span>· {ledgerKindText(e, L)}</span>
                    <span className="break-words text-gray-600">{e.document}</span>
                    {e.carried ? (
                      <span
                        className="rounded-full bg-white px-1.5 py-0.5 text-[10px] text-gray-500 ring-1 ring-gray-200"
                        title={T.carriedHint}
                      >
                        {T.carried}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    {money(col.column === "invoice" ? invoiceColumnAmount(e) : Math.abs(e.amount))} <span className="text-gray-400">{who}</span>
                  </span>
                  {note ? <span className="w-full break-words text-gray-400">{note}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
