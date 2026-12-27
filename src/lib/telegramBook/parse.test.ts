import { describe, expect, it } from "vitest";
import { parseAmountText, parseDayText, parseIdnoText } from "./parse";

describe("parseAmountText", () => {
  it.each([
    ["11 681,04", 11681.04],
    ["11681.04", 11681.04],
    ["11.681,04", 11681.04],
    ["11,681.04", 11681.04],
    ["1 250", 1250],
    ["1250", 1250],
    ["1,250,000", 1250000],
    ["1.250.000", 1250000],
    ["0,5", 0.5],
    ["250 лей", 250],
    ["1 250 MDL", 1250],
    ["99,9", 99.9],
    ["11\u00a0681,04", 11681.04],
  ])("%s → %s", (raw, n) => {
    expect(parseAmountText(raw)).toBe(n);
  });

  it.each(["", "abc", "0", "-5", "1,250", "11.681", "1,2,3", "12,345.67.8", "1.000,5,5", "100000000"])("%s → null", (raw) => {
    expect(parseAmountText(raw)).toBeNull();
  });
});

describe("parseDayText", () => {
  // 26.12.2026 10:00 in Chișinău.
  const now = new Date("2026-12-26T08:00:00.000Z");

  it("today / yesterday", () => {
    expect(parseDayText("сегодня", now)).toEqual({ ok: true, day: "2026-12-26" });
    expect(parseDayText("Вчера", now)).toEqual({ ok: true, day: "2026-12-25" });
  });

  it("dd.mm(.yy|yyyy), slashes, ISO", () => {
    expect(parseDayText("24.12", now)).toEqual({ ok: true, day: "2026-12-24" });
    expect(parseDayText("24.12.2026", now)).toEqual({ ok: true, day: "2026-12-24" });
    expect(parseDayText("4.1.26", now)).toEqual({ ok: true, day: "2026-01-04" });
    expect(parseDayText("24/12/2026", now)).toEqual({ ok: true, day: "2026-12-24" });
    expect(parseDayText("2026-12-01", now)).toEqual({ ok: true, day: "2026-12-01" });
  });

  it("no year, December typed in the first 15 days of January → last year", () => {
    const jan2 = new Date("2027-01-02T10:00:00.000Z");
    expect(parseDayText("30.12", jan2)).toEqual({ ok: true, day: "2026-12-30" });
    const jan15 = new Date("2027-01-15T10:00:00.000Z");
    expect(parseDayText("1.12", jan15)).toEqual({ ok: true, day: "2026-12-01" });
  });

  it("no year and still ahead otherwise → ask for the year (QA: «28.12» typed on 27.12)", () => {
    const dec27 = new Date("2026-12-27T10:00:00.000Z");
    expect(parseDayText("28.12", dec27)).toEqual({ ok: false, error: "future_no_year" });
    expect(parseDayText("27.12", dec27)).toEqual({ ok: true, day: "2026-12-27" });
    const jan16 = new Date("2027-01-16T10:00:00.000Z");
    expect(parseDayText("30.12", jan16)).toEqual({ ok: false, error: "future_no_year" });
    const jan2 = new Date("2027-01-02T10:00:00.000Z");
    // Not December: no last-year guess.
    expect(parseDayText("20.11", jan2)).toEqual({ ok: false, error: "future_no_year" });
  });

  it("future and invalid days are refused", () => {
    expect(parseDayText("27.12.2026", now)).toEqual({ ok: false, error: "future" });
    expect(parseDayText("31.02.2026", now)).toEqual({ ok: false, error: "invalid" });
    expect(parseDayText("завтра", now)).toEqual({ ok: false, error: "invalid" });
    expect(parseDayText("1.1.1999", now)).toEqual({ ok: false, error: "invalid" });
  });
});

describe("parseIdnoText", () => {
  it("13 digits, spaces allowed", () => {
    expect(parseIdnoText("1003600012345")).toBe("1003600012345");
    expect(parseIdnoText("1003 6000 12345")).toBe("1003600012345");
    expect(parseIdnoText("100360001234")).toBeNull();
    expect(parseIdnoText("ANVI")).toBeNull();
  });
});
