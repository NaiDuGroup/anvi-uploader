"use client";

import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import type { AccountantQuestionLabels } from "@/lib/accountantQuestions/labels";
import type { AccountantQuestionDto } from "@/lib/accountantQuestions/types";
import { QUESTIONS_API, revalidateQuestions, sendJson } from "./questionsApi";

export const TEXTAREA_CLASS =
  "w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-base shadow-sm focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/20 sm:text-sm";

/** Bottom sheet on phones, centred modal from `sm`. */
export function QuestionSheet({
  open,
  title,
  closeLabel,
  busy,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  closeLabel: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  useBodyScrollLock(open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal aria-label={title}>
      <button
        type="button"
        className="absolute inset-0 cursor-default touch-none bg-black/40"
        aria-label={closeLabel}
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div className="relative z-10 flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-gray-200 bg-white shadow-xl sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <h2 className="min-w-0 truncate text-base font-semibold text-gray-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
            aria-label={closeLabel}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
        <div className="flex flex-col-reverse gap-2 border-t border-gray-100 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
          {footer}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-gray-500">{hint}</span> : null}
    </label>
  );
}

export interface QuestionPrefill {
  counterpartyIdno?: string | null;
  counterpartyName?: string | null;
  amount?: number | null;
  bankTransactionId?: string | null;
  fiscalInvoiceId?: string | null;
  purchaseInvoiceId?: string | null;
  /** Drafted texts (e.g. from «Взаиморасчёты → Проверить»); the owner edits them before sending. */
  title?: string | null;
  situation?: string | null;
  question?: string | null;
}

/** Create (with `prefill`) or edit (`question`) a question — owner side. Mounted only while open. */
export function QuestionFormDialog(props: {
  open: boolean;
  L: AccountantQuestionLabels;
  question?: AccountantQuestionDto | null;
  prefill?: QuestionPrefill;
  onClose: () => void;
  onSaved?: (q: AccountantQuestionDto) => void;
}) {
  return props.open ? <QuestionForm {...props} /> : null;
}

function QuestionForm({
  L,
  question,
  prefill,
  onClose,
  onSaved,
}: {
  L: AccountantQuestionLabels;
  question?: AccountantQuestionDto | null;
  prefill?: QuestionPrefill;
  onClose: () => void;
  onSaved?: (q: AccountantQuestionDto) => void;
}) {
  const F = L.form;
  const src = question ?? null;
  const initialAmount = src ? src.amount : (prefill?.amount ?? null);
  const [title, setTitle] = useState(src?.title ?? prefill?.title ?? "");
  const [situation, setSituation] = useState(src?.situation ?? prefill?.situation ?? "");
  const [questionText, setQuestionText] = useState(src?.question ?? prefill?.question ?? "");
  const [options, setOptions] = useState((src?.options ?? []).join("\n"));
  const [amount, setAmount] = useState(initialAmount == null ? "" : String(initialAmount));
  const [currency, setCurrency] = useState(src?.currency ?? "MDL");
  const [idno, setIdno] = useState((src ? src.counterpartyIdno : prefill?.counterpartyIdno) ?? "");
  const [name, setName] = useState((src ? src.counterpartyName : prefill?.counterpartyName) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!title.trim() || !situation.trim() || !questionText.trim()) {
      setError(F.required);
      return;
    }
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      title: title.trim(),
      situation: situation.trim(),
      question: questionText.trim(),
      options: options
        .split("\n")
        .map((o) => o.trim())
        .filter(Boolean),
      amount: amount.trim() === "" ? null : amount.trim(),
      currency: currency.trim().toUpperCase() || "MDL",
      counterpartyIdno: idno.trim() || null,
      counterpartyName: name.trim() || null,
    };
    if (!question && prefill) {
      if (prefill.bankTransactionId) body.bankTransactionId = prefill.bankTransactionId;
      if (prefill.fiscalInvoiceId) body.fiscalInvoiceId = prefill.fiscalInvoiceId;
      if (prefill.purchaseInvoiceId) body.purchaseInvoiceId = prefill.purchaseInvoiceId;
    }
    const res = question
      ? await sendJson<{ question: AccountantQuestionDto }>(`${QUESTIONS_API}/${question.id}`, "PATCH", body)
      : await sendJson<{ question: AccountantQuestionDto }>(QUESTIONS_API, "POST", body);
    setBusy(false);
    if (!res) {
      setError(L.saveError);
      return;
    }
    toast.success(question ? L.saved : L.created);
    await revalidateQuestions();
    onSaved?.(res.question);
    onClose();
  }

  return (
    <QuestionSheet
      open
      title={question ? F.editTitle : F.createTitle}
      closeLabel={L.close}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" className="h-11 sm:h-9" onClick={onClose} disabled={busy}>
            {L.close}
          </Button>
          <Button className="h-11 sm:h-9" onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {question ? L.save : F.create}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_1fr]">
        <Field label={F.idno}>
          <Input value={idno} onChange={(e) => setIdno(e.target.value)} inputMode="numeric" className="h-11 text-base sm:h-9 sm:text-sm" />
        </Field>
        <Field label={F.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base sm:h-9 sm:text-sm" />
        </Field>
      </div>
      <Field label={F.title}>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={F.titlePlaceholder}
          maxLength={200}
          className="h-11 text-base sm:h-9 sm:text-sm"
        />
      </Field>
      <Field label={F.situation}>
        <textarea
          value={situation}
          onChange={(e) => setSituation(e.target.value)}
          placeholder={F.situationPlaceholder}
          rows={4}
          className={TEXTAREA_CLASS}
        />
      </Field>
      <Field label={F.question}>
        <textarea
          value={questionText}
          onChange={(e) => setQuestionText(e.target.value)}
          placeholder={F.questionPlaceholder}
          rows={2}
          className={TEXTAREA_CLASS}
        />
      </Field>
      <Field label={F.options} hint={F.optionsHint}>
        <textarea value={options} onChange={(e) => setOptions(e.target.value)} rows={3} className={TEXTAREA_CLASS} />
      </Field>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <Field label={F.amount}>
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="h-11 text-base sm:h-9 sm:text-sm" />
        </Field>
        <Field label={F.currency}>
          <Input
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            maxLength={3}
            className="h-11 text-base uppercase sm:h-9 sm:text-sm"
          />
        </Field>
      </div>
      {error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
    </QuestionSheet>
  );
}

interface NoteDialogProps {
  open: boolean;
  L: AccountantQuestionLabels;
  title: string;
  hint: string;
  confirmLabel: string;
  required: boolean;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: (note: string) => Promise<boolean>;
}

/** «Сделано» (note required) / «Отменить» (note optional). Mounted only while open. */
export function QuestionNoteDialog(props: NoteDialogProps) {
  return props.open ? <NoteForm {...props} /> : null;
}

function NoteForm({ L, title, hint, confirmLabel, required, destructive, onClose, onConfirm }: NoteDialogProps) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const disabled = busy || (required && !note.trim());
  return (
    <QuestionSheet
      open
      title={title}
      closeLabel={L.close}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" className="h-11 sm:h-9" onClick={onClose} disabled={busy}>
            {L.close}
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            className="h-11 sm:h-9"
            disabled={disabled}
            onClick={async () => {
              setBusy(true);
              const ok = await onConfirm(note.trim());
              setBusy(false);
              if (ok) onClose();
            }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-gray-600">{hint}</p>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-gray-700">{L.resolutionNote}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={TEXTAREA_CLASS} autoFocus />
      </label>
    </QuestionSheet>
  );
}
