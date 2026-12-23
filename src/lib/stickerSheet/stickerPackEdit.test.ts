import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { mergeExistingOrderFile, stickerPackResolvedCopies } from "@/lib/adminOrderUpdateHelpers";

describe("order edit of a sticker pack of mixed sizes", () => {
  it("an edit keeps a stored file's own size unless the patch says otherwise", () => {
    const db = {
      id: "f",
      orderId: "o",
      orderLineId: "l",
      fileUrl: "uploads/a.png",
      fileName: "a.png",
      copies: 3,
      color: "color",
      paperType: "business_card_front",
      pageCount: null,
      stickerWidthMm: 70,
      stickerHeightMm: 110,
    } as never;
    expect(mergeExistingOrderFile(db, { fileId: "f" }).stickerSize).toEqual({ widthMm: 70, heightMm: 110 });
    expect(mergeExistingOrderFile(db, { fileId: "f", stickerSize: null }).stickerSize).toBeNull();
    expect(mergeExistingOrderFile(db, { fileId: "f", stickerSize: { widthMm: 50, heightMm: 50 } }).stickerSize).toEqual({ widthMm: 50, heightMm: 50 });
    expect(mergeExistingOrderFile({ ...(db as object), stickerWidthMm: null, stickerHeightMm: null } as never, { fileId: "f" }).stickerSize).toBeNull();
  });
});

describe("order edit of a sticker pack «листов»", () => {
  const resolved = (quantityMode: string, copies: number[], productType = "sticker_sheet") =>
    ({
      input: { productType, files: copies.map((c) => ({ fileName: "a.png", fileUrl: "u", copies: c, color: "color" })) },
      businessCardExtras: { sheetPaperId: "p", businessCardLineData: { stickerSheet: { pooled: true, quantityMode } } },
    }) as never;
  it("the files store the pieces the server laid out (sheets × per sheet), not the sent ones", () => {
    expect(stickerPackResolvedCopies(resolved("sheets", [230, 120]), 2)).toEqual([230, 120]);
  });
  it("other lines / «штук» / a file count that does not match: the payload's copies stand", () => {
    expect(stickerPackResolvedCopies(resolved("pieces", [230, 120]), 2)).toBeNull();
    expect(stickerPackResolvedCopies(resolved("sheets", [230, 120], "flyer"), 2)).toBeNull();
    expect(stickerPackResolvedCopies(resolved("sheets", [230]), 2)).toBeNull();
    expect(stickerPackResolvedCopies(undefined, 2)).toBeNull();
  });
});

