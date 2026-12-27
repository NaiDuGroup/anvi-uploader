/**
 * «Добавить бумажную накладную» from «Ждут фактуру»: the note's photos are offered to the form —
 * kept when already under paper-invoices/<idno>/, copied there on the server otherwise (QA).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  local: false,
  files: new Map<string, Buffer>(),
  copies: [] as Array<[string, string]>,
}));

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/r2", () => ({
  isLocalObjectStorage: () => store.local,
  getObjectMeta: vi.fn(),
  putObjectBuffer: vi.fn(),
  copyObject: vi.fn(async (from: string, to: string) => {
    if (!store.files.has(from)) return false;
    store.copies.push([from, to]);
    store.files.set(to, store.files.get(from)!);
    return true;
  }),
}));
vi.mock("@/lib/local-storage", () => ({
  readLocalFile: vi.fn(async (k: string) => store.files.get(k) ?? null),
  saveLocalFile: vi.fn(async (k: string, d: Buffer) => void store.files.set(k, d)),
  statLocalFile: vi.fn(),
}));

import { photosForPaperInvoice } from "./paperInvoices";
import { isPaperPhotoKey } from "./paperInvoiceCore";

const IDNO = "1003600012345";
const OWN = `paper-invoices/${IDNO}/1766700000000-abcdefgh-receipt.jpg`;
const UNKNOWN = "paper-invoices/unknown/1766700000000-zzzzzzzz-check.png";
const RECEIPT = "receipts/1009600000001/1766700000000-qqqqqqqq-bon.jpg";

beforeEach(() => {
  store.local = false;
  store.files = new Map([OWN, UNKNOWN, RECEIPT].map((k) => [k, Buffer.from("x")]));
  store.copies = [];
});

describe("photosForPaperInvoice", () => {
  it("keys already under paper-invoices/<idno>/ are reused as they are", async () => {
    expect(await photosForPaperInvoice(IDNO, [OWN])).toEqual([OWN]);
    expect(store.copies).toEqual([]);
  });

  it("keys elsewhere are copied on the server into paper-invoices/<idno>/ (valid paper photo keys)", async () => {
    const out = await photosForPaperInvoice(IDNO, [OWN, UNKNOWN, RECEIPT]);
    expect(out[0]).toBe(OWN);
    expect(out).toHaveLength(3);
    for (const k of out.slice(1)) {
      expect(k.startsWith(`paper-invoices/${IDNO}/`)).toBe(true);
      expect(isPaperPhotoKey(k)).toBe(true);
    }
    expect(out[1]).toMatch(/-check\.png$/);
    expect(store.copies.map((c) => c[0])).toEqual([UNKNOWN, RECEIPT]);
  });

  it("a file that is gone is skipped; local storage copies the bytes", async () => {
    expect(await photosForPaperInvoice(IDNO, ["receipts/1/1766700000000-gonegone-x.jpg"])).toEqual([]);
    store.local = true;
    const out = await photosForPaperInvoice(IDNO, [UNKNOWN]);
    expect(out).toHaveLength(1);
    expect(store.files.has(out[0]!)).toBe(true);
  });
});
