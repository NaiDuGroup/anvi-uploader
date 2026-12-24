import { describe, it, expect } from "vitest";
import { Prisma } from "@prisma/client";
import { reopenUncoveredFiscalInvoices, staysPaid } from "./paidStatus";

const D = (n: string) => new Prisma.Decimal(n);

describe("staysPaid", () => {
  it("receipt-settled invoices stay paid with no bank money at all", () => {
    expect(staysPaid({ totalAmount: D("500"), receiptSettledAt: new Date() }, null)).toBe(true);
  });

  it("stays paid while remaining allocations cover the total", () => {
    expect(staysPaid({ totalAmount: D("500"), receiptSettledAt: null }, D("500"))).toBe(true);
    expect(staysPaid({ totalAmount: D("500"), receiptSettledAt: null }, D("600"))).toBe(true);
  });

  it("reopens when partly covered or not covered", () => {
    expect(staysPaid({ totalAmount: D("500"), receiptSettledAt: null }, D("499.99"))).toBe(false);
    expect(staysPaid({ totalAmount: D("500"), receiptSettledAt: null }, undefined)).toBe(false);
  });

  it("an invoice without a total can't be proven covered", () => {
    expect(staysPaid({ totalAmount: null, receiptSettledAt: null }, D("100"))).toBe(false);
  });
});

interface FakeInvoice {
  id: string;
  seria: string;
  number: string;
  buyerIdno: string | null;
  totalAmount: Prisma.Decimal | null;
  receiptSettledAt: Date | null;
  paidAt: Date | null;
}

function fakeDb(
  invoices: FakeInvoice[],
  allocations: { fiscalInvoiceId: string; amount: Prisma.Decimal; feeWriteOff?: Prisma.Decimal | null }[],
) {
  const updates: string[][] = [];
  const db = {
    fiscalInvoice: {
      findMany: async ({ where }: { where: { id: { in: string[] }; paidAt: { not: null } } }) =>
        invoices.filter((f) => where.id.in.includes(f.id) && f.paidAt != null),
      updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: { paidAt: null } }) => {
        updates.push(where.id.in);
        for (const f of invoices) if (where.id.in.includes(f.id)) f.paidAt = data.paidAt;
        return { count: where.id.in.length };
      },
    },
    paymentAllocation: {
      groupBy: async ({ where }: { where: { fiscalInvoiceId: { in: string[] } } }) => {
        const by = new Map<string, { amount: Prisma.Decimal; fee: Prisma.Decimal }>();
        for (const a of allocations) {
          if (!where.fiscalInvoiceId.in.includes(a.fiscalInvoiceId)) continue;
          const prev = by.get(a.fiscalInvoiceId) ?? { amount: D("0"), fee: D("0") };
          by.set(a.fiscalInvoiceId, {
            amount: prev.amount.plus(a.amount),
            fee: prev.fee.plus(a.feeWriteOff ?? D("0")),
          });
        }
        return [...by].map(([fiscalInvoiceId, sum]) => ({
          fiscalInvoiceId,
          _sum: { amount: sum.amount, feeWriteOff: sum.fee },
        }));
      },
      updateMany: async ({ where }: { where: { fiscalInvoiceId: { in: string[] } } }) => {
        let count = 0;
        for (const a of allocations) {
          if (where.fiscalInvoiceId.in.includes(a.fiscalInvoiceId) && a.feeWriteOff != null) {
            a.feeWriteOff = null;
            count++;
          }
        }
        return { count };
      },
    },
  };
  return { db: db as unknown as Parameters<typeof reopenUncoveredFiscalInvoices>[0], updates, invoices };
}

const inv = (id: string, total: string, extra: Partial<FakeInvoice> = {}): FakeInvoice => ({
  id,
  seria: "AAQ",
  number: id,
  buyerIdno: "1000000000001",
  totalAmount: D(total),
  receiptSettledAt: null,
  paidAt: new Date("2026-11-20"),
  ...extra,
});

describe("reopenUncoveredFiscalInvoices", () => {
  it("does nothing for an empty list", async () => {
    const { db, updates } = fakeDb([], []);
    expect(await reopenUncoveredFiscalInvoices(db, [null, undefined])).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("reopens uncovered, keeps receipt-settled and still-covered invoices", async () => {
    const { db, updates, invoices } = fakeDb(
      [
        inv("1", "500"), // its only allocation was deleted
        inv("2", "300", { receiptSettledAt: new Date("2026-11-19") }), // paid at the till
        inv("3", "200"), // still covered by another statement's payment
        inv("4", "400"), // partly covered now
        inv("5", "100", { paidAt: null }), // was not paid: untouched
      ],
      [
        { fiscalInvoiceId: "3", amount: D("200") },
        { fiscalInvoiceId: "4", amount: D("150") },
      ],
    );
    const res = await reopenUncoveredFiscalInvoices(db, ["1", "2", "3", "4", "5", "1", null]);
    expect(res.map((r) => r.id).sort()).toEqual(["1", "4"]);
    expect(res.find((r) => r.id === "4")).toMatchObject({ allocated: "150.00", totalAmount: "400.00" });
    expect(updates).toHaveLength(1);
    expect(invoices.filter((f) => f.paidAt == null).map((f) => f.id).sort()).toEqual(["1", "4", "5"]);
  });

  it("a written-off bank fee keeps the invoice paid", async () => {
    // WP Logistik: 19 137,55 arrived for 19 195,00; 57,45 is the bank fee.
    const { db, updates } = fakeDb(
      [inv("1", "19195")],
      [
        { fiscalInvoiceId: "1", amount: D("9013.50") },
        { fiscalInvoiceId: "1", amount: D("10124.05"), feeWriteOff: D("57.45") },
      ],
    );
    expect(await reopenUncoveredFiscalInvoices(db, ["1"])).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("reopening an invoice drops its fee write-off", async () => {
    // The advance was unmatched: the final payment + fee no longer close it.
    const allocations = [
      { fiscalInvoiceId: "1", amount: D("10124.05"), feeWriteOff: D("57.45") as Prisma.Decimal | null },
    ];
    const { db } = fakeDb([inv("1", "19195")], allocations);
    const res = await reopenUncoveredFiscalInvoices(db, ["1"]);
    expect(res.map((r) => r.id)).toEqual(["1"]);
    expect(res[0].allocated).toBe("10181.50");
    expect(allocations[0].feeWriteOff).toBeNull();
  });

  it("issues no update when everything stays paid", async () => {
    const { db, updates } = fakeDb([inv("1", "500")], [{ fiscalInvoiceId: "1", amount: D("500") }]);
    expect(await reopenUncoveredFiscalInvoices(db, ["1"])).toEqual([]);
    expect(updates).toEqual([]);
  });
});

describe("journal text for a deleted statement", () => {
  it("shows file, period, payment count and reopened invoices", async () => {
    const { SETTLEMENT_EXTRA_LABELS } = await import("@/lib/settlements/checkLabels");
    const details = {
      fileName: "maib-nov.csv",
      periodFrom: "2026-11-01",
      periodTo: "2026-12-03",
      transactions: 156,
      reopened: ["AAQ1", "AAQ2"],
    };
    expect(SETTLEMENT_EXTRA_LABELS.ru.journal.details("statement_deleted", details)).toBe(
      "maib-nov.csv · 2026-11-01 – 2026-12-03 · платежей: 156 · снята оплата: AAQ1, AAQ2",
    );
    expect(SETTLEMENT_EXTRA_LABELS.ru.journal.actions.statement_deleted).toBe("Удалил выписку банка");
    expect(
      SETTLEMENT_EXTRA_LABELS.en.journal.details("statement_deleted", { ...details, reopened: [] }),
    ).toBe("maib-nov.csv · 2026-11-01 – 2026-12-03 · payments: 156");
  });
});
