/**
 * Automatic «Подобрать» (after a bank import / category change / purchase sync, A-2 / B-4):
 * only the cited-number + exact-amount rule confirms by itself; only touched suppliers;
 * a failure never reaches the caller.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/invoice/companyProfile", () => ({ getOrCreateCompanyProfile: vi.fn(async () => ({ fiscalCode: null })) }));
vi.mock("@/lib/reconciliation/credits", () => ({ loadRefunds: vi.fn(async () => []) }));
vi.mock("@/lib/reconciliation/operational", () => ({ loadOperationalIdnos: vi.fn(async () => new Set()) }));

import { mayAutoConfirm, suggestSupplierMatches, type SmInvoice, type SmPayment } from "./supplierMatch";
import { buildLinkIndex, runSupplierAutoMatchFor, touchedSupplierIdnos, type SupplierSources } from "./supplierMatchLoad";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const inv = (id: string, number: string, total: number, date: string): SmInvoice => ({
  id,
  seria: "EBN",
  number,
  total,
  issueDate: d(date),
  paidOnSpot: false,
});
const pay = (id: string, amount: number, date: string, purpose: string | null): SmPayment => ({
  id,
  amount,
  date: d(date),
  purpose,
  kind: "bank",
  document: id,
});

describe("mayAutoConfirm", () => {
  // EVS: a transfer citing EBN000025614 with its exact amount; another one only equal by amount.
  const out = suggestSupplierMatches({
    invoices: [inv("i1", "000025614", 15571.23, "2026-01-10"), inv("i2", "000045638", 10123.55, "2026-02-10")],
    payments: [
      pay("p1", 15571.23, "2026-01-20", "Plata conform e-factura Nr.EBN 000025614 din 10.01.2026"),
      pay("p2", 10123.55, "2026-02-20", "Plata servicii curierat"),
    ],
    allocations: [],
  });
  const cited = out.find((s) => s.paymentId === "p1")!;
  const exact = out.find((s) => s.paymentId === "p2")!;

  it("cited number + exact amount: confirmed in both a manual and an automatic run", () => {
    expect(cited.signal).toBe("cited");
    expect(cited.autoConfirm).toBe(true);
    expect(mayAutoConfirm(cited, "all")).toBe(true);
    expect(mayAutoConfirm(cited, "cited_exact")).toBe(true);
  });

  it("a unique equal amount: confirmed only when a person pressed «Подобрать»", () => {
    expect(exact.signal).toBe("exact");
    expect(exact.autoConfirm).toBe(true);
    expect(mayAutoConfirm(exact, "all")).toBe(true);
    expect(mayAutoConfirm(exact, "cited_exact")).toBe(false);
  });

  it("cited but the amount differs (VITOIL 5 000 vs 5 000,03): never confirmed by itself", () => {
    const [s] = suggestSupplierMatches({
      invoices: [inv("v1", "000484651", 5000.03, "2026-01-05")],
      payments: [pay("pv", 5000, "2026-01-06", "Plata conform e-factura Nr.EBN000484651 din 05-01-2026")],
      allocations: [],
    });
    expect(s!.signal).toBe("cited");
    expect(mayAutoConfirm(s!, "all")).toBe(false);
    expect(mayAutoConfirm(s!, "cited_exact")).toBe(false);
  });
});

describe("touchedSupplierIdnos", () => {
  const src = {
    purchases: [{ id: "inv1", supplierIdno: "111" }],
    debits: [
      { id: "tx1", counterpartyIdno: "222" },
      { id: "tx2", counterpartyIdno: " " },
    ],
    cards: [
      { debitId: "card1", idno: "333", ignored: false },
      { debitId: "card2", idno: "444", ignored: true },
    ],
  } as unknown as SupplierSources;
  const index = buildLinkIndex(src);

  it("named suppliers, the supplier of each new debit (transfer or card) and of each new invoice", () => {
    const got = touchedSupplierIdnos(
      { idnos: ["555", null, " "], paymentIds: ["tx1", "tx2", "card1", "card2", "unknown"], invoiceIds: ["inv1", "gone"] },
      index,
    );
    expect([...got].sort()).toEqual(["111", "222", "333", "555"]);
  });
});

describe("runSupplierAutoMatchFor", () => {
  it("nothing touched: returns at once without loading anything", async () => {
    await expect(runSupplierAutoMatchFor({ paymentIds: [] }, "bank_import")).resolves.toEqual({
      processed: 0,
      suggested: 0,
      confirmed: 0,
      idnos: [],
    });
  });

  it("a failure is logged and swallowed (the import / sync goes on)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    // `prisma` is an empty object here: the first query throws.
    await expect(runSupplierAutoMatchFor({ paymentIds: ["tx1"] }, "bank_import")).resolves.toBeNull();
    expect(err).toHaveBeenCalledWith(expect.stringContaining("automatic run after bank_import failed"), expect.anything());
    err.mockRestore();
  });
});
