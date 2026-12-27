/**
 * «Перечитать B/f из XML» (reset) must not wipe card / receipt marks put by the Telegram bot or a
 * paper invoice (QA B#6): they are left out of the reset and never cleared by the re-read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const rows = new Map<string, { id: string; rawXml: string | null; receiptCheckedAt: Date | null; receiptRef: string | null; receiptSettledAt: Date | null; issueDate: Date }>();
  const matches = (r: { id: string; receiptCheckedAt: Date | null; receiptRef: string | null; rawXml: string | null }, where: Record<string, unknown>) => {
    if (where.rawXml && r.rawXml === null) return false;
    const rc = where.receiptCheckedAt as { not?: null } | null | undefined;
    if (rc === null && r.receiptCheckedAt !== null) return false;
    if (rc && "not" in rc && r.receiptCheckedAt === null) return false;
    if (where.OR) {
      // [{ receiptRef: null }, { NOT: [{ receiptRef: { contains } }, { receiptRef: eq }] }]
      const [nullRef, notMark] = where.OR as [unknown, { NOT: Array<{ receiptRef: string | { contains: string } }> }];
      void nullRef;
      const isNull = r.receiptRef === null;
      const isMark =
        r.receiptRef !== null &&
        notMark.NOT.some((c) => (typeof c.receiptRef === "string" ? r.receiptRef === c.receiptRef : r.receiptRef!.includes(c.receiptRef.contains)));
      if (!isNull && isMark) return false;
    }
    if (where.id && !(where.id as { in: string[] }).in.includes(r.id)) return false;
    return true;
  };
  const prisma = {
    purchaseInvoice: {
      findMany: vi.fn(async ({ where, take }: { where: Record<string, unknown>; take?: number }) =>
        [...rows.values()].filter((r) => matches(r, where)).slice(0, take ?? 1e9).map((r) => ({ ...r })),
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const hit = [...rows.values()].filter((r) => matches(r, where));
        for (const r of hit) Object.assign(r, data);
        return { count: hit.length };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        Object.assign(rows.get(where.id)!, data);
        return {};
      }),
      count: vi.fn(async ({ where }: { where: Record<string, unknown> }) => [...rows.values()].filter((r) => matches(r, where)).length),
    },
  };
  return { rows, prisma };
});

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
// The XML of every row has no B/f: a re-read would clear the receipt fields.
vi.mock("@/lib/efactura/parseInvoiceXml", () => ({ parseInvoiceXml: () => ({}) }));
vi.mock("./syncPurchaseInvoices", () => ({
  purchaseReceiptFromXml: () => ({ receiptCheckedAt: new Date(), receiptRef: null, receiptMethod: null, receiptSettledAt: null }),
}));

import { isManualReceiptMark, reprocessPurchaseReceipts } from "./reprocessReceipts";
import { PAPER_CARD_RECEIPT_REF } from "./paperInvoiceCore";

const PAID = new Date("2026-12-20T00:00:00Z");

beforeEach(() => {
  db.rows.clear();
  const add = (id: string, receiptRef: string | null) =>
    db.rows.set(id, { id, rawXml: "<x/>", receiptCheckedAt: new Date("2026-12-01"), receiptRef, receiptSettledAt: receiptRef ? PAID : null, issueDate: PAID });
  add("bot", "Оплачено картой фирмы (Telegram, Виталий)");
  add("paper", PAPER_CARD_RECEIPT_REF);
  add("bf", "B/f 123 din 20.12.2026");
  add("plain", null);
});

describe("reprocessPurchaseReceipts — reset keeps bot / paper card marks", () => {
  it("isManualReceiptMark", () => {
    expect(isManualReceiptMark("Оплачено картой фирмы (Telegram, Виталий)")).toBe(true);
    expect(isManualReceiptMark(PAPER_CARD_RECEIPT_REF)).toBe(true);
    expect(isManualReceiptMark("B/f 123")).toBe(false);
    expect(isManualReceiptMark(null)).toBe(false);
  });

  it("reset re-reads only XML receipts; the bot and paper marks stay as they were", async () => {
    const r = await reprocessPurchaseReceipts({ reset: true });
    expect(r.reset).toBe(2);
    expect(db.rows.get("bot")).toMatchObject({ receiptRef: "Оплачено картой фирмы (Telegram, Виталий)", receiptSettledAt: PAID });
    expect(db.rows.get("paper")).toMatchObject({ receiptRef: PAPER_CARD_RECEIPT_REF, receiptSettledAt: PAID });
    expect(db.rows.get("bf")).toMatchObject({ receiptRef: null, receiptSettledAt: null });
  });

  it("a bot mark on a row not checked yet is only noted as checked, never cleared", async () => {
    db.rows.get("bot")!.receiptCheckedAt = null;
    await reprocessPurchaseReceipts();
    expect(db.rows.get("bot")).toMatchObject({ receiptRef: "Оплачено картой фирмы (Telegram, Виталий)", receiptSettledAt: PAID });
    expect(db.rows.get("bot")!.receiptCheckedAt).not.toBeNull();
  });
});
