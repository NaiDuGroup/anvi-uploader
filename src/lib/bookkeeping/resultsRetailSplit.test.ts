/**
 * B-1: a retail credit (maib card / P2B, EVS cash on delivery) linked to a client
 * invoice for part of its amount must not count twice in «Итоги».
 */
import { describe, expect, it } from "vitest";
import { splitLinkedRetail, type BankKind } from "./bankKinds";
import { buildResults, type ResultsBankRow, type ResultsInput } from "./results";

const c = (n: number) => Math.round(n * 100);

describe("splitLinkedRetail", () => {
  it("partly linked: the linked part is a client payment, only the rest stays retail (FAN-FAN 680 of 770)", () => {
    expect(splitLinkedRetail("in_retail_card", c(770), c(680))).toEqual([
      { kind: "in_client", cents: c(680) },
      { kind: "in_retail_card", cents: c(90) },
    ]);
    expect(splitLinkedRetail("in_cod", c(419), c(231))).toEqual([
      { kind: "in_client", cents: c(231) },
      { kind: "in_cod", cents: c(188) },
    ]);
  });

  it("fully linked → all client; not linked → unchanged; links above the amount are capped", () => {
    expect(splitLinkedRetail("in_retail_card", c(250), c(250))).toEqual([{ kind: "in_client", cents: c(250) }]);
    expect(splitLinkedRetail("in_retail_card", c(250), c(300))).toEqual([{ kind: "in_client", cents: c(250) }]);
    expect(splitLinkedRetail("in_retail_card", c(250), 0)).toEqual([{ kind: "in_retail_card", cents: c(250) }]);
  });

  it("other kinds are never split", () => {
    for (const k of ["in_client", "in_other", "in_own", "out_supplier"] as BankKind[]) {
      expect(splitLinkedRetail(k, c(500), c(200))).toEqual([{ kind: k, cents: c(500) }]);
    }
  });
});

describe("«Итоги» with a split row", () => {
  const rows = (amount: number, linked: number, kind: BankKind): ResultsBankRow[] =>
    splitLinkedRetail(kind, c(amount), c(linked)).map((p) => ({ day: "2026-12-21", amount: p.cents / 100, kind: p.kind }));
  const input = (bank: ResultsBankRow[]): ResultsInput => ({
    period: { from: "2026-12-01", to: "2026-12-31" },
    sales: [{ id: "f1", buyerIdno: "1003600000001", buyerName: "FAN-FAN", total: 680, vat: 113.33, day: "2026-12-10", receiptDay: null }],
    allocations: [{ invoiceId: "f1", amount: 680, day: "2026-12-21" }],
    purchases: [],
    bank,
    balances: new Map(),
    paymentTermDays: 14,
    settlementsStart: "2026-01-01",
  });

  it("retail = the unlinked 90 only; money in: client 680 + retail 90 = the bank 770", () => {
    const r = buildResults(input(rows(770, 680, "in_retail_card")));
    expect(r.money.total.in.in_client).toBe(680);
    expect(r.money.total.in.in_retail_card).toBe(90);
    expect(r.money.total.inTotal).toBe(770);
    expect(r.profit.total.retailCardExVat).toBe(75); // 90 / 1.2
    // The sale itself (680 by e-Factura) is revenue once.
    expect(r.profit.total.salesExVat).toBe(566.67);
  });

  it("unlinked: all retail, as before", () => {
    const r = buildResults(input(rows(770, 0, "in_retail_card")));
    expect(r.money.total.in.in_client).toBe(0);
    expect(r.money.total.in.in_retail_card).toBe(770);
  });
});
