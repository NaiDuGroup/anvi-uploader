import { describe, expect, it } from "vitest";
import {
  buildResults,
  daysBetween,
  lastDayOfMonth,
  matchesClientQuery,
  monthsBetween,
  parseResultsPeriod,
  sortClientRows,
  type ResultsInput,
} from "./results";

const base = (o: Partial<ResultsInput> = {}): ResultsInput => ({
  period: { from: "2026-01-01", to: "2026-03-31" },
  sales: [],
  allocations: [],
  purchases: [],
  bank: [],
  balances: new Map(),
  paymentTermDays: 14,
  settlementsStart: "2026-01-01",
  ...o,
});

describe("period", () => {
  it("defaults to the current Chișinău year", () => {
    expect(parseResultsPeriod(null, null, new Date("2026-12-25T10:00:00Z"))).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    // 31 Dec 23:30 UTC is already 1 Jan in Chișinău.
    expect(parseResultsPeriod(null, null, new Date("2026-12-31T23:30:00Z"))).toEqual({ from: "2027-01-01", to: "2027-12-31" });
  });

  it("a year from `from` alone, swaps reversed ends, caps very long ranges", () => {
    expect(parseResultsPeriod("2025-01-01", null)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(parseResultsPeriod("2026-03-31", "2026-01-01")).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(parseResultsPeriod("2000-01-01", "2026-12-31")).toEqual({ from: "2000-01-01", to: "2004-12-31" });
    expect(parseResultsPeriod("bad", "2026-02-30", new Date("2026-06-01T00:00:00Z"))).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });

  it("month helpers", () => {
    expect(monthsBetween("2025-11-15", "2026-02-01")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(lastDayOfMonth("2026-02")).toBe("2026-02-28");
    expect(lastDayOfMonth("2028-02")).toBe("2028-02-29");
    expect(daysBetween("2026-01-30", "2026-03-01")).toBe(30);
  });
});

describe("profit by month", () => {
  it("sales without VAT, retail ÷ 1.2, purchases by category, bank costs; the rest stays out", () => {
    const r = buildResults(
      base({
        sales: [
          { id: "s1", buyerIdno: "1003600000001", buyerName: "A", total: 1200, vat: 200, day: "2026-01-10", receiptDay: null },
          { id: "s2", buyerIdno: "1003600000002", buyerName: "B", total: 600, vat: 100, day: "2026-02-05", receiptDay: null },
          // Outside the period.
          { id: "s3", buyerIdno: "1003600000002", buyerName: "B", total: 999, vat: 0, day: "2026-04-01", receiptDay: null },
        ],
        purchases: [
          { id: "p1", exVat: 300, day: "2026-01-20", category: null },
          { id: "p2", exVat: 100, day: "2026-01-21", category: "materials" },
          { id: "p3", exVat: 50, day: "2026-02-01", category: "rent" },
        ],
        bank: [
          { day: "2026-01-05", amount: 120, kind: "in_retail_card" },
          { day: "2026-01-06", amount: 240, kind: "in_cod" },
          { day: "2026-01-07", amount: 1000, kind: "in_client" }, // invoice already counted
          { day: "2026-01-08", amount: 30, kind: "out_bank_fee" },
          { day: "2026-01-09", amount: 500, kind: "out_supplier" }, // the invoice is the cost
          { day: "2026-01-09", amount: 400, kind: "out_tax_vat" },
          { day: "2026-01-09", amount: 70, kind: "out_tax_payroll" },
          { day: "2026-01-10", amount: 5000, kind: "out_own" },
          { day: "2026-01-10", amount: 5000, kind: "in_own" },
          { day: "2026-01-11", amount: 2000, kind: "out_loan_repay" },
          { day: "2026-03-02", amount: 10, kind: "out_loan_interest" },
        ],
      }),
    );
    const [jan, feb, mar] = r.profit.months;
    expect(jan).toMatchObject({
      month: "2026-01",
      salesExVat: 1000,
      retailCardExVat: 100,
      retailCodExVat: 200,
      revenue: 1300,
      purchasesExVat: 400,
      costs: 500,
      profit: 800,
    });
    expect(jan!.purchasesByCategory.none).toBe(300);
    expect(jan!.purchasesByCategory.materials).toBe(100);
    expect(jan!.bankCosts.out_bank_fee).toBe(30);
    expect(jan!.bankCosts.out_tax_payroll).toBe(70);
    expect(feb).toMatchObject({ salesExVat: 500, purchasesExVat: 50, profit: 450 });
    expect(mar).toMatchObject({ revenue: 0, costs: 10, profit: -10 });
    expect(r.profit.total).toMatchObject({ month: null, revenue: 1800, costs: 560, profit: 1240 });
    expect(r.profit.purchasesCount).toBe(3);
    expect(r.profit.uncategorizedCount).toBe(1);
    // «Без категории» first, then by amount.
    expect(r.profit.categories.map((c) => c.category)).toEqual(["none", "materials", "rent"]);
  });

  it("the total row is the sum of the month rows (retail rounded per month)", () => {
    const r = buildResults(
      base({
        bank: [
          { day: "2026-01-05", amount: 0.05, kind: "in_retail_card" },
          { day: "2026-02-05", amount: 0.05, kind: "in_retail_card" },
        ],
      }),
    );
    const sum = r.profit.months.reduce((t, mo) => t + Math.round(mo.retailCardExVat * 100), 0) / 100;
    expect(r.profit.total.retailCardExVat).toBe(sum);
  });

  it("an empty period still has every month and a «Без категории» line", () => {
    const r = buildResults(base());
    expect(r.profit.months).toHaveLength(3);
    expect(r.profit.categories).toEqual([{ category: "none", amount: 0, count: 0 }]);
    expect(r.beforeStart).toBe(false);
    expect(buildResults(base({ period: { from: "2025-12-01", to: "2026-01-31" } })).beforeStart).toBe(true);
  });
});

describe("money by bank", () => {
  it("own transfers are listed but never in the totals", () => {
    const r = buildResults(
      base({
        bank: [
          { day: "2026-01-05", amount: 100, kind: "in_client" },
          { day: "2026-01-05", amount: 50, kind: "in_retail_card" },
          { day: "2026-01-06", amount: 5000, kind: "in_own" },
          { day: "2026-01-06", amount: 5000, kind: "out_own" },
          { day: "2026-01-07", amount: 30, kind: "out_supplier" },
          { day: "2026-01-07", amount: 20, kind: "out_tax_vat" },
        ],
      }),
    );
    const jan = r.money.months[0]!;
    expect(jan.in.in_own).toBe(5000);
    expect(jan.out.out_own).toBe(5000);
    expect(jan).toMatchObject({ inTotal: 150, outTotal: 50, net: 100 });
    expect(r.money.total).toMatchObject({ inTotal: 150, outTotal: 50, net: 100 });
  });
});

describe("top clients", () => {
  const sales = [
    { id: "a1", buyerIdno: "1003600000001", buyerName: "ALFA SRL", total: 1000, vat: 0, day: "2026-01-01", receiptDay: null },
    { id: "a2", buyerIdno: "1003600000001", buyerName: "ALFA SRL", total: 1000, vat: 0, day: "2026-01-10", receiptDay: null },
    { id: "b1", buyerIdno: "1003600000002", buyerName: "BETA", total: 500, vat: 0, day: "2026-01-05", receiptDay: "2026-01-05" },
    { id: "c1", buyerIdno: "1003600000003", buyerName: "GAMA", total: 300, vat: 0, day: "2026-02-01", receiptDay: null },
    { id: "x1", buyerIdno: null, buyerName: null, total: 200, vat: 0, day: "2026-02-01", receiptDay: null },
  ];

  it("invoiced, paid at any time, weighted days, share, balance now, slow payers", () => {
    const r = buildResults(
      base({
        sales,
        allocations: [
          { invoiceId: "a1", amount: 1000, day: "2026-01-31" }, // 30 days
          { invoiceId: "a2", amount: 500, day: "2026-01-20" }, // 10 days
          { invoiceId: "c1", amount: 100, day: "2026-01-25" }, // advance → 0 days
        ],
        balances: new Map([
          ["1003600000001", { name: "ALFA S.R.L.", balance: 500 }],
          ["1003600000003", { name: "GAMA", balance: 200 }],
        ]),
      }),
    );
    expect(r.clients.invoicedTotal).toBe(3000);
    expect(r.clients.withoutIdno).toEqual({ count: 1, amount: 200 });
    const [alfa, beta, gama] = r.clients.rows;
    expect(alfa).toMatchObject({
      idno: "1003600000001",
      name: "ALFA S.R.L.",
      invoiced: 2000,
      paid: 1500,
      owedNow: 500,
      invoices: 2,
      share: 66.7,
      // (1000×30 + 500×10) / 1500 = 23.3
      avgDays: 23,
      slow: true,
    });
    expect(beta).toMatchObject({ name: "BETA", paid: 500, avgDays: 0, owedNow: null, slow: false });
    expect(gama).toMatchObject({ paid: 100, avgDays: 0 });
  });

  it("«Должны сейчас» keeps the firm's side: a supplier-side minus is our debt, not a client overpayment (QA #1)", () => {
    const r = buildResults(
      base({
        sales: [sales[0]!, sales[3]!],
        balances: new Map([
          // MEDCLUB-like: we sold to them, but they are in «Поставщики» and we owe them.
          ["1003600000001", { name: "ALFA S.R.L.", balance: -8150, side: "suppliers" as const }],
          // Client advance.
          ["1003600000003", { name: "GAMA", balance: -120, side: "clients" as const }],
        ]),
      }),
    );
    const alfa = r.clients.rows.find((x) => x.idno === "1003600000001")!;
    const gama = r.clients.rows.find((x) => x.idno === "1003600000003")!;
    expect(alfa).toMatchObject({ owedNow: -8150, owedSide: "suppliers" });
    expect(gama).toMatchObject({ owedNow: -120, owedSide: "clients" });
  });

  it("no payments → no average", () => {
    const r = buildResults(base({ sales: [sales[3]!] }));
    expect(r.clients.rows[0]).toMatchObject({ paid: 0, avgDays: null, slow: false, share: 100 });
  });

  it("sorting keeps empty values last and search finds name or IDNO", () => {
    const r = buildResults(
      base({ sales, allocations: [{ invoiceId: "a1", amount: 1000, day: "2026-01-31" }] }),
    );
    const byDays = sortClientRows(r.clients.rows, "avgDays", "asc").map((x) => x.name);
    expect(byDays[0]).toBe("BETA");
    expect(byDays[byDays.length - 1]).toBe("GAMA");
    expect(sortClientRows(r.clients.rows, "avgDays", "desc")[0]!.name).toBe("ALFA SRL");
    expect(sortClientRows(r.clients.rows, "name", "asc").map((x) => x.name)).toEqual(["ALFA SRL", "BETA", "GAMA"]);
    expect(matchesClientQuery(r.clients.rows[0]!, "alf")).toBe(true);
    expect(matchesClientQuery(r.clients.rows[0]!, "0000001")).toBe(true);
    expect(matchesClientQuery(r.clients.rows[0]!, "beta")).toBe(false);
  });
});
