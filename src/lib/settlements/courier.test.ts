/**
 * Courier (EVS EXPRESS): a supplier for its delivery invoices only. Its balance is
 * purchase invoices − OUR transfers; the cash on delivery it sends us («RAMBURS»,
 * IGNORED in Сверка) is buyers' money and never touches that debt — neither in the
 * live part nor in the automatic opening at «Дата начала учёта».
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/invoice/companyProfile", () => ({ getOrCreateCompanyProfile: vi.fn() }));
vi.mock("@/lib/reconciliation/credits", () => ({ loadRefunds: vi.fn() }));

import { sideOf, summarizeSuppliers } from "@/lib/bookkeeping/debtBook";
import { payablesFromContexts } from "@/lib/bookkeeping/payablesLoad";
import { summarizePayables } from "@/lib/bookkeeping/payables";
import { computeSettlements, type SettlementInput } from "./balance";
import {
  DEFAULT_COUNTERPARTY_CATEGORIES,
  isPurchaseOnlyParty,
  resolveCategory,
  SERVICE_CATEGORIES,
} from "./categories";
import { buildCutover, salesCutover, type CutoverSalesCredit } from "./cutover";
import { buildSupplierContexts, isSupplierMatchSkipped, type SupplierSources } from "./supplierMatchLoad";
import type { CounterpartyCategoryCode } from "./types";

const EVS = "1022600043213";
const OWN = "1023600000396";
const OTHER = "1004600016671";
const day = (s: string) => new Date(`${s}T10:00:00.000Z`);
const NOW = new Date("2026-12-25T10:00:00.000Z");
const CUT = buildCutover({ startDate: "2026-01-01", carryMonths: 3 });

/** EVS 2026 (prod): 11 invoices = 38 709,96, 8 transfers = 38 155,15 → EBP000160163 554,81 unpaid. */
const INVOICES: Array<[string, number, string]> = [
  ["EBE000542893", 409.05, "2026-01-09"],
  ["EBG000182854", 72.97, "2026-03-10"],
  ["EBH000250147", 373.69, "2026-04-10"],
  ["EBI000102793", 66.6, "2026-05-10"],
  ["EBJ000123972", 6112.22, "2026-06-10"],
  ["EBK000079426", 759.37, "2026-07-09"],
  ["EBL000066788", 429.3, "2026-08-10"],
  ["EBM000045638", 10123.55, "2026-09-09"],
  ["EBN000025614", 15571.23, "2026-10-07"],
  ["EBO000138484", 4237.17, "2026-11-10"],
  ["EBP000160163", 554.81, "2026-12-08"],
];
const TRANSFERS: Array<[string, number, string]> = [
  ["T1", 409.05, "2026-01-12"],
  ["T2", 72.97, "2026-03-23"],
  ["T3", 440.29, "2026-05-11"],
  ["T4", 6112.22, "2026-06-23"],
  ["T5", 1188.67, "2026-09-07"],
  ["T6", 10123.55, "2026-10-07"],
  ["T7", 15571.23, "2026-10-09"],
  ["T8", 4237.17, "2026-12-03"],
];
/** «RAMBURS NUM …»: cash on delivery from EVS (IGNORED), also a big one before the start. */
const COD: Array<[string, number, string]> = [
  ["C0", 50000, "2025-11-20"],
  ["C1", 12000, "2026-02-11"],
  ["C2", 98000.4, "2026-10-15"],
  ["C3", 180288, "2026-12-22"],
];

function input(opts: {
  categories?: Record<string, CounterpartyCategoryCode>;
  purchases?: Array<[string, number, string]>;
  debits?: Array<[string, number, string]>;
  cod?: Array<[string, number, string]>;
  preStart?: { invoices?: Array<[string, number, string]>; debits?: Array<[string, number, string]> };
  opening?: number;
  idno?: string;
} = {}): SettlementInput {
  const idno = opts.idno ?? EVS;
  const purchases = [...(opts.preStart?.invoices ?? []), ...(opts.purchases ?? INVOICES)];
  const debits = [...(opts.preStart?.debits ?? []), ...(opts.debits ?? TRANSFERS)];
  const credits: CutoverSalesCredit[] = (opts.cod ?? COD).map(([id, amount, date]) => ({
    id,
    amount,
    bookingDate: day(date),
    counterpartyIdno: idno,
    matchStatus: "IGNORED",
    allocations: [],
  }));
  const cut = opts.opening != null ? buildCutover({ startDate: "2026-01-01", carryMonths: 3 }, new Map([[idno, "2026-01-01"]])) : CUT;
  return {
    ownIdno: OWN,
    operationalIdnos: new Set([EVS]),
    sales: new Map(),
    salesSides: salesCutover({ cutover: cut, invoices: [], credits, refunds: [] }),
    salesInvoices: [],
    credits: credits.map((c) => ({ ...c, allocatedBuyerIdnos: [], documentNumber: c.id })),
    purchases: purchases.map(([doc, total, date]) => ({
      id: doc,
      supplierIdno: idno,
      supplierName: '"EVS EXPRESS" S.R.L.',
      totalAmount: total,
      issueDate: day(date),
      document: doc,
    })),
    debits: debits.map(([id, amount, date]) => ({
      id,
      amount,
      bookingDate: day(date),
      counterpartyIdno: idno,
      counterpartyName: "EVS EXPRESS SRL",
      txTypeCode: "1",
      documentNumber: id,
    })),
    refundedByTx: new Map(),
    categories: new Map(Object.entries(opts.categories ?? {}).map(([k, category]) => [k, { category, name: null }])),
    ...(opts.opening != null ? { openingBalances: new Map([[idno, opts.opening]]), openingDates: new Map([[idno, day("2026-01-01")]]) } : {}),
    cutover: cut,
    now: NOW,
  };
}

describe("courier category", () => {
  it("is built in for EVS and no longer a service category", () => {
    expect(DEFAULT_COUNTERPARTY_CATEGORIES[EVS]).toBe("courier");
    expect(SERVICE_CATEGORIES.has("courier")).toBe(false);
    const r = resolveCategory({ idno: EVS, manual: null, hasPurchaseInvoices: true, hasSalesInvoices: false, operational: true });
    expect(r).toMatchObject({ category: "courier", source: "default", service: false });
    expect(isPurchaseOnlyParty(EVS, null)).toBe(true);
    // A manual category wins both ways.
    expect(isPurchaseOnlyParty(EVS, "supplier")).toBe(false);
    expect(isPurchaseOnlyParty(OTHER, "courier")).toBe(true);
    expect(isPurchaseOnlyParty(OTHER, null)).toBe(false);
  });
});

describe("courier balance", () => {
  it("invoices − our transfers; cash on delivery is ignored", () => {
    const { rows, summary } = computeSettlements(input());
    const row = rows.find((r) => r.idno === EVS)!;
    expect(row).toMatchObject({
      state: "we_owe",
      category: "courier",
      balance: -554.81,
      purchasesInvoiced: 38709.96,
      paidToThem: 38155.15,
      salesInvoiced: 0,
      receivedFromThem: 0,
      openingBalance: 0,
      flags: [],
    });
    expect(row.debtSince).toBe(day("2026-12-08").toISOString());
    expect(summary).toMatchObject({ weOwe: 554.81, weOweCount: 1, serviceCount: 0, theyOverpaid: 0, theyOverpaidCount: 0 });
    expect(sideOf(row)).toBe("suppliers");
    expect(summarizeSuppliers(rows)).toMatchObject({ weOwe: 554.81, weOweCount: 1 });
  });

  it("the same with or without COD money (any amount, any date)", () => {
    const a = computeSettlements(input({ cod: [] })).rows.find((r) => r.idno === EVS)!;
    const b = computeSettlements(input({ cod: [...COD, ["C4", 1_000_000, "2026-12-24"]] })).rows.find((r) => r.idno === EVS)!;
    expect(a.balance).toBe(-554.81);
    expect(b.balance).toBe(-554.81);
    expect(b.openingBalance).toBe(0);
  });

  it("our transfers count: paid in full → settled supplier, overpaid → «Мы переплатили»", () => {
    const settled = computeSettlements(input({ debits: [...TRANSFERS, ["T9", 554.81, "2026-12-26"]] })).rows.find((r) => r.idno === EVS)!;
    expect(settled.state).toBe("settled");
    expect(sideOf(settled)).toBe("suppliers");
    const over = computeSettlements(input({ debits: [...TRANSFERS, ["T9", 600, "2026-12-26"]] })).rows.find((r) => r.idno === EVS)!;
    expect(over.state).toBe("we_overpaid");
    expect(over.balance).toBe(45.19);
  });

  it("automatic opening takes the purchase side only (COD before the start stays out)", () => {
    // 2025: an unpaid window invoice (carried) + a paid old one; 50 000 of COD before the start.
    const { rows } = computeSettlements(
      input({
        preStart: {
          invoices: [
            ["EBA000000001", 300, "2025-12-05"],
            ["EBA000000000", 1000, "2025-06-05"],
          ],
          debits: [["T0", 1000, "2025-06-20"]],
        },
      }),
    );
    const row = rows.find((r) => r.idno === EVS)!;
    expect(row.openingBalance).toBe(-300);
    expect(row.balance).toBe(-854.81);
    expect(row.receivedFromThem).toBe(0);
  });

  it("a manual opening sits on the purchase side", () => {
    const owe = computeSettlements(input({ opening: -100 })).rows.find((r) => r.idno === EVS)!;
    expect(owe).toMatchObject({ openingBalance: -100, balance: -654.81, state: "we_owe", openingSource: "manual" });
    const adv = computeSettlements(input({ opening: 600 })).rows.find((r) => r.idno === EVS)!;
    expect(adv).toMatchObject({ openingBalance: 600, balance: 45.19, state: "we_overpaid" });
  });

  it("any firm marked «Курьер» by hand behaves the same; a manual «Поставщик» on EVS counts COD again", () => {
    const other = computeSettlements(input({ idno: OTHER, categories: { [OTHER]: "courier" } })).rows.find((r) => r.idno === OTHER)!;
    expect(other).toMatchObject({ state: "we_owe", balance: -554.81, receivedFromThem: 0 });
    const lifted = computeSettlements(input({ categories: { [EVS]: "supplier" } })).rows.find((r) => r.idno === EVS)!;
    expect(lifted.receivedFromThem).toBe(290288.4);
    expect(lifted.balance).toBe(-340843.21); // COD (incl. 50 000 before the start) back on the sales side
  });

  it("service categories still stay out", () => {
    const { rows } = computeSettlements(input({ categories: { [EVS]: "bank" } }));
    const row = rows.find((r) => r.idno === EVS)!;
    expect(row.state).toBe("service");
    expect(sideOf(row)).toBeNull();
  });
});

describe("courier in «Кому мы должны»", () => {
  const src = {
    purchases: INVOICES.map(([doc, total, date]) => ({
      id: doc,
      seria: doc.slice(0, 3),
      number: doc.slice(3),
      supplierIdno: EVS,
      supplierName: '"EVS EXPRESS" S.R.L.',
      totalAmount: total,
      issueDate: day(date),
      receiptSettledAt: null,
      receiptRef: null,
      receiptMethod: null,
    })),
    debits: TRANSFERS.map(([id, amount, date]) => ({
      id,
      amount,
      bookingDate: day(date),
      counterpartyIdno: EVS,
      counterpartyName: "EVS EXPRESS SRL",
      txTypeCode: "1",
      documentNumber: id,
      purpose: "Plata pentru Servicii conform e-factura",
    })),
    cards: [],
    refundedByTx: new Map(),
    categories: new Map(),
    ownIdno: OWN,
    operationalIdnos: new Set([EVS]),
  } as unknown as SupplierSources;

  it("gets supplier contexts (invoices + our transfers only)", () => {
    expect(isSupplierMatchSkipped(EVS, src)).toBe(false);
    const ctx = buildSupplierContexts(src, []).get(EVS)!;
    expect(ctx.category).toBe("courier");
    expect(ctx.invoices).toHaveLength(11);
    expect(ctx.payments).toHaveLength(8);
  });

  it("lists EBP000160163 554,81 to pay, adds 554,81 / one firm to the totals", () => {
    const { rows } = computeSettlements(input());
    const ctxs = buildSupplierContexts(src, []);
    const built = payablesFromContexts({ rows, ctxs, cutover: CUT, termDays: 30, now: NOW });
    expect(built.prepaid).toEqual([]);
    expect(built.suppliers).toHaveLength(1);
    const evs = built.suppliers[0]!;
    expect(evs).toMatchObject({ idno: EVS, owed: 554.81, withoutInvoice: 0, dueCount: 0 });
    const toPay = evs.invoices.filter((i) => i.toPay > 0);
    expect(toPay).toEqual([expect.objectContaining({ id: "EBP000160163", toPay: 554.81, left: 554.81, due: false })]);
    // The rest is paid by unlinked transfers («Подобрать» links them): dimmed, nothing to pay.
    expect(evs.invoices.filter((i) => i.coveredByAdvance)).toHaveLength(10);
    expect(summarizePayables(built.suppliers, built.overpaid)).toMatchObject({ owed: 554.81, owedCount: 1, overpaid: 0 });
  });

  it("past the supplier term the invoice is «пора платить»", () => {
    const { rows } = computeSettlements(input());
    const built = payablesFromContexts({ rows, ctxs: buildSupplierContexts(src, []), cutover: CUT, termDays: 30, now: new Date("2027-01-10T10:00:00Z") });
    expect(built.suppliers[0]).toMatchObject({ dueCount: 1, dueAmount: 554.81 });
  });
});
