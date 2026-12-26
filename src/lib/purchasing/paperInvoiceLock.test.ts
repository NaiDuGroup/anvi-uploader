/**
 * B-5: a PATCH is a partial update (no payment field → payment kept).
 * B-2 / B-9: a paper invoice being paid (maib order / confirmed links) keeps its amount,
 * VAT and payment mode; the amount never goes below what is already paid.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { isPaperLocked, paperEditBlock, paperInvoicePatchSchema, PAPER_ERROR_TEXT } from "./paperInvoiceCore";

describe("paperInvoicePatchSchema (partial update)", () => {
  it("no `payment` → undefined (never «не оплачена» by default)", () => {
    const p = paperInvoicePatchSchema.parse({ totalAmount: 2500 });
    expect(p.payment).toBeUndefined();
    expect(p.totalAmount).toBe(2500);
    expect("payment" in p && p.payment !== undefined).toBe(false);
  });

  it("other fields not sent stay undefined; a sent payment is parsed with its defaults", () => {
    const p = paperInvoicePatchSchema.parse({ note: "x" });
    expect(p).toEqual({ note: "x" });
    expect(paperInvoicePatchSchema.parse({ payment: { mode: "cash" } }).payment).toEqual({ mode: "cash", source: "unknown" });
    expect(paperInvoicePatchSchema.parse({ payment: { mode: "unpaid" } }).payment).toEqual({ mode: "unpaid" });
  });
});

const cents = (n: number) => Math.round(n * 100);
const money = (total: number, vat: number) => ({ total: cents(total), vat: cents(vat), exVat: cents(total - vat) });
const FREE = { orderNumber: null, allocated: 0 };
const IN_ORDER = { orderNumber: "261226001", allocated: 0 };
const PAID_PART = { orderNumber: null, allocated: 2000 };

describe("paperEditBlock", () => {
  it("free invoice: anything goes", () => {
    expect(isPaperLocked(FREE)).toBe(false);
    expect(paperEditBlock({ lock: FREE, before: money(4000, 666.67), after: money(2500, 416.67), payment: "cash" })).toBeNull();
  });

  it("in a maib order (AAX0600001): amount / VAT changes and cash / card refused; same money + other fields allowed", () => {
    expect(isPaperLocked(IN_ORDER)).toBe(true);
    expect(paperEditBlock({ lock: IN_ORDER, before: money(4000, 666.67), after: money(2500, 416.67) })).toBe("locked_amount");
    expect(paperEditBlock({ lock: IN_ORDER, before: money(4000, 666.67), after: money(4000, 0) })).toBe("locked_amount");
    expect(paperEditBlock({ lock: IN_ORDER, before: money(4000, 666.67), after: money(4000, 666.67), payment: "cash" })).toBe(
      "in_order_payment_mode",
    );
    expect(paperEditBlock({ lock: IN_ORDER, before: money(4000, 666.67), after: money(4000, 666.67), payment: "card" })).toBe(
      "in_order_payment_mode",
    );
    expect(paperEditBlock({ lock: IN_ORDER, before: money(4000, 666.67), after: money(4000, 666.67), payment: "unpaid" })).toBeNull();
    expect(paperEditBlock({ lock: IN_ORDER, before: money(4000, 666.67), after: money(4000, 666.67) })).toBeNull();
  });

  it("confirmed links: never below the paid sum (AAX0546002 11 681,04 → 5 000), amount fixed, no cash / card", () => {
    expect(paperEditBlock({ lock: PAID_PART, before: money(4000, 666.67), after: money(1500, 250) })).toBe("below_allocated");
    expect(paperEditBlock({ lock: PAID_PART, before: money(4000, 666.67), after: money(4500, 750) })).toBe("locked_amount");
    expect(paperEditBlock({ lock: PAID_PART, before: money(4000, 666.67), after: money(4000, 666.67), payment: "cash" })).toBe(
      "linked_payment_mode",
    );
  });

  it("errors are Russian sentences", () => {
    for (const k of ["locked_amount", "below_allocated", "in_order_payment_mode"] as const) expect(PAPER_ERROR_TEXT[k]).toMatch(/[а-я]/);
  });
});
