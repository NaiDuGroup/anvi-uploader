"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Loader2,
  Upload,
  CreditCard,
  Wand2,
  FileText,
  CheckCircle2,
  XCircle,
  Undo2,
  ChevronLeft,
  ChevronRight,
  Download,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Banknote,
  ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuSelect, type MenuSelectOption } from "@/components/ui/MenuSelect";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  useBankStatements,
  useReconciliationQueue,
  useDebtorReport,
  useReconClients,
  useClientStatement,
  useBankStatementTransactions,
  useBankLedger,
  type QueueRow,
  type LedgerDirectionFilter,
  type LedgerTransaction,
} from "@/lib/swr";
import type {
  BalanceRow,
  ClientStatement,
  StatementEntry,
} from "@/lib/reconciliation/report";
import {
  getReconLabels,
  formatMoney,
  formatShortDate,
} from "@/lib/reconciliation/labels";
import { downloadActPdf } from "@/lib/reconciliation/downloadActPdf";
import {
  allocationsForConfirm,
  leftoverBadgeKind,
  type MatchSuggestion,
} from "@/lib/reconciliation/autoMatch";
import type { Locale } from "@/lib/i18n/types";
import {
  autoSelectOpenInvoiceIds,
  type PosSettleMethod,
} from "@/lib/reconciliation/posSettle";
import { cn } from "@/lib/utils";
import FiscalInvoiceDetailDrawer from "./FiscalInvoiceDetailDrawer";
import { DateRangeFilter } from "./DateRangeFilter";
import { MaibApiPanel } from "./MaibApiPanel";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";

type ActKindFilter = "all" | "invoices" | "payments";

type Loc = ReturnType<typeof useLanguageStore.getState>["locale"];
type Labels = ReturnType<typeof getReconLabels>;

type Tab = "queue" | "ledger" | "debtors" | "act" | "statements";
const TABS: readonly Tab[] = ["queue", "ledger", "debtors", "act", "statements"];

const PAGE_SIZES = [25, 50, 100];

export default function ReconciliationPageClient() {
  const locale = useLanguageStore((s) => s.locale);
  const { t } = useLanguageStore();
  const L = getReconLabels(locale);
  const [tab, setTab] = useState<Tab>("queue");
  /** `?tab=act&idno=<IDNO>` (links from «Взаиморасчёты»): open that client's act. */
  const [actIdno, setActIdno] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tab");
    const idno = q.get("idno")?.trim() ?? "";
    if (idno) setActIdno(idno);
    if (t && (TABS as readonly string[]).includes(t)) setTab(t as Tab);
    else if (idno) setTab("act");
  }, []);
  const [uploading, setUploading] = useState(false);
  const [autoMatching, setAutoMatching] = useState(false);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cardFileRef = useRef<HTMLInputElement>(null);
  const extrasFileRef = useRef<HTMLInputElement>(null);

  const [queuePage, setQueuePage] = useState(1);
  const [queuePageSize, setQueuePageSize] = useState(50);
  /** Set when drilling in from a creditor row; shows that payer's credits. */
  const [queuePayer, setQueuePayer] = useState<BalanceRow | null>(null);
  const [crossPayerRow, setCrossPayerRow] = useState<QueueRow | null>(null);

  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(50);
  const [ledgerDirection, setLedgerDirection] =
    useState<LedgerDirectionFilter>("");
  const [ledgerDateFrom, setLedgerDateFrom] = useState("");
  const [ledgerDateTo, setLedgerDateTo] = useState("");

  const { mutate: mutateStatements } = useBankStatements();
  const {
    rows,
    total: queueTotal,
    totalPages: queueTotalPages,
    isLoading: queueLoading,
    mutate: mutateQueue,
  } = useReconciliationQueue(
    undefined,
    queuePage,
    queuePageSize,
    queuePayer?.buyerIdno,
  );
  const {
    transactions: ledgerTxs,
    total: ledgerTotal,
    totalPages: ledgerTotalPages,
    isLoading: ledgerLoading,
    mutate: mutateLedger,
  } = useBankLedger({
    direction: ledgerDirection,
    dateFrom: ledgerDateFrom || undefined,
    dateTo: ledgerDateTo || undefined,
    page: ledgerPage,
    pageSize: ledgerPageSize,
  });
  const { mutate: mutateDebtors } = useDebtorReport();

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerDirection, ledgerDateFrom, ledgerDateTo, ledgerPageSize]);

  const ledgerDirectionOptions = useMemo(
    (): MenuSelectOption<LedgerDirectionFilter>[] => [
      { value: "", label: L.filterAllDirections },
      { value: "CREDIT", label: L.filterCredits },
      { value: "DEBIT", label: L.filterDebits },
    ],
    [L.filterAllDirections, L.filterCredits, L.filterDebits],
  );

  const refreshAll = () => {
    void mutateStatements();
    void mutateQueue();
    void mutateLedger();
    void mutateDebtors();
  };

  async function handleUpload(
    file: File,
    format: "maib_csv" | "maib_card_csv" | "maib_extras_txt" = "maib_csv",
  ) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("format", format);
      const res = await fetch("/api/admin/bank-statements", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? L.uploadFail);
      toast.success(L.uploadOk(data.insertedCount ?? data.parsedCount ?? 0));
      refreshAll();
      // Run auto-match right after a successful upload so only the uncertain
      // transactions remain in the queue for manual review.
      await handleAutoMatch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.uploadFail);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      if (cardFileRef.current) cardFileRef.current.value = "";
      if (extrasFileRef.current) extrasFileRef.current.value = "";
    }
  }

  async function handleAutoMatch() {
    setAutoMatching(true);
    try {
      const res = await fetch("/api/admin/reconciliation/auto-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoApply: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? L.actionFail);
      if (data.pull?.fetched > 0) {
        toast.success(L.pulledFiscal(data.pull.fetched));
      }
      if (data.pull?.timedOut) {
        toast.info(L.pullTimedOut);
      }
      toast.success(
        L.autoMatchOk(
          data.result.applied,
          data.result.scanned,
          data.result.actSettled ?? 0,
          data.result.remaindersApplied ?? 0,
        ),
      );
      setQueuePage(1);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setAutoMatching(false);
    }
  }

  async function allocateRemainder(txId: string): Promise<boolean> {
    const res = await fetch(
      `/api/admin/bank-transactions/${txId}/allocate-remainder`,
      { method: "POST" },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error ?? L.actionFail);
    if (data.remainder?.allocated) {
      toast.success(
        L.remainderAllocatedOk(
          formatMoney(
            data.remainder.amount,
            data.transaction?.currency ?? "MDL",
            locale,
          ),
        ),
      );
    }
    return !!data.remainder?.allocated;
  }

  async function confirmSuggestion(row: QueueRow, note?: string) {
    // Money moving between two legal entities is never confirmed in one
    // click — the accountant has to state the grounds first.
    if (note === undefined && row.suggestions[0]?.signals.crossPayerName) {
      setCrossPayerRow(row);
      return;
    }
    const allocations = allocationsForConfirm(
      row.transaction.purpose,
      row.suggestions,
    );
    if (allocations.length === 0) return;
    setBusyTxId(row.transaction.id);
    try {
      const res = await fetch(
        `/api/admin/bank-transactions/${row.transaction.id}/match`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ allocations, note: note || undefined }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? L.actionFail);
      const tx = data.transaction;
      const leftover =
        tx &&
        Number(tx.unallocatedAmount) > 0.005 &&
        tx.matchStatus === "SUGGESTED";
      // Prefer queue flag; if missing, still try — API no-ops when nothing open.
      if (leftover && row.hasOpenReceivables !== false) {
        try {
          await allocateRemainder(row.transaction.id);
        } catch {
          // Confirm already succeeded; leftover can still be allocated manually.
        }
      }
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyTxId(null);
    }
  }

  async function handleAllocateRemainder(txId: string) {
    setBusyTxId(txId);
    try {
      await allocateRemainder(txId);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyTxId(null);
    }
  }

  async function setIgnore(txId: string, ignore: boolean) {
    setBusyTxId(txId);
    try {
      const res = await fetch(`/api/admin/bank-transactions/${txId}/ignore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ignore }),
      });
      if (!res.ok) throw new Error(L.actionFail);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyTxId(null);
    }
  }

  async function restoreToQueue(tx: LedgerTransaction) {
    // IGNORED / ACT_SETTLED / legacy HISTORICAL → UNMATCHED via ignore=false.
    await setIgnore(tx.id, false);
  }

  async function unmatch(txId: string) {
    setBusyTxId(txId);
    try {
      const res = await fetch(`/api/admin/bank-transactions/${txId}/match`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(L.actionFail);
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyTxId(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-5 sm:py-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-gray-500">{L.subtitle}</p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:items-center">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f, "maib_csv");
            }}
          />
          <input
            ref={cardFileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f, "maib_card_csv");
            }}
          />
          <input
            ref={extrasFileRef}
            type="file"
            accept=".txt,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f, "maib_extras_txt");
            }}
          />
          <Button
            variant="outline"
            className={HEADER_BTN}
            onClick={() => fileRef.current?.click()}
            disabled={uploading || autoMatching}
          >
            {uploading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Upload className="mr-2 h-4 w-4" />
            )}
            {uploading ? L.uploading : L.upload}
          </Button>
          <Button
            variant="outline"
            className={HEADER_BTN}
            onClick={() => cardFileRef.current?.click()}
            disabled={uploading || autoMatching}
          >
            {uploading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <CreditCard className="mr-2 h-4 w-4" />
            )}
            {L.uploadCard}
          </Button>
          <Button
            variant="outline"
            className={HEADER_BTN}
            onClick={() => extrasFileRef.current?.click()}
            disabled={uploading || autoMatching}
          >
            {uploading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Upload className="mr-2 h-4 w-4" />
            )}
            {L.uploadExtras}
          </Button>
          <Button
            onClick={handleAutoMatch}
            disabled={autoMatching || uploading}
            className={cn(HEADER_BTN, "order-first col-span-2 md:order-none")}
          >
            {autoMatching ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Wand2 className="mr-2 h-4 w-4" />
            )}
            {autoMatching ? L.autoMatchRunning : L.autoMatch}
          </Button>
        </div>
      </div>

      <MaibApiPanel
        onImported={() => {
          setQueuePage(1);
          refreshAll();
        }}
      />

      <div className="mb-4 flex flex-wrap gap-2 border-b border-gray-200">
        <TabButton active={tab === "queue"} onClick={() => setTab("queue")}>
          {L.tabQueue}
        </TabButton>
        <TabButton active={tab === "ledger"} onClick={() => setTab("ledger")}>
          {L.tabLedger}
        </TabButton>
        <TabButton active={tab === "debtors"} onClick={() => setTab("debtors")}>
          {L.tabDebtors}
        </TabButton>
        <TabButton active={tab === "act"} onClick={() => setTab("act")}>
          {L.tabAct}
        </TabButton>
        <TabButton
          active={tab === "statements"}
          onClick={() => setTab("statements")}
        >
          {L.tabStatements}
        </TabButton>
      </div>

      {tab === "queue" ? (
        <>
          {queuePayer ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 md:flex-nowrap">
              <span className="font-medium">{L.queueFilteredByPayer}:</span>
              <span className="min-w-0 break-words">{queuePayer.clientName}</span>
              <span className="text-sky-600">{queuePayer.buyerIdno}</span>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto h-9 md:h-6"
                onClick={() => {
                  setQueuePayer(null);
                  setQueuePage(1);
                }}
              >
                <X className="mr-1 h-3 w-3" />
                {L.clearPayerFilter}
              </Button>
            </div>
          ) : null}
          <QueueTable
            rows={rows}
            loading={queueLoading}
            L={L}
            locale={locale}
            busyTxId={busyTxId}
            onConfirm={confirmSuggestion}
            onAllocateRemainder={handleAllocateRemainder}
            onIgnore={(id) => setIgnore(id, true)}
            onUnmatch={unmatch}
          />
          {rows && rows.length > 0 ? (
            <Pagination
              L={L}
              page={queuePage}
              totalPages={queueTotalPages}
              total={queueTotal}
              pageSize={queuePageSize}
              onPage={setQueuePage}
              onPageSize={(n) => {
                setQueuePageSize(n);
                setQueuePage(1);
              }}
            />
          ) : null}
        </>
      ) : null}

      {tab === "ledger" ? (
        <>
          <div className="mb-4 flex min-w-0 flex-wrap items-center gap-2">
            <MenuSelect<LedgerDirectionFilter>
              id="ledger-direction-filter"
              ariaLabel={L.filterAllDirections}
              value={ledgerDirection}
              options={ledgerDirectionOptions}
              onChange={setLedgerDirection}
              className="w-full shrink-0 md:w-[180px]"
              buttonClassName={cn(
                "h-10 rounded-lg md:h-9 border px-2.5 text-xs font-medium shadow-none",
                ledgerDirection
                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/70"
                  : "border-gray-300 bg-white text-gray-600",
              )}
            />
            <DateRangeFilter
              dateFrom={ledgerDateFrom}
              dateTo={ledgerDateTo}
              onChange={(from, to) => {
                setLedgerDateFrom(from);
                setLedgerDateTo(to);
              }}
              locale={locale}
              t={t}
            />
          </div>
          <BankLedgerTable
            transactions={ledgerTxs}
            loading={ledgerLoading}
            L={L}
            locale={locale}
            busyTxId={busyTxId}
            onRestore={restoreToQueue}
          />
          {ledgerTxs && ledgerTxs.length > 0 ? (
            <Pagination
              L={L}
              page={ledgerPage}
              totalPages={ledgerTotalPages}
              total={ledgerTotal}
              pageSize={ledgerPageSize}
              onPage={setLedgerPage}
              onPageSize={(n) => {
                setLedgerPageSize(n);
                setLedgerPage(1);
              }}
            />
          ) : null}
        </>
      ) : null}

      {tab === "debtors" ? (
        <DebtorsDashboard
          L={L}
          locale={locale}
          onLinkCreditor={(row) => {
            setQueuePayer(row);
            setQueuePage(1);
            setTab("queue");
          }}
        />
      ) : null}

      {tab === "act" ? <ActView L={L} locale={locale} initialIdno={actIdno} /> : null}

      {tab === "statements" ? <StatementsView L={L} locale={locale} /> : null}

      {crossPayerRow ? (
        <CrossPayerModal
          L={L}
          locale={locale}
          row={crossPayerRow}
          busy={busyTxId === crossPayerRow.transaction.id}
          onClose={() => setCrossPayerRow(null)}
          onConfirm={async (note) => {
            const row = crossPayerRow;
            setCrossPayerRow(null);
            await confirmSuggestion(row, note);
          }}
        />
      ) : null}
    </main>
  );
}

/**
 * Confirmation gate for a payment whose payer is not the invoice's buyer.
 * The grounds are mandatory and are stored on the allocation.
 */
function CrossPayerModal({
  L,
  locale,
  row,
  busy,
  onClose,
  onConfirm,
}: {
  L: Labels;
  locale: Loc;
  row: QueueRow;
  busy: boolean;
  onClose: () => void;
  onConfirm: (note: string) => void | Promise<void>;
}) {
  useBodyScrollLock(Boolean(row.suggestions[0]));
  const [note, setNote] = useState("");
  const best = row.suggestions[0];
  const tx = row.transaction;
  if (!best) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div
        role="dialog"
        aria-labelledby="cross-payer-title"
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-6 text-gray-900 shadow-xl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="cross-payer-title" className="text-lg font-bold">
            {L.crossPayerTitle}
          </h2>
          <button
            type="button"
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            onClick={onClose}
            disabled={busy}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{L.crossPayerHint}</span>
        </div>

        <dl className="mb-4 space-y-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-gray-500">{L.crossPayerFrom}</dt>
            <dd className="text-right">
              <div className="font-medium">{tx.counterpartyName ?? "—"}</div>
              <div className="text-xs text-gray-500">
                {tx.counterpartyIdno ?? "—"}
              </div>
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-gray-500">{L.crossPayerTo}</dt>
            <dd className="text-right">
              <div className="font-medium">{best.fiscalNumber}</div>
              <div className="text-xs text-gray-500">
                {best.buyerName}
                {best.buyerIdno ? ` · ${best.buyerIdno}` : ""}
              </div>
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t border-gray-200 pt-2">
            <dt className="text-xs text-gray-500">{L.colAmount}</dt>
            <dd className="font-medium tabular-nums">
              {formatMoney(best.amount, tx.currency, locale)}
            </dd>
          </div>
        </dl>

        <label className="mb-1 block text-xs font-medium text-gray-600">
          {L.crossPayerNoteLabel}
        </label>
        <textarea
          className="mb-4 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-gray-400 focus:outline-none"
          rows={3}
          value={note}
          maxLength={500}
          placeholder={L.crossPayerNotePlaceholder}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {L.settlePosCancel}
          </Button>
          <Button onClick={() => onConfirm(note.trim())} disabled={busy || !note.trim()}>
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {L.crossPayerConfirm}
          </Button>
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-10 border-b-2 px-3 py-2 text-sm font-medium transition-colors md:min-h-0",
        active
          ? "border-gold text-gray-900"
          : "border-transparent text-gray-500 hover:text-gray-900",
      )}
    >
      {children}
    </button>
  );
}

function matchStatusLabel(status: string, L: Labels): string {
  switch (status) {
    case "MATCHED":
      return L.statusMatched;
    case "SUGGESTED":
      return L.statusSuggested;
    case "IGNORED":
      return L.statusIgnored;
    case "HISTORICAL":
      return L.statusHistorical;
    case "ACT_SETTLED":
      return L.statusActSettled;
    default:
      return L.statusUnmatched;
  }
}

function BankLedgerTable({
  transactions,
  loading,
  L,
  locale,
  busyTxId,
  onRestore,
}: {
  transactions: LedgerTransaction[] | null;
  loading: boolean;
  L: Labels;
  locale: Loc;
  busyTxId: string | null;
  onRestore: (tx: LedgerTransaction) => void;
}) {
  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
      </div>
    );
  }
  if (!transactions || transactions.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-gray-500">{L.ledgerEmpty}</p>
    );
  }
  const canRestore = (tx: LedgerTransaction) =>
    tx.matchStatus === "IGNORED" ||
    tx.matchStatus === "HISTORICAL" ||
    tx.matchStatus === "ACT_SETTLED";
  return (
    <>
      <div className="space-y-2 md:hidden">
        {transactions.map((tx) => {
          const isCredit = tx.direction === "CREDIT";
          const busy = busyTxId === tx.id;
          return (
            <div key={tx.id} className={CARD}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 break-words font-medium text-gray-900">
                  {tx.counterpartyName ?? "—"}
                </div>
                <div
                  className={cn(
                    "whitespace-nowrap text-right font-medium tabular-nums",
                    isCredit ? "text-emerald-700" : "text-rose-700",
                  )}
                >
                  {isCredit ? "+" : "−"}
                  {formatMoney(tx.amount, tx.currency, locale)}
                </div>
              </div>
              <div className="mt-0.5 text-xs text-gray-500">
                {[formatShortDate(tx.bookingDate), tx.counterpartyIdno]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {tx.purpose ? (
                <div className="mt-1 break-words text-xs text-gray-500">{tx.purpose}</div>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <DirectionPill isCredit={isCredit} L={L} />
                <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                  {matchStatusLabel(tx.matchStatus, L)}
                </span>
              </div>
              {tx.statementFileName ? (
                <div className="mt-1 break-all text-[11px] text-gray-400">
                  {tx.statementFileName}
                </div>
              ) : null}
              {busy ? (
                <Loader2 className="mt-2 h-4 w-4 animate-spin" />
              ) : canRestore(tx) ? (
                <div className="mt-2 flex">
                  <Button
                    size="sm"
                    variant="outline"
                    className={CARD_BTN}
                    onClick={() => onRestore(tx)}
                  >
                    <Undo2 className="mr-1 h-4 w-4" />
                    {L.restoreToQueue}
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colDate}</th>
              <th className={TH}>{L.colDirection}</th>
              <th className={TH}>{L.colPayer}</th>
              <th className={cn(TH, "hidden lg:table-cell")}>{L.colPurpose}</th>
              <th className={cn(TH, "text-right")}>{L.colAmount}</th>
              <th className={cn(TH, "hidden md:table-cell")}>{L.colMatchStatus}</th>
              <th className={cn(TH, "hidden xl:table-cell")}>{L.colStatement}</th>
              <th className={cn(TH, "text-right")}>{L.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {transactions.map((tx) => {
              const isCredit = tx.direction === "CREDIT";
              const busy = busyTxId === tx.id;
              return (
                <tr key={tx.id} className="align-top hover:bg-gray-50/60">
                  <td className={cn(TD, "whitespace-nowrap")}>
                    {formatShortDate(tx.bookingDate)}
                  </td>
                  <td className={TD}>
                    <DirectionPill isCredit={isCredit} L={L} />
                  </td>
                  <td className={TD}>
                    <div className="font-medium text-gray-900">
                      {tx.counterpartyName ?? "—"}
                    </div>
                    <div className="text-xs text-gray-500">
                      {tx.counterpartyIdno ?? ""}
                    </div>
                  </td>
                  <td
                    className={cn(
                      TD,
                      "hidden max-w-xs text-xs text-gray-500 lg:table-cell",
                    )}
                  >
                    {tx.purpose ?? "—"}
                  </td>
                  <td
                    className={cn(
                      TD,
                      "whitespace-nowrap text-right font-medium",
                      isCredit ? "text-emerald-700" : "text-rose-700",
                    )}
                  >
                    {isCredit ? "+" : "−"}
                    {formatMoney(tx.amount, tx.currency, locale)}
                  </td>
                  <td className={cn(TD, "hidden text-xs text-gray-600 md:table-cell")}>
                    {matchStatusLabel(tx.matchStatus, L)}
                  </td>
                  <td
                    className={cn(
                      TD,
                      "hidden max-w-[10rem] truncate text-xs text-gray-500 xl:table-cell",
                    )}
                    title={tx.statementFileName ?? undefined}
                  >
                    {tx.statementFileName ?? "—"}
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-right")}>
                    {busy ? (
                      <Loader2 className="ml-auto h-4 w-4 animate-spin" />
                    ) : canRestore(tx) ? (
                      <Button size="sm" variant="ghost" onClick={() => onRestore(tx)}>
                        <Undo2 className="mr-1 h-4 w-4" />
                        {L.restoreToQueue}
                      </Button>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DirectionPill({ isCredit, L }: { isCredit: boolean; L: Labels }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        isCredit ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
      )}
    >
      {isCredit ? (
        <ArrowDownLeft className="h-3 w-3" />
      ) : (
        <ArrowUpRight className="h-3 w-3" />
      )}
      {isCredit ? L.directionCredit : L.directionDebit}
    </span>
  );
}

function ConfidenceBadge({ value, label }: { value: number; label: string }) {
  const tone =
    value >= 82
      ? "border-green-200 bg-green-50 text-green-700"
      : value >= 60
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-gray-200 bg-gray-100 text-gray-600";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone,
      )}
    >
      {value}% {label}
    </span>
  );
}

/** Header action buttons: full-width wrapping grid cells on phones, unchanged from md up. */
const HEADER_BTN =
  "h-auto min-h-10 w-full whitespace-normal text-center md:h-9 md:min-h-0 md:w-auto md:whitespace-nowrap";
/** Phone card shell (tables switch to these below md). */
const CARD = "rounded-xl border border-gray-200 bg-white p-3 shadow-sm";
/** Phone card action buttons: ≥40px tap target, wrap in a row. */
const CARD_BTN = "min-h-10 flex-1 basis-[calc(50%-0.25rem)] whitespace-normal";
/** ActLink rendered as an outline button inside phone cards. */
const ACT_LINK_BTN =
  "min-h-10 flex-1 basis-[calc(50%-0.25rem)] justify-center rounded-md border border-gray-200 px-3 text-sm font-medium hover:no-underline hover:bg-gray-50";

const TH = "px-4 py-3 text-left";
const TD = "px-4 py-3";

function QueueTable({
  rows,
  loading,
  L,
  locale,
  busyTxId,
  onConfirm,
  onAllocateRemainder,
  onIgnore,
  onUnmatch,
}: {
  rows: QueueRow[] | null;
  loading: boolean;
  L: ReturnType<typeof getReconLabels>;
  locale: ReturnType<typeof useLanguageStore.getState>["locale"];
  busyTxId: string | null;
  onConfirm: (row: QueueRow) => void;
  onAllocateRemainder: (txId: string) => void;
  onIgnore: (txId: string) => void;
  onUnmatch: (txId: string) => void;
}) {
  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
      </div>
    );
  }
  if (!rows || rows.length === 0) {
    return <p className="py-12 text-center text-sm text-gray-500">{L.queueEmpty}</p>;
  }
  const view = (row: QueueRow, mobile: boolean) => {
    const { transaction: tx, suggestions, hasOpenReceivables } = row;
    const best = suggestions[0];
    const busy = busyTxId === tx.id;
    const hasAllocations = tx.allocations.length > 0;
    const isMatched = tx.matchStatus === "MATCHED";
    const leftoverKind = leftoverBadgeKind(
      Number(tx.unallocatedAmount),
      !!hasOpenReceivables,
    );
    const showLeftover = hasAllocations && leftoverKind !== "none";
    const canAllocateRemainder =
      leftoverKind === "remainder" &&
      tx.matchStatus === "SUGGESTED" &&
      !!tx.counterpartyIdno;
    const isResolved = isMatched || hasAllocations;
    const btn = mobile ? CARD_BTN : undefined;
    const suggestion = isResolved ? (
      <div className="space-y-1">
        {tx.allocations.map((a) => (
          <div
            key={a.id}
            className={cn(
              "flex items-center gap-1 text-green-600",
              mobile && "flex-wrap",
            )}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className={cn("font-medium text-gray-900", mobile && "min-w-0 break-words")}>
              {a.targetLabel}
            </span>
            <span className={cn("text-xs text-gray-500", mobile && "whitespace-nowrap")}>
              {formatMoney(a.amount, tx.currency, locale)}
            </span>
            {a.feeWriteOff ? (
              <span className="text-xs text-amber-700">
                + {L.rowBankFee.toLowerCase()} {formatMoney(a.feeWriteOff, tx.currency, locale)}
              </span>
            ) : null}
          </div>
        ))}
        {best?.replan ? (
          <SuggestionReason suggestion={best} currency={tx.currency} locale={locale} />
        ) : null}
        {showLeftover ? (
          <span
            className={
              leftoverKind === "remainder"
                ? "inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800"
                : "inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700"
            }
          >
            {leftoverKind === "remainder" ? L.remainderToAllocate : L.overpaid}
            : {formatMoney(tx.unallocatedAmount, tx.currency, locale)}
          </span>
        ) : null}
      </div>
    ) : best ? (
      <div className="space-y-1">
        <div className={cn("font-medium text-gray-900", mobile && "break-words")}>
          {best.fiscalNumber}
          <span className="ml-1 text-xs font-normal text-gray-500">
            {best.buyerName}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <ConfidenceBadge value={best.confidence} label={L.confidence} />
          {best.signals.crossPayerName ? (
            <span
              title={L.crossPayerHint}
              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700"
            >
              <AlertTriangle className="h-3 w-3" />
              {L.crossPayerBadge}
            </span>
          ) : null}
        </div>
        <SuggestionReason suggestion={best} currency={tx.currency} locale={locale} />
      </div>
    ) : (
      <span className="text-xs text-gray-500">{L.noSuggestion}</span>
    );
    const actions = busy ? (
      <Loader2 className={cn("h-4 w-4 animate-spin", !mobile && "ml-auto")} />
    ) : isResolved ? (
      <div className={cn("flex gap-1", mobile ? "flex-wrap gap-2" : "justify-end")}>
        {best?.replan && !isMatched ? (
          <Button size="sm" className={btn} onClick={() => onConfirm(row)}>
            <CheckCircle2 className="mr-1 h-4 w-4" />
            {L.confirm}
          </Button>
        ) : null}
        {canAllocateRemainder ? (
          <Button
            size="sm"
            variant="outline"
            className={btn}
            onClick={() => onAllocateRemainder(tx.id)}
          >
            {L.allocateRemainder}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={mobile ? "outline" : "ghost"}
          className={btn}
          onClick={() => onUnmatch(tx.id)}
        >
          <Undo2 className="mr-1 h-4 w-4" />
          {L.unmatch}
        </Button>
      </div>
    ) : (
      <div className={cn("flex gap-1", mobile ? "flex-wrap gap-2" : "justify-end")}>
        {best ? (
          <Button size="sm" className={btn} onClick={() => onConfirm(row)}>
            <CheckCircle2 className="mr-1 h-4 w-4" />
            {L.confirm}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={mobile ? "outline" : "ghost"}
          className={btn}
          onClick={() => onIgnore(tx.id)}
        >
          <XCircle className="mr-1 h-4 w-4" />
          {L.ignore}
        </Button>
      </div>
    );
    return { tx, suggestion, actions };
  };
  return (
    <>
      <div className="space-y-2 md:hidden">
        {rows.map((row) => {
          const { tx, suggestion, actions } = view(row, true);
          return (
            <div key={tx.id} className={CARD}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 break-words font-medium text-gray-900">
                  {tx.counterpartyName ?? "—"}
                </div>
                <div className="whitespace-nowrap text-right font-medium tabular-nums">
                  {formatMoney(tx.amount, tx.currency, locale)}
                </div>
              </div>
              <div className="mt-0.5 text-xs text-gray-500">
                {[formatShortDate(tx.bookingDate), tx.counterpartyIdno]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {tx.purpose ? (
                <div className="mt-1 break-words text-xs text-gray-500">{tx.purpose}</div>
              ) : null}
              <div className="mt-2 border-t border-gray-100 pt-2 text-sm">{suggestion}</div>
              <div className="mt-2">{actions}</div>
            </div>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colDate}</th>
              <th className={TH}>{L.colPayer}</th>
              <th className={cn(TH, "hidden lg:table-cell")}>{L.colPurpose}</th>
              <th className={cn(TH, "text-right")}>{L.colAmount}</th>
              <th className={TH}>{L.colSuggestion}</th>
              <th className={cn(TH, "text-right")}>{L.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((row) => {
              const { tx, suggestion, actions } = view(row, false);
              return (
                <tr key={tx.id} className="align-top hover:bg-gray-50/60">
                  <td className={cn(TD, "whitespace-nowrap")}>
                    {formatShortDate(tx.bookingDate)}
                  </td>
                  <td className={TD}>
                    <div className="font-medium text-gray-900">
                      {tx.counterpartyName ?? "—"}
                    </div>
                    <div className="text-xs text-gray-500">
                      {tx.counterpartyIdno ?? ""}
                    </div>
                  </td>
                  <td className={cn(TD, "hidden max-w-xs text-xs text-gray-500 lg:table-cell")}>
                    {tx.purpose ?? "—"}
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-right font-medium")}>
                    {formatMoney(tx.amount, tx.currency, locale)}
                  </td>
                  <td className={TD}>{suggestion}</td>
                  <td className={cn(TD, "whitespace-nowrap text-right")}>{actions}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

type DueSortMode = "amount" | "dueAsc" | "dueDesc";

function DebtorsDashboard({
  L,
  locale,
  onLinkCreditor,
}: {
  L: Labels;
  locale: Loc;
  onLinkCreditor: (row: BalanceRow) => void;
}) {
  const { debtors, creditors, operational, summary, isLoading, mutate } =
    useDebtorReport();
  const [section, setSection] = useState<"debtors" | "creditors" | "operational">(
    "debtors",
  );
  const [clientIdno, setClientIdno] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [busyIdno, setBusyIdno] = useState<string | null>(null);
  const [dueSort, setDueSort] = useState<DueSortMode>("amount");
  const [settleTarget, setSettleTarget] = useState<BalanceRow | null>(null);

  const activeList =
    section === "debtors"
      ? debtors
      : section === "creditors"
        ? creditors
        : operational;

  const filtered = useMemo(() => {
    if (!activeList) return null;
    const base = clientIdno
      ? activeList.filter((r) => r.buyerIdno === clientIdno)
      : [...activeList];
    if (section !== "debtors" || dueSort === "amount") return base;
    return base.sort((a, b) => {
      const ta = a.oldestDueDate ? Date.parse(a.oldestDueDate) : NaN;
      const tb = b.oldestDueDate ? Date.parse(b.oldestDueDate) : NaN;
      const aNull = !Number.isFinite(ta);
      const bNull = !Number.isFinite(tb);
      if (aNull && bNull) return Number(b.amount) - Number(a.amount);
      if (aNull) return 1;
      if (bNull) return -1;
      return dueSort === "dueAsc" ? ta - tb : tb - ta;
    });
  }, [activeList, clientIdno, section, dueSort]);

  const paged = filtered
    ? filtered.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize)
    : null;
  const totalPages = filtered
    ? Math.max(1, Math.ceil(filtered.length / pageSize))
    : 1;

  const cycleDueSort = () => {
    setDueSort((prev) =>
      prev === "amount" ? "dueAsc" : prev === "dueAsc" ? "dueDesc" : "amount",
    );
    setPage(1);
  };

  const clientOptions = useMemo<MenuSelectOption<string>[]>(
    () => [
      { value: "", label: L.allClients },
      ...(activeList ?? [])
        .map((r) => ({
          value: r.buyerIdno,
          label: r.clientName,
          description: r.buyerIdno,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ],
    [activeList, L.allClients],
  );

  const switchSection = (next: "debtors" | "creditors" | "operational") => {
    setSection(next);
    setClientIdno("");
    setPage(1);
  };

  async function markNotClient(row: BalanceRow) {
    setBusyIdno(row.buyerIdno);
    try {
      const res = await fetch("/api/admin/reconciliation/exclusions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idno: row.buyerIdno, name: row.clientName }),
      });
      if (!res.ok) throw new Error(L.actionFail);
      await mutate();
      toast.success(L.markNotClient);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyIdno(null);
    }
  }

  async function unmarkClient(idno: string) {
    setBusyIdno(idno);
    try {
      const res = await fetch(
        `/api/admin/reconciliation/exclusions?idno=${encodeURIComponent(idno)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(L.actionFail);
      await mutate();
      toast.success(L.unmarkClient);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyIdno(null);
    }
  }

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
      </div>
    );
  }

  const overdueAmount = summary
    ? (
        Number(summary.aging.d1_15) +
        Number(summary.aging.d16_30) +
        Number(summary.aging.d30plus)
      ).toFixed(2)
    : "0";
  const net = summary
    ? (Number(summary.totalReceivable) - Number(summary.totalCredit)).toFixed(2)
    : "0";

  return (
    <div>
      {summary ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              title={L.cardReceivable}
              value={formatMoney(summary.totalReceivable, "MDL", locale)}
              sub={String(summary.debtorCount)}
              tone="neutral"
            />
            <StatCard
              title={L.cardCredit}
              value={formatMoney(summary.totalCredit, "MDL", locale)}
              sub={String(summary.creditorCount)}
              tone="amber"
            />
            <StatCard
              title={L.cardOverdue}
              value={String(summary.overdueCount)}
              sub={formatMoney(overdueAmount, "MDL", locale)}
              tone="red"
            />
            <StatCard
              title={L.cardNet}
              value={formatMoney(net, "MDL", locale)}
              tone="neutral"
            />
          </div>
          <AgingBar summary={summary} L={L} locale={locale} />
        </>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex w-full rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm md:inline-flex md:w-auto">
          <SectionButton
            active={section === "debtors"}
            onClick={() => switchSection("debtors")}
          >
            {L.sectionDebtors} · {debtors?.length ?? 0}
          </SectionButton>
          <SectionButton
            active={section === "creditors"}
            onClick={() => switchSection("creditors")}
          >
            {L.sectionCreditors} · {creditors?.length ?? 0}
          </SectionButton>
          <SectionButton
            active={section === "operational"}
            onClick={() => switchSection("operational")}
          >
            {L.sectionOperational} · {operational?.length ?? 0}
          </SectionButton>
        </div>
        <div className="w-full sm:ml-auto md:max-w-sm">
          <MenuSelect
            value={clientIdno}
            options={clientOptions}
            onChange={(next) => {
              setClientIdno(next);
              setPage(1);
            }}
            ariaLabel={L.selectClient}
            searchable
            searchPlaceholder={L.searchClient}
          />
        </div>
      </div>

      {section === "debtors" ? (
        <DebtorList
          rows={paged}
          L={L}
          locale={locale}
          dueSort={dueSort}
          onCycleDueSort={cycleDueSort}
          onSettle={(row) => setSettleTarget(row)}
        />
      ) : section === "creditors" ? (
        <CreditorList
          rows={paged}
          L={L}
          locale={locale}
          busyIdno={busyIdno}
          onMarkNotClient={markNotClient}
          onLink={onLinkCreditor}
        />
      ) : (
        <OperationalList
          rows={paged}
          total={summary?.operationalTotal ?? "0"}
          L={L}
          locale={locale}
          busyIdno={busyIdno}
          onUnmark={unmarkClient}
        />
      )}

      {filtered && filtered.length > 0 ? (
        <Pagination
          L={L}
          page={page}
          totalPages={totalPages}
          total={filtered.length}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      ) : null}

      {settleTarget ? (
        <PosSettleModal
          L={L}
          locale={locale}
          row={settleTarget}
          onClose={() => setSettleTarget(null)}
          onSettled={async () => {
            setSettleTarget(null);
            await mutate();
          }}
        />
      ) : null}
    </div>
  );
}

function StatCard({
  title,
  value,
  sub,
  tone,
}: {
  title: string;
  value: string;
  sub?: string;
  tone: "neutral" | "amber" | "red";
}) {
  const toneCls =
    tone === "amber"
      ? "text-amber-600"
      : tone === "red"
        ? "text-red-600"
        : "text-gray-900";
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">
        {title}
      </div>
      <div className={cn("mt-1 text-lg font-bold tabular-nums", toneCls)}>
        {value}
      </div>
      {sub ? (
        <div className="mt-0.5 text-xs text-gray-400 tabular-nums">{sub}</div>
      ) : null}
    </div>
  );
}

function AgingBar({
  summary,
  L,
  locale,
}: {
  summary: NonNullable<ReturnType<typeof useDebtorReport>["summary"]>;
  L: Labels;
  locale: Loc;
}) {
  const parts = [
    { label: L.agingCurrent, amount: Number(summary.aging.current), cls: "bg-emerald-400" },
    { label: L.aging1_15, amount: Number(summary.aging.d1_15), cls: "bg-amber-300" },
    { label: L.aging16_30, amount: Number(summary.aging.d16_30), cls: "bg-orange-400" },
    { label: L.aging30plus, amount: Number(summary.aging.d30plus), cls: "bg-red-500" },
  ];
  const total = parts.reduce((s, p) => s + p.amount, 0);
  return (
    <div className="mb-5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
        {L.agingTitle}
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
        {total > 0
          ? parts.map((p, i) =>
              p.amount > 0 ? (
                <div
                  key={i}
                  className={p.cls}
                  style={{ width: `${(p.amount / total) * 100}%` }}
                />
              ) : null,
            )
          : null}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {parts.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", p.cls)} />
            <div className="min-w-0">
              <div className="text-xs text-gray-500">{p.label}</div>
              <div className="text-sm font-medium text-gray-900 tabular-nums">
                {formatMoney(p.amount.toFixed(2), "MDL", locale)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-9 flex-1 rounded-md px-2 py-2 text-xs font-medium transition-colors md:min-h-0 md:flex-none md:px-3 md:py-1.5 md:text-sm",
        active ? "bg-gold text-white" : "text-gray-600 hover:bg-gray-50",
      )}
    >
      {children}
    </button>
  );
}

function ActLink({
  idno,
  clientName,
  locale,
  L,
  className,
}: {
  idno: string;
  clientName?: string;
  locale: Loc;
  L: Labels;
  /** Overrides the link look (phone cards render it as a button). */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("inline-flex items-center gap-1 text-gold hover:underline", className)}
      >
        <FileText className="h-4 w-4" />
        {L.act}
      </button>
      {open ? (
        <ActModal
          idno={idno}
          clientName={clientName}
          locale={locale}
          L={L}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function ActModal({
  idno,
  clientName,
  locale,
  L,
  onClose,
}: {
  idno: string;
  clientName?: string;
  locale: Loc;
  L: Labels;
  onClose: () => void;
}) {
  useBodyScrollLock();
  const { statement, isLoading } = useClientStatement(idno);
  const [fiscalId, setFiscalId] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !fiscalId) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, fiscalId]);

  const titleName = statement?.buyer.name || clientName || idno;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6">
      <div
        className="absolute inset-0 touch-none bg-black/40"
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={L.act}
        className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-gray-900">{titleName}</h2>
            <p className="mt-0.5 text-sm text-gray-500">{idno}</p>
            {statement ? (
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                <span>
                  {L.actTotalInvoiced}:{" "}
                  <strong className="tabular-nums text-gray-900">
                    {formatMoney(statement.totalInvoiced, "MDL", locale)}
                  </strong>
                </span>
                <span>
                  {L.actTotalPaid}:{" "}
                  <strong className="tabular-nums text-gray-900">
                    {formatMoney(statement.totalPaid, "MDL", locale)}
                  </strong>
                </span>
                <span>
                  {L.actBalance}:{" "}
                  <strong
                    className={cn(
                      "tabular-nums",
                      Number(statement.totalOutstanding) > 0
                        ? "text-red-600"
                        : Number(statement.totalOutstanding) < 0
                          ? "text-amber-600"
                          : "text-gray-900",
                    )}
                  >
                    {formatMoney(statement.totalOutstanding, "MDL", locale)}
                  </strong>
                </span>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            title={L.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {isLoading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
            </div>
          ) : statement ? (
            <ActLedgerPanel
              statement={statement}
              L={L}
              locale={locale}
              onOpenInvoice={setFiscalId}
              showBuyerHeader={false}
            />
          ) : (
            <p className="py-12 text-center text-sm text-gray-500">
              {L.debtorsEmpty}
            </p>
          )}
        </div>
      </div>

      {fiscalId ? (
        <FiscalInvoiceDetailDrawer
          id={fiscalId}
          live={false}
          locale={locale}
          L={L}
          onClose={() => setFiscalId(null)}
          onEnriched={() => undefined}
          overlayClassName="z-[110]"
        />
      ) : null}
    </div>
  );
}

function filterActEntries(
  entries: StatementEntry[],
  query: string,
  kindFilter: ActKindFilter,
): StatementEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (
      kindFilter === "invoices" &&
      e.kind !== "invoice" &&
      e.kind !== "paper_invoice" &&
      e.kind !== "historical_invoice"
    ) {
      return false;
    }
    if (
      kindFilter === "payments" &&
      e.kind !== "payment" &&
      e.kind !== "receipt" &&
      e.kind !== "refund"
    ) {
      return false;
    }
    if (!q) return true;
    const hay = [
      e.document,
      e.description ?? "",
      e.debit,
      e.credit,
      e.balance,
      e.kind,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function ActLedgerPanel({
  statement,
  L,
  locale,
  onOpenInvoice,
  showBuyerHeader = true,
}: {
  statement: ClientStatement;
  L: Labels;
  locale: Loc;
  onOpenInvoice?: (fiscalInvoiceId: string) => void;
  showBuyerHeader?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<ActKindFilter>("all");
  const [downloading, setDownloading] = useState(false);

  const filtered = useMemo(
    () => filterActEntries(statement.entries, query, kindFilter),
    [statement.entries, query, kindFilter],
  );

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadActPdf(statement.buyer.idno, locale, statement.buyer.name);
    } catch {
      toast.error(L.downloadPdfFail);
    } finally {
      setDownloading(false);
    }
  }

  const chips: { id: ActKindFilter; label: string }[] = [
    { id: "all", label: L.actFilterAll },
    { id: "invoices", label: L.actFilterInvoices },
    { id: "payments", label: L.actFilterPayments },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={L.actSearchPlaceholder}
            className="h-10 w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm outline-none ring-gold/30 focus:border-gold focus:ring-2 md:h-9"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setKindFilter(c.id)}
              className={cn(
                "min-h-9 rounded-md px-3 py-2 text-xs font-medium transition-colors md:min-h-0 md:px-2.5 md:py-1.5",
                kindFilter === c.id
                  ? "bg-gold text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-10 w-full md:h-9 md:w-auto"
          onClick={() => void handleDownload()}
          disabled={downloading}
        >
          {downloading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          {downloading ? L.downloadingPdf : L.downloadPdf}
        </Button>
      </div>

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500">
          {L.actFilterEmpty}
        </p>
      ) : (
        <LedgerTable
          statement={statement}
          entries={filtered}
          L={L}
          locale={locale}
          onOpenInvoice={onOpenInvoice}
          showBuyerHeader={showBuyerHeader}
          showTotals={query.trim() === "" && kindFilter === "all"}
        />
      )}
    </div>
  );
}

function DebtorList({
  rows,
  L,
  locale,
  dueSort,
  onCycleDueSort,
  onSettle,
}: {
  rows: BalanceRow[] | null;
  L: Labels;
  locale: Loc;
  dueSort: DueSortMode;
  onCycleDueSort: () => void;
  onSettle: (row: BalanceRow) => void;
}) {
  if (!rows || rows.length === 0) {
    return <p className="py-12 text-center text-sm text-gray-500">{L.debtorsEmpty}</p>;
  }
  const DueIcon =
    dueSort === "dueAsc" ? ArrowUp : dueSort === "dueDesc" ? ArrowDown : ArrowUpDown;
  return (
    <>
      <div className="space-y-2 md:hidden">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onCycleDueSort}
            title={L.sortByDue}
            className={cn(
              "inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-semibold uppercase tracking-wider",
              dueSort !== "amount" ? "text-gray-800" : "text-gray-500",
            )}
          >
            {L.colOldestDue}
            <DueIcon className="h-3.5 w-3.5" />
          </button>
        </div>
        {rows.map((d) => (
          <div key={d.buyerIdno} className={CARD}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 break-words font-medium text-gray-900">
                {d.clientName}
              </div>
              <div className="whitespace-nowrap text-right font-medium text-red-600 tabular-nums">
                {formatMoney(d.amount, "MDL", locale)}
              </div>
            </div>
            <div className="mt-0.5 text-xs text-gray-500">
              {[d.buyerIdno, `${L.colOpenInvoices}: ${d.openInvoices}`]
                .filter(Boolean)
                .join(" · ")}
            </div>
            {d.oldestDueDate ? (
              <div className="mt-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
                    d.daysOverdue != null
                      ? "bg-red-50 text-red-700"
                      : "bg-gray-100 text-gray-600",
                  )}
                >
                  {formatShortDate(d.oldestDueDate)}
                  {d.daysOverdue != null ? ` · ${L.overdueDays(d.daysOverdue)}` : ""}
                </span>
              </div>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className={CARD_BTN}
                onClick={() => onSettle(d)}
              >
                <Banknote className="mr-1 h-4 w-4" />
                {L.settlePos}
              </Button>
              <ActLink
                idno={d.buyerIdno}
                clientName={d.clientName}
                locale={locale}
                L={L}
                className={ACT_LINK_BTN}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colClient}</th>
              <th className={cn(TH, "hidden md:table-cell")}>{L.colIdno}</th>
              <th className={cn(TH, "text-right")}>{L.colOpenInvoices}</th>
              <th className={cn(TH, "text-right")}>{L.colOutstanding}</th>
              <th className={cn(TH, "hidden md:table-cell")}>
                <button
                  type="button"
                  onClick={onCycleDueSort}
                  title={L.sortByDue}
                  className={cn(
                    "inline-flex items-center gap-1 uppercase tracking-wider",
                    dueSort !== "amount"
                      ? "font-semibold text-gray-800"
                      : "font-semibold text-gray-500",
                  )}
                >
                  {L.colOldestDue}
                  <DueIcon className="h-3.5 w-3.5" />
                </button>
              </th>
              <th className={cn(TH, "text-right")}>{L.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((d) => (
              <tr key={d.buyerIdno} className="hover:bg-gray-50/60">
                <td className={cn(TD, "font-medium text-gray-900")}>{d.clientName}</td>
                <td className={cn(TD, "hidden text-xs text-gray-500 md:table-cell")}>
                  {d.buyerIdno ?? "—"}
                </td>
                <td className={cn(TD, "text-right")}>{d.openInvoices}</td>
                <td className={cn(TD, "text-right font-medium text-red-600 tabular-nums")}>
                  {formatMoney(d.amount, "MDL", locale)}
                </td>
                <td className={cn(TD, "hidden md:table-cell")}>
                  <span className={d.daysOverdue != null ? "text-red-600" : ""}>
                    {formatShortDate(d.oldestDueDate)}
                    {d.daysOverdue != null ? ` · ${L.overdueDays(d.daysOverdue)}` : ""}
                  </span>
                </td>
                <td className={cn(TD, "text-right")}>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onSettle(d)}
                    >
                      <Banknote className="mr-1 h-4 w-4" />
                      {L.settlePos}
                    </Button>
                    <ActLink
                      idno={d.buyerIdno}
                      clientName={d.clientName}
                      locale={locale}
                      L={L}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

type OpenInvoiceRow = {
  id: string;
  fullNumber: string;
  totalAmount: string | null;
  issueDate: string | null;
  currency: string;
};

function PosSettleModal({
  L,
  locale,
  row,
  onClose,
  onSettled,
}: {
  L: Labels;
  locale: Loc;
  row: BalanceRow;
  onClose: () => void;
  onSettled: () => void | Promise<void>;
}) {
  useBodyScrollLock();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [invoices, setInvoices] = useState<OpenInvoiceRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [method, setMethod] = useState<PosSettleMethod>("cash");
  const [note, setNote] = useState("");
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/admin/reconciliation/debtors/${encodeURIComponent(row.buyerIdno)}/open-invoices`,
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? L.actionFail);
        if (cancelled) return;
        const list = (data.invoices ?? []) as OpenInvoiceRow[];
        setInvoices(list);
        setSelected(new Set(autoSelectOpenInvoiceIds(list)));
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : L.actionFail);
          onClose();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per idno open
  }, [row.buyerIdno]);

  const single = invoices.length === 1;
  const canSubmit =
    selected.size > 0 && !!photoKey && !saving && !uploading && !loading;

  async function uploadPhoto(file: File) {
    setUploading(true);
    try {
      const presign = await fetch(
        "/api/admin/reconciliation/receipt-photo/presign",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            idno: row.buyerIdno,
            fileName: file.name,
            contentType: file.type || "image/jpeg",
          }),
        },
      );
      const pre = await presign.json();
      if (!presign.ok) throw new Error(pre?.error ?? L.actionFail);
      const put = await fetch(pre.uploadUrl as string, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
        },
        body: file,
      });
      if (!put.ok) throw new Error(L.actionFail);
      setPhotoKey(pre.fileKey as string);
      setPhotoName(file.name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    if (!canSubmit || !photoKey) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/admin/reconciliation/debtors/${encodeURIComponent(row.buyerIdno)}/settle-pos`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method,
            fiscalInvoiceIds: [...selected],
            photoKey,
            note: note.trim() || null,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? L.actionFail);
      toast.success(
        L.settlePosOk(
          data.settled,
          formatMoney(data.settledAmount, "MDL", locale),
        ),
      );
      await onSettled();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setSaving(false);
    }
  }

  function toggleId(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div
        role="dialog"
        aria-labelledby="pos-settle-title"
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-6 text-gray-900 shadow-xl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="pos-settle-title" className="text-lg font-bold">
              {L.settlePosTitle}
            </h2>
            <p className="mt-1 text-sm text-gray-500">{L.settlePosHint}</p>
          </div>
          <button
            type="button"
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            onClick={onClose}
            disabled={saving}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm">
          <div className="font-medium text-gray-900">{row.clientName}</div>
          <div className="text-xs text-gray-500">
            {row.buyerIdno}
            {" · "}
            {formatMoney(row.amount, "MDL", locale)}
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : invoices.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">{L.settlePosNoOpen}</p>
        ) : (
          <>
            <div className="mb-4">
              <div className="mb-2 text-xs font-medium text-gray-600">
                {L.settlePosSelectInvoices}
              </div>
              {single ? (
                <div className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
                  <span className="font-medium">{invoices[0].fullNumber}</span>
                  <span className="ml-2 text-gray-500">
                    {formatMoney(
                      invoices[0].totalAmount,
                      invoices[0].currency || "MDL",
                      locale,
                    )}
                  </span>
                </div>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2">
                  {invoices.map((inv) => (
                    <li key={inv.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50">
                        <input
                          type="checkbox"
                          checked={selected.has(inv.id)}
                          onChange={() => toggleId(inv.id)}
                          disabled={saving}
                        />
                        <span className="font-medium">{inv.fullNumber}</span>
                        <span className="ml-auto tabular-nums text-gray-500">
                          {formatMoney(
                            inv.totalAmount,
                            inv.currency || "MDL",
                            locale,
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mb-4 flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={method === "cash" ? "default" : "outline"}
                onClick={() => setMethod("cash")}
                disabled={saving}
              >
                {L.settlePosCash}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={method === "card" ? "default" : "outline"}
                onClick={() => setMethod("card")}
                disabled={saving}
              >
                {L.settlePosCard}
              </Button>
            </div>

            <div className="mb-4">
              <div className="mb-1 text-xs font-medium text-gray-600">
                {L.settlePosPhoto}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadPhoto(f);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <ImageIcon className="mr-1 h-4 w-4" />
                )}
                {photoName ?? L.settlePosPhotoHint}
              </Button>
            </div>

            <label className="mb-1 block text-xs font-medium text-gray-600">
              {L.settlePosNote}
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mb-5"
              disabled={saving}
            />

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={onClose}
                disabled={saving}
              >
                {L.settlePosCancel}
              </Button>
              <Button
                className="flex-1"
                onClick={() => void submit()}
                disabled={!canSubmit}
              >
                {saving ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : null}
                {L.settlePosConfirm}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function CreditorList({
  rows,
  L,
  locale,
  busyIdno,
  onMarkNotClient,
  onLink,
}: {
  rows: BalanceRow[] | null;
  L: Labels;
  locale: Loc;
  busyIdno: string | null;
  onMarkNotClient: (row: BalanceRow) => void;
  onLink: (row: BalanceRow) => void;
}) {
  if (!rows || rows.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-gray-500">{L.creditorsEmpty}</p>
    );
  }
  return (
    <div>
      <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{L.creditHint}</span>
      </div>
      <div className="space-y-2 md:hidden">
        {rows.map((c) => (
          <div key={c.buyerIdno} className={CARD}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 break-words font-medium text-gray-900">
                {c.clientName}
              </div>
              <div className="whitespace-nowrap text-right font-medium text-amber-600 tabular-nums">
                {formatMoney(c.amount, "MDL", locale)}
              </div>
            </div>
            <div className="mt-0.5 text-xs text-gray-500">
              {[c.buyerIdno, `${L.colOpenInvoices}: ${c.openInvoices}`]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className={CARD_BTN}
                onClick={() => onLink(c)}
              >
                {L.linkToInvoice}
              </Button>
              <ActLink
                idno={c.buyerIdno}
                clientName={c.clientName}
                locale={locale}
                L={L}
                className={ACT_LINK_BTN}
              />
              <Button
                size="sm"
                variant="ghost"
                className={cn(CARD_BTN, "basis-full")}
                disabled={busyIdno === c.buyerIdno}
                onClick={() => onMarkNotClient(c)}
              >
                {busyIdno === c.buyerIdno ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  L.markNotClient
                )}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colClient}</th>
              <th className={cn(TH, "hidden md:table-cell")}>{L.colIdno}</th>
              <th className={cn(TH, "text-right")}>{L.colOpenInvoices}</th>
              <th className={cn(TH, "text-right")}>{L.colCreditAmount}</th>
              <th className={cn(TH, "text-right")}>{L.act}</th>
              <th className={cn(TH, "text-right")} />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((c) => (
              <tr key={c.buyerIdno} className="hover:bg-gray-50/60">
                <td className={cn(TD, "font-medium text-gray-900")}>{c.clientName}</td>
                <td className={cn(TD, "hidden text-xs text-gray-500 md:table-cell")}>
                  {c.buyerIdno ?? "—"}
                </td>
                <td className={cn(TD, "text-right")}>{c.openInvoices}</td>
                <td className={cn(TD, "text-right font-medium text-amber-600 tabular-nums")}>
                  {formatMoney(c.amount, "MDL", locale)}
                </td>
                <td className={cn(TD, "text-right")}>
                  <ActLink
                    idno={c.buyerIdno}
                    clientName={c.clientName}
                    locale={locale}
                    L={L}
                  />
                </td>
                <td className={cn(TD, "text-right")}>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mr-1"
                    onClick={() => onLink(c)}
                  >
                    {L.linkToInvoice}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyIdno === c.buyerIdno}
                    onClick={() => onMarkNotClient(c)}
                  >
                    {busyIdno === c.buyerIdno ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      L.markNotClient
                    )}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OperationalList({
  rows,
  total,
  L,
  locale,
  busyIdno,
  onUnmark,
}: {
  rows: BalanceRow[] | null;
  total: string;
  L: Labels;
  locale: Loc;
  busyIdno: string | null;
  onUnmark: (idno: string) => void;
}) {
  if (!rows || rows.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-gray-500">{L.operationalEmpty}</p>
    );
  }
  return (
    <div>
      <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{L.operationalHint}</span>
      </div>
      <div className="space-y-2 md:hidden">
        {rows.map((o) => (
          <div key={o.buyerIdno} className={CARD}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 break-words font-medium text-gray-900">
                {o.clientName}
              </div>
              <div className="whitespace-nowrap text-right font-medium text-gray-700 tabular-nums">
                {formatMoney(o.amount, "MDL", locale)}
              </div>
            </div>
            {o.buyerIdno ? (
              <div className="mt-0.5 text-xs text-gray-500">{o.buyerIdno}</div>
            ) : null}
            {o.removable ? (
              <div className="mt-2 flex">
                <Button
                  size="sm"
                  variant="outline"
                  className={CARD_BTN}
                  disabled={busyIdno === o.buyerIdno}
                  onClick={() => onUnmark(o.buyerIdno)}
                >
                  {busyIdno === o.buyerIdno ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    L.unmarkClient
                  )}
                </Button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colClient}</th>
              <th className={cn(TH, "hidden md:table-cell")}>{L.colIdno}</th>
              <th className={cn(TH, "text-right")}>{L.colReceived}</th>
              <th className={cn(TH, "text-right")} />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((o) => (
              <tr key={o.buyerIdno} className="hover:bg-gray-50/60">
                <td className={cn(TD, "font-medium text-gray-900")}>{o.clientName}</td>
                <td className={cn(TD, "hidden text-xs text-gray-500 md:table-cell")}>
                  {o.buyerIdno ?? "—"}
                </td>
                <td className={cn(TD, "text-right font-medium text-gray-700 tabular-nums")}>
                  {formatMoney(o.amount, "MDL", locale)}
                </td>
                <td className={cn(TD, "text-right")}>
                  {o.removable ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyIdno === o.buyerIdno}
                      onClick={() => onUnmark(o.buyerIdno)}
                    >
                      {busyIdno === o.buyerIdno ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        L.unmarkClient
                      )}
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 text-right text-sm">
        <span className="text-gray-500">{L.operationalTotalLabel}: </span>
        <span className="font-semibold tabular-nums">
          {formatMoney(total, "MDL", locale)}
        </span>
      </div>
    </div>
  );
}

function Pagination({
  L,
  page,
  totalPages,
  total,
  pageSize,
  onPage,
  onPageSize,
}: {
  L: ReturnType<typeof getReconLabels>;
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  const tc = useLanguageStore((s) => s.t.common);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-500">
      <div className="flex items-center gap-2">
        <span>{L.perPage}</span>
        <MenuSelect<number>
          value={pageSize}
          options={PAGE_SIZES.map((n) => ({ value: n, label: String(n) }))}
          onChange={onPageSize}
          ariaLabel={L.perPage}
          popoverMinWidthPx={88}
          className="w-20"
        />
        <span className="text-gray-400">· {total}</span>
      </div>
      <div className="flex items-center gap-2">
        <span>{L.pageOf(page, totalPages)}</span>
        <Button aria-label={tc.prevPage} title={tc.prevPage}
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => onPage(Math.max(1, page - 1))}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button aria-label={tc.nextPage} title={tc.nextPage}
          size="sm"
          variant="outline"
          disabled={page >= totalPages}
          onClick={() => onPage(Math.min(totalPages, page + 1))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function ActView({ L, locale, initialIdno = "" }: { L: Labels; locale: Loc; initialIdno?: string }) {
  const { clients } = useReconClients();
  const [idno, setIdno] = useState(initialIdno);
  const [fiscalId, setFiscalId] = useState<string | null>(null);
  const { statement, isLoading } = useClientStatement(idno || null);

  const options = useMemo<MenuSelectOption<string>[]>(
    () => [
      { value: "", label: L.selectClient },
      ...(clients ?? []).map((c) => ({
        value: c.idno,
        label: c.name,
        description: c.idno,
      })),
      // Preselected from the URL but not in the list: still selectable / shown.
      ...(idno && clients && !clients.some((c) => c.idno === idno) ? [{ value: idno, label: idno }] : []),
    ],
    [clients, L.selectClient, idno],
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-full md:max-w-sm">
          <MenuSelect
            value={idno}
            options={options}
            onChange={(v) => {
              setIdno(v);
              setFiscalId(null);
            }}
            ariaLabel={L.selectClient}
            searchable
            searchPlaceholder={L.searchClient}
          />
        </div>
      </div>

      {!idno ? (
        <p className="py-12 text-center text-sm text-gray-500">{L.actEmpty}</p>
      ) : isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
        </div>
      ) : statement ? (
        <ActLedgerPanel
          statement={statement}
          L={L}
          locale={locale}
          onOpenInvoice={setFiscalId}
        />
      ) : (
        <p className="py-12 text-center text-sm text-gray-500">{L.debtorsEmpty}</p>
      )}

      {fiscalId ? (
        <FiscalInvoiceDetailDrawer
          id={fiscalId}
          live={false}
          locale={locale}
          L={L}
          onClose={() => setFiscalId(null)}
          onEnriched={() => undefined}
          overlayClassName="z-[110]"
        />
      ) : null}
    </div>
  );
}

function fiscalIdFromEntry(e: StatementEntry): string | null {
  if (e.kind === "invoice") return e.sourceId;
  if (e.kind === "receipt" && e.sourceId.startsWith("receipt:")) {
    return e.sourceId.slice("receipt:".length);
  }
  return null;
}

function LedgerTable({
  statement,
  entries,
  L,
  locale,
  onOpenInvoice,
  showBuyerHeader = true,
  showTotals = true,
}: {
  statement: ClientStatement;
  entries: StatementEntry[];
  L: Labels;
  locale: Loc;
  onOpenInvoice?: (fiscalInvoiceId: string) => void;
  showBuyerHeader?: boolean;
  showTotals?: boolean;
}) {
  const cur = "MDL";
  const view = (e: StatementEntry, mobile: boolean) => {
    const isPayment = e.kind === "payment";
    const isReceipt = e.kind === "receipt";
    const isPaperInvoice = e.kind === "paper_invoice";
    const isHistoricalInvoice = e.kind === "historical_invoice";
    const isRefund = e.kind === "refund";
    const bal = Number(e.balance);
    const fiscalId = fiscalIdFromEntry(e);
    const clickable = Boolean(fiscalId && onOpenInvoice);
    const open = () => {
      if (fiscalId && onOpenInvoice) onOpenInvoice(fiscalId);
    };
    const docTitle = isPayment && e.bankFee
      ? `${L.rowBankFee}: ${e.document}`
      : isPayment
      ? `${L.rowPayment}: ${e.document}`
      : isReceipt
        ? `${L.rowReceipt}: ${e.document}`
        : isPaperInvoice
          ? `${L.rowPaperInvoice}: ${e.document}`
          : isHistoricalInvoice
            ? `${L.rowHistoricalInvoice}: ${e.document}`
            : isRefund
              ? `${L.rowRefund}: ${e.document}`
              : e.document;
    // Phone cards wrap long text instead of truncating it.
    const clip = mobile ? "break-words" : "max-w-md truncate";
    const doc = (
      <>
        <div
          className={cn(
            "font-medium",
            mobile && "min-w-0 break-words",
            clickable && "text-gold hover:underline",
            !clickable &&
              (isReceipt
                ? "text-blue-700"
                : isPayment
                  ? "text-green-700"
                  : isPaperInvoice || isHistoricalInvoice
                    ? "text-amber-800"
                    : isRefund
                      ? "text-rose-700"
                      : "text-gray-900"),
          )}
        >
          {docTitle}
          {e.paperFiscal ? (
            <span className="ml-2 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              {L.paperFiscalNote}
            </span>
          ) : null}
        </div>
        {e.payerName ? (
          <div className={cn(clip, "text-xs font-medium text-amber-700")}>
            {L.paidOnBehalf}: {e.payerName}
            {e.payerIdno ? ` · ${e.payerIdno}` : ""}
          </div>
        ) : null}
        {e.description ? (
          <div className={cn(clip, "text-xs text-gray-400")}>{e.description}</div>
        ) : isPaperInvoice || isHistoricalInvoice ? (
          <div className="max-w-md text-xs text-gray-400">
            {isHistoricalInvoice ? L.rowHistoricalInvoice : L.paperFiscalNote}
          </div>
        ) : null}
        {isReceipt && e.receiptPhotoKey ? (
          <a
            href={`/api/admin/file-by-key?key=${encodeURIComponent(e.receiptPhotoKey)}`}
            target="_blank"
            rel="noreferrer"
            className={cn(
              "mt-0.5 inline-flex items-center gap-1 text-xs text-blue-600 hover:underline",
              mobile && "min-h-9",
            )}
            onClick={(ev) => ev.stopPropagation()}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            {L.receiptPhoto}
          </a>
        ) : null}
      </>
    );
    return { key: `${e.kind}-${e.sourceId}`, bal, clickable, open, doc };
  };
  return (
    <div>
      {showBuyerHeader ? (
        <div className="mb-2 break-words text-sm text-gray-500">
          <span className="font-medium text-gray-900">{statement.buyer.name}</span>
          {statement.buyer.idno ? ` · ${statement.buyer.idno}` : ""}
        </div>
      ) : null}
      <div className="space-y-2 md:hidden">
        {entries.map((e) => {
          const { key, bal, clickable, open, doc } = view(e, true);
          const isDebit = e.debit !== "0.00";
          const isCredit = e.credit !== "0.00";
          return (
            <div
              key={key}
              className={cn(CARD, clickable && "cursor-pointer active:bg-gray-50")}
              onClick={open}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">{doc}</div>
                <div className="shrink-0 text-right tabular-nums">
                  {isDebit ? (
                    <div className="whitespace-nowrap font-medium text-red-600">
                      {formatMoney(e.debit, cur, locale)}
                    </div>
                  ) : null}
                  {isCredit ? (
                    <div className="whitespace-nowrap font-medium text-green-700">
                      {formatMoney(e.credit, cur, locale)}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-gray-500">
                <span className="whitespace-nowrap">{formatShortDate(e.date)}</span>
                <span className="whitespace-nowrap">
                  {L.colBalance}:{" "}
                  <span
                    className={cn(
                      "font-medium tabular-nums",
                      bal > 0 ? "text-red-600" : "text-gray-500",
                    )}
                  >
                    {formatMoney(e.balance, cur, locale)}
                  </span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colDate}</th>
              <th className={TH}>{L.colDoc}</th>
              <th className={cn(TH, "text-right")}>{L.colDebit}</th>
              <th className={cn(TH, "text-right")}>{L.colCredit}</th>
              <th className={cn(TH, "text-right")}>{L.colBalance}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {entries.map((e) => {
              const { key, bal, clickable, open, doc } = view(e, false);
              return (
                <tr
                  key={key}
                  className={cn(
                    "align-top hover:bg-gray-50/60",
                    clickable && "cursor-pointer",
                  )}
                  onClick={open}
                >
                  <td className={cn(TD, "whitespace-nowrap")}>
                    {formatShortDate(e.date)}
                  </td>
                  <td className={TD}>{doc}</td>
                  <td className={cn(TD, "whitespace-nowrap text-right text-red-600")}>
                    {e.debit === "0.00" ? "" : formatMoney(e.debit, cur, locale)}
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-right text-green-700")}>
                    {e.credit === "0.00" ? "" : formatMoney(e.credit, cur, locale)}
                  </td>
                  <td
                    className={cn(
                      TD,
                      "whitespace-nowrap text-right font-medium",
                      bal > 0 ? "text-red-600" : "text-gray-500",
                    )}
                  >
                    {formatMoney(e.balance, cur, locale)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showTotals ? (
        <div className="mt-3 flex flex-col items-end gap-1 text-sm">
          <div className="flex w-full max-w-xs justify-between">
            <span className="text-gray-500">{L.actTotalInvoiced}</span>
            <span className="whitespace-nowrap font-medium">
              {formatMoney(statement.totalInvoiced, cur, locale)}
            </span>
          </div>
          <div className="flex w-full max-w-xs justify-between">
            <span className="text-gray-500">{L.actTotalPaid}</span>
            <span className="whitespace-nowrap font-medium">
              {formatMoney(statement.totalPaid, cur, locale)}
            </span>
          </div>
          <div className="flex w-full max-w-xs justify-between border-t border-gray-900 pt-1">
            <span className="font-semibold text-gray-900">{L.actBalance}</span>
            <span
              className={cn(
                "whitespace-nowrap font-bold",
                Number(statement.totalOutstanding) > 0
                  ? "text-red-600"
                  : "text-gray-900",
              )}
            >
              {formatMoney(statement.totalOutstanding, cur, locale)}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatementsView({ L, locale }: { L: Labels; locale: Loc }) {
  const { statements, isLoading } = useBankStatements();
  const [openId, setOpenId] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
      </div>
    );
  }
  if (!statements || statements.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-gray-500">
        {L.statementsEmpty}
      </p>
    );
  }

  return (
    <>
      <div className="space-y-2 md:hidden">
        {statements.map((s) => (
          <div key={s.id} className={CARD}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 break-all font-medium text-gray-900">
                {s.fileName}
              </div>
              <div className="whitespace-nowrap text-right text-sm font-medium tabular-nums">
                {s.transactionCount} {L.rows}
              </div>
            </div>
            <div className="mt-0.5 text-xs text-gray-500">
              <span className="whitespace-nowrap">
                {formatShortDate(s.periodFrom)}–{formatShortDate(s.periodTo)}
              </span>
              {s.uploadedByName ? ` · ${s.uploadedByName}` : ""}
              {" · "}
              <span className="whitespace-nowrap">
                {L.uploaded} {formatShortDate(s.createdAt)}
              </span>
            </div>
            <div className="mt-2 flex">
              <Button
                size="sm"
                variant="outline"
                className={CARD_BTN}
                onClick={() => setOpenId(s.id)}
              >
                <FileText className="mr-1 h-4 w-4" />
                {L.viewTransactions}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className={TH}>{L.colFile}</th>
              <th className={TH}>{L.period}</th>
              <th className={cn(TH, "text-right")}>{L.colTransactions}</th>
              <th className={cn(TH, "hidden md:table-cell")}>{L.colUploadedBy}</th>
              <th className={cn(TH, "hidden md:table-cell")}>{L.uploaded}</th>
              <th className={cn(TH, "text-right")}>{L.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {statements.map((s) => (
              <tr
                key={s.id}
                className="cursor-pointer align-top hover:bg-gray-50/60"
                onClick={() => setOpenId(s.id)}
              >
                <td className={cn(TD, "font-medium text-gray-900")}>
                  {s.fileName}
                </td>
                <td className={cn(TD, "whitespace-nowrap text-gray-500")}>
                  {formatShortDate(s.periodFrom)}–{formatShortDate(s.periodTo)}
                </td>
                <td className={cn(TD, "text-right")}>{s.transactionCount}</td>
                <td className={cn(TD, "hidden text-gray-500 md:table-cell")}>
                  {s.uploadedByName ?? "—"}
                </td>
                <td className={cn(TD, "hidden text-gray-500 md:table-cell")}>
                  {formatShortDate(s.createdAt)}
                </td>
                <td className={cn(TD, "text-right")}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setOpenId(s.id);
                    }}
                  >
                    <FileText className="mr-1 h-4 w-4" />
                    {L.viewTransactions}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openId ? (
        <StatementDrawer
          id={openId}
          L={L}
          locale={locale}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </>
  );
}

function StatementDrawer({
  id,
  L,
  locale,
  onClose,
}: {
  id: string;
  L: Labels;
  locale: Loc;
  onClose: () => void;
}) {
  useBodyScrollLock();
  const { statement, transactions, isLoading } =
    useBankStatementTransactions(id);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 touch-none bg-black/30" aria-hidden />
      <aside className="relative flex h-full w-full max-w-3xl flex-col overflow-y-auto overscroll-contain bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-gray-100 bg-white px-5 py-4">
          <div className="min-w-0">
            <h2 className="break-all text-lg font-bold text-gray-900 md:break-normal">
              {statement?.fileName ?? "…"}
            </h2>
            {statement ? (
              <p className="mt-0.5 text-sm text-gray-500">
                {formatShortDate(statement.periodFrom)}–
                {formatShortDate(statement.periodTo)} · {statement.transactionCount}{" "}
                {L.rows}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            title={L.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isLoading || !transactions ? (
          <div className="flex items-center justify-center py-24 text-gray-400">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <div className="p-3 md:p-5">
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 md:hidden">
              {transactions.map((t) => {
                const inc = t.direction === "CREDIT";
                return (
                  <li key={t.id} className="p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 break-words font-medium text-gray-900">
                        {t.counterpartyName ?? "—"}
                      </div>
                      <div
                        className={cn(
                          "whitespace-nowrap text-right font-medium tabular-nums",
                          inc ? "text-green-700" : "text-gray-900",
                        )}
                      >
                        {inc ? "+" : "−"}
                        {formatMoney(t.amount, t.currency, locale)}
                      </div>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                      <span className="whitespace-nowrap">
                        {formatShortDate(t.bookingDate)}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 font-medium",
                          inc ? "text-green-700" : "text-gray-500",
                        )}
                      >
                        {inc ? (
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        )}
                        {inc ? L.dirIn : L.dirOut}
                      </span>
                    </div>
                    {t.purpose ? (
                      <div className="mt-1 break-words text-xs text-gray-400">
                        {t.purpose}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-gray-200 md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/80 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                    <th className="px-3 py-2">{L.colDate}</th>
                    <th className="px-3 py-2">{L.colPayer}</th>
                    <th className="px-3 py-2">{L.colDirection}</th>
                    <th className="px-3 py-2 text-right">{L.colAmount}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {transactions.map((t) => {
                    const inc = t.direction === "CREDIT";
                    return (
                      <tr key={t.id} className="align-top">
                        <td className="whitespace-nowrap px-3 py-2">
                          {formatShortDate(t.bookingDate)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-gray-900">
                            {t.counterpartyName ?? "—"}
                          </div>
                          {t.purpose ? (
                            <div className="max-w-md truncate text-xs text-gray-400">
                              {t.purpose}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-xs font-medium",
                              inc ? "text-green-700" : "text-gray-500",
                            )}
                          >
                            {inc ? (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            )}
                            {inc ? L.dirIn : L.dirOut}
                          </span>
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-3 py-2 text-right font-medium",
                            inc ? "text-green-700" : "text-gray-900",
                          )}
                        >
                          {inc ? "+" : "−"}
                          {formatMoney(t.amount, t.currency, locale)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

/**
 * Why a fuzzy / re-plan suggestion was made: the server's Russian reason and,
 * for combinations, the payments that add up to the invoice.
 */
function SuggestionReason({
  suggestion,
  currency,
  locale,
}: {
  suggestion: MatchSuggestion;
  currency: string;
  locale: Locale;
}) {
  if (!suggestion.reason) return null;
  const L = getReconLabels(locale);
  const combo = suggestion.combo;
  return (
    <div className="max-w-md space-y-0.5 text-xs">
      <div className="text-amber-800">{suggestion.reason.label}</div>
      {combo && combo.transactions.length > 1 ? (
        <div className="text-gray-500">
          {L.comboPayments}:{" "}
          {combo.transactions
            .map((t) => `${t.bookingDate.slice(0, 10)} ${formatMoney(t.amount, currency, locale)}`)
            .join(" + ")}
        </div>
      ) : null}
    </div>
  );
}
