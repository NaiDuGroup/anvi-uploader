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
  X,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuSelect, type MenuSelectOption } from "@/components/ui/MenuSelect";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  useBankStatements,
  useReconciliationQueue,
  useBankStatementTransactions,
  useBankLedger,
  type QueueRow,
  type LedgerDirectionFilter,
  type LedgerTransaction,
} from "@/lib/swr";
import {
  getReconLabels,
  formatMoney,
  formatShortDate,
} from "@/lib/reconciliation/labels";
import {
  allocationsForConfirm,
  leftoverBadgeKind,
  type MatchSuggestion,
} from "@/lib/reconciliation/autoMatch";
import type { Locale } from "@/lib/i18n/types";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { isAccountant } from "@/lib/roles";
import { DateRangeFilter } from "./DateRangeFilter";
import { MaibApiPanel } from "./MaibApiPanel";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { fuzzyReasonText } from "@/lib/reconciliation/fuzzyMatch";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import { patchQueuePage } from "@/lib/reconciliation/queuePatch";
import type { SerializedBankTransaction } from "@/lib/reconciliation/serialize";
import { statementNameText } from "@/lib/maibApi/statementName";

type Loc = ReturnType<typeof useLanguageStore.getState>["locale"];
type Labels = ReturnType<typeof getReconLabels>;

/**
 * Which part of the old «Сверка» to show: the confirmation queue (on «Сегодня»),
 * bank operations or statements (both under «Документы»).
 */
export type ReconciliationMode = "queue" | "ledger" | "statements";

/** Queue filtered to one payer («Привязать к фактуре» from «Деньги без фактуры»). */
interface QueuePayer {
  idno: string;
  name: string | null;
}

const PAGE_SIZES = [25, 50, 100];

export default function ReconciliationPageClient({
  mode,
  role,
  onChanged,
  period,
  confirmWarning,
}: {
  mode: ReconciliationMode;
  role: string;
  /** After any change (confirm, ignore, upload…): lets «Сегодня» refresh its counters. */
  onChanged?: () => void;
  /** Queue: only payments since / before the accounting start (YYYY-MM-DD). */
  period?: { since?: string; before?: string };
  /** Queue of old payments: every confirm asks first (it moves the opening balance). */
  confirmWarning?: { title: string; text: string };
}) {
  const locale = useLanguageStore((s) => s.locale);
  const { t } = useLanguageStore();
  const L = getReconLabels(locale);
  const tab = mode;
  /** The accountant only reads: no confirm / ignore / upload / auto-match. */
  const readOnly = isAccountant(role);
  const [uploading, setUploading] = useState(false);
  const [autoMatching, setAutoMatching] = useState(false);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cardFileRef = useRef<HTMLInputElement>(null);
  const extrasFileRef = useRef<HTMLInputElement>(null);

  const [queuePage, setQueuePage] = useState(1);
  const [queuePageSize, setQueuePageSize] = useState(50);
  /** `?payer=<IDNO>` (from «Деньги без фактуры»): that payer's credits, every status. */
  const urlPayer = useSearchParams()?.get("payer")?.trim() ?? "";
  const [queuePayer, setQueuePayer] = useState<QueuePayer | null>(() =>
    mode === "queue" && urlPayer ? { idno: urlPayer, name: null } : null,
  );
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
    queuePayer?.idno,
    mode === "queue",
    queuePayer ? undefined : period,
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
    enabled: mode === "ledger",
  });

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

  /**
   * After any change. `changed`: the server's answer for one payment — the
   * queue page shows it at once (a confirmed / ignored row goes away) while the
   * full refetch, which recomputes every suggestion, runs behind.
   */
  const refreshAll = (
    changed?: SerializedBankTransaction | null,
    known: { hasOpenReceivables?: boolean } = {},
  ): Promise<unknown> => {
    void mutateStatements();
    const queue = changed
      ? mutateQueue((page) => patchQueuePage(page, changed, { everyStatus: Boolean(queuePayer), ...known }), {
          revalidate: true,
        })
      : mutateQueue();
    void mutateLedger();
    onChanged?.();
    return queue;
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
      toast.success(
        L.uploadOk(data.insertedCount ?? data.parsedCount ?? 0, {
          twins: data.namelessTwinCount ?? 0,
          enriched: data.enrichedCount ?? 0,
        }),
      );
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

  /** `transaction`: the payment afterwards; `allocated` false = no open invoice of the payer took it. */
  async function allocateRemainder(
    txId: string,
  ): Promise<{ transaction: SerializedBankTransaction | null; allocated: boolean }> {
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
          Array.isArray(data.remainder.documents) ? data.remainder.documents : undefined,
        ),
      );
    }
    return {
      transaction: (data.transaction as SerializedBankTransaction | undefined) ?? null,
      allocated: !!data.remainder?.allocated,
    };
  }

  /** Old-payment row waiting for the «изменит входящее сальдо» confirm. */
  const [oldConfirmRow, setOldConfirmRow] = useState<QueueRow | null>(null);

  async function confirmSuggestion(row: QueueRow, note?: string, warned = false) {
    if (confirmWarning && !warned) {
      setOldConfirmRow(row);
      return;
    }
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
      let tx = (data.transaction as SerializedBankTransaction | undefined) ?? null;
      const leftover =
        tx &&
        Number(tx.unallocatedAmount) > 0.005 &&
        tx.matchStatus === "SUGGESTED";
      let hasOpenReceivables: boolean | undefined;
      // Prefer queue flag; if missing, still try — API no-ops when nothing open.
      if (leftover && row.hasOpenReceivables !== false) {
        try {
          const rest = await allocateRemainder(row.transaction.id);
          tx = rest.transaction ?? tx;
          if (!rest.allocated) hasOpenReceivables = false;
        } catch {
          // Confirm already succeeded; leftover can still be allocated manually.
        }
      }
      refreshAll(tx, { hasOpenReceivables });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyTxId(null);
    }
  }

  async function handleAllocateRemainder(txId: string) {
    setBusyTxId(txId);
    try {
      const rest = await allocateRemainder(txId);
      refreshAll(rest.transaction, rest.allocated ? {} : { hasOpenReceivables: false });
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
      const data = await res.json().catch(() => null);
      refreshAll((data?.transaction as SerializedBankTransaction | undefined) ?? null);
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
      // The row stays in the queue with new suggestions: keep the spinner until
      // they are loaded instead of showing the old «Отменить» row again.
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setBusyTxId(null);
    }
  }

  const showUploads = mode !== "queue" && !readOnly;
  const showAutoMatch = mode === "queue" && !readOnly && !period?.before;
  return (
    <div>
      {showUploads || showAutoMatch ? (
      <div className="mb-4 flex flex-wrap items-start justify-end gap-3">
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
          {showUploads ? (
          <>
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
          </>
          ) : null}
          {showAutoMatch ? (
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
          ) : null}
        </div>
      </div>
      ) : null}

      {mode !== "queue" ? (
        <MaibApiPanel
          onImported={() => {
            setQueuePage(1);
            refreshAll();
          }}
        />
      ) : null}

      {tab === "queue" ? (
        <>
          {queuePayer ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 md:flex-nowrap">
              <span className="font-medium">{L.queueFilteredByPayer}:</span>
              {queuePayer.name ? <span className="min-w-0 break-words">{queuePayer.name}</span> : null}
              <span className="text-sky-600">{queuePayer.idno}</span>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto h-9 md:h-6"
                onClick={() => {
                  setQueuePayer(null);
                  setQueuePage(1);
                  const url = new URL(window.location.href);
                  url.searchParams.delete("payer");
                  window.history.replaceState(null, "", url.toString());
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
            readOnly={readOnly}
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
            readOnly={readOnly}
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
            await confirmSuggestion(row, note, true);
          }}
        />
      ) : null}

      {confirmWarning ? (
        <AdminConfirmDialog
          open={oldConfirmRow !== null}
          title={confirmWarning.title}
          description={confirmWarning.text}
          confirmLabel={L.confirm}
          cancelLabel={t.common.cancel}
          confirmVariant="default"
          initialFocus="cancel"
          busy={oldConfirmRow !== null && busyTxId === oldConfirmRow.transaction.id}
          onConfirm={() => {
            const row = oldConfirmRow;
            setOldConfirmRow(null);
            if (row) void confirmSuggestion(row, undefined, true);
          }}
          onClose={() => setOldConfirmRow(null)}
        />
      ) : null}
    </div>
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
  readOnly,
  onRestore,
}: {
  transactions: LedgerTransaction[] | null;
  loading: boolean;
  L: Labels;
  locale: Loc;
  busyTxId: string | null;
  readOnly: boolean;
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
    !readOnly &&
    (tx.matchStatus === "IGNORED" ||
    tx.matchStatus === "HISTORICAL" ||
    tx.matchStatus === "ACT_SETTLED");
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
                  {statementNameText(tx.statementFileName, locale)}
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
                    title={tx.statementFileName ? statementNameText(tx.statementFileName, locale) : undefined}
                  >
                    {tx.statementFileName ? statementNameText(tx.statementFileName, locale) : "—"}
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

const TH = "px-4 py-3 text-left";
const TD = "px-4 py-3";

function QueueTable({
  rows,
  loading,
  L,
  locale,
  busyTxId,
  readOnly,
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
  readOnly: boolean;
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
    const actions = readOnly ? null : busy ? (
      <Loader2 className={cn("h-4 w-4 animate-spin", !mobile && "ml-auto")} />
    ) : isResolved ? (
      <div className={cn("flex flex-wrap gap-1", mobile ? "gap-2" : "justify-end")}>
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
      <div className={cn("flex flex-wrap gap-1", mobile ? "gap-2" : "justify-end")}>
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
              {actions ? <div className="mt-2">{actions}</div> : null}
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
              <th className={cn(TH, "hidden xl:table-cell")}>{L.colPurpose}</th>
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
                    {/* 1024–1279 px: the purpose sits under the payer (its own column from xl). */}
                    {tx.purpose ? (
                      <div className="mt-0.5 line-clamp-2 max-w-[16rem] text-xs text-gray-400 xl:hidden">{tx.purpose}</div>
                    ) : null}
                  </td>
                  <td className={cn(TD, "hidden max-w-xs text-xs text-gray-500 xl:table-cell")}>
                    {tx.purpose ?? "—"}
                  </td>
                  <td className={cn(TD, "whitespace-nowrap text-right font-medium")}>
                    {formatMoney(tx.amount, tx.currency, locale)}
                  </td>
                  <td className={TD}>{suggestion}</td>
                  <td className={cn(TD, "text-right")}>{actions}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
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
                {statementNameText(s.fileName, locale)}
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
                  {statementNameText(s.fileName, locale)}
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
              {statement ? statementNameText(statement.fileName, locale) : "…"}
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
      <div className="text-amber-800">{fuzzyReasonText(suggestion.reason, locale)}</div>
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
