import { describe, expect, it } from "vitest";
import { looseKey, pickHistoryNewKeys, type LooseRow } from "./historyMatch";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const row = (key: string, date: string, direction: "CREDIT" | "DEBIT", amount: string, doc: string | null = null): LooseRow => ({
  dedupeKey: key,
  bookingDate: day(date),
  direction,
  amount,
  documentNumber: doc,
});

describe("loose key", () => {
  it("day + direction + amount (2 decimals, any input form)", () => {
    expect(looseKey(row("a", "2024-11-20", "CREDIT", "9165"))).toBe("2024-11-20|CREDIT|9165.00");
    expect(looseKey({ bookingDate: day("2024-11-20"), direction: "debit", amount: { toString: () => "3.5" } })).toBe(
      "2024-11-20|DEBIT|3.50",
    );
    expect(looseKey(row("a", "2024-11-20", "DEBIT", "3,80"))).toBe("2024-11-20|DEBIT|3.80");
  });
});

describe("history mode: missing rows by multiset", () => {
  const fees = (n: number) => Array.from({ length: n }, (_, i) => row(`api-fee-${i}`, "2024-03-05", "DEBIT", "3.50", `F${i}`));

  it("bank has 7 fees of 3.50 on a day, DB has 1 (collapsed TXT row) → 6 new", () => {
    const stored = [row("txt-fee", "2024-03-05", "DEBIT", "3.50", "F")];
    const fresh = pickHistoryNewKeys(fees(7), stored);
    expect(fresh.size).toBe(6);
  });

  it("a stored row with another document number but the same day/amount/direction → not new", () => {
    const bank = [row("api-1", "2024-05-10", "CREDIT", "1200.00", "293")];
    const stored = [row("txt-1", "2024-05-10", "CREDIT", "1200.00", "000293X")];
    expect(pickHistoryNewKeys(bank, stored).size).toBe(0);
  });

  it("exact dedupe key match → never new, even when the counts say one is missing", () => {
    const bank = [row("same", "2024-05-10", "DEBIT", "2.00", "A"), row("other", "2024-05-10", "DEBIT", "2.00", "B")];
    const stored = [row("same", "2024-05-10", "DEBIT", "2.00", "A")];
    const fresh = pickHistoryNewKeys(bank, stored);
    expect([...fresh]).toEqual(["other"]);
  });

  it("other direction / day / amount does not count", () => {
    const bank = [row("api-1", "2024-11-20", "CREDIT", "9165.00", "293")];
    const stored = [
      row("s1", "2024-11-20", "DEBIT", "9165.00"),
      row("s2", "2024-11-21", "CREDIT", "9165.00"),
      row("s3", "2024-11-20", "CREDIT", "9165.01"),
    ];
    expect([...pickHistoryNewKeys(bank, stored)]).toEqual(["api-1"]);
  });

  it("storno pair (in + out of the same amount) on a day: each direction counted on its own", () => {
    const bank = [
      row("p", "2024-09-12", "DEBIT", "500.00", "1"),
      row("s", "2024-09-12", "CREDIT", "500.00", "2"),
      row("p2", "2024-09-12", "DEBIT", "500.00", "3"),
    ];
    const stored = [row("t", "2024-09-12", "DEBIT", "500.00", "9")];
    const fresh = pickHistoryNewKeys(bank, stored);
    expect(fresh.has("s")).toBe(true);
    expect([...fresh].filter((k) => k === "p" || k === "p2")).toHaveLength(1);
  });

  it("prefers rows whose document number is not on a stored row of the key", () => {
    const bank = [row("a", "2024-01-15", "DEBIT", "3.80", "777"), row("b", "2024-01-15", "DEBIT", "3.80", "888")];
    const stored = [row("t", "2024-01-15", "DEBIT", "3.80", "777")];
    expect([...pickHistoryNewKeys(bank, stored)]).toEqual(["b"]);
  });

  it("DB holds more than the bank (other source) → nothing new; repeated bank rows counted once", () => {
    const bank = [row("a", "2024-01-15", "DEBIT", "3.80"), row("a", "2024-01-15", "DEBIT", "3.80")];
    const stored = [row("t1", "2024-01-15", "DEBIT", "3.80"), row("t2", "2024-01-15", "DEBIT", "3.80")];
    expect(pickHistoryNewKeys(bank, stored).size).toBe(0);
    expect([...pickHistoryNewKeys(bank, [])]).toEqual(["a"]);
  });
});
