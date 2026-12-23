import { describe, expect, it } from "vitest";
import {
  defaultStickerDraft,
  stickerCopiesStrFromLineData,
  stickerDraftFromLineData,
  stickerDraftLineInput,
  stickerDraftPieces,
  stickerDraftSizeIssue,
} from "./stickerSheetDraft";
import { buildStickerSheetLineData } from "./stickerSheet";
import { stickerLineInputSchema } from "@/lib/validations";

describe("stickerDraftSizeIssue", () => {
  const circle = (w: string) => ({ ...defaultStickerDraft(), widthStr: w });
  const rect = (w: string, h: string) => ({ ...defaultStickerDraft(), shape: "rect" as const, widthStr: w, heightStr: h });

  it("valid sizes have no issue", () => {
    expect(stickerDraftSizeIssue(circle("65"))).toBeNull();
    expect(stickerDraftSizeIssue(circle("10"))).toBeNull();
    expect(stickerDraftSizeIssue(rect("90", "50"))).toBeNull();
    expect(stickerDraftSizeIssue(rect("65,5", "420"))).toBeNull();
  });

  it("9 mm is the smallest side: circle and rectangle pass, 8.9 does not", () => {
    expect(stickerDraftSizeIssue(circle("9"))).toBeNull();
    expect(stickerDraftSizeIssue(rect("9", "9"))).toBeNull();
    expect(stickerDraftSizeIssue(circle("8.9"))).toBe("out_of_range");
    expect(stickerDraftSizeIssue(rect("50", "8,9"))).toBe("out_of_range");
    const input = (mm: number) => ({ shape: "circle", widthMm: mm, heightMm: mm, cut: true, format: "A3+" });
    expect(stickerLineInputSchema.safeParse(input(9)).success).toBe(true);
    expect(stickerLineInputSchema.safeParse(input(8.9)).success).toBe(false);
  });

  it("blank or zero is missing, not «does not fit»", () => {
    expect(stickerDraftSizeIssue(circle(""))).toBe("missing");
    expect(stickerDraftSizeIssue(circle("0"))).toBe("missing");
    expect(stickerDraftSizeIssue(rect("50", ""))).toBe("missing");
  });

  it("below the minimum or above the maximum is out of range", () => {
    expect(stickerDraftSizeIssue(circle("5"))).toBe("out_of_range");
    expect(stickerDraftSizeIssue(circle("6.5"))).toBe("out_of_range");
    expect(stickerDraftSizeIssue(rect("296", "426"))).toBe("out_of_range");
  });

  it("a circle ignores the stale height", () => {
    expect(stickerDraftSizeIssue({ ...circle("65"), heightStr: "" })).toBeNull();
  });
});

describe("stickerDraftPieces", () => {
  it("A4+ sheets go in pairs: 1 → 2, 5 → 6 sheets", () => {
    const a4 = { ...defaultStickerDraft(), format: "A4+" as const, quantityMode: "sheets" as const };
    expect(stickerDraftPieces(a4, 1, 12)).toBe(24);
    expect(stickerDraftPieces(a4, 5, 12)).toBe(72);
    expect(stickerDraftPieces(a4, 6, 12)).toBe(72);
    expect(stickerDraftPieces({ ...a4, format: "A3+" }, 5, 24)).toBe(120);
    expect(stickerDraftPieces({ ...a4, quantityMode: "pieces" }, 50, 12)).toBe(50);
  });
});

describe("«Резка» and «Пакет файлов» ↔ line data", () => {
  const build = (extra: Partial<Parameters<typeof buildStickerSheetLineData>[0]>) => {
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "contour",
      widthMm: 100,
      heightMm: 90,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 85,
      customerType: "retail",
      ...extra,
    });
    if (!r.ok) throw new Error(r.code);
    return r.data;
  };

  it("a new draft cuts «Авто»", () => {
    expect(defaultStickerDraft().cutMode).toBe("auto");
  });

  it("restores the choice and the resolved cut; pooled lines count pieces", () => {
    const d = stickerDraftFromLineData(build({ cutModeChoice: "auto", cutModeResolved: "outline", pooled: true }))!;
    expect(d.cutMode).toBe("auto");
    expect(d.cutModeResolved).toBe("outline");
    expect(d.pooled).toBe(true);
    expect(d.quantityMode).toBe("pieces");
    const shape = stickerDraftFromLineData(build({ cutModeChoice: "shape" }))!;
    expect([shape.cutMode, shape.cutModeResolved, shape.pooled]).toEqual(["shape", "shape", undefined]);
  });

  it("«каждую отдельно»: chosen by hand or found by «Авто», saved and reopened as it was", () => {
    const trim = { trimWidthCm: 14.8, trimHeightCm: 21 };
    const size = { widthMm: 148, heightMm: 210 };
    const byHand = stickerDraftFromLineData(build({ ...size, cutModeChoice: "each" }))!;
    expect([byHand.cutMode, byHand.cutModeResolved]).toEqual(["each", "each"]);
    const input = stickerDraftLineInput(byHand, trim);
    expect(input).toMatchObject({ cutMode: "each" });
    expect(stickerLineInputSchema.safeParse(input).data).toMatchObject({ cutMode: "each" });
    const auto = stickerDraftFromLineData(build({ ...size, cutModeChoice: "auto", cutModeResolved: "each" }))!;
    expect(stickerLineInputSchema.safeParse(stickerDraftLineInput(auto, trim)).data).toMatchObject({ cutMode: "auto", cutModeResolved: "each" });
    // An order saved with one outline, switched by hand in the edit wizard.
    const outline = stickerDraftFromLineData(build({ ...size, cutModeChoice: "auto", cutModeResolved: "outline" }))!;
    expect(stickerDraftLineInput({ ...outline, cutMode: "each" }, trim)).toMatchObject({ cutMode: "each" });
  });

  it("a line saved before «Резка» keeps cutting by shape", () => {
    const data = build({});
    const st = { ...data.stickerSheet! };
    delete st.cutModeChoice;
    delete st.cutMode;
    const d = stickerDraftFromLineData({ ...data, stickerSheet: st })!;
    expect(d.cutMode).toBe("shape");
    expect(d.cutModeResolved).toBeNull();
    expect(stickerDraftFromLineData({ ...data, stickerSheet: { ...st, cutMode: "outline" } })!.cutMode).toBe("outline");
  });

  it("the line input carries the cut and «pooled»", () => {
    const trim = { trimWidthCm: 10, trimHeightCm: 9 };
    const d = { ...defaultStickerDraft(), shape: "contour" as const, cutModeResolved: "outline" as const, pooled: true };
    expect(stickerDraftLineInput(d, trim)).toEqual({
      shape: "contour",
      widthMm: 100,
      heightMm: 90,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      cutMode: "auto",
      cutModeResolved: "outline",
      pooled: true,
    });
    // Chosen by hand: no resolved value sent; sheets mode is not used by a pooled line.
    expect(stickerDraftLineInput({ ...d, cutMode: "shape", quantityMode: "sheets" }, trim)).toMatchObject({
      cutMode: "shape",
      quantityMode: "pieces",
    });
    expect(stickerDraftLineInput({ ...d, cutMode: "shape" }, trim).cutModeResolved).toBeUndefined();
    // Other shapes / no cut: no «Резка» fields; not pooled: no flag.
    const circle = stickerDraftLineInput({ ...defaultStickerDraft() }, trim);
    expect(circle).not.toHaveProperty("cutMode");
    expect(circle).not.toHaveProperty("pooled");
    expect(stickerDraftLineInput({ ...d, cut: false }, trim)).not.toHaveProperty("cutMode");
  });

  it("the input passes the order-line schema (pooled quantity = Σ copies)", () => {
    const trim = { trimWidthCm: 10, trimHeightCm: 9 };
    const sticker = stickerDraftLineInput({ ...defaultStickerDraft(), shape: "contour", pooled: true }, trim);
    expect(stickerLineInputSchema.safeParse(sticker).success).toBe(true);
  });

  it("«Пакет файлов» «листов»: the pack's mode goes to the line and comes back; the row's run stays its pieces", () => {
    const trim = { trimWidthCm: 3, trimHeightCm: 3 };
    const d = { ...defaultStickerDraft(), shape: "circle" as const, widthStr: "30", heightStr: "30", format: "A4+" as const, pooled: true, packBySheets: true };
    expect(stickerDraftLineInput(d, trim)).toMatchObject({ quantityMode: "sheets", pooled: true, format: "A4+" });
    expect(stickerDraftLineInput({ ...d, packBySheets: undefined }, trim).quantityMode).toBe("pieces");
    // A single line ignores the pack flag.
    expect(stickerDraftLineInput({ ...d, pooled: undefined, quantityMode: "pieces" }, trim).quantityMode).toBe("pieces");
    const stored = build({
      shape: "circle",
      widthMm: 30,
      heightMm: 30,
      format: "A4+",
      quantityMode: "sheets",
      quantity: 460,
      pooled: true,
      designs: [{ copies: 230 }, { copies: 230 }],
    });
    expect(stored.stickerSheet?.quantityMode).toBe("sheets");
    const back = stickerDraftFromLineData(stored)!;
    expect([back.pooled, back.packBySheets, back.quantityMode]).toEqual([true, true, "pieces"]);
    // The row's quantity field holds the pack's pieces, not its sheets.
    expect(stickerCopiesStrFromLineData(stored)).toBe("460");
    // A single sticker line typed in sheets still reopens in sheets.
    const single = build({ shape: "circle", widthMm: 30, heightMm: 30, format: "A4+", quantityMode: "sheets", quantity: 92 });
    expect(stickerCopiesStrFromLineData(single)).toBe(String(single.sheetsUsed));
    expect(stickerDraftFromLineData(single)?.packBySheets).toBeUndefined();
  });
});

