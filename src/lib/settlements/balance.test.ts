import { describe, it, expect } from "vitest";
import { summarizeClients } from "@/lib/bookkeeping/debtBook";
import { Prisma } from "@prisma/client";
import { attributeCredits, type RefundEntry } from "@/lib/reconciliation/credits";
import {
  buildBalanceReport,
  computeSalesBalances,
  type SalesBalanceInvoice,
} from "@/lib/reconciliation/report";
import {
  computeSettlements,
  type SettlementCredit,
  type SettlementDebit,
  type SettlementInput,
  type SettlementPurchase,
} from "./balance";
import type { CounterpartyCategoryCode, SettlementRow } from "./types";

const d = (v: number | string) => new Prisma.Decimal(v);
const day = (s: string) => new Date(`${s}T10:00:00.000Z`);

const OWN = "1023600000396";
const CLIENT = "1010600000001";
const SUPPLIER = "1004600016671";
const PAYER = "1017604005798";

type Inv = { buyer: string; total: number; date: string; doc: string; name?: string };
type Credit = {
  id: string;
  payer: string;
  amount: number;
  date: string;
  allocations?: Array<{ buyer: string; amount: number }>;
  status?: string;
};
type Debit = { id: string; to: string; amount: number; date: string; td?: string | null; name?: string };

function scenario(opts: {
  invoices?: Inv[];
  credits?: Credit[];
  purchases?: Array<{
    supplier: string;
    total: number;
    date: string;
    doc: string;
    receipt?: { date: string; method?: string };
  }>;
  debits?: Debit[];
  cards?: Array<{ debitId: string; idno: string; amount: number; date: string; merchant?: string }>;
  /** Refunds: debit id → owner buyer + amount. */
  refunds?: Array<{ debitId: string; owner: string; amount: number }>;
  categories?: Record<string, CounterpartyCategoryCode>;
  operational?: string[];
  opening?: Record<string, number>;
  openingDates?: Record<string, string>;
  now?: string;
  paymentTermDays?: number;
}) {
  const invoices: SalesBalanceInvoice[] = (opts.invoices ?? []).map((i) => ({
    totalAmount: d(i.total),
    issueDate: day(i.date),
    buyerIdno: i.buyer,
    buyerName: i.name ?? `Firm ${i.buyer}`,
    clientId: null,
    receiptSettledAt: null,
    redirections: null,
  }));
  const credits = opts.credits ?? [];
  const debits = opts.debits ?? [];
  const refunds: RefundEntry[] = (opts.refunds ?? []).map((r) => {
    const tx = debits.find((x) => x.id === r.debitId)!;
    return {
      ownerIdno: r.owner,
      amount: d(r.amount),
      transaction: {
        id: tx.id,
        bookingDate: day(tx.date),
        amount: d(tx.amount),
        documentNumber: null,
        purpose: null,
        counterpartyIdno: tx.to,
        counterpartyName: null,
      },
    };
  });
  const attribution = attributeCredits(
    credits.map((c) => ({
      id: c.id,
      amount: d(c.amount),
      counterpartyIdno: c.payer,
      matchStatus: c.status ?? "MATCHED",
    })),
    credits.flatMap((c) =>
      (c.allocations ?? []).map((a) => ({
        bankTransactionId: c.id,
        amount: d(a.amount),
        bankTransaction: { direction: "CREDIT" },
        fiscalInvoice: { buyerIdno: a.buyer },
      })),
    ),
    refunds,
  );
  const sales = computeSalesBalances(invoices, attribution, new Map());
  const operationalIdnos = new Set(opts.operational ?? []);

  const refundedByTx = new Map<string, number>();
  for (const r of refunds) {
    refundedByTx.set(r.transaction.id, (refundedByTx.get(r.transaction.id) ?? 0) + Number(r.amount));
  }

  const input: SettlementInput = {
    ownIdno: OWN,
    operationalIdnos,
    sales,
    salesInvoices: (opts.invoices ?? []).map((i) => ({
      buyerIdno: i.buyer,
      totalAmount: i.total,
      issueDate: day(i.date),
      document: i.doc,
    })),
    credits: credits.map(
      (c): SettlementCredit => ({
        id: c.id,
        amount: c.amount,
        bookingDate: day(c.date),
        counterpartyIdno: c.payer,
        matchStatus: c.status ?? "MATCHED",
        allocatedBuyerIdnos: (c.allocations ?? []).map((a) => a.buyer),
        documentNumber: c.id,
      }),
    ),
    purchases: (opts.purchases ?? []).map(
      (p): SettlementPurchase => ({
        supplierIdno: p.supplier,
        supplierName: `Supplier ${p.supplier}`,
        totalAmount: p.total,
        issueDate: day(p.date),
        document: p.doc,
        receipt: p.receipt
          ? { ref: `B/f din ${p.receipt.date}`, method: p.receipt.method ?? null, date: day(p.receipt.date) }
          : null,
      }),
    ),
    cardPayments: (opts.cards ?? []).map((c) => ({
      debitId: c.debitId,
      idno: c.idno,
      amount: c.amount,
      date: day(c.date),
      merchant: c.merchant ?? "SHOP",
    })),
    debits: debits.map(
      (x): SettlementDebit => ({
        id: x.id,
        amount: x.amount,
        bookingDate: day(x.date),
        counterpartyIdno: x.to,
        counterpartyName: x.name ?? null,
        txTypeCode: x.td === undefined ? "1" : x.td,
        documentNumber: x.id,
      }),
    ),
    refundedByTx,
    categories: new Map(
      Object.entries(opts.categories ?? {}).map(([idno, category]) => [idno, { category, name: null }]),
    ),
    openingBalances: new Map(Object.entries(opts.opening ?? {})),
    openingDates: new Map(Object.entries(opts.openingDates ?? {}).map(([k, v]) => [k, day(v)])),
    now: day(opts.now ?? "2026-12-03"),
    paymentTermDays: opts.paymentTermDays,
  };
  const result = computeSettlements(input);
  const row = (idno: string): SettlementRow | undefined => result.rows.find((r) => r.idno === idno);
  return { result, row, sales, operationalIdnos };
}

describe("computeSettlements", () => {
  it("sales only: open invoice makes a debtor", () => {
    const { row, result } = scenario({
      invoices: [
        { buyer: CLIENT, total: 1000, date: "2026-03-01", doc: "EAA1" },
        { buyer: CLIENT, total: 500, date: "2026-04-01", doc: "EAA2" },
      ],
      credits: [{ id: "c1", payer: CLIENT, amount: 1000, date: "2026-03-10" }],
    });
    const r = row(CLIENT)!;
    expect(r).toMatchObject({
      salesInvoiced: 1500,
      receivedFromThem: 1000,
      purchasesInvoiced: 0,
      paidToThem: 0,
      balance: 500,
      state: "they_owe",
      category: "customer",
      categorySource: "auto",
    });
    expect(result.summary.theyOwe).toBe(500);
  });

  it("supplier only: unpaid purchase invoice means we owe", () => {
    const { row, result } = scenario({
      purchases: [
        { supplier: SUPPLIER, total: 3000, date: "2026-05-01", doc: "SUP1" },
        { supplier: SUPPLIER, total: 2000, date: "2026-06-01", doc: "SUP2" },
      ],
      debits: [{ id: "d1", to: SUPPLIER, amount: 3000, date: "2026-05-05" }],
    });
    expect(row(SUPPLIER)).toMatchObject({
      purchasesInvoiced: 5000,
      paidToThem: 3000,
      purchaseNet: 2000,
      balance: -2000,
      state: "we_owe",
      category: "supplier",
    });
    expect(result.summary.weOwe).toBe(2000);
    expect(result.summary.checkCount).toBe(0);
  });

  it("both sides net into one signed balance", () => {
    // We sold them 10 000 (paid 4 000), they sold us 7 000 (we paid 5 000).
    const { row } = scenario({
      invoices: [{ buyer: SUPPLIER, total: 10000, date: "2026-02-01", doc: "EAA9" }],
      credits: [{ id: "c1", payer: SUPPLIER, amount: 4000, date: "2026-02-10" }],
      purchases: [{ supplier: SUPPLIER, total: 7000, date: "2026-02-15", doc: "SUP9" }],
      debits: [{ id: "d1", to: SUPPLIER, amount: 5000, date: "2026-02-20" }],
    });
    expect(row(SUPPLIER)).toMatchObject({
      salesNet: 6000,
      purchaseNet: 2000,
      balance: 4000,
      state: "they_owe",
    });
  });

  it("mixed party: category by the larger invoiced side; supplier checks still run", () => {
    // We invoiced 976 401.92, they invoiced 15 798.29 (CRAFTI BUSINESS) → customer.
    const mostlySales = scenario({
      invoices: [{ buyer: SUPPLIER, total: 976401.92, date: "2026-02-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: SUPPLIER, amount: 976401.92, date: "2026-02-10" }],
      purchases: [{ supplier: SUPPLIER, total: 15798.29, date: "2026-02-15", doc: "SUP1" }],
      debits: [{ id: "d1", to: SUPPLIER, amount: 20000, date: "2026-02-20" }],
    });
    expect(mostlySales.row(SUPPLIER)).toMatchObject({
      category: "customer",
      categorySource: "auto",
      autoCategory: "customer",
      autoCategorySource: "auto",
    });
    // Paid more than they invoiced: still flagged although the party is a customer.
    expect(mostlySales.row(SUPPLIER)!.flags.map((f) => f.kind)).toContain("supplier_overpaid");

    const mostlyPurchases = scenario({
      invoices: [{ buyer: SUPPLIER, total: 100, date: "2026-02-01", doc: "EAA2" }],
      purchases: [{ supplier: SUPPLIER, total: 9000, date: "2026-02-15", doc: "SUP2" }],
    });
    expect(mostlyPurchases.row(SUPPLIER)!.category).toBe("supplier");
  });

  it("manual category keeps the auto one for the picker", () => {
    const { row } = scenario({
      purchases: [{ supplier: SUPPLIER, total: 700, date: "2026-02-15", doc: "SUP3" }],
      categories: { [SUPPLIER]: "other" },
    });
    expect(row(SUPPLIER)).toMatchObject({ category: "other", categorySource: "manual", autoCategory: "supplier" });
  });

  it("third-party payer: allocated money settles the buyer, not the payer", () => {
    const { row } = scenario({
      invoices: [{ buyer: CLIENT, total: 5338, date: "2026-01-10", doc: "EAA5338" }],
      credits: [
        {
          id: "c1",
          payer: PAYER,
          amount: 5338,
          date: "2026-01-20",
          allocations: [{ buyer: CLIENT, amount: 5338 }],
        },
      ],
    });
    expect(row(CLIENT)).toMatchObject({ receivedFromThem: 5338, balance: 0, state: "settled" });
    expect(row(PAYER)).toBeUndefined();
  });

  it("refund to a client is not counted as a supplier payment", () => {
    const { row } = scenario({
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-03-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: CLIENT, amount: 1500, date: "2026-03-05" }],
      debits: [{ id: "d1", to: CLIENT, amount: 500, date: "2026-03-20" }],
      refunds: [{ debitId: "d1", owner: CLIENT, amount: 500 }],
    });
    expect(row(CLIENT)).toMatchObject({
      receivedFromThem: 1000,
      paidToThem: 0,
      balance: 0,
      state: "settled",
    });
  });

  it("supplier overpaid: flagged and shown as our overpayment", () => {
    const { row, result } = scenario({
      purchases: [{ supplier: SUPPLIER, total: 800, date: "2026-07-01", doc: "SUP1" }],
      debits: [{ id: "d1", to: SUPPLIER, amount: 1000, date: "2026-07-02" }],
    });
    const r = row(SUPPLIER)!;
    expect(r).toMatchObject({ purchaseNet: -200, balance: 200, state: "we_overpaid" });
    expect(r.flags.map((f) => f.kind)).toContain("supplier_overpaid");
    expect(result.summary.weOverpaid).toBe(200);
    expect(result.summary.theyOwe).toBe(0);
  });

  it("a firm that is net a debtor client is not «supplier-overpaid» (BIROTIC, QA #4)", () => {
    const { row, result } = scenario({
      invoices: [{ buyer: SUPPLIER, total: 13190.56, date: "2026-07-01", doc: "EAA9" }],
      purchases: [{ supplier: SUPPLIER, total: 800, date: "2026-07-01", doc: "SUP1" }],
      debits: [{ id: "d1", to: SUPPLIER, amount: 1000, date: "2026-07-02" }],
    });
    const r = row(SUPPLIER)!;
    expect(r.state).toBe("they_owe");
    expect(r.balance).toBe(13390.56);
    expect(r.flags.map((f) => f.kind)).not.toContain("supplier_overpaid");
    expect(result.summary.weOverpaid).toBe(0);
  });

  it("«Заплатили вперёд» flag amount = the firm's balance, as on «Поставщики»", () => {
    const { row } = scenario({
      invoices: [{ buyer: SUPPLIER, total: 35, date: "2026-07-01", doc: "EAA8" }],
      purchases: [{ supplier: SUPPLIER, total: 800, date: "2026-07-01", doc: "SUP1" }],
      debits: [{ id: "d1", to: SUPPLIER, amount: 1000, date: "2026-07-02" }],
    });
    const r = row(SUPPLIER)!;
    expect(r).toMatchObject({ state: "we_overpaid", balance: 235 });
    expect(r.flags.find((f) => f.kind === "supplier_overpaid")?.amount).toBe(235);
  });

  it("client overpaid is told apart from a supplier debt", () => {
    const { row, result } = scenario({
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-03-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: CLIENT, amount: 1200, date: "2026-03-02" }],
    });
    expect(row(CLIENT)).toMatchObject({ balance: -200, state: "they_overpaid" });
    expect(result.summary.theyOverpaid).toBe(200);
    expect(result.summary.weOwe).toBe(0);
  });

  it("money from a firm without a category counts in «Мы должны клиентам» like on «Клиенты» (QA #3)", () => {
    const STRANGER = "1023604000349";
    const { row, result } = scenario({
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-03-01", doc: "EAA1" }],
      credits: [
        { id: "c1", payer: CLIENT, amount: 1200, date: "2026-03-02" },
        { id: "c2", payer: STRANGER, amount: 5338, date: "2026-03-05" },
      ],
    });
    expect(row(STRANGER)).toMatchObject({ balance: -5338, state: "unclassified" });
    expect(result.summary.theyOverpaid).toBe(200 + 5338);
    expect(result.summary.theyOverpaidCount).toBe(2);
    // The debt book («Клиенты», «Итоги») gives the same figure.
    const c = summarizeClients(result.rows);
    expect(c.weOwe).toBe(result.summary.theyOverpaid);
    expect(c.weOweCount).toBe(result.summary.theyOverpaidCount);
  });

  it("service categories and own IDNO stay out of balances; fees are not payments", () => {
    const TREASURY = "1006601000037";
    const MAIB = "1002600003778";
    const { row, result } = scenario({
      debits: [
        { id: "t1", to: TREASURY, amount: 40000, date: "2026-04-25" },
        { id: "o1", to: OWN, amount: 10000, date: "2026-04-26" },
        { id: "f1", to: MAIB, amount: 15, date: "2026-04-26", td: "6" },
        { id: "m1", to: MAIB, amount: 300, date: "2026-04-26" },
        { id: "s1", to: SUPPLIER, amount: 99, date: "2026-04-26", td: "6" },
      ],
    });
    expect(row(OWN)).toBeUndefined();
    expect(row(TREASURY)).toMatchObject({ state: "service", category: "tax", categorySource: "default" });
    expect(row(MAIB)).toMatchObject({ state: "service", paidToThem: 300 });
    // A TD=6 row is never a payment, so the supplier has nothing at all.
    expect(row(SUPPLIER)).toBeUndefined();
    expect(result.summary).toMatchObject({ weOverpaid: 0, theyOwe: 0, serviceCount: 2 });
  });

  it("maib API debit without TD pays the supplier like a CSV transfer (INPRINT 10.12.2026)", () => {
    const MAIB = "1002600003778";
    const { row, result } = scenario({
      purchases: [
        { supplier: SUPPLIER, total: 6822, date: "2026-12-10", doc: "EBP000280800" },
        { supplier: SUPPLIER, total: 4427, date: "2026-12-20", doc: "EBP000290000" },
      ],
      debits: [
        { id: "api1", to: SUPPLIER, amount: 6822, date: "2026-12-10", td: null },
        // Code-less rows to maib or to us stay out, as before.
        { id: "api2", to: MAIB, amount: 12.4, date: "2026-12-10", td: null },
        { id: "api3", to: OWN, amount: 5000, date: "2026-12-10", td: null },
      ],
      now: "2026-12-25",
    });
    expect(row(SUPPLIER)).toMatchObject({ state: "we_owe", paidToThem: 6822, balance: -4427 });
    expect(row(MAIB)).toBeUndefined();
    expect(row(OWN)).toBeUndefined();
    expect(result.summary.weOwe).toBe(4427);
  });

  it("a stored TD wins over the inference: a TD=6 row to a firm is still not a payment", () => {
    const { row } = scenario({
      purchases: [{ supplier: SUPPLIER, total: 100, date: "2026-12-01", doc: "X1" }],
      debits: [
        { id: "a", to: SUPPLIER, amount: 100, date: "2026-12-02", td: "6" },
        { id: "b", to: SUPPLIER, amount: 40, date: "2026-12-02", td: " " },
      ],
      now: "2026-12-25",
    });
    // " " = no TD → inferred transfer; "6" stays a fee.
    expect(row(SUPPLIER)).toMatchObject({ paidToThem: 40, balance: -60 });
  });

  it("unknown IDNO without invoices goes to «Не размечено» until classified", () => {
    const PERSON = "0971903893715";
    const base = { debits: [{ id: "d1", to: PERSON, amount: 2500, date: "2026-05-01" }] };
    const before = scenario(base);
    expect(before.row(PERSON)).toMatchObject({ state: "unclassified", category: null });
    expect(before.result.summary.unclassifiedCount).toBe(1);
    expect(before.result.summary.weOverpaid).toBe(0);

    const asStaff = scenario({ ...base, categories: { [PERSON]: "staff" } });
    expect(asStaff.row(PERSON)).toMatchObject({ state: "service", categorySource: "manual" });

    const asSupplier = scenario({ ...base, categories: { [PERSON]: "supplier" } });
    expect(asSupplier.row(PERSON)).toMatchObject({ state: "we_overpaid", balance: 2500 });
  });

  it("«Без e-Factura» party: payments without invoices are service, not «Мы переплатили»", () => {
    const LANDLORD = "2003600000001";
    const base = {
      debits: [
        { id: "r1", to: LANDLORD, amount: 8000, date: "2026-05-01" },
        { id: "r2", to: LANDLORD, amount: 8000, date: "2026-06-01" },
        { id: "r3", to: LANDLORD, amount: 8000, date: "2026-06-03" },
      ],
    };
    const asSupplier = scenario({ ...base, categories: { [LANDLORD]: "supplier" } });
    expect(asSupplier.row(LANDLORD)).toMatchObject({ state: "we_overpaid" });

    const { row, result } = scenario({ ...base, categories: { [LANDLORD]: "no_efactura" } });
    expect(row(LANDLORD)).toMatchObject({
      state: "service",
      category: "no_efactura",
      categorySource: "manual",
      paidToThem: 24000,
      flags: [],
    });
    expect(result.summary).toMatchObject({
      weOverpaid: 0,
      weOverpaidCount: 0,
      weOwe: 0,
      unclassifiedCount: 0,
      checkCount: 0,
      serviceCount: 1,
    });
  });

  it("flags two equal sales invoices within 90 days paid only once", () => {
    const DUNCAS = "1018600000777";
    const { row } = scenario({
      invoices: [
        { buyer: DUNCAS, total: 12500, date: "2026-06-19", doc: "EBJ000372665" },
        { buyer: DUNCAS, total: 12500, date: "2026-08-12", doc: "EBL000162700" },
      ],
      credits: [{ id: "c1", payer: DUNCAS, amount: 12500, date: "2026-06-25" }],
    });
    const r = row(DUNCAS)!;
    expect(r.balance).toBe(12500);
    expect(r.flags).toEqual([
      expect.objectContaining({
        kind: "duplicate_sale",
        amount: 12500,
        documents: ["EBJ000372665", "EBL000162700"],
      }),
    ]);
  });

  it("does not flag equal invoices that were each paid", () => {
    const { row } = scenario({
      invoices: [
        { buyer: CLIENT, total: 12500, date: "2026-06-19", doc: "A1" },
        { buyer: CLIENT, total: 12500, date: "2026-08-12", doc: "A2" },
        { buyer: CLIENT, total: 100, date: "2026-09-01", doc: "A3" },
      ],
      credits: [
        { id: "c1", payer: CLIENT, amount: 12500, date: "2026-06-25" },
        { id: "c2", payer: CLIENT, amount: 12500, date: "2026-08-20" },
      ],
    });
    expect(row(CLIENT)!.flags).toEqual([]);
  });

  it("flags a payment with no invoice nearby while the client is in credit", () => {
    const { row } = scenario({
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-01-10", doc: "A1" }],
      credits: [
        { id: "c1", payer: CLIENT, amount: 1000, date: "2026-01-15" },
        { id: "c2", payer: CLIENT, amount: 700, date: "2026-06-01" },
      ],
    });
    const flags = row(CLIENT)!.flags;
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ kind: "payment_without_invoice", amount: 700, documents: ["c2"] });
  });

  it("flags the same amount paid to a supplier twice with one invoice", () => {
    const { row } = scenario({
      purchases: [{ supplier: SUPPLIER, total: 4200, date: "2026-03-01", doc: "SUP1" }],
      debits: [
        { id: "d1", to: SUPPLIER, amount: 4200, date: "2026-03-03" },
        { id: "d2", to: SUPPLIER, amount: 4200, date: "2026-03-20" },
      ],
    });
    const kinds = row(SUPPLIER)!.flags.map((f) => f.kind).sort();
    expect(kinds).toEqual(["duplicate_payment", "supplier_overpaid"]);
  });

  it("sales side equals the «Должники» report for every client", () => {
    const { result, sales, operationalIdnos } = scenario({
      invoices: [
        { buyer: CLIENT, total: 1500, date: "2026-03-01", doc: "A1" },
        { buyer: SUPPLIER, total: 900, date: "2026-03-02", doc: "A2" },
        { buyer: PAYER, total: 100, date: "2026-03-03", doc: "A3" },
      ],
      credits: [
        { id: "c1", payer: CLIENT, amount: 400, date: "2026-03-05" },
        { id: "c2", payer: PAYER, amount: 600, date: "2026-03-06", allocations: [{ buyer: SUPPLIER, amount: 500 }] },
        { id: "c3", payer: "1003600099999", amount: 250, date: "2026-03-07" },
        { id: "c4", payer: "1002600003778", amount: 9999, date: "2026-03-08", status: "IGNORED" },
      ],
      purchases: [{ supplier: SUPPLIER, total: 300, date: "2026-03-04", doc: "S1" }],
      operational: ["1002600003778"],
    });
    const report = buildBalanceReport(
      { balances: sales, ownIdno: OWN, operationalSet: new Set(operationalIdnos), dbExclusions: [] },
      day("2026-11-10").getTime(),
    );
    const salesNetByIdno = new Map(result.rows.map((r) => [r.idno, r.salesNet]));
    for (const debtor of report.debtors) {
      expect(salesNetByIdno.get(debtor.buyerIdno)).toBe(Number(debtor.amount));
    }
    for (const creditor of report.creditors) {
      expect(salesNetByIdno.get(creditor.buyerIdno)).toBe(-Number(creditor.amount));
    }
    expect(report.debtors.map((r) => r.buyerIdno).sort()).toEqual([CLIENT, SUPPLIER].sort());
    expect(report.creditors.map((r) => r.buyerIdno)).toEqual(["1003600099999"]);
    // The payer kept 100 after lending 500 to SUPPLIER's invoice: exactly its own 100.
    expect(salesNetByIdno.get(PAYER)).toBe(0);
    expect(report.operational.map((r) => r.buyerIdno)).toEqual(["1002600003778"]);
  });

  describe("card payments and B/f receipts", () => {
    const BANK = "1002600003778";

    it("an attributed card purchase is paid to the supplier, not the bank", () => {
      const { row } = scenario({
        purchases: [{ supplier: SUPPLIER, total: 493, date: "2026-08-19", doc: "SUP1" }],
        debits: [{ id: "k1", to: BANK, amount: 493, date: "2026-08-20", td: "1" }],
        cards: [{ debitId: "k1", idno: SUPPLIER, amount: 493, date: "2026-08-19" }],
      });
      expect(row(SUPPLIER)).toMatchObject({
        paidToThem: 493,
        paidByCard: 493,
        paidByReceipt: 0,
        balance: 0,
        state: "settled",
      });
      expect(row(BANK)).toBeUndefined();
    });

    it("a B/f-settled purchase invoice counts as paid in full", () => {
      const { row, result } = scenario({
        purchases: [
          { supplier: SUPPLIER, total: 1200, date: "2026-07-09", doc: "SUP1", receipt: { date: "2026-07-09", method: "cash" } },
          { supplier: SUPPLIER, total: 300, date: "2026-07-20", doc: "SUP2" },
        ],
      });
      expect(row(SUPPLIER)).toMatchObject({
        purchasesInvoiced: 1500,
        paidToThem: 1200,
        paidByReceipt: 1200,
        balance: -300,
        state: "we_owe",
      });
      expect(result.summary.weOwe).toBe(300);
    });

    it("B/f paid by the same card purchase is counted once", () => {
      const { row } = scenario({
        purchases: [
          { supplier: SUPPLIER, total: 800, date: "2026-07-09", doc: "SUP1", receipt: { date: "2026-07-09", method: "card" } },
        ],
        debits: [{ id: "k1", to: BANK, amount: 800, date: "2026-07-10" }],
        cards: [{ debitId: "k1", idno: SUPPLIER, amount: 800, date: "2026-07-09" }],
      });
      expect(row(SUPPLIER)).toMatchObject({
        paidToThem: 800,
        paidByCard: 800,
        paidByReceipt: 0,
        balance: 0,
        state: "settled",
      });
      expect(row(SUPPLIER)!.flags).toEqual([]);
    });

    it("overpaid / duplicate flags see card and B/f payments", () => {
      const { row } = scenario({
        purchases: [
          { supplier: SUPPLIER, total: 500, date: "2026-07-01", doc: "SUP1", receipt: { date: "2026-07-01" } },
        ],
        // A transfer of the same amount on top of the B/f receipt.
        debits: [{ id: "d1", to: SUPPLIER, amount: 500, date: "2026-07-10" }],
      });
      const kinds = row(SUPPLIER)!.flags.map((f) => f.kind).sort();
      expect(kinds).toEqual(["duplicate_payment", "supplier_overpaid"]);
      expect(row(SUPPLIER)!.balance).toBe(500);
    });

    it("a card purchase far from the B/f date does not cancel it", () => {
      const { row } = scenario({
        purchases: [
          { supplier: SUPPLIER, total: 800, date: "2026-07-09", doc: "SUP1", receipt: { date: "2026-07-09" } },
          { supplier: SUPPLIER, total: 800, date: "2026-09-01", doc: "SUP2" },
        ],
        debits: [{ id: "k1", to: BANK, amount: 800, date: "2026-09-01" }],
        cards: [{ debitId: "k1", idno: SUPPLIER, amount: 800, date: "2026-09-01" }],
      });
      expect(row(SUPPLIER)).toMatchObject({ paidToThem: 1600, paidByCard: 800, paidByReceipt: 800, balance: 0 });
    });
  });
});

describe("computeSettlements: opening balance (1C)", () => {
  it("adds a positive opening to the client's debt and the summary", () => {
    const { row, result } = scenario({
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-03-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: CLIENT, amount: 1000, date: "2026-03-10" }],
      opening: { [CLIENT]: 2500 },
    });
    expect(row(CLIENT)).toMatchObject({
      openingBalance: 2500,
      salesNet: 0,
      balance: 2500,
      state: "they_owe",
    });
    expect(result.summary.theyOwe).toBe(2500);
    expect(result.summary.theyOweCount).toBe(1);
  });

  it("a negative opening means we owe the supplier; paying it is not an overpayment", () => {
    const { row, result } = scenario({
      purchases: [{ supplier: SUPPLIER, total: 1000, date: "2026-05-01", doc: "SUP1" }],
      debits: [{ id: "d1", to: SUPPLIER, amount: 1600, date: "2026-05-05" }],
      opening: { [SUPPLIER]: -600 },
    });
    const r = row(SUPPLIER)!;
    expect(r).toMatchObject({ openingBalance: -600, purchaseNet: -600, balance: 0, state: "settled" });
    expect(r.flags.find((f) => f.kind === "supplier_overpaid")).toBeUndefined();
    expect(result.summary.weOverpaid).toBe(0);
  });

  it("a party with only an opening balance appears in the list", () => {
    const { row, result } = scenario({
      opening: { [SUPPLIER]: -700 },
      categories: { [SUPPLIER]: "supplier" },
    });
    expect(row(SUPPLIER)).toMatchObject({ balance: -700, state: "we_owe", openingBalance: -700 });
    expect(result.summary.weOwe).toBe(700);
  });

  it("an opening that offsets an advance closes the client", () => {
    const { row } = scenario({
      invoices: [{ buyer: CLIENT, total: 500, date: "2026-03-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: CLIENT, amount: 800, date: "2026-03-10" }],
      opening: { [CLIENT]: 300 },
    });
    const r = row(CLIENT)!;
    expect(r).toMatchObject({ salesNet: -300, balance: 0, state: "settled" });
    expect(r.flags.find((f) => f.kind === "payment_without_invoice")).toBeUndefined();
  });

  it("without opening balances rows carry 0", () => {
    const { row } = scenario({
      invoices: [{ buyer: CLIENT, total: 100, date: "2026-03-01", doc: "EAA1" }],
    });
    expect(row(CLIENT)!.openingBalance).toBe(0);
  });
});

describe("computeSettlements: debt age", () => {
  const NOW = "2026-12-03";

  it("FIFO: payments cover the oldest invoices, age from the first open one", () => {
    const { row } = scenario({
      now: NOW,
      invoices: [
        { buyer: CLIENT, total: 1000, date: "2026-08-01", doc: "EAA1" },
        { buyer: CLIENT, total: 500, date: "2026-09-01", doc: "EAA2" },
        { buyer: CLIENT, total: 300, date: "2026-11-01", doc: "EAA3" },
      ],
      // Paid «for» the newest invoice, still FIFO-applied to the oldest.
      credits: [{ id: "c1", payer: CLIENT, amount: 1000, date: "2026-11-05" }],
    });
    expect(row(CLIENT)).toMatchObject({
      balance: 800,
      state: "they_owe",
      debtSince: day("2026-09-01").toISOString(),
      debtDays: 93,
      openInvoiceCount: 2,
    });
  });

  it("partial payment keeps the partly covered invoice open", () => {
    const { row } = scenario({
      now: NOW,
      invoices: [
        { buyer: CLIENT, total: 1000, date: "2026-10-01", doc: "EAA1" },
        { buyer: CLIENT, total: 500, date: "2026-11-20", doc: "EAA2" },
      ],
      credits: [{ id: "c1", payer: CLIENT, amount: 400, date: "2026-10-10" }],
    });
    expect(row(CLIENT)).toMatchObject({
      balance: 1100,
      debtSince: day("2026-10-01").toISOString(),
      debtDays: 63,
      openInvoiceCount: 2,
    });
  });

  it("opening balance dates the old debt and is not counted as an invoice", () => {
    const { row } = scenario({
      now: NOW,
      opening: { [CLIENT]: 2000 },
      openingDates: { [CLIENT]: "2026-01-01" },
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-11-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: CLIENT, amount: 1500, date: "2026-11-10" }],
    });
    // 3000 owed in all, 1500 paid: the opening still has 500 open — shown apart as
    // prior; the age follows the current invoice.
    expect(row(CLIENT)).toMatchObject({
      balance: 1500,
      debtSince: day("2026-11-01").toISOString(),
      debtDays: 32,
      openInvoiceCount: 1,
      debtCurrent: 1000,
      debtPrior: 500,
      debtUnsigned: 0,
    });
  });

  it("opening fully paid: age moves to the invoices", () => {
    const { row } = scenario({
      now: NOW,
      opening: { [CLIENT]: 2000 },
      openingDates: { [CLIENT]: "2026-01-01" },
      invoices: [{ buyer: CLIENT, total: 1000, date: "2026-11-01", doc: "EAA1" }],
      credits: [{ id: "c1", payer: CLIENT, amount: 2000, date: "2026-02-10" }],
    });
    expect(row(CLIENT)).toMatchObject({ balance: 1000, debtDays: 32, openInvoiceCount: 1 });
  });

  it("overpaid, settled and service rows get no age", () => {
    const { row } = scenario({
      now: NOW,
      invoices: [
        { buyer: CLIENT, total: 1000, date: "2026-08-01", doc: "EAA1" },
        { buyer: PAYER, total: 500, date: "2026-08-01", doc: "EAA2" },
      ],
      credits: [
        { id: "c1", payer: CLIENT, amount: 1200, date: "2026-08-05" },
        { id: "c2", payer: PAYER, amount: 500, date: "2026-08-05" },
      ],
    });
    expect(row(CLIENT)).toMatchObject({ state: "they_overpaid", debtSince: null, debtDays: null, openInvoiceCount: 0 });
    expect(row(PAYER)).toMatchObject({ state: "settled", debtSince: null, debtDays: null });
  });

  it("we owe: purchase invoices FIFO, card + B/f count as paid", () => {
    const { row, result } = scenario({
      now: NOW,
      purchases: [
        { supplier: SUPPLIER, total: 3000, date: "2026-05-01", doc: "SUP1" },
        { supplier: SUPPLIER, total: 2000, date: "2026-06-01", doc: "SUP2" },
        { supplier: SUPPLIER, total: 100, date: "2026-06-15", doc: "SUP3", receipt: { date: "2026-06-15" } },
        { supplier: SUPPLIER, total: 1000, date: "2026-11-25", doc: "SUP4" },
      ],
      debits: [{ id: "d1", to: SUPPLIER, amount: 3500, date: "2026-07-01" }],
    });
    expect(row(SUPPLIER)).toMatchObject({
      balance: -2500,
      state: "we_owe",
      debtSince: day("2026-06-01").toISOString(),
      // SUP2 (1500 left) + SUP4; the B/f invoice SUP3 was paid on the spot.
      openInvoiceCount: 2,
    });
    const bucket = result.summary.weOweAging.find((b) => b.key === "180_plus")!;
    expect(bucket).toEqual({ key: "180_plus", count: 1, sum: 2500 });
  });

  it("mutual party: the other side nets the balance, open remainders = balance", () => {
    const { row } = scenario({
      now: NOW,
      invoices: [
        { buyer: SUPPLIER, total: 1000, date: "2026-07-01", doc: "EAA1" },
        { buyer: SUPPLIER, total: 1000, date: "2026-10-01", doc: "EAA2" },
      ],
      purchases: [{ supplier: SUPPLIER, total: 1500, date: "2026-09-01", doc: "SUP1" }],
    });
    // 2000 − 1500 = 500 left: only the newest invoice is open.
    expect(row(SUPPLIER)).toMatchObject({
      balance: 500,
      state: "they_owe",
      mutual: true,
      debtSince: day("2026-10-01").toISOString(),
      openInvoiceCount: 1,
    });
  });

  it("summary buckets add up to the dated debtors", () => {
    const { result } = scenario({
      now: NOW,
      invoices: [
        { buyer: CLIENT, total: 100, date: "2026-11-20", doc: "A1" },
        { buyer: PAYER, total: 200, date: "2026-09-20", doc: "B1" },
        { buyer: "1000000000009", total: 300, date: "2025-01-10", doc: "C1" },
      ],
    });
    expect(result.summary.theyOweAging).toEqual([
      { key: "0_30", count: 1, sum: 100 },
      { key: "31_60", count: 0, sum: 0 },
      { key: "61_90", count: 1, sum: 200 },
      { key: "91_180", count: 0, sum: 0 },
      { key: "180_plus", count: 1, sum: 300 },
    ]);
    const total = result.summary.theyOweAging.reduce((s, b) => s + b.sum, 0);
    expect(total).toBe(result.summary.theyOwe);
  });
});

describe("payment term: «просрочено» part of a client debt (one rule)", () => {
  const invoices = [
    { buyer: CLIENT, total: 1000, date: "2026-11-01", doc: "A1" },
    { buyer: CLIENT, total: 500, date: "2026-11-25", doc: "A2" },
  ];

  it("only invoices older than the term are overdue (default 14 days)", () => {
    const { row, result } = scenario({ invoices, now: "2026-12-03" });
    // A1 is 32 days old (overdue), A2 is 8 days old (not yet).
    expect(row(CLIENT)).toMatchObject({ balance: 1500, overdue: 1000, debtDays: 32 });
    expect(result.summary.theyOweOverdue).toBe(1000);
    expect(result.summary.theyOweOverdueCount).toBe(1);
  });

  it("a longer term in the settings makes nothing overdue; a shorter one makes both", () => {
    expect(scenario({ invoices, paymentTermDays: 40 }).row(CLIENT)!.overdue).toBe(0);
    expect(scenario({ invoices, paymentTermDays: 5 }).row(CLIENT)!.overdue).toBe(1500);
  });

  it("payments cover the oldest invoices first (FIFO): a part payment leaves the new invoice open", () => {
    const { row } = scenario({
      invoices,
      credits: [{ id: "p1", payer: CLIENT, amount: 1000, date: "2026-11-20" }],
    });
    expect(row(CLIENT)).toMatchObject({ balance: 500, overdue: 0, lastPaymentInAt: day("2026-11-20").toISOString() });
  });

  it("suppliers and overpaying clients have no overdue part", () => {
    const { row } = scenario({
      invoices: [{ buyer: CLIENT, total: 100, date: "2026-09-01", doc: "A1" }],
      credits: [{ id: "p1", payer: CLIENT, amount: 300, date: "2026-09-10" }],
      purchases: [{ supplier: SUPPLIER, total: 700, date: "2026-09-01", doc: "S1" }],
    });
    expect(row(CLIENT)).toMatchObject({ state: "they_overpaid", overdue: 0 });
    expect(row(SUPPLIER)).toMatchObject({ state: "we_owe", overdue: 0, lastPaymentOutAt: null });
  });

  it("the legacy debtor report uses the same term", () => {
    const { sales, operationalIdnos } = scenario({ invoices: [{ buyer: CLIENT, total: 100, date: "2026-11-01", doc: "A1" }] });
    const data = { balances: sales, ownIdno: OWN, operationalSet: new Set(operationalIdnos), dbExclusions: [] };
    const now = day("2026-11-20").getTime();
    // 19 days old: 5 days past a 14-day term, not overdue with a 30-day term.
    expect(buildBalanceReport(data, now).debtors[0]!.daysOverdue).toBe(5);
    expect(buildBalanceReport(data, now, 30).debtors[0]!.daysOverdue).toBeNull();
  });
});
