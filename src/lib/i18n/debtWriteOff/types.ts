/** «Списать остаток»: write off the small unpaid remainder of one sales invoice. */
export interface DebtWriteOffDictionary {
  /** Link on an open invoice. */
  action: string;
  /** «оплачено 600,00 · осталось 60,00» under a partly paid invoice. */
  paidOpen: (paid: string, open: string) => string;
  /** Over the limit: why there is no link. */
  overLimit: (limit: string) => string;
  title: string;
  /** Dialog text: invoice + amount. */
  description: (document: string, amount: string) => string;
  reasonLabel: string;
  reasonPlaceholder: string;
  confirm: string;
  cancel: string;
  done: (amount: string) => string;
  /** Calm note on a written-off invoice: «Списано 60,00 · причина · 29.12.2026». */
  note: (amount: string, reason: string | null, date: string | null) => string;
  undo: string;
  undoTitle: string;
  undoDescription: (document: string, amount: string) => string;
  undoConfirm: string;
  undone: string;
  /** Section in the till dialog listing written-off invoices. */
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
    | "not_written_off",
    string
  >;
}
