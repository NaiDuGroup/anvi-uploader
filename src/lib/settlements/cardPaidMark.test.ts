/**
 * «Оплачено картой фирмы» (`markCardPaid`, used by the Telegram bot): a receipt mark on one
 * supplier invoice, refused like a cash mark; plus the new cash source «staff» in the summary.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  type Row = Record<string, unknown> & { id: string };
  const state = {
    invoices: [] as Row[],
    confirmed: {} as Record<string, number>,
    inOrder: new Set<string>(),
    deletedSuggestions: [] as string[],
    audit: [] as Array<Record<string, unknown>>,
  };
  const prisma = {
    purchaseInvoice: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const r = state.invoices.find((i) => i.id === where.id);
        return r ? { ...r, paymentAllocations: state.confirmed[r.id] ? [{ amount: state.confirmed[r.id] }] : [] } : null;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const r = state.invoices.find((i) => i.id === where.id && i.cashPaidAt == null && i.receiptSettledAt == null);
        if (!r) return { count: 0 };
        Object.assign(r, data);
        return { count: 1 };
      }),
    },
    supplierPaymentOrderInvoice: {
      findMany: vi.fn(async ({ where }: { where: { purchaseInvoiceId: string } }) =>
        state.inOrder.has(where.purchaseInvoiceId) ? [{ purchaseInvoiceId: where.purchaseInvoiceId }] : [],
      ),
    },
    supplierPaymentAllocation: {
      deleteMany: vi.fn(async ({ where }: { where: { purchaseInvoiceId: { in: string[] } } }) => {
        state.deletedSuggestions.push(...where.purchaseInvoiceId.in);
        return { count: 0 };
      }),
    },
    reconciliationAuditLog: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        state.audit.push(...data);
        return { count: data.length };
      }),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  return { state, prisma };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma, default: db.prisma }));

import { markCardPaid } from "./cashPaidLoad";
import { CASH_SOURCES, summarizeCash } from "./cashPaid";

const live = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  seria: "EAA",
  number: "000555666",
  supplierIdno: "1003600012345",
  totalAmount: 480.5,
  issueDate: new Date("2026-12-20T12:00:00Z"),
  eFacturaStatus: 3,
  receiptSettledAt: null,
  cashPaidAt: null,
  ...extra,
});
const ACTOR = { id: "u1", name: "Анатолий" };
const PAID = new Date("2026-12-25T12:00:00.000Z");

beforeEach(() => {
  db.state.invoices = [];
  db.state.confirmed = {};
  db.state.inOrder = new Set();
  db.state.deletedSuggestions = [];
  db.state.audit = [];
});

describe("markCardPaid", () => {
  it("sets the card receipt mark, drops open suggestions, logs «card_paid_marked»", async () => {
    db.state.invoices = [live("a")];
    const r = await markCardPaid({ id: "a", paidAt: PAID, ref: "Оплачено картой фирмы (Telegram, Виталий)", note: { sender: "Виталий" } }, ACTOR);
    expect(r).toEqual({ done: true, block: null, sum: 480.5 });
    expect(db.state.invoices[0]).toMatchObject({ receiptMethod: "card", receiptSettledAt: PAID, receiptRef: "Оплачено картой фирмы (Telegram, Виталий)" });
    expect(db.state.deletedSuggestions).toEqual(["a"]);
    expect(db.state.audit).toEqual([
      expect.objectContaining({ action: "card_paid_marked", entityId: "a", userName: "Анатолий", counterpartyIdno: "1003600012345" }),
    ]);
  });

  it.each([
    ["not_found", "zzz", {}],
    ["not_live", "a", { eFacturaStatus: 0 }],
    ["receipt", "a", { receiptSettledAt: new Date() }],
    ["already_cash", "a", { cashPaidAt: new Date() }],
  ] as const)("refused: %s", async (block, id, extra) => {
    db.state.invoices = [live("a", extra)];
    const r = await markCardPaid({ id, paidAt: PAID, ref: "x" }, ACTOR);
    expect(r).toEqual({ done: false, block, sum: 0 });
    expect(db.state.audit).toEqual([]);
  });

  it("refused when a bank payment is linked or a maib order pays it", async () => {
    db.state.invoices = [live("a"), live("b")];
    db.state.confirmed = { a: 100 };
    db.state.inOrder = new Set(["b"]);
    expect((await markCardPaid({ id: "a", paidAt: PAID, ref: "x" }, ACTOR)).block).toBe("has_allocations");
    expect((await markCardPaid({ id: "b", paidAt: PAID, ref: "x" }, ACTOR)).block).toBe("in_payment_order");
  });
});

describe("cash source «staff»", () => {
  it("is a cash source and has its own total", () => {
    expect(CASH_SOURCES).toContain("staff");
    const s = summarizeCash([
      { amount: 100, source: "till" },
      { amount: 40.5, source: "staff" },
      { amount: 9.5, source: "staff" },
    ]);
    expect(s.bySource.staff).toEqual({ count: 2, sum: 50 });
    expect(s.sum).toBe(150);
  });
});
