/**
 * The e-Factura purchase sync and the history backfill never update, overwrite or delete
 * a «Бумажная накладная», even when SFS lists an invoice with the same seria + number.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  purchaseInvoice: {
    upsert: vi.fn(),
    findMany: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    update: vi.fn(),
    createMany: vi.fn(async () => ({ count: 0 })),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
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
import { backfillPurchaseInvoices } from "./backfillPurchaseInvoices";

type Where = Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("paper rows vs the e-Factura sync", () => {
  it("sync: an SFS identity with a paper row's key is skipped; detail / review queues leave paper out", async () => {
    client.searchInvoices.mockImplementation(async ({ status }: { status?: number } = {}) =>
      status === undefined || status === 7
        ? [
            { seria: "AAX", number: "0546002", status: 7 },
            { seria: "EAA", number: "000000001", status: 7 },
          ]
        : [],
    );
    const wheres: Where[] = [];
    db.purchaseInvoice.findMany.mockImplementation(async ({ where }: { where: Where }) => {
      wheres.push(where);
      if (where.source === "paper") return [{ seria: "AAX", number: "0546002" }];
      return [];
    });

    await syncPurchaseInvoices();

    const upserted = db.purchaseInvoice.upsert.mock.calls.map(
      (c) => (c[0] as { where: { seria_number: { seria: string; number: string } } }).where.seria_number,
    );
    expect(upserted.length).toBeGreaterThan(0);
    expect(upserted.every((k) => k.seria === "EAA")).toBe(true);
    // Detail fetch queue and the open-lines queue both exclude paper rows.
    const pending = wheres.find((w) => w.detailsFetchedAt === null);
    expect(pending).toMatchObject({ historical: false, source: { not: "paper" } });
    expect(wheres.filter((w) => w.lines).every((w) => (w.source as Where | undefined)?.not === "paper")).toBe(true);
    expect(db.purchaseInvoice.delete).not.toHaveBeenCalled();
    expect(db.purchaseInvoice.deleteMany).not.toHaveBeenCalled();
  });

  it("backfill: a paper row with the same key keeps its status; totals queue leaves paper out", async () => {
    client.searchInvoices.mockResolvedValue([{ seria: "AAX", number: "0546002", status: 8 }]);
    const wheres: Where[] = [];
    db.purchaseInvoice.findMany.mockImplementation(async ({ where }: { where?: Where } = {}) => {
      if (where) wheres.push(where);
      if (!where) return [{ id: "paper-1", seria: "AAX", number: "0546002", eFacturaStatus: 3, source: "paper" }];
      return [];
    });

    await backfillPurchaseInvoices({ from: new Date("2026-07-01"), to: new Date("2026-08-01"), now: new Date("2026-12-26"), maxDetails: 5, client: client as never });

    expect(db.purchaseInvoice.update).not.toHaveBeenCalled();
    expect(db.purchaseInvoice.createMany).not.toHaveBeenCalled();
    expect(wheres.find((w) => w.detailsFetchedAt === null)).toMatchObject({ historical: true, source: { not: "paper" } });
  });
});
