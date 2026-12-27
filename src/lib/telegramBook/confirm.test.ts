/**
 * «Верно» / «Отклонить» per kind against a fake entry table; the existing write paths
 * (paper invoice, cash / card marks, POS settle) are mocked and checked for what they get.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const state = {
    entry: null as null | Record<string, unknown>,
    audit: [] as Array<Record<string, unknown>>,
    invoiceUpdates: [] as Array<Record<string, unknown>>,
    /** invoice id → its active maib payment order. */
    orders: new Map<string, { documentNumber: string; status: string }>(),
    /** Confirmed payment links on the invoice (MDL) and its total. */
    allocated: 0,
    invoiceTotal: 480.5,
    /** Paper invoices that exist (an entry's resultRef is reused only when it does). */
    paperInvoices: new Set<string>(),
  };
  const prisma = {
    telegramBookEntry: {
      findUnique: vi.fn(async () => (state.entry ? { ...state.entry } : null)),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { status?: string; OR?: Array<{ status: string; updatedAt?: { lt: Date } }> };
          data: Record<string, unknown>;
        }) => {
          if (!state.entry) return { count: 0 };
          const e = state.entry;
          const ok = where.OR
            ? where.OR.some((c) => e.status === c.status && (!c.updatedAt || (e.updatedAt as Date) < c.updatedAt.lt))
            : e.status === where.status;
          if (!ok) return { count: 0 };
          Object.assign(e, data, { updatedAt: new Date() });
          return { count: 1 };
        },
      ),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.entry!, data, { updatedAt: new Date() });
        return { ...state.entry };
      }),
    },
    supplierPaymentOrderInvoice: {
      findMany: vi.fn(async ({ where }: { where: { purchaseInvoiceId: { in: string[] } } }) =>
        where.purchaseInvoiceId.in
          .filter((id) => state.orders.has(id))
          .map((id) => ({ purchaseInvoiceId: id, order: { ...state.orders.get(id)!, createdAt: new Date(0) } })),
      ),
    },
    supplierPaymentAllocation: {
      aggregate: vi.fn(async () => ({ _sum: { amount: state.allocated } })),
    },
    purchaseInvoice: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "missing" ? null : { id: where.id, totalAmount: state.invoiceTotal },
      ),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.invoiceUpdates.push(data);
        return {};
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        if (where.id === "missing") return { count: 0 };
        state.invoiceUpdates.push({ id: where.id, ...data });
        return { count: 1 };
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

const mocks = vi.hoisted(() => {
  class PaperInvoiceError extends Error {
    constructor(
      public code: string,
      public status = 400,
      public warnings: unknown[] = [],
    ) {
      super(code === "duplicate" ? "Похоже, такая накладная уже есть" : code);
    }
  }
  return {
    PaperInvoiceError,
    createPaperInvoice: vi.fn(async () => ({ invoice: { id: "pi-new" }, warnings: [] })),
    confirmPaperInvoice: vi.fn(async () => ({})),
    markCashPaid: vi.fn(async () => ({ done: 1, skipped: 0, skippedReasons: {}, sum: 100 })),
    markCardPaid: vi.fn(async () => ({ done: true, block: null, sum: 100 })),
    settleFiscalInvoicesPos: vi.fn(async () => ({ ok: true, settled: 1, settledAmount: 1250 })),
    loadEntryCardCandidates: vi.fn(async () => ({
      invoice: { id: "", document: "AAX1", supplierIdno: "1003600012345", supplierName: "X", total: 480.5, left: 480.5 },
      window: { from: "2026-12-18", to: "2027-01-01" },
      alreadyPaid: false,
      candidates: [{ id: "card-1", day: "2026-12-25", bookingDay: "2026-12-26", amount: 1000, left: 1000, merchant: "PRINT SUPPLY", remember: false }],
      paper: true,
    })),
    linkCardDebits: vi.fn(async (_e: unknown, ids: string[]) =>
      ids.map((id) => ({ bankTransactionId: id, amount: 480.5, day: "2026-12-25", merchant: "PRINT SUPPLY", cardAmount: 1000 })),
    ),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma, default: db.prisma }));
vi.mock("@/lib/purchasing/paperInvoices", () => ({
  PaperInvoiceError: mocks.PaperInvoiceError,
  createPaperInvoice: mocks.createPaperInvoice,
  confirmPaperInvoice: mocks.confirmPaperInvoice,
  searchKnownSuppliers: vi.fn(),
  knownSupplierName: vi.fn(),
  storePaperInvoicePhoto: vi.fn(),
}));
vi.mock("@/lib/settlements/cashPaidLoad", () => ({ markCashPaid: mocks.markCashPaid, markCardPaid: mocks.markCardPaid }));
vi.mock("./cardLink", () => {
  class CardLinkError extends Error {
    constructor(
      public code: string,
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    CardLinkError,
    linkCardDebits: mocks.linkCardDebits,
    loadEntryCardCandidates: mocks.loadEntryCardCandidates,
    // An invoice id the entry already points at (an earlier «Верно» entered it) and that still exists.
    enteredPaperInvoice: vi.fn(async (ref: string | null) => (ref && db.state.paperInvoices.has(ref) ? ref : null)),
  };
});
vi.mock("@/lib/reconciliation/posSettleDb", () => ({
  settleFiscalInvoicesPos: mocks.settleFiscalInvoicesPos,
  openFiscalInvoiceWhere: () => ({}),
  storeReceiptPhoto: vi.fn(),
}));

import { BookConfirmError, confirmBookEntry, rejectBookEntry } from "./confirm";
import { toEntryDto } from "./server";
import { getTelegramBookLabels } from "./labels";

const OWNER = { id: "u-owner", name: "Анатолий" };
const NOW = new Date("2026-12-26T09:00:00.000Z");
const SUBMITTED = new Date("2026-12-25T15:30:00.000Z");
const IDNO = "1003600012345";
const PHOTO = `paper-invoices/${IDNO}/1766700000000-abcdefgh-file_1.jpg`;

function entry(kind: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  db.state.entry = {
    id: "e1",
    kind,
    status: "pending",
    step: "summary",
    telegramUserId: "200",
    senderName: "Виталий",
    chatId: "200",
    fileIds: ["F1"],
    photoKeys: [PHOTO],
    data,
    resultRef: null,
    error: null,
    reviewedById: null,
    reviewedByName: null,
    reviewedAt: null,
    rejectReason: null,
    createdAt: SUBMITTED,
    updatedAt: SUBMITTED,
    submittedAt: SUBMITTED,
    ...extra,
  };
}

const paperData = {
  supplierIdno: IDNO,
  supplierName: "PRINT SUPPLY SRL",
  number: "AAX0546002",
  issueDate: "2026-12-24",
  totalAmount: 1250.5,
  payment: "cash",
  cashSource: "till",
};

const notify = vi.fn(async () => true);
const deps = { notify, now: () => NOW };

beforeEach(() => {
  db.state.audit = [];
  db.state.invoiceUpdates = [];
  db.state.orders = new Map();
  db.state.allocated = 0;
  db.state.invoiceTotal = 480.5;
  db.state.paperInvoices = new Set();
  vi.clearAllMocks();
});

describe("confirmBookEntry — paper invoice", () => {
  it("entered by the sender (not reviewed, channel telegram), checked by the owner, sender told", async () => {
    entry("paper_invoice", paperData);
    const dto = await confirmBookEntry("e1", OWNER, {}, deps);

    expect(mocks.createPaperInvoice).toHaveBeenCalledTimes(1);
    const [input, actor, opts] = mocks.createPaperInvoice.mock.calls[0] as unknown as [Record<string, unknown>, unknown, unknown];
    expect(actor).toEqual({ id: "telegram:200", name: "Виталий" });
    expect(opts).toEqual({ reviewed: false, channel: "telegram" });
    expect(input).toMatchObject({
      supplierIdno: IDNO,
      number: "AAX0546002",
      issueDate: "2026-12-24",
      totalAmount: 1250.5,
      vatMode: "20",
      photoKeys: [PHOTO],
      payment: { mode: "cash", source: "till" },
      force: false,
    });
    expect(mocks.confirmPaperInvoice).toHaveBeenCalledWith("pi-new", OWNER);
    expect(dto).toMatchObject({ status: "confirmed", resultRef: "pi-new", reviewedByName: "Анатолий" });
    expect(db.state.audit).toEqual([
      expect.objectContaining({ action: "telegram_confirm", userName: "Анатолий", entityId: "e1", counterpartyIdno: IDNO }),
    ]);
    expect(notify).toHaveBeenCalledWith("200", expect.stringContaining("✅ Проверено: накладная AAX0546002"));
  });

  it("duplicate → 409 with the warnings, entry back to pending; «Всё равно сохранить» passes force", async () => {
    entry("paper_invoice", paperData);
    const warnings = [{ kind: "same_number", id: "x", document: "AAX0546002", issueDate: null, total: 1250.5, source: "paper" }];
    mocks.createPaperInvoice.mockRejectedValueOnce(new mocks.PaperInvoiceError("duplicate", 409, warnings));
    const err = await confirmBookEntry("e1", OWNER, {}, deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BookConfirmError);
    expect(err).toMatchObject({ status: 409, code: "duplicate", warnings });
    expect(db.state.entry).toMatchObject({ status: "pending", error: "Похоже, такая накладная уже есть" });
    expect(notify).not.toHaveBeenCalled();

    await confirmBookEntry("e1", OWNER, { force: true }, deps);
    expect((mocks.createPaperInvoice.mock.calls[1] as unknown as [Record<string, unknown>])[0].force).toBe(true);
    expect(db.state.entry!.status).toBe("confirmed");
  });

  it("«своими деньгами» of an employee → cash source staff + his name in the cash note", async () => {
    entry("paper_invoice", { ...paperData, cashSource: "staff" });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect((mocks.createPaperInvoice.mock.calls[0] as unknown as [Record<string, unknown>])[0].payment).toEqual({ mode: "cash", source: "staff" });
    expect(db.state.invoiceUpdates).toEqual([{ cashNote: "Бумажная накладная · Свои деньги: Виталий" }]);
  });

  it("an incomplete entry is refused (400) without writing", async () => {
    entry("paper_invoice", { ...paperData, number: undefined });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 400, code: "invalid_entry" });
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
    expect(db.state.entry!.status).toBe("pending");
  });
});

describe("confirmBookEntry — purchase paid", () => {
  const base = { supplierIdno: IDNO, supplierName: "PRINT SUPPLY SRL", purchaseInvoiceId: "inv-1", invoiceNumber: "EAA000555666", amount: 480.5, paidDay: "2026-12-25" };

  it("till → «Оплачено наличными» из кассы on the paid day", async () => {
    entry("purchase_paid", { ...base, paySource: "till" });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect(mocks.markCashPaid).toHaveBeenCalledWith(
      { ids: ["inv-1"], source: "till", paidAt: new Date("2026-12-25T12:00:00.000Z"), note: "Telegram: Виталий" },
      OWNER,
    );
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "inv-1" });
  });

  it("own money: employee → staff, owner → owner", async () => {
    entry("purchase_paid", { ...base, paySource: "own", senderIsOwner: false });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect((mocks.markCashPaid.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ source: "staff", note: "Свои деньги: Виталий (Telegram)" });
    entry("purchase_paid", { ...base, paySource: "own", senderIsOwner: true }, { senderName: "Анатолий" });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect((mocks.markCashPaid.mock.calls[1] as unknown as [Record<string, unknown>])[0]).toMatchObject({ source: "owner" });
  });

  it("firm card without a chosen card row → 409 card_link_required, nothing written, no error line", async () => {
    entry("purchase_paid", { ...base, paySource: "firm_card" });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, code: "card_link_required" });
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(mocks.linkCardDebits).not.toHaveBeenCalled();
    expect(db.state.entry).toMatchObject({ status: "pending", error: null });
    expect(notify).not.toHaveBeenCalled();
  });

  it("firm card + card debits → linked to the statement rows (no receipt mark), links kept on the entry", async () => {
    entry("purchase_paid", { ...base, paySource: "firm_card" });
    const dto = await confirmBookEntry("e1", OWNER, { card: { debitIds: ["tx-1"] } }, deps);
    expect(mocks.linkCardDebits).toHaveBeenCalledWith(expect.objectContaining({ senderName: "Виталий" }), ["tx-1"], OWNER);
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(dto).toMatchObject({ status: "confirmed", resultRef: "inv-1" });
    expect(dto.data.cardLinks).toEqual([{ bankTransactionId: "tx-1", amount: 480.5, day: "2026-12-25", merchant: "PRINT SUPPLY", cardAmount: 1000 }]);
    expect(db.state.audit[0]).toMatchObject({ action: "telegram_confirm" });
    expect(JSON.stringify(db.state.audit[0])).toContain("tx-1");
  });

  it("firm card already linked to a payment meanwhile (auto-match) → «Верно» just closes the entry", async () => {
    entry("purchase_paid", { ...base, paySource: "firm_card" });
    db.state.allocated = 480.5;
    const dto = await confirmBookEntry("e1", OWNER, {}, deps);
    expect(dto.status).toBe("confirmed");
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(mocks.linkCardDebits).not.toHaveBeenCalled();
  });

  it("firm card «Отметить без выписки» → the old receipt mark «Оплачено картой фирмы (Telegram, имя)», flagged", async () => {
    entry("purchase_paid", { ...base, paySource: "firm_card" });
    const dto = await confirmBookEntry("e1", OWNER, { card: { withoutStatement: true } }, deps);
    expect(mocks.markCardPaid).toHaveBeenCalledWith(
      expect.objectContaining({ id: "inv-1", paidAt: new Date("2026-12-25T12:00:00.000Z"), ref: "Оплачено картой фирмы (Telegram, Виталий)" }),
      OWNER,
    );
    expect(dto.data.cardMarkedWithoutStatement).toBe(true);
  });

  it.each(["till", "own", "firm_card"])("%s on an invoice in a maib payment order → 409 with the order number, nothing written", async (paySource) => {
    entry("purchase_paid", { ...base, paySource });
    db.state.orders.set("inv-1", { documentNumber: "261225006", status: "succeeded" });
    const err = await confirmBookEntry("e1", OWNER, { card: { debitIds: ["tx-1"] } }, deps).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: "in_payment_order" });
    expect((err as Error).message).toContain("уже в платёжке maib № 261225006");
    expect(mocks.markCashPaid).not.toHaveBeenCalled();
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(mocks.linkCardDebits).not.toHaveBeenCalled();
    expect(db.state.entry).toMatchObject({ status: "pending", error: expect.stringContaining("261225006") });
  });

  it("an invoice paid meanwhile → 409 with the reason, entry stays pending", async () => {
    entry("purchase_paid", { ...base, paySource: "till" });
    mocks.markCashPaid.mockResolvedValueOnce({ done: 0, skipped: 1, skippedReasons: { "inv-1": "has_allocations" }, sum: 0 });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("есть связь с платежом") });
    expect(db.state.entry!.status).toBe("pending");
  });

  it("no invoice in the program, firm card → entered unpaid and linked to the card row (paid day window)", async () => {
    entry("purchase_paid", { supplierIdno: IDNO, supplierName: "X SRL", paySource: "firm_card", noInvoice: true, number: "AAX0000001", issueDate: "2026-12-24", amount: 300.5, paidDay: "2026-12-25" });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, code: "card_link_required" });
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
    expect(db.state.entry).toMatchObject({ status: "pending", error: null });

    await confirmBookEntry("e1", OWNER, { card: { debitIds: ["card-1"] } }, deps);
    expect((mocks.createPaperInvoice.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({
      totalAmount: 300.5,
      number: "AAX0000001",
      payment: { mode: "unpaid" },
    });
    expect(mocks.linkCardDebits).toHaveBeenCalledWith(
      { data: { purchaseInvoiceId: "pi-new", paySource: "firm_card", paidDay: "2026-12-25" }, senderName: "Виталий" },
      ["card-1"],
      OWNER,
    );
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "pi-new" });
    expect((db.state.entry!.data as { cardLinks?: unknown[] }).cardLinks).toHaveLength(1);
  });

  it("no invoice in the program, till / own → a paper invoice paid that way on the paid day (unchanged)", async () => {
    entry("purchase_paid", { supplierIdno: IDNO, supplierName: "X SRL", paySource: "till", noInvoice: true, number: "AAX0000001", issueDate: "2026-12-24", amount: 300.5, paidDay: "2026-12-25" });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect((mocks.createPaperInvoice.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({
      payment: { mode: "cash", source: "till", paidAt: "2026-12-25" },
    });
    expect(mocks.linkCardDebits).not.toHaveBeenCalled();
  });
});

describe("admin page labels (QA)", () => {
  it("«🛒 Купил» entries are labelled «Купил», not the old «Мы оплатили покупку»", () => {
    expect(getTelegramBookLabels("ru").kinds.bought).toBe("Купил");
    expect(getTelegramBookLabels("ro").kinds.bought).toBe("Am cumpărat");
    expect(getTelegramBookLabels("en").kinds.bought).toBe("Bought");
  });
});

describe("confirmBookEntry — paper invoice paid by the firm card (card-debit picker)", () => {
  const cardPaper = { ...paperData, payment: "card", cashSource: undefined };

  it("no card row chosen → 409 card_link_required, nothing entered", async () => {
    entry("paper_invoice", cardPaper);
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, code: "card_link_required" });
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
    expect(db.state.entry!.status).toBe("pending");
  });

  it("card row chosen → the paper invoice is entered UNPAID and linked (no receipt mark: counted once)", async () => {
    entry("paper_invoice", cardPaper);
    await confirmBookEntry("e1", OWNER, { card: { debitIds: ["card-1"] } }, deps);
    expect((mocks.createPaperInvoice.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ payment: { mode: "unpaid" } });
    // The invoice day is the card window for a «📄 Накладная» (no purchase day).
    expect((mocks.linkCardDebits.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toEqual({
      purchaseInvoiceId: "pi-new",
      paySource: "firm_card",
      paidDay: "2026-12-24",
    });
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "pi-new" });
    expect(db.state.audit.find((a) => a.action === "telegram_confirm")!.details).toMatchObject({ cardLinks: [{ bankTransactionId: "card-1" }] });
  });

  it("a card row no longer offered → 409 debit_gone before anything is entered", async () => {
    entry("paper_invoice", cardPaper);
    await expect(confirmBookEntry("e1", OWNER, { card: { debitIds: ["other"] } }, deps)).rejects.toMatchObject({ status: 409, code: "debit_gone" });
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
  });

  it("the link fails after the invoice was entered → pending with resultRef; the retry reuses the invoice (no duplicate)", async () => {
    entry("paper_invoice", cardPaper);
    mocks.linkCardDebits.mockRejectedValueOnce(new Error("db down"));
    await expect(confirmBookEntry("e1", OWNER, { card: { debitIds: ["card-1"] } }, deps)).rejects.toThrow("db down");
    expect(db.state.entry).toMatchObject({ status: "pending", resultRef: "pi-new", error: "db down" });
    db.state.paperInvoices.add("pi-new");
    await confirmBookEntry("e1", OWNER, { card: { debitIds: ["card-1"] } }, deps);
    expect(mocks.createPaperInvoice).toHaveBeenCalledTimes(1);
    expect(mocks.linkCardDebits).toHaveBeenCalledTimes(2);
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "pi-new" });
  });

  it("«Отметить без выписки» → the old paper card mark, flagged", async () => {
    entry("paper_invoice", cardPaper);
    await confirmBookEntry("e1", OWNER, { card: { withoutStatement: true } }, deps);
    expect((mocks.createPaperInvoice.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({ payment: { mode: "card" } });
    expect(mocks.linkCardDebits).not.toHaveBeenCalled();
    expect((db.state.entry!.data as { cardMarkedWithoutStatement?: boolean }).cardMarkedWithoutStatement).toBe(true);
  });

  it("«Отметить без выписки» after an unfinished card link → the card mark goes on the invoice already entered", async () => {
    entry("paper_invoice", cardPaper, { resultRef: "pi-old" });
    db.state.paperInvoices.add("pi-old");
    await confirmBookEntry("e1", OWNER, { card: { withoutStatement: true } }, deps);
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
    expect(mocks.markCardPaid).toHaveBeenCalledWith(expect.objectContaining({ id: "pi-old" }), OWNER);
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "pi-old" });
  });

  it("cash / own paper invoices are unchanged (no picker)", async () => {
    entry("paper_invoice", paperData);
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect(mocks.loadEntryCardCandidates).not.toHaveBeenCalled();
    expect(db.state.entry!.status).toBe("confirmed");
  });
});

describe("confirmBookEntry — a «Верно» cut off midway (QA B#4)", () => {
  it("processing for over 5 min → pending again: «Верно» works", async () => {
    entry("paper_invoice", paperData, { status: "processing", updatedAt: new Date(NOW.getTime() - 6 * 60_000) });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect(db.state.entry!.status).toBe("confirmed");
  });

  it("the admin list shows a cut-off «processing» as pending with «прошлое подтверждение оборвалось»", () => {
    entry("paper_invoice", paperData, { status: "processing", updatedAt: new Date(NOW.getTime() - 6 * 60_000) });
    const dto = toEntryDto(db.state.entry as never, NOW);
    expect(dto).toMatchObject({ status: "pending", staleProcessing: true });
    entry("paper_invoice", paperData, { status: "processing", updatedAt: new Date(NOW.getTime() - 60_000) });
    expect(toEntryDto(db.state.entry as never, NOW)).toMatchObject({ status: "processing" });
    expect(toEntryDto(db.state.entry as never, NOW).staleProcessing).toBeUndefined();
    expect(getTelegramBookLabels("ru").s2.staleProcessing).toContain("Прошлое подтверждение оборвалось");
  });

  it("processing for less than 5 min → still busy", async () => {
    entry("paper_invoice", paperData, { status: "processing", updatedAt: new Date(NOW.getTime() - 60_000) });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, code: "busy" });
  });

  it("the paper invoice id is written right after it is entered: a follow-up failure, then the retry reuses it", async () => {
    entry("paper_invoice", { ...paperData, cashSource: "staff" });
    db.prisma.purchaseInvoice.update.mockRejectedValueOnce(new Error("cash note failed"));
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toThrow("cash note failed");
    expect(db.state.entry).toMatchObject({ status: "pending", resultRef: "pi-new" });
    db.state.paperInvoices.add("pi-new");
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect(mocks.createPaperInvoice).toHaveBeenCalledTimes(1);
    expect(db.state.invoiceUpdates.at(-1)).toMatchObject({ cashNote: "Бумажная накладная · Свои деньги: Виталий" });
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "pi-new" });
  });

  it("the final «confirmed» write failing puts the entry back to pending (not stuck in processing)", async () => {
    entry("paper_invoice", paperData);
    const update = db.prisma.telegramBookEntry.update;
    // 1st update: resultRef right after create; 2nd: «confirmed» → fails.
    update.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(db.state.entry!, data);
      return { ...db.state.entry };
    });
    update.mockRejectedValueOnce(new Error("timeout"));
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toThrow("timeout");
    expect(db.state.entry).toMatchObject({ status: "pending", resultRef: "pi-new" });
  });
});

describe("confirmBookEntry — client paid", () => {
  const data = { fiscalInvoiceId: "fi-1", invoiceNumber: "EBN000123", buyerName: "FIRMA SRL", buyerIdno: "1009600000001", amount: 1250, method: "cash" };

  it("settles like «Закрыть наличными» on the day it was sent; «без бона» → no photo, marked in the ref", async () => {
    entry("client_paid", { ...data, noBon: true }, { photoKeys: [], senderName: "Ангелина" });
    await confirmBookEntry("e1", OWNER, {}, deps);
    const arg = (mocks.settleFiscalInvoicesPos.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(arg).toMatchObject({ ids: ["fi-1"], method: "cash", photoKey: null, at: SUBMITTED });
    expect(arg.receiptRef).toMatch(/^Manual cash \d{2}\.\d{2}\.2026 · Telegram: Ангелина · без бона$/);
    expect(db.state.entry).toMatchObject({ status: "confirmed", resultRef: "fi-1" });
  });

  it("with a bon photo → the photo is attached", async () => {
    entry("client_paid", data, { photoKeys: ["receipts/1009600000001/1766700000000-abcdefgh-file_2.jpg"] });
    await confirmBookEntry("e1", OWNER, {}, deps);
    expect((mocks.settleFiscalInvoicesPos.mock.calls[0] as unknown as [Record<string, unknown>])[0].photoKey).toBe(
      "receipts/1009600000001/1766700000000-abcdefgh-file_2.jpg",
    );
  });

  it("already paid → 409 «уже оплачена»", async () => {
    entry("client_paid", data);
    mocks.settleFiscalInvoicesPos.mockResolvedValueOnce({ ok: false, error: "invoices_not_open_or_wrong_buyer" } as never);
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("уже оплачена") });
  });
});

describe("review guards and «Отклонить»", () => {
  it("only pending entries: confirmed → 409, processing → 409, draft → 404", async () => {
    entry("paper_invoice", paperData, { status: "confirmed" });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, code: "already_reviewed" });
    entry("paper_invoice", paperData, { status: "processing", updatedAt: new Date(NOW.getTime() - 60_000) });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 409, code: "busy" });
    entry("paper_invoice", paperData, { status: "draft" });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ status: 404 });
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
  });

  it("reject needs a reason, writes nothing but the entry, tells the sender why", async () => {
    entry("paper_invoice", paperData);
    await expect(rejectBookEntry("e1", OWNER, "  ", deps)).rejects.toMatchObject({ status: 400, code: "reason_required" });
    const dto = await rejectBookEntry("e1", OWNER, "Это не та накладная", deps);
    expect(dto).toMatchObject({ status: "rejected", rejectReason: "Это не та накладная", reviewedByName: "Анатолий" });
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
    expect(db.state.audit).toEqual([expect.objectContaining({ action: "telegram_reject", entityId: "e1" })]);
    expect(notify).toHaveBeenCalledWith("200", expect.stringContaining("❌ Отклонено"));
    expect(notify).toHaveBeenCalledWith("200", expect.stringContaining("Причина: Это не та накладная"));
  });

  it("an entry from the group: the notice goes to the group, addressed by name", async () => {
    entry("paper_invoice", paperData, { chatId: "-1001234567890" });
    await rejectBookEntry("e1", OWNER, "Нет фото", deps);
    expect(notify).toHaveBeenCalledWith("-1001234567890", expect.stringMatching(/^Виталий, ❌ Отклонено: /));
  });
});

describe("confirmBookEntry — «Нужно перечисление» (stage 2)", () => {
  const transfer = {
    bought: true,
    paySource: "transfer",
    supplierIdno: IDNO,
    supplierName: "PRINT SUPPLY SRL",
    purchaseInvoiceId: "pi-1",
    invoiceNumber: "EBP000123",
    amount: 750,
  };

  it("only marks the invoice (transfer_requested_*), no payment written, sender told", async () => {
    entry("purchase_paid", transfer, { photoKeys: [], fileIds: [] });
    const dto = await confirmBookEntry("e1", OWNER, {}, deps);
    expect(db.state.invoiceUpdates).toEqual([{ id: "pi-1", transferRequestedAt: SUBMITTED, transferRequestedByName: "Виталий" }]);
    expect(mocks.markCashPaid).not.toHaveBeenCalled();
    expect(mocks.markCardPaid).not.toHaveBeenCalled();
    expect(mocks.createPaperInvoice).not.toHaveBeenCalled();
    expect(dto).toMatchObject({ status: "confirmed", resultRef: "pi-1" });
    expect(notify).toHaveBeenCalledWith("200", "✅ Проверено: нужно перечисление PRINT SUPPLY SRL · EBP000123 · 750 лей");
  });

  it("QA X-SERVICE EBP000467385: the invoice is already in a maib payment order → no «Попросили перечислить» mark, confirmed with a note, sender told", async () => {
    entry("purchase_paid", { ...transfer, purchaseInvoiceId: "pi-maib", invoiceNumber: "EBP000467385", supplierName: "X-SERVICE SRL" }, { photoKeys: [], fileIds: [] });
    db.state.orders.set("pi-maib", { documentNumber: "261225006", status: "succeeded" });
    const dto = await confirmBookEntry("e1", OWNER, {}, deps);
    expect(db.state.invoiceUpdates).toEqual([]);
    expect(dto).toMatchObject({ status: "confirmed", resultRef: "pi-maib", data: { inPaymentOrder: "261225006" } });
    expect(notify).toHaveBeenCalledWith("200", expect.stringMatching(/^✅ Проверено: нужно перечисление X-SERVICE SRL · EBP000467385 .* — уже в платёжке maib № 261225006$/));
    expect(JSON.stringify(db.state.audit[0])).toContain("261225006");
  });

  it("a missing invoice → 404, the entry stays pending", async () => {
    entry("purchase_paid", { ...transfer, purchaseInvoiceId: "missing" });
    await expect(confirmBookEntry("e1", OWNER, {}, deps)).rejects.toMatchObject({ code: "not_found", status: 404 });
    expect(db.state.entry!.status).toBe("pending");
  });
});
