/**
 * «Карта фирмы» → card debit of the statement: the candidate filter, the window, the link calls
 * (prisma / card load / manual allocation mocked) and — on the real balance code — why the link
 * counts the money once where the old receipt mark counted it twice (QA B finding 3).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeSettlements, type SettlementInput } from "@/lib/settlements/balance";

const IDNO = "1003600012345";
const OTHER = "1009999999999";
const BANK = "1002600003778";

const db = vi.hoisted(() => {
  const state = {
    invoice: { id: "inv-1", seria: "EBP", number: "000700", supplierIdno: "1003600012345", supplierName: "PRINT SUPPLY SRL", totalAmount: 600, issueDate: new Date("2026-12-20T00:00:00Z") },
    invoiceLinks: [] as Array<{ amount: number; bankTransactionId: string }>,
    debitLinks: new Map<string, number>(),
    aliases: [] as Array<Record<string, unknown>>,
    audit: [] as Array<Record<string, unknown>>,
    allocated: new Map<string, number>(),
  };
  const prisma = {
    purchaseInvoice: { findUnique: vi.fn(async () => ({ ...state.invoice })) },
    supplierPaymentAllocation: {
      findMany: vi.fn(async () => state.invoiceLinks),
      groupBy: vi.fn(async () => [...state.debitLinks].map(([bankTransactionId, amount]) => ({ bankTransactionId, _sum: { amount } }))),
      findUnique: vi.fn(async ({ where }: { where: { bankTransactionId_purchaseInvoiceId: { bankTransactionId: string } } }) => {
        const a = state.allocated.get(where.bankTransactionId_purchaseInvoiceId.bankTransactionId);
        return a == null ? null : { amount: a };
      }),
    },
    cardMerchantAlias: {
      upsert: vi.fn(async (args: Record<string, unknown>) => {
        state.aliases.push(args);
        return {};
      }),
    },
    reconciliationAuditLog: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        state.audit.push(...data);
        return { count: data.length };
      }),
    },
  };
  return { state, prisma };
});

const cards = vi.hoisted(() => ({
  list: [] as Array<Record<string, unknown>>,
  manual: vi.fn(),
  sync: vi.fn(async () => ({})),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma, default: db.prisma }));
vi.mock("@/lib/settlements/load", () => ({
  loadLivePurchases: vi.fn(async () => []),
  loadManualCategories: vi.fn(async () => new Map()),
  toSettlementPurchase: (p: unknown) => p,
  loadCardPurchases: vi.fn(async () => ({ cards: cards.list, names: new Map() })),
}));
vi.mock("@/lib/settlements/supplierMatchLoad", () => {
  class SupplierMatchError extends Error {
    constructor(public code: string) {
      super(code);
    }
  }
  return { manualSupplierAllocate: cards.manual, syncStaleSupplierAllocations: cards.sync, SupplierMatchError };
});

import { cardWindow, isPaperCardEntry, linkCardDebits, loadCardCandidates, loadEntryCardCandidates, pickCardCandidates } from "./cardLink";

const OWNER = { id: "u-owner", name: "Анатолий" };

function card(id: string, over: Record<string, unknown> = {}) {
  return {
    debitId: id,
    amount: 1000,
    purchaseDate: new Date("2026-12-20T00:00:00Z"),
    bookingDate: new Date("2026-12-22T00:00:00Z"),
    merchantRaw: "PRINT SUPPLY CHISINAU",
    merchantKey: "PRINTSUPPLY",
    purpose: "Cumparaturi la Comercianti din 20.12.2026/4111**1111 la PRINT SUPPLY CHISINAU",
    idno: IDNO,
    source: "name",
    ignored: false,
    ...over,
  };
}

const entry = { data: { purchaseInvoiceId: "inv-1", paySource: "firm_card" as const, paidDay: "2026-12-20", supplierIdno: IDNO }, senderName: "Виталий" };

beforeEach(() => {
  db.state.invoice.totalAmount = 600;
  db.state.invoiceLinks = [];
  db.state.debitLinks = new Map();
  db.state.aliases = [];
  db.state.audit = [];
  db.state.allocated = new Map();
  cards.list = [];
  vi.clearAllMocks();
  cards.manual.mockImplementation(async (input: { bankTransactionId: string; allocations: Array<{ amount: number }> }) => {
    db.state.allocated.set(input.bankTransactionId, input.allocations[0]!.amount);
    return { done: 1, skipped: 0 };
  });
});

describe("paper invoices paid by the firm card (QA: card-paid paper invoices counted twice)", () => {
  const paper = { supplierIdno: IDNO, supplierName: "PRINT SUPPLY SRL", number: "AAX0546002", issueDate: "2026-12-20", totalAmount: 450, payment: "card" as const };

  it("which entries need the picker", () => {
    expect(isPaperCardEntry("paper_invoice", paper)).toBe(true);
    expect(isPaperCardEntry("paper_invoice", { ...paper, payment: "cash" })).toBe(false);
    expect(isPaperCardEntry("purchase_paid", { noInvoice: true, paySource: "firm_card" })).toBe(true);
    expect(isPaperCardEntry("purchase_paid", { noInvoice: true, paySource: "till" })).toBe(false);
    expect(isPaperCardEntry("purchase_paid", { purchaseInvoiceId: "x", paySource: "firm_card" })).toBe(false);
  });

  it("not entered yet: candidates for the supplier, amount and invoice day (the invoice does not exist)", async () => {
    cards.list = [card("own"), card("late", { purchaseDate: new Date("2027-01-05T00:00:00Z") }), card("other", { idno: OTHER, merchantKey: "X" })];
    const view = await loadEntryCardCandidates({ kind: "paper_invoice", data: paper, resultRef: null });
    expect(view).toMatchObject({
      paper: true,
      alreadyPaid: false,
      invoice: { id: "", document: "AAX0546002", supplierIdno: IDNO, total: 450, left: 450 },
      window: { from: "2026-12-13", to: "2026-12-27" },
    });
    expect(view.candidates.map((c) => c.id)).toEqual(["own"]);
    expect(db.prisma.purchaseInvoice.findUnique).not.toHaveBeenCalled();
  });

  it("«Купил» without the invoice in the program: the purchase day widens the window", async () => {
    cards.list = [card("own", { purchaseDate: new Date("2026-12-29T00:00:00Z") })];
    const view = await loadEntryCardCandidates({
      kind: "purchase_paid",
      data: { supplierIdno: IDNO, noInvoice: true, paySource: "firm_card", number: "A1", issueDate: "2026-12-20", amount: 450, paidDay: "2026-12-26" },
    });
    expect(view.window).toEqual({ from: "2026-12-13", to: "2027-01-02" });
    expect(view.candidates.map((c) => c.id)).toEqual(["own"]);
  });

  it("already entered by an unfinished «Верно» (resultRef): the real invoice is used", async () => {
    const view = await loadEntryCardCandidates({ kind: "paper_invoice", data: paper, resultRef: "11111111-1111-1111-1111-111111111111" });
    expect(view).toMatchObject({ paper: true, invoice: { id: "inv-1", document: "EBP000700" } });
  });

  it("cash paper invoices have no picker", async () => {
    await expect(loadEntryCardCandidates({ kind: "paper_invoice", data: { ...paper, payment: "cash" } })).rejects.toMatchObject({ code: "not_card" });
  });
});

describe("candidates", () => {
  it("window: ±7 days around the earliest / latest of the purchase day and the invoice day", () => {
    expect(cardWindow(["2026-12-20", "2026-12-18"])).toEqual({ from: "2026-12-11", to: "2026-12-27" });
    expect(cardWindow([null, undefined])).toBeNull();
  });

  it("this supplier's or nobody's rows, in the window, not fully linked; other suppliers' merchants and «не поставщик» left out", () => {
    const rows = [
      card("own"),
      card("free", { idno: null, merchantKey: "NEWSHOP", merchantRaw: "NEW SHOP" }),
      card("other", { idno: OTHER, merchantKey: "OTHERSHOP" }),
      card("otherKeyFree", { idno: null, merchantKey: "OTHERSHOP" }),
      card("ignored", { idno: null, ignored: true, merchantKey: "FUEL" }),
      card("early", { purchaseDate: new Date("2026-12-12T00:00:00Z") }),
      card("full"),
      card("partly", { amount: 300 }),
    ];
    const linked = new Map([["full", 100_000], ["partly", 10_000]]);
    const out = pickCardCandidates(
      rows.map((c) => ({ card: c as never, linkedCents: linked.get(c.debitId) ?? 0 })),
      IDNO,
      { from: "2026-12-13", to: "2026-12-27" },
      rows as never,
    );
    expect(out.map((c) => c.id).sort()).toEqual(["free", "own", "partly"]);
    expect(out.find((c) => c.id === "free")).toMatchObject({ remember: true, merchant: "NEW SHOP" });
    expect(out.find((c) => c.id === "partly")).toMatchObject({ amount: 300, left: 200, remember: false });
  });

  it("no card row yet → empty list (the owner confirms after the next maib import)", async () => {
    const view = await loadCardCandidates(entry);
    expect(view).toMatchObject({ alreadyPaid: false, candidates: [], invoice: { document: "EBP000700", total: 600, left: 600 } });
  });

  it("an invoice already fully linked → alreadyPaid, no card load", async () => {
    db.state.invoiceLinks = [{ amount: 600, bankTransactionId: "tx-x" }];
    const view = await loadCardCandidates(entry);
    expect(view).toMatchObject({ alreadyPaid: true, candidates: [] });
  });
});

describe("linkCardDebits", () => {
  it("one card row 1000 for an invoice 600 → link of 600 through manualSupplierAllocate", async () => {
    cards.list = [card("tx-1")];
    const links = await linkCardDebits(entry, ["tx-1"], OWNER);
    expect(cards.manual).toHaveBeenCalledWith(
      { bankTransactionId: "tx-1", allocations: [{ purchaseInvoiceId: "inv-1", amount: 600 }] },
      OWNER,
      { reason: "Карта фирмы · Telegram: Виталий" },
    );
    expect(links).toEqual([{ bankTransactionId: "tx-1", amount: 600, day: "2026-12-20", merchant: "PRINT SUPPLY CHISINAU", cardAmount: 1000 }]);
    expect(db.state.aliases).toEqual([]);
  });

  it("the second invoice 400 of the same card payment takes the rest of the row", async () => {
    cards.list = [card("tx-1")];
    db.state.debitLinks = new Map([["tx-1", 600]]);
    db.state.invoice.totalAmount = 400;
    const links = await linkCardDebits(entry, ["tx-1"], OWNER);
    expect(links[0]).toMatchObject({ amount: 400 });
  });

  it("an invoice larger than one row takes several rows (in the chosen order)", async () => {
    db.state.invoice.totalAmount = 1500;
    cards.list = [card("tx-1"), card("tx-2", { amount: 800 })];
    const links = await linkCardDebits(entry, ["tx-1", "tx-2"], OWNER);
    expect(links.map((l) => [l.bankTransactionId, l.amount])).toEqual([["tx-1", 1000], ["tx-2", 500]]);
  });

  it("a row nobody owns: the merchant is remembered as this supplier first (journal), then linked", async () => {
    cards.list = [card("tx-1", { idno: null, merchantKey: "NEWSHOP", merchantRaw: "NEW SHOP" })];
    await linkCardDebits(entry, ["tx-1"], OWNER);
    expect(db.state.aliases[0]).toMatchObject({ where: { merchantKey: "NEWSHOP" }, create: { merchantKey: "NEWSHOP", idno: IDNO } });
    expect(db.state.audit).toEqual([expect.objectContaining({ action: "card_alias_set", entityId: "NEWSHOP", counterpartyIdno: IDNO })]);
    expect(cards.sync).toHaveBeenCalled();
    expect(cards.manual).toHaveBeenCalled();
  });

  it("a row that is no longer a candidate (linked elsewhere / another supplier) → 409, nothing linked", async () => {
    cards.list = [card("tx-1", { idno: OTHER })];
    await expect(linkCardDebits(entry, ["tx-1"], OWNER)).rejects.toMatchObject({ status: 409, code: "debit_gone" });
    expect(cards.manual).not.toHaveBeenCalled();
  });
});

describe("balance: link vs receipt mark (one card payment 1000 for invoices 600 + 400)", () => {
  const base = (receipts: boolean): SettlementInput => ({
    ownIdno: "1023600000396",
    operationalIdnos: new Set(),
    sales: new Map(),
    salesInvoices: [],
    credits: [],
    purchases: [
      { supplierIdno: IDNO, supplierName: "PRINT SUPPLY SRL", totalAmount: 600, issueDate: new Date("2026-12-20T10:00:00Z"), document: "EBP000700", receipt: receipts ? { ref: "Оплачено картой фирмы (Telegram, Виталий)", method: "card", date: new Date("2026-12-20T12:00:00Z") } : null },
      { supplierIdno: IDNO, supplierName: "PRINT SUPPLY SRL", totalAmount: 400, issueDate: new Date("2026-12-20T10:00:00Z"), document: "EBP000701", receipt: receipts ? { ref: "Оплачено картой фирмы (Telegram, Виталий)", method: "card", date: new Date("2026-12-20T12:00:00Z") } : null },
    ],
    debits: [{ id: "k1", amount: 1000, bookingDate: new Date("2026-12-22T10:00:00Z"), counterpartyIdno: BANK, counterpartyName: "maib", txTypeCode: "1", documentNumber: "k1" }],
    cardPayments: [{ debitId: "k1", idno: IDNO, amount: 1000, date: new Date("2026-12-20T10:00:00Z"), merchant: "PRINT SUPPLY", links: receipts ? [] : [{ invoiceId: "a", amount: 600 }, { invoiceId: "b", amount: 400 }] }],
    refundedByTx: new Map(),
    categories: new Map(),
    now: new Date("2026-12-27T10:00:00Z"),
  });

  it("old receipt marks: 1000 + 600 + 400 paid → a false overpayment of 1000", () => {
    const row = computeSettlements(base(true)).rows.find((r) => r.idno === IDNO)!;
    expect(row).toMatchObject({ purchasesInvoiced: 1000, paidToThem: 2000, balance: 1000 });
  });

  it("linked to the card row (no marks): paid once, balance 0", () => {
    const row = computeSettlements(base(false)).rows.find((r) => r.idno === IDNO)!;
    expect(row).toMatchObject({ purchasesInvoiced: 1000, paidToThem: 1000, paidByCard: 1000, paidByReceipt: 0, balance: 0 });
  });
});
