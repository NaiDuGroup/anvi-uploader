import { describe, expect, it } from "vitest";
import type { SerializedBankTransaction } from "./serialize";
import { patchQueuePage } from "./queuePatch";

const tx = (id: string, o: Partial<SerializedBankTransaction> = {}): SerializedBankTransaction => ({
  id,
  statementId: "s",
  bookingDate: "2026-09-29T00:00:00.000Z",
  valueDate: null,
  direction: "CREDIT",
  amount: "5338.00",
  currency: "MDL",
  counterpartyName: "II STRUC ALIN",
  counterpartyIdno: "1017604005798",
  counterpartyIban: null,
  purpose: "Achitarea pu etichete",
  documentNumber: "1",
  bankRef: null,
  txTypeCode: "1",
  matchStatus: "UNMATCHED",
  historicalDocument: null,
  allocatedAmount: "0.00",
  unallocatedAmount: "5338.00",
  allocations: [],
  createdAt: "2026-12-25T00:00:00.000Z",
  ...o,
});

const page = (ids: string[], total = ids.length, pageSize = 50) => ({
  rows: ids.map((id) => ({ transaction: tx(id), suggestions: [{ fiscalNumber: "EBJ000004666" }], hasOpenReceivables: true })),
  total,
  page: 1,
  pageSize,
  totalPages: Math.max(1, Math.ceil(total / pageSize)),
});

describe("patchQueuePage", () => {
  it("removes a confirmed (MATCHED) row at once and lowers the total", () => {
    const out = patchQueuePage(page(["a", "b", "c"], 13), tx("b", { matchStatus: "MATCHED" }))!;
    expect(out.rows.map((r) => r.transaction.id)).toEqual(["a", "c"]);
    expect(out.total).toBe(12);
  });

  it("removes an ignored row", () => {
    const out = patchQueuePage(page(["a", "b"]), tx("a", { matchStatus: "IGNORED" }))!;
    expect(out.rows.map((r) => r.transaction.id)).toEqual(["b"]);
    expect(out.total).toBe(1);
  });

  it("keeps a partly allocated row and shows its confirmed state (no stale suggestion)", () => {
    const after = tx("a", {
      matchStatus: "SUGGESTED",
      allocatedAmount: "5000.00",
      unallocatedAmount: "338.00",
      allocations: [
        {
          id: "al",
          fiscalInvoiceId: "f",
          fiscalNumber: "EBJ000004666",
          invoiceId: null,
          invoiceNumber: null,
          targetLabel: "EBJ000004666",
          clientName: "STRUC",
          amount: "5000.00",
          matchedBy: "MANUAL",
          confidence: null,
          note: null,
        } as SerializedBankTransaction["allocations"][number],
      ],
    });
    const out = patchQueuePage(page(["a", "b"]), after)!;
    expect(out.rows).toHaveLength(2);
    expect(out.rows[0].transaction).toBe(after);
    expect(out.rows[0].suggestions).toEqual([]);
    expect(out.rows[0]).toHaveProperty("hasOpenReceivables", true);
    expect(out.total).toBe(2);
  });

  it("takes a known «no open invoices» so the leftover shows as overpaid at once", () => {
    const out = patchQueuePage(page(["a"]), tx("a", { matchStatus: "SUGGESTED" }), { hasOpenReceivables: false })!;
    expect(out.rows[0]).toHaveProperty("hasOpenReceivables", false);
  });

  it("payer drill-down lists every status: the row stays with its new state", () => {
    const out = patchQueuePage(page(["a"]), tx("a", { matchStatus: "MATCHED" }), { everyStatus: true })!;
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0].transaction.matchStatus).toBe("MATCHED");
  });

  it("leaves the page alone when the row is not on it or nothing came back", () => {
    const p = page(["a"]);
    expect(patchQueuePage(p, tx("zzz", { matchStatus: "MATCHED" }))).toBe(p);
    expect(patchQueuePage(p, null)).toBe(p);
    expect(patchQueuePage(undefined, tx("a"))).toBeUndefined();
  });

  it("recounts pages", () => {
    const out = patchQueuePage(page(["a"], 51, 50), tx("a", { matchStatus: "MATCHED" }))!;
    expect(out.total).toBe(50);
    expect(out.totalPages).toBe(1);
  });
});
