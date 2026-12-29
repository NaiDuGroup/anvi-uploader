import type { WriteOffKind } from "@/lib/reconciliation/writeOffKind";

/**
 * «Закрыть остаток»: close the small unpaid remainder of one sales invoice —
 * through the cash desk (ПКО, cash received; the default) or written off
 * without money.
 */
export interface DebtWriteOffDictionary {
  /** Link on an open invoice. */
  action: string;
  /** «оплачено 600,00 · осталось 60,00» under a partly paid invoice. */
  paidOpen: (paid: string, open: string) => string;
  /** Over the limit: why there is no link. */
  overLimit: (limit: string) => string;
  title: string;
  /** Dialog text: invoice + amount, per kind. */
  description: (document: string, amount: string, kind: WriteOffKind) => string;
  /** Small toggle under the reason: close without money instead of the cash desk. */
  noMoneyToggle: string;
  /** Toggle back to the default (cash desk). */
  cashToggle: string;
  reasonLabel: string;
  reasonPlaceholder: (kind: WriteOffKind) => string;
  confirm: (kind: WriteOffKind) => string;
  cancel: string;
  done: (amount: string, kind: WriteOffKind) => string;
  /** Calm note: «Закрыто через кассу (ПКО) 60,00 MDL · причина · 29.12.2026». */
  note: (amount: string, reason: string | null, date: string | null, kind: WriteOffKind) => string;
  undo: string;
  undoTitle: string;
  undoDescription: (document: string, amount: string) => string;
  undoConfirm: string;
  undone: string;
  /** Section in the till dialog listing closed remainders. */
  writtenOffHeading: string;
  failed: string;
  errors: Record<
    | "not_found"
    | "not_receivable"
    | "no_total"
    | "receipt_settled"
    | "already_written_off"
    | "nothing_open"
    | "over_limit"
    | "reason_required"
    | "invalid_kind"
    | "not_written_off",
    string
  >;
}
