import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  user: { id: "u1", role: "superadmin" } as { id: string; role: string } | null,
  live: true,
  syncFiscalInvoices: vi.fn(),
  runPostIngestEnrichment: vi.fn(),
  trackJob: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSessionUser: async () => m.user }));
vi.mock("@/lib/roles", () => ({ isSuperAdmin: (r: string) => r === "superadmin" }));
vi.mock("@/lib/efactura", () => ({ isEFacturaLive: () => m.live }));
vi.mock("@/lib/efactura/sync", () => ({
  syncFiscalInvoices: m.syncFiscalInvoices,
  runPostIngestEnrichment: m.runPostIngestEnrichment,
}));
vi.mock("@/lib/jobs/cronJobs", () => ({ salesSummary: () => "summary" }));
vi.mock("@/lib/jobs/jobRun", () => ({ trackJob: m.trackJob }));

import { POST } from "./route";

let outcome: { skipped?: string | null; summary?: string } | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  m.user = { id: "u1", role: "superadmin" };
  m.live = true;
  outcome = null;
  m.syncFiscalInvoices.mockResolvedValue({ fetched: 0, searchedListed: 4 });
  m.runPostIngestEnrichment.mockResolvedValue({ enrichProcessed: 1, enrichRemaining: 0 });
  m.trackJob.mockImplementation(async (_job: string, task: () => Promise<{ value: unknown }>) => {
    try {
      const out = await task();
      outcome = out as typeof outcome;
      return { ok: true, value: out.value, durationMs: 1 };
    } catch (e) {
      return { ok: false, error: (e as Error).message, durationMs: 1 };
    }
  });
});

describe("POST /api/admin/fiscal-invoices/sync", () => {
  it("is recorded as a manual efactura_sales run and keeps its answer shape", async () => {
    const res = await POST();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ live: true, result: { searchedListed: 4 }, enrichment: { enrichProcessed: 1 } });
    expect(m.trackJob.mock.calls[0]![0]).toBe("efactura_sales");
    expect(m.trackJob.mock.calls[0]![2]).toMatchObject({ slot: "manual" });
    expect(outcome).toMatchObject({ summary: "summary", skipped: null });
  });

  it("a failed sync answers 500 with the reason", async () => {
    m.syncFiscalInvoices.mockRejectedValue(new Error("e-Factura не отдала списки продаж"));
    const res = await POST();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "e-Factura не отдала списки продаж" });
  });

  it("mock mode is recorded as skipped", async () => {
    m.live = false;
    await POST();
    expect(outcome).toMatchObject({ skipped: "efactura_mock" });
  });

  it("only a super admin may run it, nothing is recorded otherwise", async () => {
    m.user = { id: "u2", role: "admin" };
    expect((await POST()).status).toBe(403);
    m.user = null;
    expect((await POST()).status).toBe(401);
    expect(m.trackJob).not.toHaveBeenCalled();
  });
});
