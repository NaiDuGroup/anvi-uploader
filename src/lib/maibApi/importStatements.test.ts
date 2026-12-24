import { describe, expect, it } from "vitest";
import {
  apiStatementFileName,
  chisinauTodayIso,
  formatPeriodLabel,
  recentImportWindow,
  validateImportPeriod,
} from "./importStatements";

describe("import window helpers", () => {
  it("last 7 days through today, by the Chișinău calendar", () => {
    // 23:30 UTC on 23.12 is already 24.12 in Chișinău (UTC+2).
    const now = new Date("2026-12-23T23:30:00Z");
    expect(chisinauTodayIso(now)).toBe("2026-12-24");
    expect(recentImportWindow(now)).toEqual({ from: "2026-12-17", to: "2026-12-24" });
    expect(recentImportWindow(new Date("2027-01-03T10:00:00Z"))).toEqual({ from: "2026-12-27", to: "2027-01-03" });
  });

  it("statement names", () => {
    expect(formatPeriodLabel("2026-12-17", "2026-12-24")).toBe("17.12–24.12.2026");
    expect(formatPeriodLabel("2026-12-28", "2027-01-03")).toBe("28.12.2026–03.01.2027");
    expect(apiStatementFileName({ number: "22516850000", group: "Operational" }, "2026-12-17", "2026-12-24")).toBe(
      "maib API · 22516850000 · 17.12–24.12.2026",
    );
    expect(apiStatementFileName({ number: "22586568000", group: "Card" }, "2026-12-17", "2026-12-24")).toBe(
      "maib API · карта 22586568000 · 17.12–24.12.2026",
    );
    expect(
      apiStatementFileName({ number: "22516850000", group: "Operational" }, "2024-10-01", "2024-12-31", { history: true }),
    ).toBe("maib API · история · 22516850000 · 01.10–31.12.2024");
  });

  it("validates manual periods", () => {
    const today = "2026-12-24";
    expect(validateImportPeriod("2026-12-01", "2026-12-24", today)).toBeNull();
    expect(validateImportPeriod("", "2026-12-24", today)).not.toBeNull();
    expect(validateImportPeriod("2026-12-10", "2026-12-01", today)).not.toBeNull();
    expect(validateImportPeriod("2026-12-25", "2026-12-26", today)).not.toBeNull();
    expect(validateImportPeriod("2026-09-23", "2026-12-24", today)).toBeNull(); // 93 days
    expect(validateImportPeriod("2026-09-22", "2026-12-24", today)).not.toBeNull(); // 94 days
  });
});
