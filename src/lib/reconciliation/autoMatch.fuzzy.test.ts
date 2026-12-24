/**
 * End-to-end matcher runs on an in-memory DB: foreign payer with bank fee
 * (WP Logistik), exact IDNO combinations, Moldovan near amounts, and the
 * SALT EDGE re-plan of FIFO allocations (production data, 2026-12).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { createFakeReconDb, type FakeAllocation, type FakeInvoice, type FakeTx } from "./fakeReconDb.testutil";

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return holder.db;
  },
}));
vi.mock("./operational", () => ({ markOperationalCreditsIgnored: vi.fn(async () => 0) }));
vi.mock("./actSettle", () => ({ settleActBalancedCredits: vi.fn(async () => 0) }));

import {
  allocationsForConfirm,
  applyAllocation,
  computeSuggestions,
  runAutoMatch,
} from "./autoMatch";
import { reopenUncoveredFiscalInvoices } from "./paidStatus";
import { loadCreditAttribution } from "./credits";
import { computeClientStatement, computeSalesBalances } from "./report";
import { salesCutover } from "@/lib/settlements/cutover";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

type Fake = ReturnType<typeof createFakeReconDb>;
function setup(seed: { transactions?: FakeTx[]; invoices?: FakeInvoice[]; allocations?: FakeAllocation[] }): Fake {
  const fake = createFakeReconDb(seed);
  holder.db = fake.db;
  return fake;
}
const db = () => holder.db as Parameters<typeof computeSuggestions>[0];
const txRow = (fake: Fake, id: string) => {
  const t = fake.transactions.find((x) => x.id === id)!;
  return {
    id: t.id as string,
    direction: t.direction as string,
    amount: t.amount as Prisma.Decimal,
    counterpartyIdno: t.counterpartyIdno as string | null,
    counterpartyName: t.counterpartyName as string | null,
    purpose: t.purpose as string | null,
    bookingDate: t.bookingDate as Date,
  };
};
const allocs = (fake: Fake, filter: (a: Record<string, unknown>) => boolean = () => true) =>
  fake.allocations
    .filter(filter)
    .map((a) => ({
      tx: a.bankTransactionId,
      inv: a.fiscalInvoiceId,
      amount: (a.amount as Prisma.Decimal).toFixed(2),
      fee: a.feeWriteOff ? (a.feeWriteOff as Prisma.Decimal).toFixed(2) : null,
    }))
    .sort((x, y) => `${x.inv}${x.tx}`.localeCompare(`${y.inv}${y.tx}`));
const status = (fake: Fake, id: string) => fake.transactions.find((t) => t.id === id)!.matchStatus;
const paid = (fake: Fake, id: string) => fake.invoices.find((f) => f.id === id)!.paidAt != null;

/* ------------------------------------------------------------------ */

describe("WP Logistik GmbH: foreign payer, bank fee, advance + final payment", () => {
  const WP_NAME = "DE80501900006000353700 WP Logistik GmbH";
  const seed = () => ({
    invoices: [
      { id: "EBP000110680", seria: "EBP", number: "000110680", issueDate: day("2026-12-07"), totalAmount: "19195.00", buyerIdno: "63128", buyerName: "WP LOGISTIK gMBH" },
      { id: "EBP000110837", seria: "EBP", number: "000110837", issueDate: day("2026-12-07"), totalAmount: "12400.00", buyerIdno: "63128", buyerName: "WP LOGISTIK gMBH" },
    ],
    transactions: [
      { id: "adv", bookingDate: day("2026-11-26"), amount: "9013.50", counterpartyName: WP_NAME, purpose: "Advance payment invoice No.: 0110 WP Logistik" },
      { id: "final", bookingDate: day("2026-12-09"), amount: "10124.05", counterpartyName: WP_NAME, purpose: "Final payment invoice No.: 0110 Restzahlung" },
      { id: "p130", bookingDate: day("2026-12-09"), amount: "12351.60", counterpartyName: WP_NAME, purpose: "Payment invoice No.: 0130 07.12.2026" },
    ],
  });

  let fake: Fake;
  beforeEach(() => {
    fake = setup(seed());
  });

  it("both invoices get SUGGESTED groups with the right reasons", async () => {
    const adv = await computeSuggestions(db(), txRow(fake, "adv"));
    expect(adv).toHaveLength(1);
    expect(adv[0]).toMatchObject({
      fiscalNumber: "EBP000110680",
      amount: "9013.50",
      feeTolerant: true,
      reason: { code: "foreign_name_combo_fee" },
      combo: { total: "19137.55", shortfall: "57.45", autoApply: false },
    });
    expect(adv[0].combo!.transactions.map((t) => t.id)).toEqual(["adv", "final"]);
    expect(adv[0].reason!.label).toContain("Два платежа вместе дают сумму фактуры");
    expect(adv[0].reason!.label).toContain("меньше на 57,45 (комиссия банка)");
    expect(adv[0].confidence).toBeLessThan(60);

    const fin = await computeSuggestions(db(), txRow(fake, "final"));
    expect(fin[0]).toMatchObject({ fiscalNumber: "EBP000110680", amount: "10124.05", combo: { shortfall: "57.45" } });

    const p130 = await computeSuggestions(db(), txRow(fake, "p130"));
    expect(p130).toHaveLength(1);
    expect(p130[0]).toMatchObject({
      fiscalNumber: "EBP000110837",
      amount: "12351.60",
      feeTolerant: true,
      reason: {
        code: "foreign_name_fee",
        label: "Иностранный плательщик: совпало название, сумма меньше на 48,40 (комиссия банка)",
      },
    });
    expect(p130[0].confidence).toBeLessThan(60);
  });

  it("the automatic run applies nothing", async () => {
    const res = await runAutoMatch({});
    expect(res).toMatchObject({ applied: 0, suggested: 3, replanned: 0, combosApplied: 0 });
    expect(fake.allocations).toHaveLength(0);
    expect(["adv", "final", "p130"].map((id) => status(fake, id))).toEqual(["UNMATCHED", "UNMATCHED", "UNMATCHED"]);
  });

  it("confirming writes the bank fee off; the invoices are paid and the balance is 0", async () => {
    for (const id of ["adv", "final", "p130"]) {
      const row = txRow(fake, id);
      const items = allocationsForConfirm(row.purpose, await computeSuggestions(db(), row));
      expect(items).toHaveLength(1);
      expect(items[0].feeTolerant).toBe(true);
      await applyAllocation(db(), {
        bankTransactionId: id,
        fiscalInvoiceId: items[0].fiscalInvoiceId,
        amount: items[0].amount.toFixed(2),
        matchedBy: "MANUAL",
        feeTolerant: items[0].feeTolerant,
      });
      if (id === "adv") expect(paid(fake, "EBP000110680")).toBe(false);
    }
    expect(allocs(fake)).toEqual([
      { tx: "adv", inv: "EBP000110680", amount: "9013.50", fee: null },
      { tx: "final", inv: "EBP000110680", amount: "10124.05", fee: "57.45" },
      { tx: "p130", inv: "EBP000110837", amount: "12351.60", fee: "48.40" },
    ]);
    expect(paid(fake, "EBP000110680")).toBe(true);
    expect(paid(fake, "EBP000110837")).toBe(true);
    expect(["adv", "final", "p130"].map((id) => status(fake, id))).toEqual(["MATCHED", "MATCHED", "MATCHED"]);

    // «Должники» / act balance: invoices 31 595,00 = money 31 489,15 + fees 105,85.
    const attribution = await loadCreditAttribution(db() as never);
    expect(attribution.paidByIdno.get("63128")?.toFixed(2)).toBe("31595.00");
    const balances = computeSalesBalances(
      fake.invoices.map((f) => ({
        totalAmount: f.totalAmount as Prisma.Decimal,
        issueDate: f.issueDate as Date,
        buyerIdno: f.buyerIdno as string,
        buyerName: f.buyerName as string,
        clientId: null,
        receiptSettledAt: null,
        redirections: null,
      })),
      attribution,
      new Map(),
    );
    expect(balances.get("63128")?.balance.toFixed(2)).toBe("0.00");

    // Act of reconciliation: the fee is its own credit line, balance 0.
    const act = await computeClientStatement("63128");
    expect(act?.totalOutstanding).toBe("0.00");
    expect(act?.totalInvoiced).toBe("31595.00");
    const fees = act!.entries.filter((e) => e.bankFee);
    expect(fees.map((e) => [e.kind, e.document, e.credit, e.date?.slice(0, 10)])).toEqual([
      ["payment", "EBP000110680", "57.45", "2026-12-09"],
      ["payment", "EBP000110837", "48.40", "2026-12-09"],
    ]);
    expect(act!.entries.filter((e) => e.kind === "payment" && !e.bankFee).map((e) => e.credit)).toEqual([
      "9013.50",
      "10124.05",
      "12351.60",
    ]);

    // «Взаиморасчёты» sales side agrees.
    const sides = salesCutover({
      cutover: null,
      invoices: fake.invoices.map((f) => ({
        id: f.id as string,
        buyerIdno: f.buyerIdno as string,
        buyerName: f.buyerName as string,
        totalAmount: Number(f.totalAmount),
        issueDate: f.issueDate as Date,
        receiptSettledAt: null,
      })),
      credits: fake.transactions.map((t) => ({
        id: t.id as string,
        amount: Number(t.amount),
        bookingDate: t.bookingDate as Date,
        counterpartyIdno: null,
        matchStatus: t.matchStatus as string,
        allocations: fake.allocations
          .filter((a) => a.bankTransactionId === t.id)
          .map((a) => ({
            amount: Number(a.amount),
            feeWriteOff: a.feeWriteOff == null ? 0 : Number(a.feeWriteOff),
            buyerIdno: "63128",
            invoiceId: a.fiscalInvoiceId as string,
          })),
      })),
      refunds: [],
    });
    const side = sides.get("63128")!;
    expect(side.debits - side.paid).toBe(0);
  });

  it("unmatching the advance reopens the invoice and drops the fee", async () => {
    await applyAllocation(db(), { bankTransactionId: "adv", fiscalInvoiceId: "EBP000110680", amount: "9013.50", matchedBy: "MANUAL", feeTolerant: true });
    await applyAllocation(db(), { bankTransactionId: "final", fiscalInvoiceId: "EBP000110680", amount: "10124.05", matchedBy: "MANUAL", feeTolerant: true });
    expect(paid(fake, "EBP000110680")).toBe(true);
    await db().paymentAllocation.deleteMany({ where: { bankTransactionId: "adv" } });
    await reopenUncoveredFiscalInvoices(db(), ["EBP000110680"]);
    expect(paid(fake, "EBP000110680")).toBe(false);
    expect(allocs(fake)).toEqual([{ tx: "final", inv: "EBP000110680", amount: "10124.05", fee: null }]);
  });

  it("a shortfall above the tolerance is never written off", async () => {
    await applyAllocation(db(), { bankTransactionId: "final", fiscalInvoiceId: "EBP000110680", amount: "10124.05", matchedBy: "MANUAL", feeTolerant: true });
    expect(allocs(fake)[0].fee).toBeNull();
    expect(paid(fake, "EBP000110680")).toBe(false);
  });
});

/* ------------------------------------------------------------------ */

describe("Moldovan IDNO payer", () => {
  const IDNO = "1003600000001";
  it("a near amount is NOT fee-tolerant", async () => {
    const fake = setup({
      invoices: [{ id: "I1", seria: "EBX", number: "000000001", issueDate: day("2026-03-01"), totalAmount: "2500.00", buyerIdno: IDNO, buyerName: "ALFA SRL" }],
      transactions: [{ id: "t1", bookingDate: day("2026-03-10"), amount: "2450.00", counterpartyIdno: IDNO, counterpartyName: "ALFA S.R.L.", purpose: "plata" }],
    });
    const s = await computeSuggestions(db(), txRow(fake, "t1"));
    expect(s).toHaveLength(1);
    expect(s[0].feeTolerant).toBeUndefined();
    expect(s[0].reason).toBeUndefined();
    expect(s[0].combo).toBeUndefined();
    // Even a forged feeTolerant flag is ignored for a Moldovan payer.
    await applyAllocation(db(), { bankTransactionId: "t1", fiscalInvoiceId: "I1", amount: "2450.00", matchedBy: "MANUAL", feeTolerant: true });
    expect(allocs(fake)).toEqual([{ tx: "t1", inv: "I1", amount: "2450.00", fee: null }]);
    expect(paid(fake, "I1")).toBe(false);
  });

  it("an exact two-payment combination is applied automatically (instead of FIFO onto the older invoice)", async () => {
    const fake = setup({
      invoices: [
        { id: "old", seria: "EBX", number: "000000010", issueDate: day("2026-01-05"), totalAmount: "700.00", buyerIdno: IDNO, buyerName: "ALFA SRL" },
        { id: "I2", seria: "EBX", number: "000000011", issueDate: day("2026-03-05"), totalAmount: "2500.00", buyerIdno: IDNO, buyerName: "ALFA SRL" },
      ],
      transactions: [
        { id: "a", bookingDate: day("2026-03-01"), amount: "1000.00", counterpartyIdno: IDNO, purpose: "avans" },
        { id: "b", bookingDate: day("2026-03-20"), amount: "1500.00", counterpartyIdno: IDNO, purpose: "achitare" },
      ],
    });
    const s = await computeSuggestions(db(), txRow(fake, "a"));
    expect(s[0]).toMatchObject({
      fiscalInvoiceId: "I2",
      reason: { code: "idno_combo", label: "Два платежа вместе дают сумму фактуры" },
      combo: { autoApply: true, total: "2500.00", shortfall: "0.00" },
    });
    const res = await runAutoMatch({});
    expect(res).toMatchObject({ combosApplied: 1, applied: 1 });
    expect(allocs(fake)).toEqual([
      { tx: "a", inv: "I2", amount: "1000.00", fee: null },
      { tx: "b", inv: "I2", amount: "1500.00", fee: null },
    ]);
    expect(paid(fake, "I2")).toBe(true);
    expect(paid(fake, "old")).toBe(false);
    expect([status(fake, "a"), status(fake, "b")]).toEqual(["MATCHED", "MATCHED"]);
  });

  it("two readings → no automatic combination; the old FIFO routing applies", async () => {
    const fake = setup({
      invoices: [
        { id: "I1", seria: "EBX", number: "000000020", issueDate: day("2026-03-05"), totalAmount: "2500.00", buyerIdno: IDNO },
        { id: "I2", seria: "EBX", number: "000000021", issueDate: day("2026-03-06"), totalAmount: "2500.00", buyerIdno: IDNO },
      ],
      transactions: [
        { id: "a", bookingDate: day("2026-03-01"), amount: "1000.00", counterpartyIdno: IDNO, purpose: "avans" },
        { id: "b", bookingDate: day("2026-03-20"), amount: "1500.00", counterpartyIdno: IDNO, purpose: "achitare" },
      ],
    });
    const s = await computeSuggestions(db(), txRow(fake, "a"));
    expect(s.filter((x) => x.combo).map((x) => [x.fiscalInvoiceId, x.combo!.autoApply])).toEqual([
      ["I1", false],
      ["I2", false],
    ]);
    const res = await runAutoMatch({});
    expect(res).toMatchObject({ combosApplied: 0 });
    // FIFO, oldest invoice first — exactly what happened before combinations.
    expect(allocs(fake)).toEqual([
      { tx: "a", inv: "I1", amount: "1000.00", fee: null },
      { tx: "b", inv: "I1", amount: "1500.00", fee: null },
    ]);
  });

  it("plain single exact match is unchanged", async () => {
    const fake = setup({
      invoices: [{ id: "I1", seria: "EBX", number: "000000030", issueDate: day("2026-03-05"), totalAmount: "2500.00", buyerIdno: IDNO }],
      transactions: [{ id: "a", bookingDate: day("2026-03-10"), amount: "2500.00", counterpartyIdno: IDNO, purpose: "conform e-factura EBX000000030" }],
    });
    const s = await computeSuggestions(db(), txRow(fake, "a"));
    expect(s[0]).toMatchObject({ confidence: 100 });
    expect(s[0].reason).toBeUndefined();
    await runAutoMatch({});
    expect(allocs(fake)).toEqual([{ tx: "a", inv: "I1", amount: "2500.00", fee: null }]);
  });

  it("FIFO no longer reaches an invoice issued more than 60 days after the payment", async () => {
    const fake = setup({
      invoices: [
        { id: "near", seria: "EBX", number: "000000040", issueDate: day("2026-04-20"), totalAmount: "300.00", buyerIdno: IDNO },
        { id: "far", seria: "EBX", number: "000000041", issueDate: day("2026-06-15"), totalAmount: "900.00", buyerIdno: IDNO },
      ],
      transactions: [{ id: "a", bookingDate: day("2026-03-01"), amount: "1000.00", counterpartyIdno: IDNO, purpose: "avans" }],
    });
    await runAutoMatch({});
    expect(allocs(fake)).toEqual([{ tx: "a", inv: "near", amount: "300.00", fee: null }]);
    expect(status(fake, "a")).toBe("SUGGESTED"); // 700 left as overpayment
  });
});

/* ------------------------------------------------------------------ */

describe("SALT EDGE S.R.L.: re-plan of FIFO allocations (production data)", () => {
  const IDNO = "1019600052466";
  const inv = (id: string, total: string, issue: string, extra: Partial<FakeInvoice> = {}): FakeInvoice => ({
    id,
    seria: id.slice(0, 3),
    number: id.slice(3),
    issueDate: day(issue),
    totalAmount: total,
    buyerIdno: IDNO,
    buyerName: "SALT EDGE S.R.L.",
    paidAt: day("2026-07-16"),
    ...extra,
  });
  const tx = (id: string, date: string, amount: string, purpose: string, matchStatus: string): FakeTx => ({
    id,
    bookingDate: day(date),
    amount,
    counterpartyIdno: IDNO,
    counterpartyName: "SALT EDGE S.R.L.",
    purpose,
    matchStatus,
  });
  const seed = () => ({
    invoices: [
      inv("EAS000788381", "1680.00", "2024-11-05"),
      inv("EAZ000442720", "2950.00", "2025-07-21"),
      inv("EAZ000528547", "435.00", "2025-07-24"),
      inv("EAPOTHER0001", "1800.00", "2025-07-01"),
      inv("EBC000477288", "2628.00", "2025-10-31"),
      // Paid without a bank link (as on production); the 456,00 payment likely belongs here.
      inv("EBE000984611", "456.00", "2026-01-29", { paidAt: day("2025-12-25") }),
      inv("EBF000428761", "2950.00", "2026-02-12"),
      inv("EBL000955592", "2250.00", "2026-09-07", { paidAt: day("2026-09-08") }),
    ],
    transactions: [
      tx("t2024-11-22", "2024-11-22", "3480.00", "PLATA PENTRU TIPAR C ONFORM F.F.EAS000788 381 DIN 05.11.2024", "MATCHED"),
      tx("t2025-08-21", "2025-08-21", "6524.00", "PLATA PENTRU TIPAR C ONFORM FACTURANR.329 DIN 20.08.2025", "MATCHED"),
      tx("t2025-11-14", "2025-11-14", "2628.00", "Plata pentru Marfuri /Produse conform Fac tura/Cont de plata/I nvoice Nr.3269 din 1 1-11-2", "SUGGESTED"),
      tx("t2026-01-30", "2026-01-30", "456.00", "Plata pentru Marfuri /Produse conform e-f", "MATCHED"),
      tx("t2026-02-13", "2026-02-13", "2950.00", "Plata pentru Marfuri /Produse conform e-f actura Nr.EBF0004287 61 din 12-02-2026", "SUGGESTED"),
      tx("t2026-09-11", "2026-09-11", "2250.00", "Plata pentru Marfuri/Produse confor m e-factura Nr.EBL000955592 din 07- 09-2026", "UNMATCHED"),
    ],
    allocations: [
      { bankTransactionId: "t2024-11-22", fiscalInvoiceId: "EAS000788381", amount: "1680.00", confidence: 88 },
      { bankTransactionId: "t2024-11-22", fiscalInvoiceId: "EBL000955592", amount: "1800.00", confidence: 50 },
      { bankTransactionId: "t2025-08-21", fiscalInvoiceId: "EAZ000442720", amount: "2950.00", confidence: 40 },
      { bankTransactionId: "t2025-08-21", fiscalInvoiceId: "EAZ000528547", amount: "435.00", confidence: 40 },
      { bankTransactionId: "t2025-08-21", fiscalInvoiceId: "EAPOTHER0001", amount: "1800.00", confidence: 40 },
      { bankTransactionId: "t2025-08-21", fiscalInvoiceId: "EBC000477288", amount: "1339.00", confidence: 40 },
      { bankTransactionId: "t2025-11-14", fiscalInvoiceId: "EBC000477288", amount: "1289.00", confidence: 82 },
      { bankTransactionId: "t2025-11-14", fiscalInvoiceId: "EBL000955592", amount: "450.00", confidence: 60 },
      { bankTransactionId: "t2026-01-30", fiscalInvoiceId: "EBF000428761", amount: "456.00", confidence: 40 },
      { bankTransactionId: "t2026-02-13", fiscalInvoiceId: "EBF000428761", amount: "2494.00", confidence: 100 },
    ],
  });

  let fake: Fake;
  beforeEach(() => {
    fake = setup(seed());
  });

  it("the queue shows each re-plan with its reason before anything runs", async () => {
    const ebl = await computeSuggestions(db(), txRow(fake, "t2026-09-11"));
    expect(ebl[0]).toMatchObject({
      fiscalNumber: "EBL000955592",
      confidence: 100,
      amount: "2250.00",
      reason: { code: "replan_cited" },
      replan: { autoApply: true },
    });
    expect(ebl[0].replan!.releases.map((r) => [r.bankTransactionId, r.amount])).toEqual([
      ["t2024-11-22", "1800.00"],
      ["t2025-11-14", "450.00"],
    ]);
    expect(allocationsForConfirm(null, ebl)).toEqual([
      { fiscalInvoiceId: "EBL000955592", amount: 2250, releaseAuto: true },
    ]);

    const ebc = await computeSuggestions(db(), txRow(fake, "t2025-11-14"));
    expect(ebc[0]).toMatchObject({
      fiscalNumber: "EBC000477288",
      confidence: 82,
      reason: { code: "replan_idno_exact" },
      replan: { autoApply: true },
    });
  });

  it("one automatic run: each invoice goes to the payment that settles it; MANUAL untouched; journal written", async () => {
    // A person-confirmed allocation elsewhere must survive.
    fake.allocations.find((a) => a.fiscalInvoiceId === "EAS000788381")!.matchedBy = "MANUAL";

    const res = await runAutoMatch({});
    expect(res.replanned).toBe(3);

    expect(allocs(fake, (a) => ["EBC000477288", "EBF000428761", "EBL000955592"].includes(a.fiscalInvoiceId as string))).toEqual([
      { tx: "t2025-11-14", inv: "EBC000477288", amount: "2628.00", fee: null },
      { tx: "t2026-02-13", inv: "EBF000428761", amount: "2950.00", fee: null },
      { tx: "t2026-09-11", inv: "EBL000955592", amount: "2250.00", fee: null },
    ]);
    expect(["EBC000477288", "EBF000428761", "EBL000955592"].every((id) => paid(fake, id))).toBe(true);
    // Untouched: the MANUAL link and the 2025-08-21 shares on other invoices.
    expect(allocs(fake, (a) => a.bankTransactionId === "t2024-11-22")).toEqual([
      { tx: "t2024-11-22", inv: "EAS000788381", amount: "1680.00", fee: null },
    ]);
    expect(allocs(fake, (a) => a.bankTransactionId === "t2025-08-21").map((a) => a.inv)).toEqual([
      "EAPOTHER0001",
      "EAZ000442720",
      "EAZ000528547",
    ]);
    // Released money stays with the payer as overpayment (no invoice within 60 days).
    expect(status(fake, "t2024-11-22")).toBe("SUGGESTED"); // 1 800,00 free
    expect(status(fake, "t2025-08-21")).toBe("SUGGESTED"); // 1 339,00 free
    expect(status(fake, "t2026-01-30")).toBe("UNMATCHED"); // 456,00 free
    expect(["t2025-11-14", "t2026-02-13", "t2026-09-11"].map((id) => status(fake, id))).toEqual([
      "MATCHED",
      "MATCHED",
      "MATCHED",
    ]);

    // Journal: 4 released shares + 3 claims, all automatic.
    const journal = fake.audit as Array<Record<string, unknown>>;
    expect(journal.filter((e) => e.action === "auto_replan")).toHaveLength(7);
    expect(journal.every((e) => e.userId === null)).toBe(true);
    const released = journal.filter((e) => (e.details as Record<string, unknown>).released === true);
    expect(released.map((e) => [e.entityId, (e.amount as Prisma.Decimal).toFixed(2), (e.details as Record<string, unknown>).document])).toEqual([
      ["t2025-08-21", "-1339.00", "EBC000477288"],
      ["t2025-11-14", "-450.00", "EBL000955592"],
      ["t2026-01-30", "-456.00", "EBF000428761"],
      ["t2024-11-22", "-1800.00", "EBL000955592"],
    ]);

    // The IDNO-level balance does not move: same money, same invoices.
    const before = await (async () => {
      const f = createFakeReconDb(seed());
      return (await loadCreditAttribution(f.db as never)).paidByIdno.get(IDNO)!.toFixed(2);
    })();
    const after = (await loadCreditAttribution(db() as never)).paidByIdno.get(IDNO)!.toFixed(2);
    expect(after).toBe(before);
  });

  it("a second run changes nothing", async () => {
    await runAutoMatch({});
    const snapshot = JSON.stringify(allocs(fake));
    const res = await runAutoMatch({});
    expect(res.replanned).toBe(0);
    expect(JSON.stringify(allocs(fake))).toBe(snapshot);
  });

  it("a MANUAL share on the cited invoice blocks the re-plan", async () => {
    fake.allocations.find((a) => a.bankTransactionId === "t2024-11-22" && a.fiscalInvoiceId === "EBL000955592")!.matchedBy = "MANUAL";
    const s = await computeSuggestions(db(), txRow(fake, "t2026-09-11"));
    expect(s.some((x) => x.replan)).toBe(false);
  });
});
