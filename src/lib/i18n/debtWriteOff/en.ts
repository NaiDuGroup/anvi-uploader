import type { DebtWriteOffDictionary } from "./types";

export const debtWriteOffEn: DebtWriteOffDictionary = {
  action: "Close balance",
  paidOpen: (paid, open) => `paid ${paid} · ${open} left`,
  overLimit: (limit) => `at most ${limit} can be closed`,
  title: "Close balance",
  description: (document, amount, kind) =>
    kind === "cash_pko"
      ? `Invoice ${document}: the ${amount} left is closed through the cash desk with a cash receipt order (PKO) — counted as a cash payment today. Can be undone.`
      : `Invoice ${document}: the ${amount} left is written off without money — no longer debt, not in payments or income. Can be undone.`,
  noMoneyToggle: "Write off without money",
  cashToggle: "Close through the cash desk (PKO)",
  reasonLabel: "Reason",
  reasonPlaceholder: (kind) => (kind === "cash_pko" ? "E.g.: PKO no. 12, small remainder" : "E.g.: small remainder, not collecting"),
  confirm: (kind) => (kind === "cash_pko" ? "Close through cash desk (PKO)" : "Write off"),
  cancel: "Cancel",
  done: (amount, kind) => (kind === "cash_pko" ? `${amount} closed through the cash desk (PKO)` : `${amount} written off`),
  note: (amount, reason, date, kind) =>
    [(kind === "cash_pko" ? "Closed through cash desk (PKO) " : "Written off ") + amount, reason, date].filter(Boolean).join(" · "),
  undo: "Undo",
  undoTitle: "Undo the closing?",
  undoDescription: (document, amount) => `The ${amount} left on invoice ${document} becomes debt again.`,
  undoConfirm: "Undo closing",
  undone: "Closing undone",
  writtenOffHeading: "Closed balances",
  failed: "Could not save",
  errors: {
    not_found: "Invoice not found",
    not_receivable: "This invoice does not count in debts",
    no_total: "The invoice has no total",
    receipt_settled: "The invoice is already closed by a receipt",
    already_written_off: "The balance is already closed",
    nothing_open: "Nothing is left on the invoice",
    over_limit: "The balance is too large to close this way",
    reason_required: "Write a reason",
    invalid_kind: "Unknown way of closing",
    not_written_off: "There is no closing any more",
  },
};
