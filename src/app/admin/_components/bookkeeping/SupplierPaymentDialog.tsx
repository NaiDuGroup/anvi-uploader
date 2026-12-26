"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ExternalLink, HelpCircle, Landmark, Loader2, RotateCcw, X as XIcon, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";
import type { PaymentPlan, PaymentPlanRow, PaymentRowChoice } from "@/lib/bookkeeping/supplierPayments";
import type { CreatePaymentsResult, PaymentReviewResponse } from "@/lib/bookkeeping/supplierPaymentsLoad";
import type { SupplierPaymentLabels } from "@/lib/bookkeeping/supplierPaymentLabels";
import { checkTransferText, disallowedChars, PURPOSE_MAX } from "@/lib/maibApi/transferText";
import { newSubmitId } from "@/lib/orderSubmit/submitIds";
import { cn } from "@/lib/utils";
import { docDate } from "./PurchaseReviewPageClient";

const REVIEW_API = "/api/admin/bookkeeping/supplier-payments/review";
const CREATE_API = "/api/admin/bookkeeping/supplier-payments";
const MAIB_URL = "https://business.maib.md";

type Step = "review" | "confirm" | "result";
type Choice = { purpose: string; paymentType: "NORMAL" | "URGENT"; paymentDate: string; amountMode: "invoices" | "balance" };

const subscribeNoop = () => () => {};

/**
 * «Создать платёжки в maib»: review (one row per supplier, server amounts,
 * editable purpose / type / date) → confirm («деньги не уйдут, пока вы их не
 * подпишете») → result per supplier. The browser only sends invoice ids and
 * choices; the server recomputes the rest.
 */
export function SupplierPaymentDialog({
  open,
  invoiceIds,
  payAgainIds = [],
  L,
  money,
  onClose,
}: {
  open: boolean;
  invoiceIds: string[];
  /** «Оплатить ещё раз»: invoices «похоже, уже оплачена» chosen on purpose (the server blocks the others). */
  payAgainIds?: string[];
  L: SupplierPaymentLabels;
  money: (n: number) => string;
  /** `changed`: orders were created (reload the page, clear the selection). */
  onClose: (changed: boolean) => void;
}) {
  const R = L.review;
  const [step, setStep] = useState<Step>("review");
  const [ids, setIds] = useState<string[]>(invoiceIds);
  const [review, setReview] = useState<PaymentReviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CreatePaymentsResult | null>(null);
  const submitIdRef = useRef<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const canPortal = useSyncExternalStore(subscribeNoop, () => true, () => false);

  useDialogFocus(cardRef, { open, busy });
  useEscapeToClose(() => close(), { topMost: true, disabled: busy, active: open });
  useBodyScrollLock(open);

  const choiceList = useCallback(
    (c: Record<string, Choice>): PaymentRowChoice[] =>
      Object.entries(c).map(([idno, v]) => ({ idno, purpose: v.purpose, paymentType: v.paymentType, paymentDate: v.paymentDate, amountMode: v.amountMode })),
    [],
  );

  const load = useCallback(
    async (list: string[], c: Record<string, Choice>, keepError = false) => {
      setLoading(true);
      if (!keepError) setError(null);
      try {
        const res = await fetch(REVIEW_API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ invoiceIds: list, choices: choiceList(c), payAgain: payAgainIds.filter((id) => list.includes(id)) }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as PaymentReviewResponse;
        setReview(data);
        setChoices((cur) => {
          const next: Record<string, Choice> = {};
          for (const r of data.plan.rows) {
            next[r.idno] = cur[r.idno] ?? { purpose: r.purpose, paymentType: r.paymentType, paymentDate: r.paymentDate, amountMode: r.amountMode };
          }
          return next;
        });
      } catch {
        setError(L.error);
      } finally {
        setLoading(false);
      }
    },
    [L.error, choiceList, payAgainIds],
  );

  useEffect(() => {
    if (!open) return;
    setStep("review");
    setIds(invoiceIds);
    setChoices({});
    setResult(null);
    setReview(null);
    submitIdRef.current = null;
    void load(invoiceIds, {});
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    if (busy) return;
    onClose(result !== null && result.orders.length > 0);
  }

  const rows = useMemo(() => review?.plan.rows ?? [], [review]);
  // Live checks of what the user typed (the server checks again on «Создать»).
  const local = useMemo(() => {
    const out: Record<string, { problems: string[]; bad: string[]; chars: number }> = {};
    for (const r of rows) {
      const c = choices[r.idno];
      const text = (c?.purpose ?? r.purpose).replace(/\s+/g, " ").trim();
      out[r.idno] = { problems: checkTransferText(text, PURPOSE_MAX), bad: disallowedChars(text), chars: Array.from(text).length };
    }
    return out;
  }, [rows, choices]);
  const blocked =
    !review ||
    loading ||
    rows.length === 0 ||
    review.plan.unknownInvoiceIds.length > 0 ||
    rows.some((r) => r.warnings.some((w) => w.blocking) || (local[r.idno]?.problems.length ?? 0) > 0 || (choices[r.idno]?.paymentDate ?? "") < (review?.today ?? ""));
  const total = rows.reduce((t, r) => t + Math.round(r.amount * 100), 0) / 100;

  function setChoice(idno: string, patch: Partial<Choice>, reload = false) {
    const next = { ...choices, [idno]: { ...choices[idno]!, ...patch } };
    setChoices(next);
    if (reload) void load(ids, next);
  }

  function removeRow(r: PaymentPlanRow) {
    const drop = new Set(r.invoices.map((i) => i.id));
    const list = ids.filter((id) => !drop.has(id));
    const next = { ...choices };
    delete next[r.idno];
    setIds(list);
    setChoices(next);
    if (list.length === 0) onClose(false);
    else void load(list, next);
  }

  async function create() {
    if (!submitIdRef.current) submitIdRef.current = newSubmitId();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(CREATE_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submitId: submitIdRef.current,
          invoiceIds: ids,
          choices: choiceList(choices),
          payAgain: payAgainIds.filter((id) => ids.includes(id)),
        }),
      });
      const data = (await res.json().catch(() => null)) as (CreatePaymentsResult & { error?: string; plan?: PaymentPlan; documents?: string[] }) | null;
      if (res.ok && data && Array.isArray(data.orders)) {
        setResult(data);
        setStep("result");
        return;
      }
      if (res.status >= 500 || !data) {
        // The server may have created (some) orders: keep the submit id — pressing «Создать»
        // again replays the same batch and never creates a second one.
        setError(L.confirm.serverError);
        return;
      }
      // Refused before anything was created: back to the review with fresh numbers and a new submit id.
      submitIdRef.current = null;
      if (data.error === "in_order" && data.documents) setError(R.inOrderDocs(data.documents.join(", ")));
      else if (data.error === "not_configured") setError(L.notConfigured);
      else setError(L.error);
      setStep("review");
      void load(ids, choices, true);
    } catch {
      // No answer: the same submit id is kept, so pressing «Создать» again cannot create twice.
      setError(L.error);
    } finally {
      setBusy(false);
    }
  }

  if (!open || !canPortal) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal aria-labelledby="sp-title">
      <div
        ref={cardRef}
        className="relative flex max-h-[100dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-gray-200 bg-white shadow-xl sm:max-h-[90vh] sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 id="sp-title" className="flex items-center gap-2 text-lg font-semibold text-gray-900">
              <Landmark className="h-5 w-5 shrink-0 text-gray-500" aria-hidden />
              {step === "review" ? R.title : step === "confirm" ? L.confirm.title : L.result.title}
            </h2>
            {step === "review" ? <p className="mt-0.5 text-sm text-gray-500">{R.intro}</p> : null}
          </div>
          <button
            type="button"
            className="-mr-1 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40"
            onClick={close}
            disabled={busy}
            aria-label={R.cancel}
          >
            <XIcon className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4">
          {error ? (
            <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100">
              {error}
            </p>
          ) : null}

          {step === "review" ? (
            !review ? (
              <p className="flex items-center gap-2 py-10 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {R.loading}
              </p>
            ) : (
              <div className={cn("space-y-3", loading && "opacity-60")}>
                {review.plan.unknownInvoiceIds.length > 0 ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{R.unknownInvoices(review.plan.unknownInvoiceIds.length)}</p>
                ) : null}
                {rows.map((r) => (
                  <ReviewRow
                    key={r.idno}
                    r={r}
                    c={choices[r.idno]}
                    today={review.today}
                    local={local[r.idno]}
                    L={L}
                    money={money}
                    onChange={(patch, reload) => setChoice(r.idno, patch, reload)}
                    onRemove={() => removeRow(r)}
                    onBicSaved={() => void load(ids, choices)}
                    canRemove={rows.length > 1}
                  />
                ))}
              </div>
            )
          ) : null}

          {step === "confirm" ? (
            <div className="space-y-3 py-1">
              <div className="flex gap-3 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-100">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
                <div className="text-sm text-gray-800">
                  <p className="font-medium">{L.confirm.text(rows.length, money(total))}</p>
                  <p className="mt-1 font-semibold text-emerald-800">{L.confirm.noMoney}</p>
                  {review?.sourceIban ? <p className="mt-1 text-gray-600">{L.confirm.from(review.sourceIban)}</p> : null}
                </div>
              </div>
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                {rows.map((r) => (
                  <li key={r.idno} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block break-words font-medium text-gray-900">{r.name}</span>
                      <span className="block break-all text-xs text-gray-500">
                        {r.iban} · {r.bic} · {choices[r.idno]?.paymentType === "URGENT" ? R.urgent : R.normal} · {docDate(choices[r.idno]?.paymentDate ?? r.paymentDate)}
                      </span>
                      <span className="block break-words text-xs text-gray-500">{choices[r.idno]?.purpose ?? r.purpose}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-gray-900">{money(r.amount)}</span>
                  </li>
                ))}
              </ul>
              {busy ? (
                <p className="flex items-center gap-2 text-sm text-gray-600">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {L.confirm.creating}
                </p>
              ) : null}
            </div>
          ) : null}

          {step === "result" && result ? (
            <div className="space-y-3">
              <p className="text-sm font-medium text-gray-800">
                {L.result.summary(
                  result.orders.filter((o) => o.instructionId).length,
                  result.orders.filter((o) => !o.instructionId).length,
                )}
              </p>
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                {result.orders.map((o) => {
                  const ok = Boolean(o.instructionId);
                  const unknown = o.status === "send_unknown";
                  return (
                    <li key={o.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                      {ok ? (
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-label={L.result.ok} />
                      ) : unknown ? (
                        <HelpCircle className="mt-0.5 h-5 w-5 shrink-0 text-orange-600" aria-label={L.result.unknown} />
                      ) : (
                        <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-label={L.result.failed} />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-medium text-gray-900">{o.name}</span>
                        <span className={cn("block text-xs", ok ? "text-emerald-700" : unknown ? "text-orange-800" : "text-rose-700")}>
                          {ok ? `${L.result.ok} · maib ${o.instructionId}` : unknown ? L.result.unknownHint : o.error ?? L.result.failed}
                        </span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{money(o.amount)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          {step === "review" ? (
            <>
              <span className="text-sm text-gray-600">
                {review ? <span className="font-semibold text-gray-900">{R.total(rows.length, money(total))}</span> : null}
                {review && blocked && !loading ? <span className="mt-0.5 block text-xs text-rose-700">{R.blockedNote}</span> : null}
              </span>
              <span className="grid grid-cols-2 gap-2 sm:flex">
                <Button variant="outline" size="sm" className="min-h-10 md:min-h-9" onClick={close}>
                  {R.cancel}
                </Button>
                <Button size="sm" className="min-h-10 md:min-h-9" disabled={blocked} onClick={() => setStep("confirm")}>
                  {R.next}
                </Button>
              </span>
            </>
          ) : null}
          {step === "confirm" ? (
            <>
              <span />
              <span className="grid grid-cols-2 gap-2 sm:flex">
                <Button variant="outline" size="sm" className="min-h-10 md:min-h-9" onClick={() => setStep("review")} disabled={busy}>
                  {L.confirm.back}
                </Button>
                <Button size="sm" className="min-h-10 gap-2 md:min-h-9" onClick={() => void create()} disabled={busy} data-testid="sp-create">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {L.confirm.create}
                </Button>
              </span>
            </>
          ) : null}
          {step === "result" ? (
            <>
              <a
                href={MAIB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:underline"
              >
                {L.result.openMaib}
                <ExternalLink className="h-4 w-4" aria-hidden />
              </a>
              <span className="grid grid-cols-2 gap-2 sm:flex">
                <Button variant="outline" size="sm" className="min-h-10 md:min-h-9" asChild>
                  <Link href={BOOKKEEPING_ROUTES.suppliersOrders}>{L.result.goList}</Link>
                </Button>
                <Button size="sm" className="min-h-10 md:min-h-9" onClick={close}>
                  {L.result.close}
                </Button>
              </span>
            </>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ReviewRow({
  r,
  c,
  today,
  local,
  L,
  money,
  onChange,
  onRemove,
  onBicSaved,
  canRemove,
}: {
  r: PaymentPlanRow;
  c: Choice | undefined;
  today: string;
  local: { problems: string[]; bad: string[]; chars: number } | undefined;
  L: SupplierPaymentLabels;
  money: (n: number) => string;
  onChange: (patch: Partial<Choice>, reload?: boolean) => void;
  onRemove: () => void;
  onBicSaved: () => void;
  canRemove: boolean;
}) {
  const R = L.review;
  const [bic, setBic] = useState("");
  const [savingBic, setSavingBic] = useState(false);
  const purpose = c?.purpose ?? r.purpose;
  const date = c?.paymentDate ?? r.paymentDate;
  const warnings = [...r.warnings];
  if (date < today && !warnings.some((w) => w.code === "past_date")) warnings.push({ code: "past_date", blocking: true });
  const hasBlocking = warnings.some((w) => w.blocking) || (local?.problems.length ?? 0) > 0;

  async function saveBic() {
    const v = bic.trim().toUpperCase();
    if (!/^[A-Z]{4}MD[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v)) {
      toast.error(R.bicInvalid);
      return;
    }
    setSavingBic(true);
    try {
      const res = await fetch(`/api/admin/bookkeeping/supplier-bank/${encodeURIComponent(r.idno)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bic: v }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(R.bicSaved);
      onBicSaved();
    } catch {
      toast.error(L.error);
    } finally {
      setSavingBic(false);
    }
  }

  return (
    <section className={cn("rounded-xl border bg-white p-3 shadow-sm", hasBlocking ? "border-rose-200" : "border-gray-200")}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 text-sm">
          <div className="break-words font-semibold text-gray-900">{r.name}</div>
          <div className="mt-0.5 grid gap-x-4 gap-y-0.5 text-xs text-gray-600 sm:grid-cols-2">
            <span>
              {R.idno}: <span className="tabular-nums text-gray-800">{r.idno}</span>
            </span>
            <span className="break-all">
              {R.iban}: <span className="text-gray-800">{r.iban ?? "—"}</span>
            </span>
            <span className="break-words">
              {R.bank}: <span className="text-gray-800">{r.bankName ?? "—"}</span>
            </span>
            <span>
              {R.bic}: <span className="font-medium text-gray-800">{r.bic ?? "—"}</span>
              {r.bicSource ? <span className="text-gray-400"> · {R.bicFrom[r.bicSource]}</span> : null}
            </span>
          </div>
          <div className="mt-1 text-xs text-gray-500">
            {R.invoices(r.invoices.length)}: {r.invoices.map((i) => `${i.document} · ${money(i.amount)}`).join(", ")}
          </div>
        </div>
        <div className="flex shrink-0 items-start justify-between gap-2 sm:flex-col sm:items-end">
          <span className="whitespace-nowrap text-lg font-semibold tabular-nums text-gray-900">{money(r.amount)}</span>
          {canRemove ? (
            <Button variant="ghost" size="sm" className="h-8 px-2 text-gray-500" onClick={onRemove}>
              <XIcon className="mr-1 h-4 w-4" aria-hidden />
              {R.remove}
            </Button>
          ) : null}
        </div>
      </div>

      {warnings.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {warnings.map((w) => (
            <li
              key={w.code}
              className={cn(
                "flex items-start gap-1.5 rounded-lg px-2 py-1 text-xs",
                w.blocking ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900",
              )}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                {w.code === "owed_less" && w.owed !== undefined && w.selected !== undefined
                  ? R.owedLess(money(w.owed), money(w.selected))
                  : w.code === "prepaid"
                    ? (w.advance ?? 0) > 0.005
                      ? R.prepaidAdvance(money(w.advance ?? 0))
                      : R.prepaidZero
                  : w.code === "covered" && (w.advance ?? 0) > 0.005 && w.documents
                    ? R.coveredAdvance(money(w.advance ?? 0), w.documents.join(", "))
                  : w.code === "in_order" && w.documents
                    ? R.inOrderDocs(w.documents.join(", "))
                  : w.code === "seems_paid" && w.documents
                    ? R.seemsPaidDocs(w.documents.join(", "))
                  : w.code === "seems_paid_again" && w.documents
                    ? R.seemsPaidAgainDocs(w.documents.join(", "))
                    : R.warnings[w.code]}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {!r.prepaid && !r.covered && r.warnings.some((w) => w.code === "owed_less") ? (
        <div className="mt-2 grid grid-cols-2 rounded-lg bg-gray-100 p-1 text-xs sm:inline-grid">
          {(["invoices", "balance"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={(c?.amountMode ?? r.amountMode) === m}
              onClick={() => onChange({ amountMode: m }, true)}
              className={cn(
                "min-h-9 rounded-md px-3 py-1 font-medium md:min-h-0",
                (c?.amountMode ?? r.amountMode) === m ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
              )}
            >
              {m === "invoices" ? R.byInvoices(money(r.invoicesAmount)) : R.byBalance(money(Math.min(r.available, r.invoicesAmount)))}
            </button>
          ))}
        </div>
      ) : null}

      {r.warnings.some((w) => w.code === "bic_unknown") ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            value={bic}
            onChange={(e) => setBic(e.target.value.toUpperCase())}
            placeholder="XXXXMD2X"
            maxLength={11}
            className="h-10 w-40 uppercase md:h-8"
            aria-label={R.bicEdit}
          />
          <Button size="sm" variant="outline" className="min-h-10 md:h-8 md:min-h-0" onClick={() => void saveBic()} disabled={savingBic}>
            {R.bicSave}
          </Button>
        </div>
      ) : null}

      <div className="mt-3 grid gap-2 lg:grid-cols-[1fr_auto_auto]">
        <label className="block min-w-0 text-xs font-medium text-gray-600">
          <span className="flex items-center justify-between gap-2">
            <span>{R.purpose}</span>
            <span className={cn("tabular-nums", (local?.chars ?? 0) > PURPOSE_MAX ? "text-rose-700" : "text-gray-400")}>
              {R.chars(local?.chars ?? 0, PURPOSE_MAX)}
            </span>
          </span>
          <textarea
            value={purpose}
            onChange={(e) => onChange({ purpose: e.target.value })}
            rows={3}
            className={cn(
              "mt-1 w-full resize-y rounded-lg border px-2.5 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gold/40",
              (local?.problems.length ?? 0) > 0 ? "border-rose-300" : "border-gray-200",
            )}
          />
          {local && local.bad.length > 0 ? <span className="mt-0.5 block text-rose-700">{R.badChars(local.bad.join(" "))}</span> : null}
          {local?.problems.includes("too_long") ? <span className="mt-0.5 block text-rose-700">{R.tooLong}</span> : null}
          {local?.problems.includes("empty") ? <span className="mt-0.5 block text-rose-700">{R.empty}</span> : null}
          {purpose !== r.defaultPurpose ? (
            <button type="button" className="mt-0.5 inline-flex items-center gap-1 text-sky-700 hover:underline" onClick={() => onChange({ purpose: r.defaultPurpose })}>
              <RotateCcw className="h-3 w-3" aria-hidden />
              {R.purposeReset}
            </button>
          ) : null}
        </label>
        <div className="text-xs font-medium text-gray-600">
          <span className="block">{R.type}</span>
          <div className="mt-1 grid grid-cols-2 rounded-lg bg-gray-100 p-1">
            {(["NORMAL", "URGENT"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={(c?.paymentType ?? r.paymentType) === t}
                onClick={() => onChange({ paymentType: t })}
                className={cn(
                  "min-h-9 rounded-md px-3 py-1 md:min-h-0",
                  (c?.paymentType ?? r.paymentType) === t ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
                )}
              >
                {t === "NORMAL" ? R.normal : R.urgent}
              </button>
            ))}
          </div>
        </div>
        <label className="block text-xs font-medium text-gray-600">
          {R.date}
          <Input
            type="date"
            min={today}
            value={date}
            onChange={(e) => onChange({ paymentDate: e.target.value })}
            className="mt-1 h-10 w-full md:h-9 lg:w-40"
          />
        </label>
      </div>
    </section>
  );
}
