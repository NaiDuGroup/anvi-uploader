import { describe, expect, it } from "vitest";
import { reminderFacts } from "@/lib/bookkeeping/reminders";
import { computeSettlements, type SettlementInput } from "./balance";
import { buildCutover, salesCutover, type CutoverSalesCredit, type CutoverSalesInvoice } from "./cutover";
import { fifoDebtAge, splitOwed } from "./debtAge";
import { duplicateUnsignedIds } from "./unsigned";

const at = (s: string) => new Date(`${s}T10:00:00.000Z`);
const CLIENT = "1010600000001";
const OWN = "1023600000396";
const NOW = at("2026-12-26");

describe("fifoDebtAge: links first", () => {
  it("a document is covered by its own link; the unlinked rest goes oldest first", () => {
    // Three invoices 1000 / 2000 / 500; the 2000 one is paid by a payment that cites it.
    const age = fifoDebtAge(
      [
        { date: at("2026-03-01"), amount: 100_000, document: "A" },
        { date: at("2026-04-01"), amount: 200_000, document: "B", linked: 200_000 },
        { date: at("2026-05-01"), amount: 50_000, document: "C" },
      ],
      100_000,
    )!;
    // Plain FIFO would have left B and C open; the link pays B, so A (part) + C stay.
    expect(age.open.map((o) => [o.document, o.remainder])).toEqual([
      ["A", 50_000],
      ["C", 50_000],
    ]);
    expect(age.current).toBe(100_000);
  });

  it("links above the side's coverage are reopened newest first (sum stays the owed amount)", () => {
    // A refund of 300 raised the debt: the links cover 1000 but only 700 left the side.
    const age = fifoDebtAge(
      [
        { date: at("2026-03-01"), amount: 50_000, document: "A", linked: 50_000 },
        { date: at("2026-04-01"), amount: 50_000, document: "B", linked: 50_000 },
      ],
      30_000,
    )!;
    expect(age.open.map((o) => [o.document, o.remainder])).toEqual([["B", 30_000]]);
  });

  it("splits the open part into current / prior / unsigned and keeps the age on the current part", () => {
    const age = fifoDebtAge(
      [
        { date: at("2025-11-10"), amount: 40_000, prior: true, document: "OLD" },
        { date: at("2026-10-01"), amount: 30_000, document: "SIGNED" },
        { date: at("2026-10-02"), amount: 30_000, document: "DUP", unsigned: true, duplicate: true },
      ],
      100_000,
    )!;
    expect([age.current, age.prior, age.unsigned]).toEqual([30_000, 40_000, 30_000]);
    expect(age.since).toEqual(at("2025-11-10"));
    expect(age.currentSince).toEqual(at("2026-10-01"));
    expect(age.open.find((o) => o.document === "DUP")).toMatchObject({ unsigned: true, duplicate: true });
  });

  it("splitOwed puts a rest no document carries on the prior side", () => {
    const age = fifoDebtAge([{ date: at("2026-10-01"), amount: 10_000 }], 15_000);
    expect(splitOwed(age, 15_000)).toEqual({ current: 10_000, prior: 5_000, unsigned: 0 });
    expect(splitOwed(null, 700)).toEqual({ current: 0, prior: 700, unsigned: 0 });
    expect(splitOwed(age, 0)).toEqual({ current: 0, prior: 0, unsigned: 0 });
  });
});

describe("duplicateUnsignedIds", () => {
  const inv = (id: string, status: number, total: number, date: string, buyer = CLIENT) => ({
    id,
    buyerIdno: buyer,
    totalAmount: total,
    issueDate: at(date),
    status,
  });

  it("status 7 with a signed or cancelled twin of the same total within ±45 days", () => {
    const ids = duplicateUnsignedIds([
      inv("u-signed-twin", 7, 6060, "2026-10-21"),
      inv("s1", 8, 6060, "2026-10-01"),
      inv("u-cancelled-twin", 7, 1200, "2026-12-01"),
      inv("c1", 5, 1200, "2026-12-30"),
      inv("u-archived-twin", 7, 300, "2026-06-01"),
      inv("a1", 6, 300, "2026-07-10"),
    ]);
    expect([...ids].sort()).toEqual(["u-archived-twin", "u-cancelled-twin", "u-signed-twin"]);
  });

  it("no mark: another unsigned twin, a twin 46 days away, another buyer, another total", () => {
    const ids = duplicateUnsignedIds([
      inv("u1", 7, 500, "2026-12-01"),
      inv("u2", 7, 500, "2026-12-02"),
      inv("u3", 7, 700, "2026-12-01"),
      inv("s-far", 8, 700, "2027-01-16"),
      inv("u4", 7, 900, "2026-12-01"),
      inv("s-other-buyer", 8, 900, "2026-12-01", "1010600000002"),
      inv("u5", 7, 1000, "2026-12-01"),
      inv("s-other-total", 8, 1000.01, "2026-12-01"),
    ]);
    expect(ids.size).toBe(0);
  });
});

/** Sales side cut at 01.01.2026 (3 months carry-over) → computeSettlements. */
function settle(input: { invoices: CutoverSalesInvoice[]; credits?: CutoverSalesCredit[] }) {
  const cutover = buildCutover({ startDate: "2026-01-01", carryMonths: 3 });
  const credits = input.credits ?? [];
  const data: SettlementInput = {
    ownIdno: OWN,
    operationalIdnos: new Set(),
    sales: new Map(),
    salesSides: salesCutover({ cutover, invoices: input.invoices, credits, refunds: [] }),
    salesInvoices: input.invoices.map((i) => ({
      buyerIdno: i.buyerIdno,
      totalAmount: i.totalAmount,
      issueDate: i.issueDate,
      document: i.document ?? i.id ?? "",
    })),
    credits: credits.map((c) => ({
      ...c,
      documentNumber: c.id,
      allocatedBuyerIdnos: c.allocations.flatMap((a) => (a.buyerIdno ? [a.buyerIdno] : [])),
    })),
    purchases: [],
    debits: [],
    refundedByTx: new Map(),
    categories: new Map(),
    cutover,
    now: NOW,
    paymentTermDays: 14,
  };
  const result = computeSettlements(data);
  return { row: result.rows.find((r) => r.idno === CLIENT)!, open: result.openSales.get(CLIENT) ?? [], summary: result.summary };
}

const invoice = (id: string, total: number, date: string, extra: Partial<CutoverSalesInvoice> = {}): CutoverSalesInvoice => ({
  id,
  buyerIdno: CLIENT,
  buyerName: "Client SRL",
  totalAmount: total,
  issueDate: at(date),
  receiptSettledAt: null,
  document: id,
  ...extra,
});

const payment = (
  id: string,
  amount: number,
  date: string,
  links: Array<{ invoice: CutoverSalesInvoice; amount: number }> = [],
): CutoverSalesCredit => ({
  id,
  amount,
  bookingDate: at(date),
  counterpartyIdno: CLIENT,
  matchStatus: links.length > 0 ? "MATCHED" : "UNMATCHED",
  allocations: links.map((l) => ({
    amount: l.amount,
    buyerIdno: CLIENT,
    invoiceId: l.invoice.id,
    invoiceDate: l.invoice.issueDate,
  })),
});

describe("computeSettlements: current period first", () => {
  it("a payment that cites an invoice pays that invoice, not the oldest one", () => {
    const a = invoice("EBF1", 980, "2026-02-05");
    const b = invoice("EBH2", 1160, "2026-04-14");
    const c = invoice("EBH3", 3000, "2026-04-20");
    const { row, open } = settle({ invoices: [a, b, c], credits: [payment("p1", 3000, "2026-05-01", [{ invoice: c, amount: 3000 }])] });
    expect(row.balance).toBe(2140);
    expect(open.map((o) => o.document)).toEqual(["EBF1", "EBH2"]);
    expect(row.debtCurrent).toBe(2140);
  });

  it("an invoice paid at the till (B/f receipt) is paid, the rest is prior years", () => {
    const old = invoice("EBC1", 498, "2025-10-27");
    const paidAtTill = invoice("EBE2", 600, "2026-02-01", { receiptSettledAt: at("2026-02-01") });
    const { row, open } = settle({ invoices: [old, paidAtTill] });
    expect(row.balance).toBe(498);
    expect(row).toMatchObject({ debtCurrent: 0, debtPrior: 498, debtUnsigned: 0, overdue: 0 });
    expect(open).toEqual([expect.objectContaining({ document: "EBC1", prior: true, remainder: 49_800 })]);
  });

  it("a pre-start invoice paid after the start through a link is covered by that payment", () => {
    const window = invoice("EBO1", 77_890, "2025-11-26");
    const now1 = invoice("EBP1", 1000, "2026-12-07");
    const { row, open } = settle({
      invoices: [window, now1],
      credits: [payment("p1", 77_890, "2026-02-01", [{ invoice: window, amount: 77_890 }])],
    });
    expect(row.balance).toBe(1000);
    expect(open.map((o) => o.document)).toEqual(["EBP1"]);
    expect(row).toMatchObject({ debtCurrent: 1000, debtPrior: 0 });
  });

  it("status 7: unsigned part apart, never overdue; duplicates counted in it", () => {
    const signed = invoice("EBN1", 3368, "2026-10-29");
    const dup = invoice("EBN2", 3368, "2026-10-29", { unsigned: true, duplicate: true });
    const fresh = invoice("EBP3", 500, "2026-12-22", { unsigned: true });
    const { row, summary, open } = settle({ invoices: [signed, dup, fresh] });
    expect(row.balance).toBe(7236);
    expect(row).toMatchObject({ debtCurrent: 3368, debtUnsigned: 3868, debtDuplicate: 3368, debtPrior: 0 });
    // Overdue: only the signed current invoice (58 days > 14), not the unsigned copy.
    expect(row.overdue).toBe(3368);
    expect(summary).toMatchObject({ theyOweCurrent: 3368, theyOweUnsigned: 3868, theyOweDuplicate: 3368, theyOweOverdue: 3368 });
    // The reminder never asks for the duplicate.
    const facts = reminderFacts({ row, open, now: NOW, termDays: 14 });
    expect(facts.invoices.map((i) => i.document)).toEqual(["EBN1"]);
    expect(facts.balance).toBe(3868);
    expect(facts.overdue).toBe(3368);
    expect(facts.notDue).toEqual({ count: 1, total: 500 });
  });

  it("overdue counts the current signed part only (prior years left out)", () => {
    const old = invoice("EBB1", 1125, "2025-10-16");
    const current = invoice("EBM1", 700, "2026-11-01");
    const { row, summary } = settle({ invoices: [old, current] });
    expect(row.balance).toBe(1825);
    expect(row).toMatchObject({ debtCurrent: 700, debtPrior: 1125, overdue: 700 });
    expect(summary.theyOweOverdue).toBe(700);
    expect(row.debtSince!.slice(0, 10)).toBe("2026-11-01");
  });

  it("the three parts always add up to the balance", () => {
    const { row } = settle({
      invoices: [
        invoice("O1", 900, "2025-12-01"),
        invoice("C1", 400, "2026-03-01"),
        invoice("U1", 250, "2026-12-20", { unsigned: true }),
      ],
      credits: [payment("p1", 300, "2026-04-01")],
    });
    expect(row.balance).toBe(1250);
    expect(Math.round((row.debtCurrent + row.debtPrior + row.debtUnsigned) * 100)).toBe(Math.round(row.balance * 100));
    // The unlinked 300 covers the oldest open document first (the carried December invoice).
    expect(row).toMatchObject({ debtPrior: 600, debtCurrent: 400, debtUnsigned: 250 });
  });
});
