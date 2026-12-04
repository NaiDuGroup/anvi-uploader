import { describe, it, expect } from "vitest";
import {
  dinDateRelation,
  extractInvoiceRefs,
  matchSeriesRefs,
  suggestSupplierMatches,
  type SmInvoice,
  type SmPayment,
} from "./supplierMatch";

/** Real MAIB purposes: cut into ~20-char chunks, numbers truncated / reduced to endings. */
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const inv = (id: string, doc: string, total: number, date: string, extra: Partial<SmInvoice> = {}): SmInvoice => ({
  id,
  seria: doc.slice(0, 3),
  number: doc.slice(3),
  total,
  issueDate: day(date),
  paidOnSpot: false,
  ...extra,
});
const pay = (id: string, amount: number, date: string, purpose: string): SmPayment => ({
  id,
  amount,
  date: day(date),
  purpose,
  kind: "bank",
  document: id,
});
const run = (payments: SmPayment[], invoices: SmInvoice[]) => suggestSupplierMatches({ payments, invoices, allocations: [] });

describe("extractInvoiceRefs", () => {
  it("series + truncated digits, both with and without chunk spaces", () => {
    const r = extractInvoiceRefs("…Nr.EBE 000299 22 din 03-11-2025");
    expect(r.seriesRefs).toEqual(expect.arrayContaining([
      { series: "EBE", digits: "000299" },
      { series: "EBE", digits: "00029922" },
    ]));
    expect(r.dates).toEqual([{ day: 3, month: 11, year: 2025 }]);
  });
  it("number endings after Nr up to din; dates with dots and without year", () => {
    expect(extractInvoiceRefs("Plata e-factura Nr.0294 3651 din 01-12-2026").groups).toEqual(["0294", "3651"]);
    expect(extractInvoiceRefs("conform e-factura Nr.255 538 022 din 10-").groups).toEqual(["255", "538", "022"]);
    expect(extractInvoiceRefs("Invoice Nr.EAY 00071195 din 25-06").dates).toEqual([{ day: 25, month: 6, year: null }]);
    expect(extractInvoiceRefs("f-ra din 28.11.2025").dates).toEqual([{ day: 28, month: 11, year: 2025 }]);
    // A series reference is not read as endings.
    expect(extractInvoiceRefs("e-factura Nr.EBD 0003528 din 28-11-2025").groups).toEqual([]);
  });
  it("longest reference that fits wins; glued tails fall back", () => {
    const invoices = [inv("a", "EBE000299221", 100, "2025-11-03")];
    const [hit] = matchSeriesRefs(extractInvoiceRefs("Nr.EBE 000299 22 5000 lei"), invoices);
    expect(hit?.ref.digits).toBe("00029922");
    expect(hit?.invoices.map((i) => i.id)).toEqual(["a"]);
  });
  it("date relation", () => {
    const i = [inv("a", "EBD000352804", 1, "2025-11-28")];
    expect(dinDateRelation([{ day: 28, month: 11, year: 2025 }], i)).toBe("match");
    expect(dinDateRelation([{ day: 27, month: 11, year: 2025 }], i)).toBe("contradict");
    expect(dinDateRelation([], i)).toBeNull();
  });
});

describe("truncated series numbers", () => {
  const noise = [
    inv("x1", "EBD000351111", 5000, "2025-10-28"),
    inv("x2", "EBC000330001", 5000, "2025-09-29"),
  ];

  it("EBD 0003528 (7 of 9 digits) + exact amount → auto-confirm", () => {
    const s = run(
      [pay("p", 5000, "2025-12-05", "Plata pentru Servici i conform e-factura Nr.EBD 0003528 din 28-11-2025 Fara TVA")],
      [inv("i", "EBD000352804", 5000, "2025-11-28"), ...noise],
    );
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ invoiceId: "i", amount: 5000, signal: "cited", autoConfirm: true });
    expect(s[0]!.confidence).toBeGreaterThanOrEqual(95);
    expect(s[0]!.reason).toContain("EBD0003528… (обрезан)");
    expect(s[0]!.reason).toContain("сумма совпадает");
  });

  it("EBC 00033498 (8 digits) → EBC000334983", () => {
    const s = run(
      [pay("p", 5000, "2025-11-05", "Plata conform e-factu ra Nr.EBC 00033498 din 29-10-2025")],
      [inv("i", "EBC000334983", 5000, "2025-10-29"), ...noise],
    );
    expect(s[0]).toMatchObject({ invoiceId: "i", autoConfirm: true });
  });

  it("EAY 00071195 with «din 25-06» (no year) → EAY000711959", () => {
    const s = run(
      [pay("p", 1234.5, "2025-07-01", "Plata pentru marfa conform Invoice Nr.EAY 00071195 din 25-06")],
      [inv("i", "EAY000711959", 1234.5, "2025-06-25"), inv("j", "EAY000711000", 1234.5, "2025-06-20")],
    );
    expect(s[0]).toMatchObject({ invoiceId: "i", autoConfirm: true });
    expect(s[0]!.reason).toContain("дата «din» совпадает");
  });

  it("EBE 000299 22 (split inside the number) → EBE000299221", () => {
    const s = run(
      [pay("p", 800, "2025-11-10", "achitare e-factura Nr.EBE 000299 22 din 03-11-2025")],
      [inv("i", "EBE000299221", 800, "2025-11-03"), inv("j", "EBE000299300", 800, "2025-11-04")],
    );
    expect(s[0]).toMatchObject({ invoiceId: "i", autoConfirm: true });
  });

  it("AGRO-MAG-DAR: monthly 5 000 payments go to the cited invoices, not FIFO onto old holes", () => {
    const invoices = [
      inv("old", "EBA000100001", 10000, "2024-03-01"),
      inv("oct", "EBC000334983", 5000, "2025-10-29"),
      inv("nov", "EBD000352804", 5000, "2025-11-28"),
    ];
    const s = run(
      [
        pay("p1", 5000, "2025-11-03", "Plata conform e-factura Nr.EBC 00033498 din 29-10-2025"),
        pay("p2", 5000, "2025-12-02", "Plata pentru Servici i conform e-factura Nr.EBD 0003528 din 28-11-2025 Fara TVA"),
      ],
      invoices,
    );
    expect(s.map((x) => [x.paymentId, x.invoiceId, x.autoConfirm])).toEqual([
      ["p1", "oct", true],
      ["p2", "nov", true],
    ]);
  });

  it("ambiguous prefix (two invoices share it) → no auto-confirm", () => {
    const s = run(
      [pay("p", 5000, "2025-12-05", "e-factura Nr.EBD 0003528 din 28-11-2025")],
      [inv("a", "EBD000352804", 5000, "2025-11-28"), inv("b", "EBD000352811", 5000, "2025-11-29")],
    );
    expect(s.some((x) => x.autoConfirm)).toBe(false);
    // The «din» date picks one, as a plain suggestion.
    expect(s[0]).toMatchObject({ invoiceId: "a", confidence: 70, autoConfirm: false });
    expect(s[0]!.reason).toContain("подходит к 2 фактурам");
  });

  it("wrong amount → partial suggestion, no auto-confirm", () => {
    const s = run(
      [pay("p", 4000, "2025-12-05", "e-factura Nr.EBD 0003528 din 28-11-2025")],
      [inv("i", "EBD000352804", 5000, "2025-11-28")],
    );
    expect(s[0]).toMatchObject({ invoiceId: "i", amount: 4000, signal: "cited", autoConfirm: false });
  });

  it("contradicting «din» date → below 95, no auto-confirm", () => {
    const s = run(
      [pay("p", 5000, "2025-12-05", "e-factura Nr.EBD 0003528 din 02-10-2025")],
      [inv("i", "EBD000352804", 5000, "2025-11-28")],
    );
    expect(s[0]).toMatchObject({ invoiceId: "i", autoConfirm: false });
    expect(s[0]!.confidence).toBeLessThan(95);
  });

  it("6-digit prefix → suggestion only", () => {
    const s = run(
      [pay("p", 5000, "2025-12-05", "e-factura Nr.EBD 000352 din 28-11-2025")],
      [inv("i", "EBD000352804", 5000, "2025-11-28")],
    );
    expect(s[0]).toMatchObject({ invoiceId: "i", signal: "cited", autoConfirm: false });
  });

  it("never touches confirmed / rejected links and never exceeds open amounts", () => {
    const s = suggestSupplierMatches({
      payments: [pay("p", 5000, "2025-12-05", "e-factura Nr.EBD 0003528 din 28-11-2025")],
      invoices: [inv("i", "EBD000352804", 5000, "2025-11-28"), inv("j", "EBD000352900", 5000, "2025-11-28")],
      allocations: [{ paymentId: "p", invoiceId: "i", amount: 0, status: "rejected" }],
    });
    expect(s.find((x) => x.invoiceId === "i")).toBeUndefined();
    const s2 = suggestSupplierMatches({
      payments: [pay("p", 5000, "2025-12-05", "e-factura Nr.EBD 0003528 din 28-11-2025")],
      invoices: [inv("i", "EBD000352804", 5000, "2025-11-28")],
      allocations: [{ paymentId: "q", invoiceId: "i", amount: 3000, status: "confirmed" }],
    });
    expect(s2[0]).toMatchObject({ invoiceId: "i", amount: 2000, autoConfirm: false });
  });
});

describe("number endings", () => {
  it("Nr.0294 3651 → EBO000390294 + EBO000883651, sum equals payment → 85+, suggested", () => {
    const s = run(
      [pay("p", 3500, "2026-12-05", "Plata conform e-factura Nr.0294 3651 din 01-12-2026")],
      [
        inv("a", "EBO000390294", 1500, "2026-11-20"),
        inv("b", "EBO000883651", 2000, "2026-12-01"),
        inv("c", "EBO000880001", 3500, "2026-11-25"),
      ],
    );
    expect(s.map((x) => x.invoiceId).sort()).toEqual(["a", "b"]);
    expect(s.every((x) => x.signal === "cited" && !x.autoConfirm && x.confidence >= 85)).toBe(true);
    expect(s[0]!.reason).toContain("Платёж = EBO000390294 + EBO000883651 (последние цифры в назначении)");
  });

  it("Nr.255 538 022 → three invoices adding up", () => {
    const s = run(
      [pay("p", 600, "2026-10-15", "achitare conform e-factura Nr.255 538 022 din 10-")],
      [
        inv("a", "EBF000111255", 100, "2026-10-01"),
        inv("b", "EBF000222538", 200, "2026-10-05"),
        inv("c", "EBF000333022", 300, "2026-10-10"),
        inv("d", "EBF000333999", 600, "2026-10-10"),
      ],
    );
    expect(s.map((x) => x.invoiceId).sort()).toEqual(["a", "b", "c"]);
    expect(s.every((x) => x.confidence === 85 && !x.autoConfirm)).toBe(true);
  });

  it("endings not unique → suggested only, picked by sum, lower confidence", () => {
    const s = run(
      [pay("p", 3500, "2026-12-05", "e-factura Nr.0294 3651")],
      [
        inv("a", "EBO000390294", 1500, "2026-11-20"),
        inv("a2", "EBO000110294", 900, "2026-11-10"),
        inv("b", "EBO000883651", 2000, "2026-12-01"),
      ],
    );
    expect(s.map((x) => x.invoiceId).sort()).toEqual(["a", "b"]);
    expect(s.every((x) => x.confidence === 70 && !x.autoConfirm)).toBe(true);
    expect(s[0]!.reason).toContain("подобрано по сумме");
  });

  it("endings whose invoices do not add up → no ending match", () => {
    const s = run(
      [pay("p", 9999, "2026-12-05", "e-factura Nr.0294 3651")],
      [inv("a", "EBO000390294", 1500, "2026-11-20"), inv("b", "EBO000883651", 2000, "2026-12-01")],
    );
    expect(s.every((x) => x.signal !== "cited")).toBe(true);
  });
});
