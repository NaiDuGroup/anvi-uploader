import { describe, expect, it } from "vitest";
import { apiStatementFileName } from "@/lib/maibApi/importStatements";
import {
  findNamelessTwinIds,
  hasPayerDetails,
  planNamelessTwins,
  statementAccountScope,
  twinGroupKey,
  type StoredTwinRow,
  type TwinRow,
} from "./namelessTwins";

const IBAN = "MD82AG000000022515244995";
const CARD = statementAccountScope({ format: "maib_card_csv", fileName: "card2026.csv", accountIban: IBAN });
const ACCOUNT = statementAccountScope({ format: "maib_csv", fileName: "cont.csv", accountIban: IBAN });
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// Real prod shapes (07.05.2026, card account).
const named = (o: Partial<TwinRow> = {}): TwinRow => ({
  scope: CARD,
  bookingDate: day("2026-05-07"),
  direction: "CREDIT",
  amount: "408.00",
  counterpartyName: "PFB LEGAL CONSULTING S.R.L.",
  counterpartyIdno: "1009600036715",
  counterpartyIban: "MD31AG000000022511496378",
  purpose: "plata pentru servicii imprimare conform",
  ...o,
});
const nameless = (o: Partial<TwinRow> = {}): TwinRow => ({
  scope: CARD,
  bookingDate: day("2026-05-07"),
  direction: "CREDIT",
  amount: "408.00",
  counterpartyName: "",
  counterpartyIdno: "",
  counterpartyIban: "",
  purpose: "",
  ...o,
});
const stored = (id: string, row: TwinRow, o: Partial<StoredTwinRow> = {}): StoredTwinRow => ({
  id,
  matchStatus: "UNMATCHED",
  hasAllocations: false,
  ...row,
  ...o,
});

describe("hasPayerDetails", () => {
  it("is false only when name, IDNO, IBAN and purpose are all blank", () => {
    expect(hasPayerDetails(nameless())).toBe(false);
    expect(hasPayerDetails(nameless({ counterpartyName: null, purpose: "  " }))).toBe(false);
    expect(hasPayerDetails(nameless({ purpose: "Comision" }))).toBe(true);
    expect(hasPayerDetails(nameless({ counterpartyIban: "MD10AG000002251304011399" }))).toBe(true);
    expect(hasPayerDetails(named())).toBe(true);
  });
});

describe("statementAccountScope", () => {
  it("tells the card account from the current account although both carry the company IBAN", () => {
    expect(CARD).not.toBe(ACCOUNT);
    const apiCard = apiStatementFileName({ number: "22585325901", group: "Card" }, "2026-12-17", "2026-12-24");
    const apiAccount = apiStatementFileName({ number: "22515244995", group: "Operational" }, "2026-12-17", "2026-12-24");
    expect(statementAccountScope({ format: "maib_api", fileName: apiCard, accountIban: IBAN })).toBe(CARD);
    expect(statementAccountScope({ format: "maib_api", fileName: apiAccount, accountIban: IBAN })).toBe(ACCOUNT);
    expect(statementAccountScope({ format: "maib_card_csv", fileName: "x", accountIban: " md82ag000000022515244995 " })).toBe(CARD);
  });

  it("groups by account, day, direction and amount", () => {
    expect(twinGroupKey(named())).toBe(twinGroupKey(nameless({ amount: 408 })));
    expect(twinGroupKey(named())).not.toBe(twinGroupKey(nameless({ scope: ACCOUNT })));
    expect(twinGroupKey(named())).not.toBe(twinGroupKey(nameless({ direction: "DEBIT" })));
    expect(twinGroupKey(named())).not.toBe(twinGroupKey(nameless({ bookingDate: day("2026-05-08") })));
  });
});

describe("planNamelessTwins", () => {
  it("skips a nameless row when the named one is already stored (prod order)", () => {
    const plan = planNamelessTwins([nameless()], [stored("named-1", named(), { matchStatus: "MATCHED", hasAllocations: true })]);
    expect([...plan.skip]).toEqual([0]);
    expect(plan.enrich.size).toBe(0);
  });

  it("fills in a stored nameless row when the named one arrives later", () => {
    const plan = planNamelessTwins([named()], [stored("nameless-1", nameless(), { matchStatus: "IGNORED" })]);
    expect(plan.skip.size).toBe(0);
    expect(plan.enrich.get(0)).toBe("nameless-1");
  });

  it("never fills in a nameless row that is matched or has allocations", () => {
    expect(planNamelessTwins([named()], [stored("n", nameless(), { matchStatus: "MATCHED", hasAllocations: true })]).enrich.size).toBe(0);
    expect(planNamelessTwins([named()], [stored("n", nameless(), { matchStatus: "UNMATCHED", hasAllocations: true })]).enrich.size).toBe(0);
    expect(planNamelessTwins([named()], [stored("n", nameless(), { matchStatus: "SUGGESTED" })]).enrich.size).toBe(0);
  });

  it("claims by count: one named row covers one nameless row only", () => {
    // One named row, two nameless incoming: the second is a real operation.
    const a = planNamelessTwins([nameless(), nameless()], [stored("named-1", named())]);
    expect([...a.skip]).toEqual([0]);
    // The named row is already covered by a stored nameless twin: nothing to skip.
    const b = planNamelessTwins([nameless()], [stored("named-1", named()), stored("nameless-1", nameless(), { matchStatus: "IGNORED" })]);
    expect(b.skip.size).toBe(0);
    // Two named rows, one stored nameless twin: one more nameless may be skipped.
    const c = planNamelessTwins(
      [nameless(), nameless()],
      [stored("n1", named()), stored("n2", named({ counterpartyIdno: "1003600029104" })), stored("x", nameless())],
    );
    expect([...c.skip]).toEqual([0]);
  });

  it("fills in only nameless rows no named row covers yet", () => {
    // Stored: one named + one nameless (its twin) → a new named payment is a new operation.
    const a = planNamelessTwins([named({ counterpartyIdno: "1003600029104" })], [stored("named-1", named()), stored("nameless-1", nameless())]);
    expect(a.enrich.size).toBe(0);
    // Stored: one named + a matched nameless + a free nameless → the matched one is the covered twin.
    const b = planNamelessTwins(
      [named({ counterpartyIdno: "1003600029104" })],
      [stored("named-1", named()), stored("m", nameless(), { matchStatus: "MATCHED", hasAllocations: true }), stored("free", nameless())],
    );
    expect(b.enrich.get(0)).toBe("free");
    // Two named incoming, one free nameless stored → only the first fills it in.
    const c = planNamelessTwins([named(), named({ counterpartyIdno: "1003600029104" })], [stored("free", nameless())]);
    expect([...c.enrich.entries()]).toEqual([[0, "free"]]);
  });

  it("two real same-day payments with names are not twins", () => {
    const plan = planNamelessTwins([named({ counterpartyIdno: "1003600029104", counterpartyName: "PRUT" })], [stored("named-1", named())]);
    expect(plan.skip.size).toBe(0);
    expect(plan.enrich.size).toBe(0);
  });

  it("keeps a nameless row with no named twin (own top-up)", () => {
    expect(planNamelessTwins([nameless({ amount: "10000.00" })], [stored("named-1", named())]).skip.size).toBe(0);
    expect(planNamelessTwins([nameless()], []).skip.size).toBe(0);
  });

  it("does not pair rows of different accounts or directions", () => {
    expect(planNamelessTwins([nameless()], [stored("cur", named({ scope: ACCOUNT }))]).skip.size).toBe(0);
    expect(planNamelessTwins([nameless({ direction: "DEBIT" })], [stored("cur", named())]).skip.size).toBe(0);
  });

  it("never pairs incoming rows with each other", () => {
    const plan = planNamelessTwins([named(), nameless()], []);
    expect(plan.skip.size).toBe(0);
    expect(plan.enrich.size).toBe(0);
  });
});

describe("findNamelessTwinIds", () => {
  it("finds the three prod duplicates and nothing else", () => {
    const rows: StoredTwinRow[] = [
      stored("pfb", named(), { matchStatus: "MATCHED", hasAllocations: true }),
      stored("dup-408", nameless(), { matchStatus: "IGNORED" }),
      stored("prut-489", named({ bookingDate: day("2026-06-11"), amount: "5000.00" }), { matchStatus: "MATCHED", hasAllocations: true }),
      stored("dup-5000", nameless({ bookingDate: day("2026-06-11"), amount: "5000.00" }), { matchStatus: "IGNORED" }),
      stored("prut-569", named({ bookingDate: day("2026-07-20"), amount: "2000.00" }), { matchStatus: "MATCHED", hasAllocations: true }),
      stored("dup-2000", nameless({ bookingDate: day("2026-07-20"), amount: "2000.00" }), { matchStatus: "IGNORED" }),
      // Own top-up without a named twin: real money.
      stored("topup", nameless({ bookingDate: day("2026-01-12"), amount: "10000.00" }), { matchStatus: "IGNORED" }),
      // Same day + amount on the current account: another account.
      stored("cur", named({ scope: ACCOUNT, bookingDate: day("2026-01-12"), amount: "10000.00" })),
    ];
    expect([...findNamelessTwinIds(rows)].sort()).toEqual(["dup-2000", "dup-408", "dup-5000"]);
  });

  it("counts: one named row marks one nameless row, preferring one without allocations", () => {
    const rows = [
      stored("named", named()),
      stored("used", nameless(), { matchStatus: "MATCHED", hasAllocations: true }),
      stored("dup", nameless()),
    ];
    expect([...findNamelessTwinIds(rows)]).toEqual(["dup"]);
    expect(findNamelessTwinIds([stored("a", named()), stored("b", named({ counterpartyIdno: "1" }))]).size).toBe(0);
  });
});
