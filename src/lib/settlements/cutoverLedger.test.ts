/**
 * «Дата начала учёта»: list row (computeSettlementsReport) = ledger (loadSettlementLedger)
 * with documents in the carry-over window, after the start and before the window.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

const SUP = "1004600016671";
const CLIENT = "1010600000001";
const OWN = "1023600000396";
const D = (v: number) => new Prisma.Decimal(v);
const day = (s: string) => new Date(`${s}T10:00:00.000Z`);

const bank = [
  // Pays the December supplier invoice in January.
  { id: "d1", direction: "DEBIT", currency: "MDL", amount: D(400), bookingDate: day("2026-01-10"), counterpartyIdno: SUP, counterpartyName: "SUP SRL", txTypeCode: "1", documentNumber: "11", purpose: "plata EA1", allocations: [] },
  // Old transfer, before the window: pays the old invoice EA0.
  { id: "d0", direction: "DEBIT", currency: "MDL", amount: D(999), bookingDate: day("2025-03-10"), counterpartyIdno: SUP, counterpartyName: "SUP SRL", txTypeCode: "1", documentNumber: "10", purpose: "plata", allocations: [] },
  // Client pays the December sale in January.
  { id: "c1", direction: "CREDIT", currency: "MDL", amount: D(1000), bookingDate: day("2026-01-15"), counterpartyIdno: CLIENT, counterpartyName: "CLIENT SRL", matchStatus: "UNMATCHED", documentNumber: "77", purpose: "plata", allocations: [] },
];
const purchases = [
  { id: "p0", seria: "EA", number: "0", supplierIdno: SUP, supplierName: "SUP SRL", totalAmount: D(999), issueDate: day("2025-03-01"), receiptRef: null, receiptMethod: null, receiptSettledAt: null, cashPaidAt: null, cashSource: null, cashNote: null, totalExVat: D(832.5), vatAmount: D(166.5) },
  { id: "p1", seria: "EA", number: "1", supplierIdno: SUP, supplierName: "SUP SRL", totalAmount: D(400), issueDate: day("2025-12-20"), receiptRef: null, receiptMethod: null, receiptSettledAt: null, cashPaidAt: null, cashSource: null, cashNote: null, totalExVat: D(333.33), vatAmount: D(66.67) },
  { id: "p2", seria: "EA", number: "2", supplierIdno: SUP, supplierName: "SUP SRL", totalAmount: D(150), issueDate: day("2026-02-01"), receiptRef: null, receiptMethod: null, receiptSettledAt: null, cashPaidAt: null, cashSource: null, cashNote: null, totalExVat: D(125), vatAmount: D(25) },
];
const sales = [
  { id: "f1", seria: "AAA", number: "1", buyerIdno: CLIENT, buyerName: "CLIENT SRL", totalAmount: D(1000), vatAmount: D(166.67), issueDate: day("2025-12-05"), receiptSettledAt: null },
  { id: "f0", seria: "AAA", number: "0", buyerIdno: CLIENT, buyerName: "CLIENT SRL", totalAmount: D(5000), vatAmount: D(833.33), issueDate: day("2025-05-05"), receiptSettledAt: null },
];

function matches(row: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (k === "OR") {
      if (!(v as Array<Record<string, unknown>>).some((w) => matches(row, w))) return false;
      continue;
    }
    if (k === "AND") continue;
    const val = row[k];
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const o = v as { in?: unknown[]; not?: unknown };
      if (o.in && !o.in.includes(val)) return false;
      if ("not" in o && (val === o.not || val == null)) return false;
    } else if (v === null) {
      if (val != null) return false;
    } else if (val !== v) return false;
  }
  return true;
}

vi.mock("@/lib/prisma", () => ({
  prisma: {
    bankTransaction: {
      findMany: vi.fn(async (args: { where?: Record<string, unknown> }) => bank.filter((d) => matches(d, args.where))),
    },
    purchaseInvoice: {
      findMany: vi.fn(async (args: { distinct?: string[] }) =>
        args.distinct ? [{ supplierIdno: SUP, supplierName: "SUP SRL" }] : purchases,
      ),
      count: vi.fn(async () => 0),
    },
    fiscalInvoice: { findMany: vi.fn(async () => sales) },
    cardMerchantAlias: { findMany: vi.fn(async () => []) },
    counterpartyCategory: { findMany: vi.fn(async () => []) },
    supplierPaymentAllocation: { findMany: vi.fn(async () => []) },
    counterpartyOpeningBalance: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
    },
    accountingSettings: {
      findUnique: vi.fn(async () => ({
        id: "default",
        settlementsStartDate: new Date("2026-01-01T00:00:00.000Z"),
        settlementsCarryMonths: 3,
      })),
    },
  },
}));
vi.mock("@/lib/invoice/companyProfile", () => ({
  getOrCreateCompanyProfile: vi.fn(async () => ({ fiscalCode: OWN })),
}));
vi.mock("@/lib/reconciliation/operational", () => ({
  loadOperationalIdnos: vi.fn(async () => new Set<string>()),
}));
vi.mock("@/lib/reconciliation/credits", () => ({
  loadRefunds: vi.fn(async () => []),
}));
vi.mock("@/lib/reconciliation/report", () => ({
  computeClientStatement: vi.fn(async (idno: string) =>
    idno === CLIENT
      ? {
          buyer: { idno: CLIENT, name: "CLIENT SRL" },
          entries: [
            { kind: "invoice", date: day("2025-05-05").toISOString(), document: "AAA0", description: null, debit: "5000.00", credit: "0.00", balance: "5000.00", paid: false, sourceId: "f0" },
            { kind: "invoice", date: day("2025-12-05").toISOString(), document: "AAA1", description: null, debit: "1000.00", credit: "0.00", balance: "6000.00", paid: false, sourceId: "f1" },
            { kind: "payment", date: day("2026-01-15").toISOString(), document: "77", description: "plata", debit: "0.00", credit: "1000.00", balance: "5000.00", paid: false, sourceId: "c1", linkedDates: [] },
          ],
        }
      : null,
  ),
  loadSalesBalanceData: vi.fn(async () => ({
    balances: new Map(),
    attribution: { refunds: [] },
    ownIdno: OWN,
    operationalSet: new Set<string>(),
    dbExclusions: [],
    nameByIdno: new Map(),
  })),
}));

describe("cutover: list vs ledger", () => {
  beforeEach(() => vi.clearAllMocks());

  it("supplier: December invoice paid in January, February invoice open — list = ledger", async () => {
    const { computeSettlementsReport, loadSettlementLedger } = await import("./load");
    const report = await computeSettlementsReport();
    const ledger = await loadSettlementLedger(SUP);
    const row = report.rows.find((r) => r.idno === SUP)!;
    expect(row.openingBalance).toBe(-400);
    expect(row.balance).toBe(-150);
    expect(row.state).toBe("we_owe");
    expect(row.debtSince!.slice(0, 10)).toBe("2026-02-01");
    expect(ledger.balance).toBe(row.balance);
    expect(ledger.cutover!.openingAmount).toBe(-400);
    expect(ledger.cutover!.openingSource).toBe("auto");
    expect(ledger.cutover!.archive.map((e) => [e.document, e.carried])).toEqual([
      ["EA0", false],
      ["10", false],
      ["EA1", true],
    ]);
    expect(ledger.cutover!.breakdown).toEqual({ advance: 0, unpaidWindow: -400, linkedOld: 0, writtenOff: 0, writtenOffAbs: 0 });
    // «Входящее сальдо» is the opening of the full ledger, not turnover.
    expect(ledger.opening).toBe(-400);
    expect(ledger.entries.map((e) => e.document)).toEqual(["11", "EA2"]);
    expect(report.cutover).toEqual({ startDate: "2026-01-01", carryMonths: 3, windowStart: "2025-10-01" });
  });

  it("client: old invoice written off, December one closed by the January payment — list = ledger = 0", async () => {
    const { computeSettlementsReport, loadSettlementLedger } = await import("./load");
    const report = await computeSettlementsReport();
    const ledger = await loadSettlementLedger(CLIENT);
    const row = report.rows.find((r) => r.idno === CLIENT)!;
    expect(row.openingBalance).toBe(1000);
    expect(row.balance).toBe(0);
    expect(row.state).toBe("settled");
    expect(ledger.balance).toBe(0);
    expect(ledger.cutover!.openingSplit).toEqual({ sales: 1000, purchases: 0 });
    expect(ledger.cutover!.archive).toHaveLength(2);
    expect(ledger.cutover!.breakdown!.writtenOffAbs).toBe(5000);
  });
});
