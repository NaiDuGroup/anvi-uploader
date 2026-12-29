import type { DebtWriteOffDictionary } from "./types";

export const debtWriteOffEn: DebtWriteOffDictionary = {
  action: "Write off balance",
  paidOpen: (paid, open) => `paid ${paid} · ${open} left`,
  overLimit: (limit) => `at most ${limit} can be written off`,
  title: "Write off balance",
  description: (document, amount) =>
    `Invoice ${document}: the ${amount} left will no longer count as debt. It is not a payment — not in bank or income totals. Can be undone.`,
  reasonLabel: "Reason",
  reasonPlaceholder: "E.g.: small remainder, not collecting",
  confirm: "Write off",
  cancel: "Cancel",
  done: (amount) => `${amount} written off`,
  note: (amount, reason, date) => ["Written off " + amount, reason, date].filter(Boolean).join(" · "),
  undo: "Undo",
  undoTitle: "Undo the write-off?",
  undoDescription: (document, amount) => `The ${amount} left on invoice ${document} becomes debt again.`,
  undoConfirm: "Undo write-off",
  undone: "Write-off undone",
  writtenOffHeading: "Written-off balances",
  failed: "Could not save",
  errors: {
    not_found: "Invoice not found",
    not_receivable: "This invoice does not count in debts",
    no_total: "The invoice has no total",
    receipt_settled: "The invoice is already closed by a receipt",
    already_written_off: "The balance is already written off",
    nothing_open: "Nothing is left on the invoice",
    over_limit: "The balance is too large to write off",
    reason_required: "Write a reason",
    not_written_off: "There is no write-off any more",
  },
};
