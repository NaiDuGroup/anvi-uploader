import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  purchaseInvoice: { upsert: vi.fn(), findMany: vi.fn(), findUniqueOrThrow: vi.fn() },
  purchaseInvoiceLine: { update: vi.fn() },
  supplierItemMapping: { findUnique: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
}));
const client = vi.hoisted(() => ({ searchInvoices: vi.fn(), getInvoiceBySeriaNumber: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db, HEAVY_TX_OPTIONS: {} }));
vi.mock("@/lib/efactura", async (orig) => ({ ...(await orig<typeof import("@/lib/efactura")>()), getEFacturaBuyerClient: () => client }));
vi.mock("./postPurchaseLine", () => ({
  PostLineFailure: class extends Error {},
  postPurchaseLine: vi.fn(),
  refreshInvoiceStatus: vi.fn(),
  supplierKey: () => "1003600000000",
}));
vi.mock("./receiptLinking", () => ({ findUnlinkedReceipts: vi.fn(async () => []) }));
vi.mock("./unifiedStockTarget", () => ({ unifiedVariantUnit: vi.fn() }));
vi.mock("./supplierRulesApply", () => ({ applyPoliciesToInvoices: vi.fn(async () => ({ ignoredByRule: 0, ignoredByCutoff: 0 })) }));
vi.mock("./supplierBankAccounts", () => ({ rememberSupplierBankAccount: vi.fn() }));
vi.mock("./purchaseCostBasis", () => ({ purchaseCostsIncludeVat: vi.fn(async () => true) }));

import { syncPurchaseInvoices } from "./syncPurchaseInvoices";

const line = (id: string) => ({ id, normalizedName: `n-${id}`, status: "UNMATCHED", mappingId: null, unitPriceExVat: null, quantity: 1 });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.supplierItemMapping.findUnique.mockResolvedValue(null);
});

describe("syncPurchaseInvoices", () => {
  it("counts invoices to review besides lines", async () => {
    client.searchInvoices.mockResolvedValue([]);
    db.purchaseInvoice.findMany.mockImplementation(async ({ where }: { where: { detailsFetchedAt: unknown } }) =>
      where.detailsFetchedAt === null ? [] : [{ id: "i1" }, { id: "i2" }, { id: "i3" }],
    );
    const lines: Record<string, ReturnType<typeof line>[]> = { i1: [line("a"), line("b")], i2: [line("c")], i3: [] };
    db.purchaseInvoice.findUniqueOrThrow.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      deliveryDate: null,
      issueDate: null,
      createdAt: new Date("2026-12-01"),
      lines: lines[where.id],
    }));

    const res = await syncPurchaseInvoices();
    expect(res).toMatchObject({ needsReview: 3, needsReviewInvoices: 2, stoppedByTime: false });
  });

  it("time budget: no new XML fetch or mapping pass after the deadline", async () => {
    client.searchInvoices.mockResolvedValue([{ seria: "EAA", number: "1", status: 7 }]);
    client.getInvoiceBySeriaNumber.mockResolvedValue(null);
    db.purchaseInvoice.findMany.mockImplementation(async ({ where }: { where: { detailsFetchedAt: unknown } }) =>
      where.detailsFetchedAt === null
        ? [
            { id: "p1", seria: "EAA", number: "1" },
            { id: "p2", seria: "EAA", number: "2" },
            { id: "p3", seria: "EAA", number: "3" },
          ]
        : [{ id: "i1" }],
    );

    const res = await syncPurchaseInvoices({ shouldStop: () => client.getInvoiceBySeriaNumber.mock.calls.length >= 1 });

    expect(client.searchInvoices).toHaveBeenCalledTimes(2);
    expect(db.purchaseInvoice.upsert).toHaveBeenCalledTimes(2);
    expect(client.getInvoiceBySeriaNumber).toHaveBeenCalledTimes(1);
    expect(db.purchaseInvoice.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(res).toMatchObject({ discovered: 2, remainingDetails: 2, stoppedByTime: true, needsReviewInvoices: 0 });
  });
});
