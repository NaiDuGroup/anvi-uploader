/**
 * «Закрыть остаток» on an in-memory DB. Real case (2026-12): NILITAX,
 * EAY000177939 of 04.06.2025 for 660 lei, paid 600; the 60 left is closed
 * through the cash desk with a ПКО (the accountant's way, default) or written
 * off without money.
 */
import { describe, it, expect, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { createFakeReconDb, type FakeAllocation, type FakeInvoice, type FakeTx } from "./fakeReconDb.testutil";

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return holder.db;
  },
}));
vi.mock("@/lib/settlements/paymentTermLoad", () => ({ loadPaymentTermDays: vi.fn(async () => 14) }));
vi.mock("./operational", () => ({ markOperationalCreditsIgnored: vi.fn(async () => 0) }));
vi.mock("./actSettle", () => ({ settleActBalancedCredits: vi.fn(async () => 0) }));

import { allocateRemainderFifo, applyAllocation } from "./autoMatch";
import { reopenUncoveredFiscalInvoices } from "./paidStatus";
import { loadCreditAttribution } from "./credits";
import { computeClientStatement, computeDebtorReport, computeSalesBalances } from "./report";
import {
  planWriteOff,
  undoWriteOff,
  writeOffLimit,
  writeOffRemainder,
  WRITE_OFF_MAX_LEI,
  type WriteOffKind,
} from "./writeOff";
import { cashPkoPayments } from "@/lib/bookkeeping/resultsLoad";
import { topClients } from "@/lib/bookkeeping/results";
import { salesCutover } from "@/lib/settlements/cutover";
import { ledgerTotals } from "@/lib/settlements/period";
import type { LedgerEntry } from "@/lib/settlements/types";

const NILITAX = "1012600011111";
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const D = (v: string | number) => new Prisma.Decimal(v);
const ACTOR = { id: "u-owner", name: "Owner" };

type Fake = ReturnType<typeof createFakeReconDb>;
function setup(seed: { transactions?: FakeTx[]; invoices?: FakeInvoice[]; allocations?: FakeAllocation[] }): Fake {
  const fake = createFakeReconDb(seed);
  holder.db = fake.db;
  return fake;
}
const db = () => holder.db as Parameters<typeof writeOffRemainder>[0];

/** EAY000177939: 660, 600 paid by the buyer's own transfer (invoice marked open: 600 < 660). */
function nilitax(extra: { invoices?: FakeInvoice[]; transactions?: FakeTx[]; allocations?: FakeAllocation[] } = {}) {
  return setup({
    invoices: [
      {
        id: "fi-660",
        seria: "EAY",
        number: "000177939",
        issueDate: day("2025-06-04"),
        totalAmount: "660.00",
        buyerIdno: NILITAX,
        buyerName: "NILITAX SRL",
      },
      ...(extra.invoices ?? []),
    ],
    transactions: [
      {
        id: "tx-600",
        bookingDate: day("2025-06-20"),
        amount: "600.00",
        counterpartyIdno: NILITAX,
        counterpartyName: "NILITAX SRL",
        purpose: "plata conform factura EAY000177939",
        matchStatus: "MATCHED",
      },
      ...(extra.transactions ?? []),
    ],
    allocations: [{ bankTransactionId: "tx-600", fiscalInvoiceId: "fi-660", amount: "600.00" }, ...(extra.allocations ?? [])],
  });
}

const invoice = (fake: Fake, id = "fi-660") => fake.invoices.find((f) => f.id === id)!;

async function writeOff60(fake: Fake, kind?: WriteOffKind) {
  const res = await writeOffRemainder(db(), {
    fiscalInvoiceId: "fi-660",
    reason: "мелкий остаток, не взыскиваем",
    ...(kind ? { kind } : {}),
    userId: ACTOR.id,
    actor: ACTOR,
    now: day("2026-12-29"),
  });
  expect(res).toMatchObject({ ok: true, amount: "60.00", document: "EAY000177939", kind: kind ?? "cash_pko" });
  return fake;
}

describe("limit", () => {
  it("is 500 lei or half the invoice, whichever is smaller", () => {
    expect(writeOffLimit(D("660")).toFixed(2)).toBe("330.00");
    expect(writeOffLimit(D("5000")).toFixed(2)).toBe(WRITE_OFF_MAX_LEI.toFixed(2));
    expect(writeOffLimit(D("99.99")).toFixed(2)).toBe("49.99");
  });

  it("plans the open remainder and refuses what is over the limit or not open", () => {
    const base = { totalAmount: D("660"), receiptSettledAt: null, writtenOffAmount: null, eFacturaStatus: 3 };
    expect(planWriteOff(base, D("600"))).toMatchObject({ ok: true });
    expect(planWriteOff(base, D("260"))).toMatchObject({ ok: false, error: "over_limit" });
    expect(planWriteOff(base, D("660"))).toMatchObject({ ok: false, error: "nothing_open" });
    expect(planWriteOff({ ...base, writtenOffAmount: D("60") }, D("600"))).toMatchObject({
      ok: false,
      error: "already_written_off",
    });
    expect(planWriteOff({ ...base, receiptSettledAt: new Date() }, D("600"))).toMatchObject({
      ok: false,
      error: "receipt_settled",
    });
    expect(planWriteOff({ ...base, eFacturaStatus: 5 }, D("600"))).toMatchObject({ ok: false, error: "not_receivable" });
  });
});

describe("writeOffRemainder", () => {
  it("closes the invoice through the cash desk by default, stores who/why/how and writes the journal", async () => {
    const fake = await writeOff60(nilitax());
    const fi = invoice(fake);
    expect((fi.writtenOffAmount as Prisma.Decimal).toFixed(2)).toBe("60.00");
    expect(fi.writtenOffKind).toBe("cash_pko");
    expect(fi.paidAt).toEqual(day("2026-12-29"));
    expect(fi.receiptSettledAt).toBeNull();
    expect(fi.writtenOffReason).toBe("мелкий остаток, не взыскиваем");
    expect(fi.writtenOffById).toBe("u-owner");
    expect(fake.audit).toHaveLength(1);
    expect(fake.audit[0]).toMatchObject({
      action: "invoice_write_off",
      entityId: "fi-660",
      counterpartyIdno: NILITAX,
      userName: "Owner",
      details: expect.objectContaining({ kind: "cash_pko" }),
    });
  });

  it("stores the write-off kind when asked", async () => {
    const fake = await writeOff60(nilitax(), "write_off");
    expect(invoice(fake).writtenOffKind).toBe("write_off");
    expect(fake.audit[0]).toMatchObject({ details: expect.objectContaining({ kind: "write_off" }) });
  });

  it("removes the invoice from the debts", async () => {
    const fake = nilitax();
    const before = await computeDebtorReport();
    expect(before.debtors.find((d) => d.buyerIdno === NILITAX)?.outstanding).toBe("60.00");

    await writeOff60(fake);
    const after = await computeDebtorReport();
    expect(after.debtors.find((d) => d.buyerIdno === NILITAX)).toBeUndefined();

    // The balance every debt list / reminder is built on (attribution) is zero too.
    const attribution = await loadCreditAttribution(db());
    const balances = computeSalesBalances(
      [
        {
          totalAmount: D("660"),
          issueDate: day("2025-06-04"),
          buyerIdno: NILITAX,
          buyerName: "NILITAX SRL",
          clientId: null,
          receiptSettledAt: null,
          redirections: null,
        },
      ],
      attribution,
      new Map(),
    );
    expect(balances.get(NILITAX)?.balance.toFixed(2)).toBe("0.00");
  });

  it("refuses a remainder over the limit and changes nothing", async () => {
    const fake = setup({
      invoices: [
        { id: "fi-660", seria: "EAY", number: "000177939", issueDate: day("2025-06-04"), totalAmount: "660.00", buyerIdno: NILITAX },
      ],
      transactions: [{ id: "tx-200", bookingDate: day("2025-06-20"), amount: "200.00", counterpartyIdno: NILITAX }],
      allocations: [{ bankTransactionId: "tx-200", fiscalInvoiceId: "fi-660", amount: "200.00" }],
    });
    const res = await writeOffRemainder(db(), { fiscalInvoiceId: "fi-660", reason: "x", userId: null, actor: null });
    expect(res).toMatchObject({ ok: false, error: "over_limit", remainder: "460.00", limit: "330.00" });
    expect(invoice(fake).writtenOffAmount).toBeNull();
    expect(invoice(fake).paidAt).toBeNull();
    expect(fake.audit).toHaveLength(0);
  });

  it("needs a reason and something open", async () => {
    nilitax();
    expect(await writeOffRemainder(db(), { fiscalInvoiceId: "fi-660", reason: "  ", userId: null, actor: null })).toMatchObject({
      ok: false,
      error: "reason_required",
    });
    setup({
      invoices: [{ id: "fi-660", seria: "EAY", number: "1", issueDate: day("2025-06-04"), totalAmount: "660.00", buyerIdno: NILITAX }],
      transactions: [{ id: "tx", bookingDate: day("2025-06-20"), amount: "660.00", counterpartyIdno: NILITAX }],
      allocations: [{ bankTransactionId: "tx", fiscalInvoiceId: "fi-660", amount: "660.00" }],
    });
    expect(await writeOffRemainder(db(), { fiscalInvoiceId: "fi-660", reason: "r", userId: null, actor: null })).toMatchObject({
      ok: false,
      error: "nothing_open",
    });
  });
});

describe("reconciliation act", () => {
  it.each([
    ["cash_pko", "cash_pko"],
    ["write_off", "write_off"],
  ] as const)("shows a %s closing as its own credit line and comes out at 0", async (kind, entryKind) => {
    await writeOff60(nilitax(), kind);
    const act = await computeClientStatement(NILITAX);
    expect(act).not.toBeNull();
    const kinds = act!.entries.map((e) => [e.kind, e.debit, e.credit, e.balance]);
    expect(kinds).toEqual([
      ["invoice", "660.00", "0.00", "660.00"],
      ["payment", "0.00", "600.00", "60.00"],
      [entryKind, "0.00", "60.00", "0.00"],
    ]);
    const line = act!.entries[2];
    expect(line.document).toBe("EAY000177939");
    expect(line.description).toBe("мелкий остаток, не взыскиваем");
    expect(line.date).toBe(day("2026-12-29").toISOString());
    expect(act!.totalPaid).toBe("660.00");
    expect(act!.totalOutstanding).toBe("0.00");
  });
});

describe("matching after a write-off", () => {
  it("never allocates a later payment to the written-off invoice", async () => {
    const fake = nilitax({
      invoices: [
        { id: "fi-new", seria: "EAY", number: "000200000", issueDate: day("2026-12-01"), totalAmount: "300.00", buyerIdno: NILITAX },
      ],
      transactions: [{ id: "tx-new", bookingDate: day("2026-12-30"), amount: "360.00", counterpartyIdno: NILITAX, purpose: "plata" }],
    });
    await writeOff60(fake);
    await allocateRemainderFifo(db(), "tx-new");
    const onNew = fake.allocations.filter((a) => a.bankTransactionId === "tx-new");
    expect(onNew.map((a) => [a.fiscalInvoiceId, (a.amount as Prisma.Decimal).toFixed(2)])).toEqual([["fi-new", "300.00"]]);
  });

  it("an invoice open again keeps its write-off out of the remaining balance", async () => {
    const fake = nilitax({
      transactions: [{ id: "tx-big", bookingDate: day("2026-12-30"), amount: "700.00", counterpartyIdno: NILITAX, purpose: "plata" }],
    });
    await writeOff60(fake);
    // The 600 payment is unmatched (e.g. it belonged to another firm): the invoice reopens…
    fake.allocations.splice(0, 1);
    const reopened = await reopenUncoveredFiscalInvoices(db(), ["fi-660"]);
    expect(reopened.map((r) => r.id)).toEqual(["fi-660"]);
    // …with 600 open, not 660: the written-off 60 stays covered.
    await allocateRemainderFifo(db(), "tx-big");
    const onBig = fake.allocations.filter((a) => a.bankTransactionId === "tx-big");
    expect(onBig.map((a) => (a.amount as Prisma.Decimal).toFixed(2))).toEqual(["600.00"]);
    expect(invoice(fake).paidAt).not.toBeNull();
  });
});

describe("reopen logic", () => {
  it("does not reopen a written-off invoice whose allocations did not change", async () => {
    const fake = await writeOff60(nilitax());
    expect(await reopenUncoveredFiscalInvoices(db(), ["fi-660"])).toEqual([]);
    expect(invoice(fake).paidAt).not.toBeNull();

    // Re-applying the same allocation (manual re-save) keeps it paid as well.
    await applyAllocation(db(), {
      bankTransactionId: "tx-600",
      fiscalInvoiceId: "fi-660",
      amount: "600.00",
      matchedBy: "MANUAL",
    });
    expect(invoice(fake).paidAt).not.toBeNull();
  });
});

describe("undo", () => {
  it("brings the 60 back as debt", async () => {
    const fake = await writeOff60(nilitax());
    const res = await undoWriteOff(db(), { fiscalInvoiceId: "fi-660", actor: ACTOR });
    expect(res).toMatchObject({ ok: true, amount: "60.00", reopened: true });
    expect(invoice(fake).writtenOffAmount).toBeNull();
    expect(invoice(fake).paidAt).toBeNull();
    const report = await computeDebtorReport();
    expect(report.debtors.find((d) => d.buyerIdno === NILITAX)?.outstanding).toBe("60.00");
    expect(fake.audit.map((a) => a.action)).toEqual(["invoice_write_off", "invoice_write_off_undo"]);
    // Nothing to undo twice.
    expect(await undoWriteOff(db(), { fiscalInvoiceId: "fi-660", actor: ACTOR })).toMatchObject({
      ok: false,
      error: "not_written_off",
    });
  });
});

describe("cash received", () => {
  const sale = { id: "fi-660", buyerIdno: NILITAX, buyerName: "NILITAX", total: 660, vat: 110, day: "2025-06-04", receiptDay: null };
  const bank = { invoiceId: "fi-660", amount: 600, day: "2025-06-20" };
  const row = (kind: string) => ({
    id: "fi-660",
    issueDate: day("2025-06-04"),
    writtenOffAmount: D("60"),
    writtenOffAt: day("2026-12-29"),
    writtenOffKind: kind,
  });

  it("a ПКО closing is cash paid once — only the remainder, on its day", () => {
    const pko = cashPkoPayments([row("cash_pko")]);
    expect(pko).toEqual([{ invoiceId: "fi-660", amount: 60, day: "2026-12-29" }]);
    const res = topClients([sale], [bank, ...pko], new Map(), 14);
    expect(res.rows[0].paid).toBe(660);
  });

  it("a write-off without money is not paid", () => {
    expect(cashPkoPayments([row("write_off")])).toEqual([]);
    const res = topClients([sale], [bank, ...cashPkoPayments([row("write_off")])], new Map(), 14);
    expect(res.rows[0].paid).toBe(600);
  });

  it("the card's «получено» counts the ПКО line, not the write-off", () => {
    const base: LedgerEntry[] = [
      { kind: "sale_invoice", date: "2025-06-04", document: "EAY000177939", description: null, amount: 660, balance: 660 },
      { kind: "payment_in", date: "2025-06-20", document: "1", description: null, amount: -600, balance: 60 },
    ];
    const pko = ledgerTotals([
      ...base,
      { kind: "cash_pko", date: "2026-12-29", document: "EAY000177939", description: "r", amount: -60, balance: 0 },
    ]);
    expect(pko.received).toBe(660);
    expect(pko.debit - pko.credit).toBe(0);
  });
});

describe("not money", () => {
  it("settles the debt in «Взаиморасчёты» but is never counted as received", () => {
    const sides = salesCutover({
      cutover: null,
      invoices: [
        { id: "fi-660", buyerIdno: NILITAX, buyerName: "NILITAX", totalAmount: 660, issueDate: day("2025-06-04"), receiptSettledAt: null },
      ],
      credits: [
        {
          id: "tx-600",
          amount: 600,
          bookingDate: day("2025-06-20"),
          counterpartyIdno: NILITAX,
          matchStatus: "MATCHED",
          allocations: [{ amount: 600, buyerIdno: NILITAX, invoiceId: "fi-660", invoiceDate: day("2025-06-04") }],
        },
      ],
      refunds: [],
      writeOffs: [{ buyerIdno: NILITAX, invoiceId: "fi-660", invoiceDate: day("2025-06-04"), amount: 60, date: day("2026-12-29") }],
    });
    const s = sides.get(NILITAX)!;
    expect(s.debits - s.paid).toBe(0);
    expect(s.linkedByKey.get("fi-660")).toBe(66000);

    // The card ledger: the write-off lowers the balance, the «received» turnover stays bank money only.
    const entries: LedgerEntry[] = [
      { kind: "sale_invoice", date: "2025-06-04", document: "EAY000177939", description: null, amount: 660, balance: 660 },
      { kind: "payment_in", date: "2025-06-20", document: "1", description: null, amount: -600, balance: 60 },
      { kind: "write_off", date: "2026-12-29", document: "EAY000177939", description: "r", amount: -60, balance: 0 },
    ];
    const totals = ledgerTotals(entries);
    expect(totals.received).toBe(600);
    expect(totals.credit).toBe(660);
    expect(totals.debit - totals.credit).toBe(0);
  });

  it("is a write_off line in the act, not a payment", async () => {
    await writeOff60(nilitax(), "write_off");
    const act = await computeClientStatement(NILITAX);
    const payments = act!.entries.filter((e) => e.kind === "payment");
    expect(payments.reduce((t, e) => t + Number(e.credit), 0)).toBe(600);
  });
});
