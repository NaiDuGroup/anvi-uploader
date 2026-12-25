import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAYMENT_TERM_DAYS,
  daysPastTerm,
  dueDateOf,
  isOverdueAge,
  normalizePaymentTermDays,
  overdueCents,
} from "./paymentTerm";

const day = (s: string) => new Date(`${s}T10:00:00.000Z`);

describe("payment term", () => {
  it("defaults to 14 days and rejects bad values", () => {
    expect(DEFAULT_PAYMENT_TERM_DAYS).toBe(14);
    expect(normalizePaymentTermDays(undefined)).toBe(14);
    expect(normalizePaymentTermDays(null)).toBe(14);
    expect(normalizePaymentTermDays(-1)).toBe(14);
    expect(normalizePaymentTermDays(3.5)).toBe(14);
    expect(normalizePaymentTermDays(366)).toBe(14);
    expect(normalizePaymentTermDays("abc")).toBe(14);
    // A term must be at least 1 day (QA #20).
    expect(normalizePaymentTermDays(0)).toBe(14);
    expect(normalizePaymentTermDays(1)).toBe(1);
    expect(normalizePaymentTermDays(30)).toBe(30);
    expect(normalizePaymentTermDays("21")).toBe(21);
  });

  it("overdue means strictly older than the term", () => {
    expect(isOverdueAge(14, 14)).toBe(false);
    expect(isOverdueAge(15, 14)).toBe(true);
    expect(isOverdueAge(null, 14)).toBe(false);
    expect(daysPastTerm(20, 14)).toBe(6);
    expect(daysPastTerm(10, 14)).toBeNull();
    expect(dueDateOf(day("2026-11-01"), 14).toISOString()).toBe(day("2026-11-15").toISOString());
  });

  it("sums only the open remainders past the term (Chișinău days)", () => {
    const open = [
      { date: day("2026-11-01"), remainder: 10_000 },
      { date: day("2026-11-18"), remainder: 5_000 },
      { date: day("2026-11-30"), remainder: 2_500 },
    ];
    const now = day("2026-12-03");
    expect(overdueCents(open, now, 14)).toBe(15_000);
    expect(overdueCents(open, now, 30)).toBe(10_000);
    expect(overdueCents(open, now, 0)).toBe(17_500);
    expect(overdueCents([], now, 14)).toBe(0);
  });
});
