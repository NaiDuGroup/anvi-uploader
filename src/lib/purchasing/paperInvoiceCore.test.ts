import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import {
  buildPaperPhotoKey,
  computePaperVat,
  documentKey,
  findDuplicateWarnings,
  isFutureDay,
  paperDocument,
  paperInvoicePatchSchema,
  repeatNumber,
  FREE_PAPER_SERIA,
  isPaperPhotoKey,
  paperInvoiceInputSchema,
  paperPaymentModeOf,
  paperPhotoContentType,
  parseDay,
  parsePaperInvoiceNumber,
  PAPER_EFACTURA_STATUS,
} from "./paperInvoiceCore";
import { ISSUED_EFACTURA_STATUSES } from "@/lib/efactura/types";
import { PURCHASE_BALANCE_STATUSES } from "@/lib/settlements/load";
import { zodPaperErrorCode } from "./paperInvoiceHttp";
import { purchaseDocument, purchaseDocumentSpaced, visibleNumber } from "./purchaseDocument";

describe("parsePaperInvoiceNumber", () => {
  it("splits a Moldovan paper invoice number into seria + number", () => {
    expect(parsePaperInvoiceNumber("AAX0546002")).toEqual({ ok: true, seria: "AAX", number: "0546002", kind: "standard" });
    expect(parsePaperInvoiceNumber(" aax 0546002 ")).toMatchObject({ seria: "AAX", number: "0546002" });
    expect(parsePaperInvoiceNumber("AAX-0546002")).toMatchObject({ seria: "AAX", number: "0546002" });
    expect(parsePaperInvoiceNumber("№ AAX0546002")).toMatchObject({ seria: "AAX", number: "0546002" });
  });

  it("reads a series typed in Cyrillic look-alike letters", () => {
    expect(parsePaperInvoiceNumber("ААХ0546002")).toMatchObject({ ok: true, seria: "AAX", number: "0546002" });
  });

  it("refuses an e-Factura number (it comes from e-Factura by itself)", () => {
    expect(parsePaperInvoiceNumber("EAA000280800")).toEqual({ ok: false, error: "efactura_number" });
    expect(parsePaperInvoiceNumber("ebp 000726908")).toEqual({ ok: false, error: "efactura_number" });
  });

  it("keeps any other number as typed under the BF seria", () => {
    expect(parsePaperInvoiceNumber("12/45")).toEqual({ ok: true, seria: FREE_PAPER_SERIA, number: "12/45", kind: "free" });
    expect(parsePaperInvoiceNumber("AB 123456")).toEqual({ ok: true, seria: FREE_PAPER_SERIA, number: "AB123456", kind: "free" });
    expect(parsePaperInvoiceNumber("   ")).toEqual({ ok: false, error: "empty" });
    expect(parsePaperInvoiceNumber("1".repeat(41))).toEqual({ ok: false, error: "too_long" });
  });
});

describe("computePaperVat", () => {
  it("20 % / 8 % are inside the total", () => {
    expect(computePaperVat(11681.04, "20")).toEqual({ vatAmount: 1946.84, totalExVat: 9734.2 });
    expect(computePaperVat(108, "8")).toEqual({ vatAmount: 8, totalExVat: 100 });
  });
  it("0 % and без НДС = no VAT", () => {
    expect(computePaperVat(7164.65, "0")).toEqual({ vatAmount: 0, totalExVat: 7164.65 });
    expect(computePaperVat(7164.65, "none")).toEqual({ vatAmount: 0, totalExVat: 7164.65 });
  });
  it("typed VAT must be between 0 and the total", () => {
    expect(computePaperVat(100, "amount", 16.67)).toEqual({ vatAmount: 16.67, totalExVat: 83.33 });
    expect(computePaperVat(100, "amount", 120)).toBeNull();
    expect(computePaperVat(100, "amount", -1)).toBeNull();
    expect(computePaperVat(100, "amount", null)).toBeNull();
  });
});

describe("findDuplicateWarnings", () => {
  const day = (s: string) => new Date(`${s}T12:00:00.000Z`);
  const entry = { seria: "AAX", number: "0546002", totalAmount: 11681.04, issueDate: day("2026-07-09") };

  it("warns on the same total ±0.01 within 10 days (any source)", () => {
    const w = findDuplicateWarnings(entry, [
      { id: "e1", seria: "EAA", number: "000111222", totalAmount: 11681.05, issueDate: day("2026-07-15"), source: "efactura" },
      { id: "e2", seria: "EAA", number: "000111223", totalAmount: 11681.04, issueDate: day("2026-07-25"), source: "efactura" },
      { id: "e3", seria: "EAA", number: "000111224", totalAmount: 11681.06, issueDate: day("2026-07-09"), source: "efactura" },
    ]);
    expect(w).toEqual([
      expect.objectContaining({ id: "e1", kind: "same_total", source: "efactura", document: "EAA000111222" }),
    ]);
  });

  it("warns on the same number whatever the total", () => {
    const w = findDuplicateWarnings(entry, [
      { id: "p1", seria: "AAX", number: "0546002", totalAmount: 1, issueDate: day("2025-01-01"), source: "paper" },
    ]);
    expect(w).toEqual([expect.objectContaining({ id: "p1", kind: "same_number", source: "paper" })]);
  });

  it("another series with the same digits is another document", () => {
    const w = findDuplicateWarnings(entry, [
      { id: "p2", seria: "AAY", number: "0546002", totalAmount: 5, issueDate: day("2025-01-01"), source: "paper" },
    ]);
    expect(w).toEqual([]);
  });

  it("skips the row being edited", () => {
    const w = findDuplicateWarnings({ ...entry, excludeId: "p1" }, [
      { id: "p1", seria: "AAX", number: "0546002", totalAmount: 11681.04, issueDate: day("2026-07-09"), source: "paper" },
    ]);
    expect(w).toEqual([]);
  });
});

describe("photos", () => {
  it("allows images, HEIC and PDF; keys go under the never-expiring paper-invoices/ prefix", () => {
    expect(paperPhotoContentType("IMG_1.HEIC", "")).toBe("image/heic");
    expect(paperPhotoContentType("scan.pdf", "application/pdf")).toBe("application/pdf");
    expect(paperPhotoContentType("x.gif", "image/gif")).toBeNull();
    const key = buildPaperPhotoKey("1003600012345", "Накладная 1.jpg", "image/jpeg", 1700000000000, "abcd1234");
    expect(key).toBe("paper-invoices/1003600012345/1700000000000-abcd1234-1.jpg");
    expect(key.startsWith("uploads/")).toBe(false);
    expect(isPaperPhotoKey(key)).toBe(true);
    expect(isPaperPhotoKey("uploads/x.jpg")).toBe(false);
    expect(isPaperPhotoKey("paper-invoices/../uploads/x.jpg")).toBe(false);
  });
});

describe("input + status", () => {
  it("a paper row is stored with a status every live filter counts", () => {
    expect(ISSUED_EFACTURA_STATUSES).toContain(PAPER_EFACTURA_STATUS);
    expect(PURCHASE_BALANCE_STATUSES).toContain(PAPER_EFACTURA_STATUS);
  });

  it("parses the API body (amount as text, payment defaults to unpaid)", () => {
    const v = paperInvoiceInputSchema.parse({
      supplierIdno: "1003600012345",
      supplierName: "MENAJ LUX SRL",
      number: "AAX0546002",
      issueDate: "2026-07-09",
      totalAmount: "11681.04",
      vatMode: "20",
      photoKeys: ["paper-invoices/1003600012345/1700000000000-abcd1234-x.jpg"],
    });
    expect(v.totalAmount).toBe(11681.04);
    expect(v.payment).toEqual({ mode: "unpaid" });
    expect(() => paperInvoiceInputSchema.parse({ ...v, photoKeys: [] })).toThrow();
    expect(() => paperInvoiceInputSchema.parse({ ...v, issueDate: "2026-02-30" })).toThrow();
    expect(paperInvoiceInputSchema.parse({ ...v, payment: { mode: "cash" } }).payment).toEqual({ mode: "cash", source: "unknown" });
  });

  it("payment mode of a stored row", () => {
    expect(paperPaymentModeOf({ cashPaidAt: new Date(), receiptSettledAt: null, receiptMethod: null })).toBe("cash");
    expect(paperPaymentModeOf({ cashPaidAt: null, receiptSettledAt: new Date(), receiptMethod: "card" })).toBe("card");
    expect(paperPaymentModeOf({ cashPaidAt: null, receiptSettledAt: null, receiptMethod: null })).toBe("unpaid");
  });

  it("days are noon UTC (same calendar day in Chișinău)", () => {
    expect(parseDay("2026-07-09")?.toISOString()).toBe("2026-07-09T12:00:00.000Z");
    expect(parseDay("2026-13-01")).toBeNull();
  });
});

describe("number as on paper (B-8) + repeats (B-7)", () => {
  it("shows a free number as typed: no «BF» seria, no internal tail", () => {
    expect(paperDocument(FREE_PAPER_SERIA, "12/45")).toBe("12/45");
    expect(paperDocument(FREE_PAPER_SERIA, "12/45#2")).toBe("12/45");
    expect(paperDocument("AAX", "0546002")).toBe("AAX0546002");
    expect(paperDocument("AAX", "0546002#3")).toBe("AAX0546002");
    expect(purchaseDocument("EBP", "000774444")).toBe("EBP000774444");
    expect(purchaseDocumentSpaced("EBP", "000774444")).toBe("EBP 000774444");
    expect(purchaseDocumentSpaced(FREE_PAPER_SERIA, "12/45#2")).toBe("12/45");
    expect(visibleNumber("0546002")).toBe("0546002");
  });

  it("a repeat gets «#2», «#3»… inside; the comparable key ignores it", () => {
    expect(repeatNumber("0546002", 1)).toBe("0546002");
    expect(repeatNumber("0546002", 2)).toBe("0546002#2");
    expect(repeatNumber("0546002#2", 3)).toBe("0546002#3");
    expect(documentKey("AAX", "0546002#2")).toBe(documentKey("AAX", "0546002"));
    expect(documentKey(FREE_PAPER_SERIA, "12/45#2")).toBe("1245");
  });

  it("the duplicate guard sees a saved repeat as the same number", () => {
    const w = findDuplicateWarnings(
      { seria: "AAX", number: "0546002", totalAmount: 50, issueDate: new Date("2026-07-09T12:00:00Z") },
      [{ id: "b", seria: "AAX", number: "0546002#2", totalAmount: 900, issueDate: new Date("2026-03-01T12:00:00Z"), source: "paper" }],
    );
    expect(w).toEqual([expect.objectContaining({ kind: "same_number", document: "AAX0546002" })]);
  });
});

describe("API validation (B-10)", () => {
  const good = {
    supplierIdno: "1003600012345",
    supplierName: "MENAJ LUX SRL",
    number: "AAX0546002",
    issueDate: "2026-07-09",
    totalAmount: 100,
    vatMode: "20",
    photoKeys: ["paper-invoices/1003600012345/1700000000000-abcd1234-x.jpg"],
  };
  const codeOf = (body: unknown, schema: { parse: (v: unknown) => unknown } = paperInvoiceInputSchema): string | null => {
    try {
      schema.parse(body);
      return null;
    } catch (e) {
      return zodPaperErrorCode(e as ZodError);
    }
  };

  it("refuses a day after today in Chișinău (invoice and payment date)", () => {
    // 26.12 22:30 UTC is already 27.12 in Chișinău.
    const late = new Date("2026-12-26T22:30:00.000Z");
    expect(isFutureDay("2026-12-27", late)).toBe(false);
    expect(isFutureDay("2026-12-28", late)).toBe(true);
    expect(isFutureDay("2026-12-27", new Date("2026-12-26T12:00:00.000Z"))).toBe(true);
    expect(codeOf({ ...good, issueDate: "2099-01-15" })).toBe("future_day");
    expect(codeOf({ ...good, payment: { mode: "cash", paidAt: "2099-01-15" } })).toBe("future_day");
    expect(codeOf({ issueDate: "2099-01-15" }, paperInvoicePatchSchema)).toBe("future_day");
    expect(codeOf(good)).toBeNull();
  });

  it("refuses an IDNO that is not 13 digits", () => {
    expect(codeOf({ ...good, supplierIdno: "12345" })).toBe("invalid_idno");
    expect(codeOf({ ...good, supplierIdno: "100360001234A" })).toBe("invalid_idno");
    expect(codeOf({ supplierIdno: "12345" }, paperInvoicePatchSchema)).toBe("invalid_idno");
  });

  it("accepts only keys made by the photo upload", () => {
    expect(isPaperPhotoKey("paper-invoices/unknown/1700000000000-Ab_-1234-scan.pdf")).toBe(true);
    expect(isPaperPhotoKey("paper-invoices/1003600012345/never-uploaded.jpg")).toBe(false);
    expect(isPaperPhotoKey("paper-invoices/1003600012345/1700000000000-abcd1234-x.exe")).toBe(false);
    expect(codeOf({ ...good, photoKeys: ["paper-invoices/x/y.jpg"] })).toBe("invalid_photo_key");
    expect(codeOf({ ...good, photoKeys: ["uploads/1700000000000-abcd1234-x.jpg"] })).toBe("invalid_photo_key");
    expect(codeOf({ ...good, totalAmount: -1 })).toBe("invalid_body");
  });
});
