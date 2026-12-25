import { describe, expect, it } from "vitest";
import {
  BOOKKEEPING_ROUTES as R,
  bookkeepingTabOf,
  firmCardHref,
  legacyReconciliationTarget,
  legacySettlementsTarget,
  queueForPayerHref,
} from "./nav";

describe("«Бухгалтерия» tabs", () => {
  it("maps every page to one of the four tabs (+ questions)", () => {
    expect(bookkeepingTabOf("/admin/bookkeeping")).toBe("today");
    expect(bookkeepingTabOf("/admin/bookkeeping/today")).toBe("today");
    expect(bookkeepingTabOf("/admin/bookkeeping/clients")).toBe("clients");
    expect(bookkeepingTabOf("/admin/bookkeeping/clients/checks")).toBe("clients");
    expect(bookkeepingTabOf("/admin/bookkeeping/settlements/1003600000001")).toBe("clients");
    expect(bookkeepingTabOf("/admin/bookkeeping/suppliers")).toBe("suppliers");
    expect(bookkeepingTabOf("/admin/bookkeeping/purchases")).toBe("suppliers");
    expect(bookkeepingTabOf("/admin/bookkeeping/purchases/abc")).toBe("suppliers");
    expect(bookkeepingTabOf("/admin/bookkeeping/purchases/payments")).toBe("suppliers");
    expect(bookkeepingTabOf("/admin/bookkeeping/documents/bank")).toBe("documents");
    expect(bookkeepingTabOf("/admin/bookkeeping/documents/journal/")).toBe("documents");
    expect(bookkeepingTabOf("/admin/bookkeeping/questions")).toBe("questions");
    expect(bookkeepingTabOf("/admin/bookkeeping/results")).toBe("results");
    expect(R.results).toBe("/admin/bookkeeping/results");
    expect(bookkeepingTabOf("/admin/orders")).toBeNull();
    expect(bookkeepingTabOf("/admin/bookkeepingx")).toBeNull();
  });
});

describe("old URLs keep working", () => {
  it("«Сверка» tabs lead to their new homes", () => {
    expect(legacyReconciliationTarget({})).toBe(R.today);
    expect(legacyReconciliationTarget({ tab: "queue" })).toBe(R.today);
    expect(legacyReconciliationTarget({ tab: "ledger" })).toBe(R.docsBank);
    expect(legacyReconciliationTarget({ tab: "statements" })).toBe(R.docsStatements);
    expect(legacyReconciliationTarget({ tab: "debtors" })).toBe(R.clients);
    expect(legacyReconciliationTarget({ tab: "act" })).toBe(R.clients);
    expect(legacyReconciliationTarget({ tab: "act", idno: "1003600000001" })).toBe(
      "/admin/bookkeeping/settlements/1003600000001",
    );
    expect(legacyReconciliationTarget({ idno: ["1003600000001"] })).toBe("/admin/bookkeeping/settlements/1003600000001");
  });

  it("«Взаиморасчёты» views lead to their new homes", () => {
    expect(legacySettlementsTarget({})).toBe(R.clients);
    expect(legacySettlementsTarget({ view: "who" })).toBe(R.clients);
    expect(legacySettlementsTarget({ view: "balances" })).toBe(R.docsBalances);
    expect(legacySettlementsTarget({ view: "checks" })).toBe(R.clientsChecks);
    expect(legacySettlementsTarget({ view: "journal" })).toBe(R.docsJournal);
    expect(legacySettlementsTarget({ view: "journal", idno: "1003600000001" })).toBe(
      `${R.docsJournal}?idno=1003600000001`,
    );
  });

  it("builds card and queue links", () => {
    expect(firmCardHref("1003600000001")).toBe("/admin/bookkeeping/settlements/1003600000001");
    expect(firmCardHref("1003600000001", "suppliers", "supplier-match")).toBe(
      "/admin/bookkeeping/settlements/1003600000001?from=suppliers#supplier-match",
    );
    expect(queueForPayerHref("1003600000001")).toBe("/admin/bookkeeping/today?payer=1003600000001#queue");
  });
});
