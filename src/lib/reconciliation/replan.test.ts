/**
 * SALT EDGE S.R.L. (1019600052466), production data 2026-12: FIFO by IDNO
 * spread old surplus payments onto invoices issued months later, so the
 * payments that really settle those invoices could not take them.
 */
import { describe, it, expect } from "vitest";
import {
  fifoIssueDateLimit,
  planReplan,
  violatesFifoGuard,
  type ReplanAllocation,
} from "./replan";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const c = (lei: number) => Math.round(lei * 100);

const EBL = { id: "EBL000955592", totalCents: c(2250), issue: day("2026-09-07") };
const EBF = { id: "EBF000428761", totalCents: c(2950), issue: day("2026-02-12") };
const EBC = { id: "EBC000477288", totalCents: c(2628), issue: day("2025-10-31") };

function alloc(
  id: string,
  tx: string,
  invoice: { id: string; issue: Date },
  lei: number,
  confidence: number | null,
  paid: string,
  extra: Partial<ReplanAllocation> = {},
): ReplanAllocation {
  return {
    id,
    bankTransactionId: tx,
    fiscalInvoiceId: invoice.id,
    amountCents: c(lei),
    matchedBy: "AUTO",
    confidence,
    bookingDate: day(paid),
    invoiceIssueDate: invoice.issue,
    ...extra,
  };
}

describe("SALT EDGE: EBL000955592 = 2 250,00 (2026-09-07)", () => {
  // Held by 1 800,00 FIFO from the 2024-11-22 payment + 450,00 from 2025-11-14;
  // the 2026-09-11 payment of 2 250,00 cites «e-factura Nr.EBL000955592».
  const others = [
    alloc("a-2024", "tx-2024-11-22", EBL, 1800, 50, "2024-11-22"),
    alloc("a-2025", "tx-2025-11-14", EBL, 450, 60, "2025-11-14"),
  ];

  it("the citing payment takes the invoice; both FIFO shares are released, automatically", () => {
    const plan = planReplan({
      claim: { txId: "tx-2026-09-11", amountCents: c(2250), idnoMatch: true, citedCount: 1, allocations: [] },
      invoice: { id: EBL.id, totalCents: EBL.totalCents },
      others,
    });
    expect(plan).toMatchObject({
      invoiceId: EBL.id,
      confidence: 100,
      allocateCents: c(2250),
      autoApply: true,
    });
    expect(plan!.releases.map((r) => [r.allocationId, r.amountCents, r.kind])).toEqual([
      ["a-2024", c(1800), "other_payment"],
      ["a-2025", c(450), "other_payment"],
    ]);
  });

  it("not automatic when a released payment cites the invoice too", () => {
    const plan = planReplan({
      claim: { txId: "tx-2026-09-11", amountCents: c(2250), idnoMatch: true, citedCount: 1, allocations: [] },
      invoice: { id: EBL.id, totalCents: EBL.totalCents },
      others: [others[0], { ...others[1], paymentCitesInvoice: true }],
    });
    expect(plan?.autoApply).toBe(false);
  });

  it("nothing at all when a person matched a share (MANUAL)", () => {
    const plan = planReplan({
      claim: { txId: "tx-2026-09-11", amountCents: c(2250), idnoMatch: true, citedCount: 1, allocations: [] },
      invoice: { id: EBL.id, totalCents: EBL.totalCents },
      others: [others[0], { ...others[1], matchedBy: "MANUAL" }],
    });
    expect(plan).toBeNull();
  });

  it("not automatic for a cited share (≥ 72) or a payer without the IDNO", () => {
    const strong = planReplan({
      claim: { txId: "t", amountCents: c(2250), idnoMatch: true, citedCount: 1, allocations: [] },
      invoice: { id: EBL.id, totalCents: EBL.totalCents },
      others: [{ ...others[0], confidence: 88 }],
    });
    expect(strong).toMatchObject({ autoApply: false });
    const thirdParty = planReplan({
      claim: { txId: "t", amountCents: c(2250), idnoMatch: false, citedCount: 1, allocations: [] },
      invoice: { id: EBL.id, totalCents: EBL.totalCents },
      others,
    });
    expect(thirdParty).toMatchObject({ confidence: 95, autoApply: false });
  });

  it("an equally strong share is never released", () => {
    expect(
      planReplan({
        claim: { txId: "t", amountCents: c(2250), idnoMatch: true, citedCount: 1, allocations: [] },
        invoice: { id: EBL.id, totalCents: EBL.totalCents },
        others: [{ ...others[0], confidence: 100 }],
      }),
    ).toBeNull();
  });

  it("the amount must equal the invoice total", () => {
    expect(
      planReplan({
        claim: { txId: "t", amountCents: c(2249), idnoMatch: true, citedCount: 1, allocations: [] },
        invoice: { id: EBL.id, totalCents: EBL.totalCents },
        others,
      }),
    ).toBeNull();
  });
});

describe("SALT EDGE: EBF000428761 = 2 950,00 (2026-02-12)", () => {
  it("456,00 FIFO from 2026-01-30 is released, the citing 2 950,00 payment grows from 2 494,00 to 2 950,00", () => {
    const plan = planReplan({
      claim: {
        txId: "tx-2026-02-13",
        amountCents: c(2950),
        idnoMatch: true,
        citedCount: 1,
        allocations: [alloc("own", "tx-2026-02-13", EBF, 2494, 100, "2026-02-13")],
      },
      invoice: { id: EBF.id, totalCents: EBF.totalCents },
      others: [alloc("a-0130", "tx-2026-01-30", EBF, 456, 40, "2026-01-30")],
    });
    expect(plan).toMatchObject({ confidence: 100, allocateCents: c(2950), autoApply: true });
    expect(plan!.releases.map((r) => r.allocationId)).toEqual(["a-0130"]);
  });
});

describe("SALT EDGE: EBC000477288 = 2 628,00 (2025-10-31)", () => {
  // The 2025-11-14 payment of 2 628,00 cites «Invoice Nr.3269» (our Cont), not
  // the e-Factura: IDNO + exact total (82). It holds 1 289,00 of EBC and
  // 450,00 FIFO on EBL; 1 339,00 of EBC is FIFO from the 2025-08-21 payment
  // (71 days before the invoice — FIFO no longer goes that far).
  const others = [alloc("a-0821", "tx-2025-08-21", EBC, 1339, 40, "2025-08-21")];

  it("releases the 2025-08-21 share and its own EBL spread; automatic (both break the 60-day rule)", () => {
    const plan = planReplan({
      claim: {
        txId: "tx-2025-11-14",
        amountCents: c(2628),
        idnoMatch: true,
        kind: "idno_exact",
        citedCount: 0,
        allocations: [
          alloc("own-ebc", "tx-2025-11-14", EBC, 1289, 82, "2025-11-14"),
          alloc("own-ebl", "tx-2025-11-14", EBL, 450, 60, "2025-11-14"),
        ],
      },
      invoice: { id: EBC.id, totalCents: EBC.totalCents },
      others,
    });
    expect(plan).toMatchObject({ confidence: 82, allocateCents: c(2628), autoApply: true });
    expect(plan!.releases.map((r) => [r.allocationId, r.kind, r.guardViolation])).toEqual([
      ["a-0821", "other_payment", true],
      ["own-ebl", "own_other_invoice", true],
    ]);
  });

  it("after EBL was re-planned first (own EBL share already gone): only the 2025-08-21 share moves", () => {
    const plan = planReplan({
      claim: {
        txId: "tx-2025-11-14",
        amountCents: c(2628),
        idnoMatch: true,
        kind: "idno_exact",
        citedCount: 0,
        allocations: [alloc("own-ebc", "tx-2025-11-14", EBC, 1289, 82, "2025-11-14")],
      },
      invoice: { id: EBC.id, totalCents: EBC.totalCents },
      others,
    });
    expect(plan!.releases.map((r) => r.allocationId)).toEqual(["a-0821"]);
    expect(plan!.autoApply).toBe(true);
  });

  it("IDNO + amount is only a suggestion when the released share is a normal FIFO (≤ 60 days)", () => {
    const plan = planReplan({
      claim: {
        txId: "tx-2025-11-14",
        amountCents: c(2628),
        idnoMatch: true,
        kind: "idno_exact",
        citedCount: 0,
        allocations: [],
      },
      invoice: { id: EBC.id, totalCents: EBC.totalCents },
      others: [alloc("a-1015", "tx-2025-10-15", EBC, 1339, 40, "2025-10-15")],
    });
    expect(plan).toMatchObject({ autoApply: false });
  });

  it("its own MANUAL share elsewhere is never freed", () => {
    expect(
      planReplan({
        claim: {
          txId: "tx-2025-11-14",
          amountCents: c(2628),
          idnoMatch: true,
          kind: "idno_exact",
          citedCount: 0,
          allocations: [
            alloc("own-ebc", "tx-2025-11-14", EBC, 1289, 82, "2025-11-14"),
            alloc("own-ebl", "tx-2025-11-14", EBL, 450, null, "2025-11-14", { matchedBy: "MANUAL" }),
          ],
        },
        invoice: { id: EBC.id, totalCents: EBC.totalCents },
        others,
      }),
    ).toBeNull();
  });
});

describe("FIFO 60-day guard", () => {
  it("limit and violation", () => {
    expect(fifoIssueDateLimit(day("2025-08-21")).toISOString().slice(0, 10)).toBe("2025-10-20");
    expect(violatesFifoGuard({ bookingDate: day("2025-08-21"), invoiceIssueDate: day("2025-10-31") })).toBe(true);
    expect(violatesFifoGuard({ bookingDate: day("2025-08-21"), invoiceIssueDate: day("2025-10-20") })).toBe(false);
    expect(violatesFifoGuard({ bookingDate: day("2025-11-14"), invoiceIssueDate: day("2025-10-31") })).toBe(false);
    expect(violatesFifoGuard({ bookingDate: null, invoiceIssueDate: day("2025-10-31") })).toBe(false);
  });
});
