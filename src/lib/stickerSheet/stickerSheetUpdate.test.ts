import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildAdminOrderUpdateLineInputs } from "@/lib/adminOrderUpdateHelpers";

const FILE_ID = "22222222-2222-4222-8222-222222222222";

/** The sticker input of an update whose line says nothing about the sticker. */
function inputOf(stickerSheet: Record<string, unknown>) {
  const line = {
    id: "l",
    productType: "sticker_sheet",
    businessCardLineData: {
      quantity: 30,
      cardsPerSheet: 2,
      sheetsUsed: 15,
      cardWidthCm: 14.8,
      cardHeightCm: 21,
      sides: "one",
      customerType: "retail",
      paperSnapshot: { id: "p" },
      layout: {},
      stickerSheet: { shape: "contour", cut: true, format: "A3+", widthMm: 148, heightMm: 210, quantityMode: "pieces", ...stickerSheet },
    },
    files: [{ id: FILE_ID, orderId: "o", fileName: "a.png", fileUrl: "uploads/a.png", copies: 1, color: "color", paperType: null }],
  };
  const order = { id: "o", files: [], orderLines: [line] };
  const payload = { lines: [{ orderLineId: "l", productType: "sticker_sheet", files: [{ fileId: FILE_ID }] }] };
  return buildAdminOrderUpdateLineInputs(order as never, payload as never)[0]!.sticker;
}

describe("order update without a sticker block", () => {
  it("keeps «Как резать» as stored; a line saved before it stays cut by the shape", () => {
    expect(inputOf({ cutModeChoice: "auto", cutMode: "each" })).toMatchObject({ cutMode: "auto", cutModeResolved: "each" });
    expect(inputOf({ cutModeChoice: "each", cutMode: "each" })).toMatchObject({ cutMode: "each" });
    expect(inputOf({})).toMatchObject({ cutMode: "shape" });
  });
});
