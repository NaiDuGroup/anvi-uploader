"use client";

/**
 * «Документы → Из Telegram»: what staff sent to the bookkeeping bot. Pending entries first
 * («Верно» / «Отклонить», super admin only), then (stage 2) «Ждут фактуру» («🛒 Купил» notes),
 * the bot's open questions about new invoices, the last 50 checked and «Не спрашивать про
 * поставщиков»; the bot status block (super admin). Texts ru / ro / en (`telegramBook/labels`).
 * Modals close by their buttons only.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { Bot, Check, CreditCard, Landmark, LayoutGrid, Loader2, Send, X as XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { formatMoney } from "@/lib/reconciliation/labels";
import { BOOKKEEPING_ROUTES as R, firmCardHref } from "@/lib/bookkeeping/nav";
import { isSuperAdmin } from "@/lib/roles";
import type { DuplicateWarning } from "@/lib/purchasing/paperInvoiceCore";
import { getTelegramBookLabels, type TelegramBookLabels } from "@/lib/telegramBook/labels";
import { isInvoiceCardEntry, isPaperCardEntry } from "@/lib/telegramBook/cardEntry";
import type { TgBotStatus, TgCardCandidates, TgEntryDto, TgListResponse, TgMuteDto } from "@/lib/telegramBook/types";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { AddPaperInvoiceButton, PaperPhotoStrip } from "./PaperInvoice";
import { ErrorLine, LoadingBlock } from "./ui";

export const TELEGRAM_BOOK_API = "/api/admin/bookkeeping/telegram";

const KIND_CHIP: Record<string, string> = {
  paper_invoice: "bg-amber-50 text-amber-900 ring-amber-200",
  client_paid: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  purchase_paid: "bg-sky-50 text-sky-800 ring-sky-200",
  purchase_note: "bg-violet-50 text-violet-800 ring-violet-200",
  invoice_ask: "bg-gray-50 text-gray-700 ring-gray-200",
  none: "bg-gray-50 text-gray-700 ring-gray-200",
};

/** «К оплате» with the «Попросили перечислить» invoices pre-selected. */
const TO_PAY_TRANSFER = `${R.suppliers}?transfer=1`;

/** POST / DELETE without a body that answers `{ error }` on failure; true = done. */
async function act(url: string, method: "POST" | "DELETE", body: unknown, offline: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", "x-no-error-toast": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(err?.error || offline);
      return false;
    }
    return true;
  } catch {
    toast.error(offline);
    return false;
  }
}

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Chisinau", dateStyle: "short", timeStyle: "short" }).format(new Date(iso))
    : "—";
const day = (ymd: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "—";
};

export default function TelegramBookPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getTelegramBookLabels(locale);
  const canReview = isSuperAdmin(role);
  const money = (n: number | null | undefined) => (n == null ? "—" : formatMoney(n.toFixed(2), "MDL", locale));
  const { data, error, mutate } = useSWR<TgListResponse>(TELEGRAM_BOOK_API, fetcher, { revalidateOnFocus: true });

  if (error && !data) return <ErrorLine text={L.offline} />;
  if (!data) return <LoadingBlock />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">{L.title}</h1>
        <p className="mt-0.5 text-sm text-gray-500">{L.hint}</p>
      </div>

      {canReview && data.status ? <BotStatusBlock status={data.status} L={L} /> : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
          {L.pendingTitle} {data.pending.length ? <span className="text-gray-900">· {data.pending.length}</span> : null}
        </h2>
        {data.pending.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-200 px-3 py-4 text-sm text-gray-500">{L.pendingEmpty}</p>
        ) : (
          data.pending.map((e) => <EntryCard key={e.id} e={e} L={L} money={money} canReview={canReview} onChanged={() => void mutate()} />)
        )}
      </section>

      {data.waiting?.length ? (
        <section className="space-y-2" data-testid="tg-waiting">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
            {L.s2.waitingTitle} <span className="text-gray-900">· {data.waiting.length}</span>
          </h2>
          <p className="text-xs text-gray-500">{L.s2.waitingHint}</p>
          {data.waiting.map((e) => (
            <NoteCard key={e.id} e={e} L={L} canReview={canReview} onChanged={() => void mutate()} />
          ))}
        </section>
      ) : null}

      {data.asks?.length || data.asksWaiting?.total ? (
        <section className="space-y-2" data-testid="tg-asks">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
            {L.s2.asksTitle} <span className="text-gray-900">· {data.asks?.length ?? 0}</span>
          </h2>
          {data.asks?.length ? <p className="text-xs text-gray-500">{L.s2.asksHint}</p> : null}
          {(data.asks ?? []).map((e) => (
            <AskCard key={e.id} e={e} L={L} money={money} canReview={canReview} onChanged={() => void mutate()} />
          ))}
          {data.asksWaiting?.total ? <WaitingAsks waiting={data.asksWaiting} L={L} money={money} /> : null}
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">{L.checkedTitle}</h2>
        {data.checked.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-200 px-3 py-4 text-sm text-gray-500">{L.checkedEmpty}</p>
        ) : (
          data.checked.map((e) => <EntryCard key={e.id} e={e} L={L} money={money} canReview={false} onChanged={() => void mutate()} />)
        )}
      </section>

      {data.mutes?.length ? <MutesBlock mutes={data.mutes} L={L} canReview={canReview} onChanged={() => void mutate()} /> : null}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2 text-sm">
      <span className="w-32 shrink-0 text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 break-words text-gray-900">{children}</span>
    </div>
  );
}

function EntryCard({
  e,
  L,
  money,
  canReview,
  onChanged,
}: {
  e: TgEntryDto;
  L: TelegramBookLabels;
  money: (n: number | null | undefined) => string;
  canReview: boolean;
  onChanged: () => void;
}) {
  const d = e.data;
  const [busy, setBusy] = useState<"confirm" | "reject" | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [dups, setDups] = useState<DuplicateWarning[] | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const kindKey = e.kind ?? "none";
  const P = L.pay;
  const order = e.status === "pending" ? e.paymentOrder ?? null : null;
  const orderBlocks = !!order && e.kind === "purchase_paid" && d.paySource !== "transfer";
  // «Карта фирмы» (an existing invoice, or a paper one paid by the firm card): «Верно» picks the card debit of the statement first.
  const needsCard = isInvoiceCardEntry(e.kind, d) || isPaperCardEntry(e.kind, d);
  // The card choice survives the duplicate warning («Всё равно сохранить» repeats it).
  const [lastCard, setLastCard] = useState<{ debitIds?: string[]; withoutStatement?: boolean } | undefined>(undefined);

  /** true = confirmed. */
  async function confirm(force = false, card?: { debitIds?: string[]; withoutStatement?: boolean }): Promise<boolean> {
    setBusy("confirm");
    setLastCard(card);
    try {
      const res = await fetch(`${TELEGRAM_BOOK_API}/${encodeURIComponent(e.id)}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-no-error-toast": "1" },
        body: JSON.stringify({ ...(force ? { force: true } : {}), ...(card ? { card } : {}) }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; code?: string; warnings?: DuplicateWarning[] } | null;
      if (!res.ok) {
        if (res.status === 409 && body?.code === "duplicate" && body.warnings?.length && !force) {
          setCardOpen(false);
          setDups(body.warnings);
          return false;
        }
        if (res.status === 409 && body?.code === "card_link_required") {
          setCardOpen(true);
          return false;
        }
        toast.error(body?.error || L.offline);
        onChanged();
        return false;
      }
      setDups(null);
      setCardOpen(false);
      toast.success(L.confirmed);
      onChanged();
      return true;
    } catch {
      toast.error(L.offline);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    if (!reason.trim()) {
      setRejectError(L.rejectNeedReason);
      return;
    }
    setBusy("reject");
    setRejectError(null);
    try {
      const res = await fetch(`${TELEGRAM_BOOK_API}/${encodeURIComponent(e.id)}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-no-error-toast": "1" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setRejectError(body?.error || L.offline);
        return;
      }
      setRejectOpen(false);
      setReason("");
      toast.success(L.rejected);
      onChanged();
    } catch {
      setRejectError(L.offline);
    } finally {
      setBusy(null);
    }
  }

  const supplierIdno = d.supplierIdno;
  const invoiceId = e.kind === "purchase_paid" && !d.noInvoice ? d.purchaseInvoiceId : e.status === "confirmed" && e.kind !== "client_paid" ? e.resultRef : null;

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1", KIND_CHIP[kindKey])}>
          {e.kind === "purchase_paid" && d.bought ? L.kinds.bought : L.kinds[kindKey]}
        </span>
        <span className="text-xs text-gray-500">{L.from(e.senderName, when(e.submittedAt ?? e.createdAt))}</span>
        {e.status === "confirmed" ? (
          <span className="text-xs font-medium text-emerald-700">{L.statusConfirmed(e.reviewedByName, when(e.reviewedAt))}</span>
        ) : e.status === "rejected" ? (
          <span className="text-xs font-medium text-rose-700">{L.statusRejected(e.reviewedByName, when(e.reviewedAt))}</span>
        ) : null}
      </div>

      <div className="mt-2 space-y-0.5">
        {e.kind === "paper_invoice" ? (
          <>
            <Row label={L.f.supplier}>{`${d.supplierName ?? "—"}${supplierIdno ? ` · ${supplierIdno}` : ""}`}</Row>
            <Row label={L.f.amount}>{money(d.totalAmount)}</Row>
            <Row label={L.f.number}>{d.number ?? "—"}</Row>
            <Row label={L.f.date}>{day(d.issueDate)}</Row>
            <Row label={L.f.payment}>
              {d.payment === "card"
                ? L.paper.card
                : d.payment === "cash"
                  ? d.cashSource === "till"
                    ? L.paper.till
                    : d.cashSource === "owner"
                      ? L.paper.owner
                      : L.paper.staff(e.senderName)
                  : L.paper.unpaid}
            </Row>
          </>
        ) : e.kind === "client_paid" ? (
          <>
            <Row label={L.f.invoice}>{d.invoiceNumber ?? "—"}</Row>
            <Row label={L.f.client}>{`${d.buyerName ?? "—"}${d.buyerIdno ? ` · ${d.buyerIdno}` : ""}`}</Row>
            <Row label={L.f.amount}>{money(d.amount)}</Row>
            <Row label={L.f.payment}>{d.method ? L.method[d.method] : "—"}</Row>
            <Row label={L.f.bon}>{d.noBon ? <span className="font-medium text-amber-700">{L.noBon}</span> : L.bonPhoto}</Row>
          </>
        ) : e.kind === "purchase_paid" ? (
          <>
            <Row label={L.f.paidWith}>
              {d.paySource ? L.paySource[d.paySource] : "—"}
              {d.paySource === "own" ? ` (${e.senderName})` : ""}
            </Row>
            <Row label={L.f.supplier}>{`${d.supplierName ?? "—"}${supplierIdno ? ` · ${supplierIdno}` : ""}`}</Row>
            {d.noInvoice ? (
              <>
                <Row label={L.f.invoice}>{L.noInvoice}</Row>
                <Row label={L.f.number}>{d.number ?? "—"}</Row>
                <Row label={L.f.date}>{day(d.issueDate)}</Row>
              </>
            ) : (
              <Row label={L.f.invoice}>{`${d.invoiceNumber ?? "—"}${d.issueDate ? ` · ${day(d.issueDate)}` : ""}`}</Row>
            )}
            <Row label={L.f.amount}>{money(d.amount)}</Row>
            {d.paySource !== "transfer" ? <Row label={L.f.paidOn}>{day(d.paidDay)}</Row> : null}
            {d.askId ? <Row label="">{L.s2.fromAsk}</Row> : null}
            {d.confirmedByName ? <Row label="">{L.s2.confirmedBy(d.confirmedByName)}</Row> : null}
            {d.inPaymentOrder ? <Row label="">{P.inOrderDone(d.inPaymentOrder)}</Row> : null}
            {(d.cardLinks ?? []).map((l) => (
              <Row key={l.bankTransactionId} label="">
                {P.cardLinked(day(l.day), money(l.amount), l.merchant, money(l.cardAmount))}
              </Row>
            ))}
            {d.cardMarkedWithoutStatement ? <Row label="">{P.cardMarkedWithout}</Row> : null}
          </>
        ) : null}
      </div>

      {order ? (
        <p
          className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200"
          data-testid="tg-in-order"
        >
          {orderBlocks ? P.inOrderBlocked(order.documentNumber) : P.inOrderTransfer(order.documentNumber)}
        </p>
      ) : null}

      {e.photoKeys.length > 0 ? (
        <div className="mt-2">
          <PaperPhotoStrip keys={e.photoKeys} />
        </div>
      ) : null}

      {e.status === "pending" && e.bankPaid ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="tg-bank-paid">
          {P.bankPaid(money(e.bankPaid.amount), day(e.bankPaid.day))}
        </p>
      ) : null}
      {e.staleProcessing ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="tg-stale">
          {L.s2.staleProcessing}
        </p>
      ) : null}
      {e.status === "pending" && e.resultRef && (e.kind === "paper_invoice" || (e.kind === "purchase_paid" && d.noInvoice)) ? (
        <p className="mt-2 text-sm text-gray-700">
          {L.s2.paperEntered} ·{" "}
          <Link href={`${R.suppliersReview}/${encodeURIComponent(e.resultRef)}`} className="text-teal-700 underline-offset-2 hover:underline">
            {L.openInvoice}
          </Link>
        </p>
      ) : null}

      {e.rejectReason ? <p className="mt-2 text-sm text-rose-700">{L.rejectReason(e.rejectReason)}</p> : null}
      {e.error && e.status === "pending" && !order ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200">{L.lastError(e.error)}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {supplierIdno ? (
          <Link href={firmCardHref(supplierIdno, "suppliers")} className="text-xs text-teal-700 underline-offset-2 hover:underline">
            {L.openSupplier}
          </Link>
        ) : null}
        {e.kind === "client_paid" && d.buyerIdno ? (
          <Link href={firmCardHref(d.buyerIdno, "clients")} className="text-xs text-teal-700 underline-offset-2 hover:underline">
            {L.openClient}
          </Link>
        ) : null}
        {invoiceId ? (
          <Link href={`${R.suppliersReview}/${encodeURIComponent(invoiceId)}`} className="text-xs text-teal-700 underline-offset-2 hover:underline">
            {L.openInvoice}
          </Link>
        ) : null}
        {e.kind === "purchase_paid" && d.paySource === "transfer" && e.status === "confirmed" ? (
          <Link href={TO_PAY_TRANSFER} className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 underline-offset-2 hover:underline">
            <Landmark className="h-3.5 w-3.5" aria-hidden />
            {L.s2.toPay}
          </Link>
        ) : null}
        {canReview && e.status === "pending" ? (
          <span className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-10 gap-1.5 text-rose-700 hover:text-rose-800 md:h-9"
              disabled={busy !== null}
              onClick={() => {
                setRejectError(null);
                setRejectOpen(true);
              }}
            >
              <XIcon className="h-4 w-4" aria-hidden />
              {L.reject}
            </Button>
            {orderBlocks && order ? (
              <Button
                size="sm"
                variant="outline"
                className="h-10 gap-1.5 md:h-9"
                disabled={busy !== null}
                onClick={() => {
                  setReason(P.rejectInOrderReason(order.documentNumber));
                  setRejectError(null);
                  setRejectOpen(true);
                }}
              >
                <XIcon className="h-4 w-4" aria-hidden />
                {P.rejectInOrder}
              </Button>
            ) : (
              <Button
                size="sm"
                className="h-10 gap-1.5 md:h-9"
                disabled={busy !== null}
                onClick={() => (needsCard ? setCardOpen(true) : void confirm(false))}
              >
                {busy === "confirm" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                {L.confirm}
              </Button>
            )}
          </span>
        ) : null}
      </div>

      <AdminConfirmDialog
        open={rejectOpen}
        title={L.rejectTitle}
        description={L.rejectText}
        confirmLabel={L.reject}
        cancelLabel={L.cancel}
        busy={busy === "reject"}
        error={rejectError}
        initialFocus="cancel"
        onConfirm={() => void reject()}
        onClose={() => setRejectOpen(false)}
      >
        <textarea
          value={reason}
          onChange={(ev) => setReason(ev.target.value.slice(0, 500))}
          placeholder={L.rejectPlaceholder}
          rows={3}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-gray-500 focus:outline-none"
        />
      </AdminConfirmDialog>

      {cardOpen ? (
        <CardLinkDialog
          entryId={e.id}
          L={L}
          money={money}
          busy={busy === "confirm"}
          onConfirm={(card) => confirm(false, card)}
          onClose={() => setCardOpen(false)}
        />
      ) : null}

      <AdminConfirmDialog
        open={dups !== null}
        title={L.dupTitle}
        description={L.dupText}
        confirmLabel={L.dupSave}
        cancelLabel={L.cancel}
        confirmVariant="default"
        initialFocus="cancel"
        busy={busy === "confirm"}
        onConfirm={() => void confirm(true, lastCard)}
        onClose={() => setDups(null)}
      >
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-gray-700">
          {(dups ?? []).map((w) => (
            <li key={`${w.id}-${w.kind}`}>{L.dupLine(w.document, day(w.issueDate), money(w.total), w.source === "paper")}</li>
          ))}
        </ul>
      </AdminConfirmDialog>
    </article>
  );
}

/**
 * «Верно» on «Карта фирмы»: the card debits of the maib statement (±7 days, not linked yet) to link
 * the invoice to; none yet → «подтвердите позже»; «Отметить без выписки» = the old receipt mark, with a warning.
 */
function CardLinkDialog({
  entryId,
  L,
  money,
  busy,
  onConfirm,
  onClose,
}: {
  entryId: string;
  L: TelegramBookLabels;
  money: (n: number | null | undefined) => string;
  busy: boolean;
  onConfirm: (card: { debitIds?: string[]; withoutStatement?: boolean } | undefined) => Promise<boolean>;
  onClose: () => void;
}) {
  const P = L.pay;
  const { data, error } = useSWR<TgCardCandidates>(`${TELEGRAM_BOOK_API}/${encodeURIComponent(entryId)}/card-debits`, fetcher, {
    revalidateOnFocus: false,
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [without, setWithout] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);

  const list = data?.candidates ?? [];
  const sum = list.filter((c) => picked.includes(c.id)).reduce((t, c) => t + c.left, 0);
  const empty = !!data && !data.alreadyPaid && list.length === 0;

  if (without) {
    return (
      <AdminConfirmDialog
        open
        title={P.cardWithout}
        description={P.cardWithoutWarning}
        confirmLabel={P.cardWithoutConfirm}
        cancelLabel={L.cancel}
        confirmVariant="destructive"
        tone="warning"
        initialFocus="cancel"
        busy={busy}
        onConfirm={() => void onConfirm({ withoutStatement: true })}
        onClose={() => setWithout(false)}
      />
    );
  }

  return (
    <AdminConfirmDialog
      open
      title={P.cardTitle}
      description={
        data && !data.alreadyPaid ? P.cardText(data.invoice.document, money(data.invoice.left), day(data.window.from), day(data.window.to)) : ""
      }
      confirmLabel={empty ? P.cardLater : data?.alreadyPaid ? L.confirm : P.cardLink}
      cancelLabel={P.cardClose}
      confirmVariant="default"
      tone="neutral"
      icon={<CreditCard className="h-5 w-5" aria-hidden />}
      initialFocus="cancel"
      busy={busy}
      error={error ? L.offline : pickError}
      onConfirm={() => {
        if (!data) return;
        if (empty) return onClose();
        if (data.alreadyPaid) return void onConfirm(undefined);
        if (picked.length === 0) {
          setPickError(P.cardTitle);
          return;
        }
        setPickError(null);
        void onConfirm({ debitIds: picked });
      }}
      onClose={onClose}
    >
      <div className="space-y-2" data-testid="tg-card-picker">
        {!data && !error ? (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {P.cardLoading}
          </p>
        ) : null}
        {data?.alreadyPaid ? <p className="text-sm text-emerald-800">{P.cardAlreadyPaid}</p> : null}
        {data?.paper && !data.alreadyPaid ? <p className="text-xs text-gray-600">{P.cardPaperNote}</p> : null}
        {empty ? <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200">{P.cardEmpty}</p> : null}
        {list.length > 0 ? (
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {list.map((c) => {
              const on = picked.includes(c.id);
              return (
                <li key={c.id}>
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-sm",
                      on ? "border-teal-400 bg-teal-50" : "border-gray-200 hover:bg-gray-50",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4"
                      checked={on}
                      onChange={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-gray-900">{P.cardRow(day(c.day), money(c.amount), c.merchant)}</span>
                      <span className="block text-xs text-gray-500">
                        {c.left < c.amount ? P.cardLeft(money(c.left)) : null}
                        {c.left < c.amount && c.remember ? " · " : null}
                        {c.remember ? P.cardRemember : null}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}
        {picked.length > 0 && data ? <p className="text-xs text-gray-600">{P.cardPicked(money(sum), money(data.invoice.left))}</p> : null}
        {data && !data.alreadyPaid ? (
          <button type="button" className="text-xs text-gray-500 underline underline-offset-2 hover:text-gray-700" onClick={() => setWithout(true)}>
            {P.cardWithout}
          </button>
        ) : null}
      </div>
    </AdminConfirmDialog>
  );
}

interface WebhookState {
  connected: boolean;
  reachable: boolean;
  url?: string;
  expectedUrl: string;
  lastErrorMessage?: string | null;
  bot?: { username: string | null; canReadAllGroupMessages: boolean } | null;
}

function BotStatusBlock({ status, L }: { status: TgBotStatus; L: TelegramBookLabels }) {
  const B = L.bot;
  const ready = status.hasToken && status.hasSecret;
  const { data: hook, mutate } = useSWR<WebhookState>(ready ? `${TELEGRAM_BOOK_API}/webhook` : null, fetcher, {
    revalidateOnFocus: false,
  });
  const [busy, setBusy] = useState(false);
  const [menuBusy, setMenuBusy] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready || (hook && !hook.connected)) setOpen(true);
  }, [ready, hook]);

  async function connect() {
    setBusy(true);
    try {
      const res = await fetch(`${TELEGRAM_BOOK_API}/webhook`, { method: "POST", headers: { "x-no-error-toast": "1" } });
      const body = (await res.json().catch(() => null)) as { error?: string; menuWarnings?: string[] } | null;
      if (!res.ok) {
        toast.error(body?.error || L.offline);
        return;
      }
      toast.success(B.connected);
      if (body?.menuWarnings?.length) toast.warning(B.menuWarning(body.menuWarnings.join("; ")));
      void mutate();
    } catch {
      toast.error(L.offline);
    } finally {
      setBusy(false);
    }
  }

  /** «Обновить меню бота»: commands in Telegram «Menu» + the keyboard posted to the group. */
  async function refreshMenu() {
    setMenuBusy(true);
    try {
      const res = await fetch(`${TELEGRAM_BOOK_API}/menu`, { method: "POST", headers: { "x-no-error-toast": "1" } });
      const body = (await res.json().catch(() => null)) as { error?: string; groupPosted?: boolean | null } | null;
      if (!res.ok) {
        toast.error(body?.error || L.offline);
        return;
      }
      toast.success(body?.groupPosted ? B.menuRefreshedGroup : B.menuRefreshed);
    } catch {
      toast.error(L.offline);
    } finally {
      setMenuBusy(false);
    }
  }

  const yesNo = (v: boolean) => <span className={v ? "text-emerald-700" : "text-rose-700"}>{v ? B.yes : B.no}</span>;

  return (
    <section className="rounded-xl border border-gray-200 bg-gray-50/60 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Bot className="h-4 w-4 text-gray-600" aria-hidden />
        <h2 className="text-sm font-semibold text-gray-900">{B.title}</h2>
        {!ready ? <span className="text-sm text-rose-700">{B.notConnected}</span> : null}
        {ready ? (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-10 gap-1.5 md:h-8" disabled={menuBusy} onClick={() => void refreshMenu()}>
              {menuBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LayoutGrid className="h-4 w-4" aria-hidden />}
              {B.refreshMenu}
            </Button>
            <Button size="sm" variant="outline" className="h-10 gap-1.5 md:h-8" disabled={busy} onClick={() => void connect()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
              {B.connect}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
        <div>
          <span className="text-gray-500">{B.token}: </span>
          {yesNo(status.hasToken)}
        </div>
        <div>
          <span className="text-gray-500">{B.secret}: </span>
          {yesNo(status.hasSecret)}
        </div>
        {ready ? (
          <div className="sm:col-span-2">
            <span className="text-gray-500">{B.webhook}: </span>
            {!hook ? (
              "…"
            ) : !hook.reachable ? (
              <span className="text-amber-700">{B.webhookUnknown}</span>
            ) : hook.connected ? (
              <span className="text-emerald-700">{B.webhookOk}</span>
            ) : hook.url ? (
              <span className="text-amber-700">{B.webhookOther(hook.url)}</span>
            ) : (
              <span className="text-rose-700">{B.webhookNone}</span>
            )}
            {hook?.lastErrorMessage ? <span className="block text-xs text-amber-700">{B.webhookError(hook.lastErrorMessage)}</span> : null}
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <span className="text-gray-500">{B.group}: </span>
          {status.groupChatId ? (
            <span className="text-emerald-700">{status.groupChatId}</span>
          ) : (
            <span className="text-gray-600">{B.groupNone}</span>
          )}
          {status.groupMigratedTo ? (
            <span className="mt-1 block rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="tg-group-migrated">
              {B.groupMigrated(status.groupMigratedTo)}
            </span>
          ) : null}
        </div>
        {ready && hook ? (
          <div className="sm:col-span-2">
            <span className="text-gray-500">{B.readsGroup}: </span>
            {!hook.bot ? (
              <span className="text-amber-700">{B.readsUnknown}</span>
            ) : hook.bot.canReadAllGroupMessages ? (
              <span className="text-emerald-700">{B.readsYes}</span>
            ) : (
              <span className="text-rose-700">{B.readsNo}</span>
            )}
            {hook.bot?.username ? <span className="text-gray-400"> (@{hook.bot.username})</span> : null}
            {hook.bot && !hook.bot.canReadAllGroupMessages ? (
              <span className="block text-xs text-amber-700">{B.privacyHint}</span>
            ) : null}
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <span className="text-gray-500">{B.users}: </span>
          {status.users.length === 0 ? (
            <span className="text-rose-700">{B.usersEmpty}</span>
          ) : (
            status.users.map((u, i) => (
              <span key={u.id}>
                {i > 0 ? ", " : ""}
                {u.name} <span className="text-gray-400">({u.id})</span>
                {u.owner ? <span className="text-gray-500"> — {B.owner}</span> : null}
              </span>
            ))
          )}
        </div>
      </div>
      <details className="mt-2" open={open} onToggle={(ev) => setOpen((ev.currentTarget as HTMLDetailsElement).open)}>
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium text-gray-700 md:min-h-0">{B.stepsTitle}</summary>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600">
          {B.steps.map((s) => (
            <li key={s} className="break-words">
              {s}
            </li>
          ))}
        </ol>
      </details>
      <details className="mt-1">
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium text-gray-700 md:min-h-0">{B.groupStepsTitle}</summary>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600">
          {B.groupSteps.map((s) => (
            <li key={s} className="break-words">
              {s}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

/** «Ждут фактуру»: a «🛒 Купил» note (who, supplier, how paid, day, photos) + «Отменить» / paper invoice. */
function NoteCard({ e, L, canReview, onChanged }: { e: TgEntryDto; L: TelegramBookLabels; canReview: boolean; onChanged: () => void }) {
  const d = e.data;
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);

  async function cancel() {
    setBusy(true);
    const ok = await act(`${TELEGRAM_BOOK_API}/${encodeURIComponent(e.id)}/cancel`, "POST", undefined, L.offline);
    setBusy(false);
    if (!ok) return onChanged();
    setAsk(false);
    toast.success(L.s2.noteCancelled);
    onChanged();
  }

  async function linked(invoiceId: string) {
    const ok = await act(`${TELEGRAM_BOOK_API}/${encodeURIComponent(e.id)}/link`, "POST", { purchaseInvoiceId: invoiceId }, L.offline);
    if (ok) toast.success(L.s2.noteLinked);
    onChanged();
  }

  return (
    <article className="rounded-xl border border-violet-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1", KIND_CHIP.purchase_note)}>
          {L.kinds.purchase_note}
        </span>
        <span className="text-xs text-gray-500">{L.s2.noteLine(e.senderName, when(e.submittedAt ?? e.createdAt))}</span>
      </div>
      <div className="mt-2 space-y-0.5">
        <Row label={L.f.supplier}>{`${d.supplierName ?? "—"}${d.supplierIdno ? ` · ${d.supplierIdno}` : ""}`}</Row>
        <Row label={L.f.paidWith}>
          {d.paySource ? L.paySource[d.paySource] : "—"}
          {d.paySource === "own" ? ` (${e.senderName})` : ""}
        </Row>
        <Row label={L.f.paidOn}>{day(d.paidDay)}</Row>
        {e.photoKeys.length === 0 && d.paySource !== "transfer" ? <Row label={L.f.photos}>{L.s2.noPhoto}</Row> : null}
      </div>
      {e.photoKeys.length > 0 ? (
        <div className="mt-2">
          <PaperPhotoStrip keys={e.photoKeys} />
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {d.supplierIdno ? (
          <Link href={firmCardHref(d.supplierIdno, "suppliers")} className="text-xs text-teal-700 underline-offset-2 hover:underline">
            {L.openSupplier}
          </Link>
        ) : null}
        {canReview ? (
          <span className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-10 gap-1.5 text-rose-700 hover:text-rose-800 md:h-9"
              disabled={busy}
              onClick={() => setAsk(true)}
            >
              <XIcon className="h-4 w-4" aria-hidden />
              {L.s2.cancelNote}
            </Button>
            {d.supplierIdno ? (
              <AddPaperInvoiceButton
                supplier={{ idno: d.supplierIdno, name: d.supplierName ?? d.supplierIdno }}
                onSaved={(inv) => void linked(inv.id)}
                preparePhotos={e.photoKeys.length > 0 ? () => notePhotos(e.id) : undefined}
              />
            ) : null}
          </span>
        ) : null}
      </div>
      <AdminConfirmDialog
        open={ask}
        title={L.s2.cancelNoteTitle}
        description={L.s2.cancelNoteText}
        confirmLabel={L.s2.cancelNote}
        cancelLabel={L.cancel}
        busy={busy}
        initialFocus="cancel"
        onConfirm={() => void cancel()}
        onClose={() => setAsk(false)}
      />
    </article>
  );
}

/** «Вопросы бота по новым фактурам»: an open question (read-only) + «Закрыть» (super admin). */
function AskCard({
  e,
  L,
  money,
  canReview,
  onChanged,
}: {
  e: TgEntryDto;
  L: TelegramBookLabels;
  money: (n: number | null | undefined) => string;
  canReview: boolean;
  onChanged: () => void;
}) {
  const d = e.data;
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);

  async function close() {
    setBusy(true);
    const ok = await act(`${TELEGRAM_BOOK_API}/${encodeURIComponent(e.id)}/cancel`, "POST", undefined, L.offline);
    setBusy(false);
    if (!ok) return onChanged();
    setAsk(false);
    toast.success(L.s2.askClosed);
    onChanged();
  }

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1", KIND_CHIP.invoice_ask)}>
          {L.kinds.invoice_ask}
        </span>
        <span className="text-xs text-gray-500">{when(e.submittedAt ?? e.createdAt)}</span>
        {d.answeringName ? <span className="text-xs font-medium text-amber-700">{L.s2.askAnswering(d.answeringName)}</span> : null}
      </div>
      <div className="mt-2 space-y-0.5">
        <Row label={L.f.supplier}>{`${d.supplierName ?? "—"}${d.supplierIdno ? ` · ${d.supplierIdno}` : ""}`}</Row>
        <Row label={L.f.invoice}>{`${d.invoiceNumber ?? "—"}${d.issueDate ? ` · ${day(d.issueDate)}` : ""}`}</Row>
        <Row label={L.f.amount}>{money(d.amount)}</Row>
        {d.noteId && !d.noteRejected ? <Row label="">{L.s2.askNote}</Row> : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {d.purchaseInvoiceId ? (
          <Link
            href={`${R.suppliersReview}/${encodeURIComponent(d.purchaseInvoiceId)}`}
            className="text-xs text-teal-700 underline-offset-2 hover:underline"
          >
            {L.openInvoice}
          </Link>
        ) : null}
        {canReview ? (
          <Button size="sm" variant="outline" className="ml-auto h-10 gap-1.5 md:h-9" disabled={busy} onClick={() => setAsk(true)}>
            <XIcon className="h-4 w-4" aria-hidden />
            {L.s2.closeAsk}
          </Button>
        ) : null}
      </div>
      <AdminConfirmDialog
        open={ask}
        title={L.s2.closeAskTitle}
        description={L.s2.closeAskText}
        confirmLabel={L.s2.closeAsk}
        cancelLabel={L.cancel}
        busy={busy}
        initialFocus="cancel"
        onConfirm={() => void close()}
        onClose={() => setAsk(false)}
      />
    </article>
  );
}

/** The note's photos as keys the paper invoice form can use (copied under paper-invoices/<idno>/ when needed). */
async function notePhotos(id: string): Promise<string[]> {
  const res = await fetch(`${TELEGRAM_BOOK_API}/${encodeURIComponent(id)}/paper-photos`, {
    method: "POST",
    headers: { "x-no-error-toast": "1" },
  });
  if (!res.ok) throw new Error("photos");
  const body = (await res.json().catch(() => null)) as { photoKeys?: unknown } | null;
  return Array.isArray(body?.photoKeys) ? body.photoKeys.filter((k): k is string => typeof k === "string") : [];
}

/** «Ждут вопроса»: new invoices the bot has not asked about yet (it asks 10 per run). */
function WaitingAsks({
  waiting,
  L,
  money,
}: {
  waiting: NonNullable<TgListResponse["asksWaiting"]>;
  L: TelegramBookLabels;
  money: (n: number | null | undefined) => string;
}) {
  const more = waiting.total - waiting.invoices.length;
  return (
    <div className="rounded-xl border border-dashed border-gray-300 bg-white p-3 text-sm" data-testid="tg-asks-waiting">
      <p className="font-medium text-gray-900">{L.s2.asksWaiting(waiting.total)}</p>
      <p className="text-xs text-gray-500">{L.s2.asksWaitingHint}</p>
      <ul className="mt-1.5 space-y-0.5">
        {waiting.invoices.map((i) => (
          <li key={i.id} className="flex flex-wrap gap-x-2">
            <Link href={`${R.suppliersReview}/${encodeURIComponent(i.id)}`} className="text-teal-700 underline-offset-2 hover:underline">
              {i.document}
            </Link>
            <span className="text-gray-700">{i.supplierName ?? i.supplierIdno}</span>
            <span className="text-gray-500">
              {money(i.amount)} · {day(i.issueDate)}
            </span>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="mt-1 text-xs text-gray-500">{L.s2.asksWaitingMore(more)}</p> : null}
    </div>
  );
}

/** «Не спрашивать про поставщиков» + «Снова спрашивать» (super admin). */
function MutesBlock({ mutes, L, canReview, onChanged }: { mutes: TgMuteDto[]; L: TelegramBookLabels; canReview: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function unmute(idno: string) {
    setBusy(idno);
    const ok = await act(`${TELEGRAM_BOOK_API}/mutes/${encodeURIComponent(idno)}`, "DELETE", undefined, L.offline);
    setBusy(null);
    if (ok) toast.success(L.s2.unmuted);
    onChanged();
  }
  return (
    <section className="space-y-2" data-testid="tg-mutes">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
        {L.s2.mutesTitle} <span className="text-gray-900">· {mutes.length}</span>
      </h2>
      <p className="text-xs text-gray-500">{L.s2.mutesHint}</p>
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {mutes.map((m) => (
          <li key={m.supplierIdno} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <Link href={firmCardHref(m.supplierIdno, "suppliers")} className="font-medium text-gray-900 hover:underline">
                {m.supplierName ?? m.supplierIdno}
              </Link>
              <span className="block text-xs text-gray-500">
                {m.supplierIdno} · {L.s2.muteMode[m.mode]} · {L.s2.mutedBy(m.createdByName, when(m.createdAt))}
              </span>
            </span>
            {canReview ? (
              <Button
                size="sm"
                variant="outline"
                className="h-10 md:h-8"
                disabled={busy !== null}
                onClick={() => void unmute(m.supplierIdno)}
              >
                {busy === m.supplierIdno ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : null}
                {L.s2.unmute}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
