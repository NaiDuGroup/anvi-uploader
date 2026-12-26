"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowDownLeft, ArrowUpRight, Check, ExternalLink, Loader2, Pencil, RotateCcw, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney, formatShortDate } from "@/lib/reconciliation/labels";
import type { AccountantQuestionLabels } from "@/lib/accountantQuestions/labels";
import { OTHER_OPTION, type AccountantQuestionDto, type QuestionStatus } from "@/lib/accountantQuestions/types";
import type { Locale } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";
import { QuestionFormDialog, QuestionNoteDialog, TEXTAREA_CLASS } from "./QuestionDialogs";
import { QUESTIONS_API, revalidateQuestions, sendJson } from "./questionsApi";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";

const STATUS_TONE: Record<QuestionStatus, string> = {
  open: "bg-amber-50 text-amber-800 ring-amber-200",
  answered: "bg-sky-50 text-sky-800 ring-sky-200",
  done: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  cancelled: "bg-gray-100 text-gray-600 ring-gray-200",
};

export function QuestionStatusPill({ status, L }: { status: QuestionStatus; L: AccountantQuestionLabels }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1", STATUS_TONE[status])}>
      {L.status[status]}
    </span>
  );
}

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</div>
      <div className="mt-0.5 whitespace-pre-wrap break-words text-sm text-gray-800">{children}</div>
    </div>
  );
}

/**
 * One question: facts, links, the accountant's answer (option buttons for the accountant),
 * owner actions (Сделано / Отменить / Изменить / Открыть снова) and the thread. Same card on phones and desktop.
 */
export function QuestionCard({
  q,
  L,
  locale,
  isAccountantUser,
  canManage,
  showCounterpartyLink = true,
}: {
  q: AccountantQuestionDto;
  L: AccountantQuestionLabels;
  locale: Locale;
  isAccountantUser: boolean;
  canManage: boolean;
  /** Off inside the counterparty's own settlement card (name + link would repeat the page). */
  showCounterpartyLink?: boolean;
}) {
  const money = (n: number, cur: string) => formatMoney(n.toFixed(2), cur, locale);
  const closed = q.status === "done" || q.status === "cancelled";
  const canAnswer = isAccountantUser && !closed;

  const [choice, setChoice] = useState<string | null>(null);
  const [answerComment, setAnswerComment] = useState("");
  const [answering, setAnswering] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [dialog, setDialog] = useState<"done" | "cancel" | "edit" | null>(null);
  const [reopening, setReopening] = useState(false);

  const choiceNeedsComment = choice === OTHER_OPTION && !answerComment.trim();

  async function submitAnswer() {
    if (!choice) return;
    if (choiceNeedsComment) {
      toast.error(L.otherNeedsComment);
      return;
    }
    setAnswering(true);
    const res = await sendJson(`${QUESTIONS_API}/${q.id}`, "PATCH", {
      answerOption: choice,
      ...(answerComment.trim() ? { message: answerComment.trim() } : {}),
    });
    setAnswering(false);
    if (!res) return;
    toast.success(L.answerSaved);
    setChoice(null);
    setAnswerComment("");
    await revalidateQuestions();
  }

  async function sendMessage() {
    const text = message.trim();
    if (!text) return;
    setSending(true);
    const res = await sendJson(`${QUESTIONS_API}/${q.id}/messages`, "POST", { text });
    setSending(false);
    if (!res) return;
    setMessage("");
    await revalidateQuestions();
  }

  async function setStatus(status: "done" | "cancelled" | "open", note?: string): Promise<boolean> {
    const res = await sendJson(`${QUESTIONS_API}/${q.id}`, "PATCH", {
      status,
      ...(note !== undefined ? { resolutionNote: note || null } : {}),
    });
    if (!res) return false;
    await revalidateQuestions();
    return true;
  }

  const answerLabel = q.answerOption === OTHER_OPTION ? L.optionOther : q.answerOption;
  const optionList = [...q.options, OTHER_OPTION];

  return (
    <article className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-semibold text-gray-900">{q.title}</h3>
          {showCounterpartyLink && (q.counterpartyName || q.counterpartyIdno) ? (
            <div className="mt-0.5 break-words text-sm text-gray-600">
              {q.counterpartyName}
              {q.counterpartyIdno ? (
                <span className="text-gray-400">
                  {q.counterpartyName ? " · " : ""}IDNO {q.counterpartyIdno}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <QuestionStatusPill status={q.status} L={L} />
          {q.amount != null ? (
            <div className="text-base font-semibold tabular-nums text-gray-900">{money(q.amount, q.currency)}</div>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        <Block label={L.situation}>{q.situation}</Block>
        <Block label={L.question}>
          <span className="font-medium">{q.question}</span>
        </Block>

        {/* Links */}
        {(showCounterpartyLink && q.counterpartyIdno) || q.bankTransaction || q.fiscalInvoice || q.purchaseInvoice ? (
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-gray-400">{L.links}</div>
            <ul className="mt-1 space-y-1.5 text-sm">
              {showCounterpartyLink && q.counterpartyIdno ? (
                <li>
                  <Link
                    href={`/admin/bookkeeping/settlements/${encodeURIComponent(q.counterpartyIdno)}`}
                    className="inline-flex min-h-10 items-center gap-1 text-amber-800 underline-offset-2 hover:underline md:min-h-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    {L.settlementCard}
                  </Link>
                </li>
              ) : null}
              {q.bankTransaction ? (
                <li className="flex min-w-0 items-start gap-1.5 text-gray-700">
                  {q.bankTransaction.direction === "CREDIT" ? (
                    <ArrowDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <span className="min-w-0 break-words">
                    {L.bankTx} ({q.bankTransaction.direction === "CREDIT" ? L.bankIn : L.bankOut}),{" "}
                    {formatShortDate(q.bankTransaction.bookingDate)},{" "}
                    <span className="tabular-nums">{money(q.bankTransaction.amount, q.bankTransaction.currency)}</span>
                    {q.bankTransaction.counterpartyName ? ` · ${q.bankTransaction.counterpartyName}` : ""}
                    {q.bankTransaction.counterpartyIdno ? ` (${q.bankTransaction.counterpartyIdno})` : ""}
                    {q.bankTransaction.purpose ? (
                      <span className="block text-xs text-gray-500">{q.bankTransaction.purpose}</span>
                    ) : null}
                  </span>
                </li>
              ) : null}
              {q.fiscalInvoice ? (
                <li className="break-words text-gray-700">
                  {L.salesInvoice} {q.fiscalInvoice.seria}
                  {q.fiscalInvoice.number}, {formatShortDate(q.fiscalInvoice.issueDate)}
                  {q.fiscalInvoice.total != null ? `, ${money(q.fiscalInvoice.total, "MDL")}` : ""}
                  {q.fiscalInvoice.partyName ? ` · ${q.fiscalInvoice.partyName}` : ""}
                </li>
              ) : null}
              {q.purchaseInvoice ? (
                <li>
                  <Link
                    href={`/admin/bookkeeping/purchases/${encodeURIComponent(q.purchaseInvoice.id)}`}
                    className="inline-flex min-h-10 items-center gap-1 break-words text-amber-800 underline-offset-2 hover:underline md:min-h-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    {L.purchaseInvoice} {purchaseDocument(q.purchaseInvoice.seria, q.purchaseInvoice.number)},{" "}
                    {formatShortDate(q.purchaseInvoice.issueDate)}
                    {q.purchaseInvoice.total != null ? `, ${money(q.purchaseInvoice.total, "MDL")}` : ""}
                  </Link>
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}

        {/* Answer */}
        {q.answerOption ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2">
            <div className="text-xs font-medium uppercase tracking-wide text-sky-700">{L.answer}</div>
            <div className="mt-0.5 break-words text-sm font-semibold text-sky-900">{answerLabel}</div>
            {q.answeredAt ? (
              <div className="mt-0.5 text-xs text-sky-700">
                {L.answeredBy(q.answeredBy?.name ?? L.deletedUser, formatShortDate(q.answeredAt))}
              </div>
            ) : null}
          </div>
        ) : null}

        {canAnswer ? (
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-gray-400">
              {q.answerOption ? L.changeAnswer : L.chooseAnswer}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {optionList.map((o) => {
                const selected = choice === o;
                const current = !choice && q.answerOption === o;
                return (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setChoice(selected ? null : o)}
                    aria-pressed={selected}
                    className={cn(
                      "min-h-11 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors sm:min-h-10",
                      selected
                        ? "border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400/40"
                        : current
                          ? "border-sky-300 bg-sky-50 text-sky-900"
                          : "border-gray-200 bg-white text-gray-800 hover:bg-gray-50",
                    )}
                  >
                    {o === OTHER_OPTION ? L.optionOther : o}
                  </button>
                );
              })}
            </div>
            {choice ? (
              <div className="space-y-2">
                <textarea
                  value={answerComment}
                  onChange={(e) => setAnswerComment(e.target.value)}
                  rows={2}
                  placeholder={L.messagePlaceholder}
                  className={TEXTAREA_CLASS}
                />
                {choiceNeedsComment ? <p className="text-xs text-amber-700">{L.otherNeedsComment}</p> : null}
                <Button className="h-11 w-full sm:h-9 sm:w-auto" onClick={submitAnswer} disabled={answering || choiceNeedsComment}>
                  {answering ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {L.save}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Resolution */}
        {closed ? (
          <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
            {q.resolutionNote ? (
              <Block label={L.resolutionNote}>{q.resolutionNote}</Block>
            ) : null}
            {q.resolvedAt ? (
              <div className="mt-0.5 text-xs text-gray-500">
                {L.resolvedBy(q.resolvedBy?.name ?? L.deletedUser, formatShortDate(q.resolvedAt))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Thread */}
        <div className="border-t border-gray-100 pt-3">
          <div className="text-xs font-medium uppercase tracking-wide text-gray-400">{L.thread}</div>
          {q.messages.length === 0 ? (
            <p className="mt-1 text-sm text-gray-400">{L.noMessages}</p>
          ) : (
            <ul className="mt-1.5 space-y-2">
              {q.messages.map((m) => (
                <li
                  key={m.id}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm",
                    m.author?.role === "accountant" ? "bg-sky-50 text-sky-950" : "bg-gray-50 text-gray-800",
                  )}
                >
                  <div className="text-xs text-gray-500">
                    <span className="font-medium text-gray-700">{m.author?.name ?? L.deletedUser}</span> ·{" "}
                    {formatShortDate(m.createdAt)}
                  </div>
                  <div className="mt-0.5 whitespace-pre-wrap break-words">{m.text}</div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex items-end gap-2">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={1}
              placeholder={L.messagePlaceholder}
              className={cn(TEXTAREA_CLASS, "min-h-11 flex-1 resize-y sm:min-h-10")}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
            />
            <Button
              className="h-11 w-11 shrink-0 px-0 sm:h-10 sm:w-10"
              onClick={sendMessage}
              disabled={sending || !message.trim()}
              aria-label={L.send}
              title={L.send}
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Footer: who asked + owner actions */}
        <div className="flex flex-col gap-2 border-t border-gray-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-gray-500">
            {L.askedBy(q.createdBy?.name ?? L.deletedUser, formatShortDate(q.createdAt))}
          </div>
          {canManage ? (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
              {closed ? (
                <Button
                  variant="outline"
                  className="col-span-2 h-11 sm:h-9"
                  disabled={reopening}
                  onClick={async () => {
                    setReopening(true);
                    await setStatus("open");
                    setReopening(false);
                  }}
                >
                  {reopening ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                  {L.reopen}
                </Button>
              ) : (
                <>
                  <Button className="col-span-2 h-11 sm:h-9" onClick={() => setDialog("done")}>
                    <Check className="h-4 w-4" />
                    {L.done}
                  </Button>
                  <Button variant="outline" className="h-11 sm:h-9" onClick={() => setDialog("edit")}>
                    <Pencil className="h-4 w-4" />
                    {L.edit}
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 border-red-200 text-red-700 hover:bg-red-50 sm:h-9"
                    onClick={() => setDialog("cancel")}
                  >
                    <X className="h-4 w-4" />
                    {L.cancelQuestion}
                  </Button>
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {canManage ? (
        <>
          <QuestionNoteDialog
            open={dialog === "done"}
            L={L}
            title={L.doneTitle}
            hint={L.doneHint}
            confirmLabel={L.done}
            required
            onClose={() => setDialog(null)}
            onConfirm={(note) => setStatus("done", note)}
          />
          <QuestionNoteDialog
            open={dialog === "cancel"}
            L={L}
            title={L.cancelTitle}
            hint={L.cancelHint}
            confirmLabel={L.cancelQuestion}
            required={false}
            destructive
            onClose={() => setDialog(null)}
            onConfirm={(note) => setStatus("cancelled", note)}
          />
          <QuestionFormDialog open={dialog === "edit"} L={L} question={q} onClose={() => setDialog(null)} />
        </>
      ) : null}
    </article>
  );
}
