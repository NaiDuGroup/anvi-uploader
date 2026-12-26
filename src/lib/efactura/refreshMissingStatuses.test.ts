import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  studioCustomer: { findFirst: vi.fn() },
  fiscalInvoice: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    count: vi.fn(),
  },
}));
const client = vi.hoisted(() => ({ getInvoiceBySeriaNumber: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./index", () => ({
  getEFacturaClient: () => client,
  isEFacturaLive: () => true,
}));

import { refreshMissingInvoiceStatuses } from "./sync";

const row = (id: string, number: string, status: number) => ({ id, seria: "EBN", number, eFacturaStatus: status });

describe("refreshMissingInvoiceStatuses: «sent» invoices are re-checked", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.fiscalInvoice.update.mockResolvedValue({});
    client.getInvoiceBySeriaNumber.mockResolvedValue(null);
  });

  it("asks e-Factura about a status-7 invoice even when 500+ archived rows exist", async () => {
    const archived = Array.from({ length: 500 }, (_, i) => row(`a${i}`, String(100000000 + i), 6));
    db.fiscalInvoice.findMany.mockImplementation(async (args: { where: { eFacturaStatus: unknown } }) =>
      args.where.eFacturaStatus === 7 ? [row("usm", "000461953", 7)] : archived,
    );

    const res = await refreshMissingInvoiceStatuses(new Set(), { limit: 5, delayMs: 0 });

    expect(client.getInvoiceBySeriaNumber).toHaveBeenCalledWith("EBN", "000461953");
    expect(client.getInvoiceBySeriaNumber.mock.calls[0]).toEqual(["EBN", "000461953"]);
    expect(res.checked).toBe(5);
  });

  it("skips invoices still listed by the sync and never checks one row twice", async () => {
    db.fiscalInvoice.findMany.mockImplementation(async (args: { where: { eFacturaStatus: unknown } }) =>
      args.where.eFacturaStatus === 7 ? [row("s1", "000000001", 7), row("s2", "000000002", 7)] : [row("s1", "000000001", 7)],
    );

    const res = await refreshMissingInvoiceStatuses(new Set(["EBN|000000002"]), { delayMs: 0 });

    expect(client.getInvoiceBySeriaNumber.mock.calls.map((c) => c[1])).toEqual(["000000001"]);
    expect(res.checked).toBe(1);
  });
});
