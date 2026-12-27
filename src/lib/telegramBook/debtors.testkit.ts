/** Test fixtures for «📋 Должники»: debt book rows and a book built with the real summary. */
import { summarizeClients, type DebtSide } from "@/lib/bookkeeping/debtBook";
import type { SettlementRow } from "@/lib/settlements/types";
import type { DebtorsBook } from "./debtors";

export function debtRow(idno: string, extra: Partial<SettlementRow> = {}): SettlementRow & { side: DebtSide } {
  const balance = extra.balance ?? 0;
  const r: SettlementRow = {
    idno,
    name: `Firm ${idno}`,
    category: "customer",
    categorySource: "auto",
    autoCategory: "customer",
    autoCategorySource: "auto",
    salesInvoiced: balance,
    receivedFromThem: 0,
    purchasesInvoiced: 0,
    paidToThem: 0,
    paidByCard: 0,
    paidByReceipt: 0,
    paidByCash: 0,
    salesNet: balance,
    purchaseNet: 0,
    openingBalance: 0,
    balance,
    state: balance > 0 ? "they_owe" : balance < 0 ? "they_overpaid" : "settled",
    flags: [],
    salesInvoiceCount: 1,
    purchaseInvoiceCount: 0,
    lastActivity: null,
    debtSince: null,
    debtDays: null,
    openInvoiceCount: balance > 0 ? 1 : 0,
    overdue: 0,
    debtCurrent: balance > 0 ? balance : 0,
    debtPrior: 0,
    debtUnsigned: 0,
    debtDuplicate: 0,
    lastPaymentInAt: null,
    lastPaymentOutAt: null,
    mutual: false,
    ...extra,
  };
  return { ...r, side: "clients" };
}

export function debtBook(rows: Array<SettlementRow & { side: DebtSide }>, extra: Partial<DebtorsBook> = {}): DebtorsBook {
  return { rows, clients: summarizeClients(rows), paymentTermDays: 14, reminders: {}, paused: [], ...extra };
}
