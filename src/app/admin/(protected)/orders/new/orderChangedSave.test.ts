import { describe, expect, it } from "vitest";
import type { AdminOrderUpdateLineInput } from "@/lib/validations";
import { orderEditEn } from "@/lib/i18n/orderEdit/en";
import { orderEditRo } from "@/lib/i18n/orderEdit/ro";
import { orderEditRu } from "@/lib/i18n/orderEdit/ru";
import { orderChangedSaveError, restoreGoneFiles, type LoadedOrderFile } from "./orderChangedSave";
import { changedAtText } from "./OrderChangedDialog";

const loaded = new Map<string, LoadedOrderFile>([
  ["f1", { id: "f1", fileName: "old.png", fileUrl: "uploads/old.png", copies: 2, color: "color", paperType: "A4", pageCount: 3 }],
  ["f2", { id: "f2", fileName: "s.png", fileUrl: "uploads/s.png", copies: 7, color: "bw", paperType: null, stickerWidthMm: 30, stickerHeightMm: 40 }],
  ["f3", { id: "f3", fileName: "no-key.png", copies: 1, color: "color", paperType: null }],
]);
const lines = (...files: AdminOrderUpdateLineInput["files"]): AdminOrderUpdateLineInput[] => [{ productType: "mug", files }];

describe("restoreGoneFiles", () => {
  it("leaves files the order still has, and new ones, as they are", () => {
    const input = lines({ fileId: "f1", copies: 5 }, { fileName: "new.png", fileUrl: "uploads/new.png", copies: 1, color: "color" });
    expect(restoreGoneFiles(input, loaded, new Set(["f1"]))).toEqual(input);
  });

  it("a file replaced meanwhile goes as a new one with the stored key and the settings of the form", () => {
    const [line] = restoreGoneFiles(lines({ fileId: "f1", copies: 5 }, { fileId: "f2" }), loaded, new Set());
    expect(line!.files).toEqual([
      { fileName: "old.png", fileUrl: "uploads/old.png", copies: 5, color: "color", paperType: "A4", pageCount: 3, stickerSize: undefined },
      { fileName: "s.png", fileUrl: "uploads/s.png", copies: 7, color: "bw", paperType: undefined, pageCount: undefined, stickerSize: { widthMm: 30, heightMm: 40 } },
    ]);
  });

  it("an unknown file stays an id: the server says the files changed", () => {
    const input = lines({ fileId: "f3" }, { fileId: "f8" });
    expect(restoreGoneFiles(input, loaded, new Set())).toEqual(input);
  });
});

describe("the refusal", () => {
  it("is recognised by its code only", () => {
    expect(orderChangedSaveError({ code: "order_merged" })).toBeNull();
    expect(orderChangedSaveError(null)).toBeNull();
    expect(orderChangedSaveError({ code: "order_changed" })!.body).toMatchObject({ changedBy: { who: "unknown" }, changedAt: null });
  });

  it("time: today without the date, by Chișinău", () => {
    const now = new Date("2026-12-31T10:00:00Z");
    expect(changedAtText("2026-12-31T09:05:00Z", now)).toBe("11:05");
    expect(changedAtText("2026-12-30T22:30:00Z", now)).toBe("00:30");
    expect(changedAtText("2026-12-30T12:20:00Z", now)).toBe("30.12, 14:20");
    expect(changedAtText(null, now)).toBeNull();
    expect(changedAtText("nonsense", now)).toBeNull();
  });

  it("texts name the staff, the dealer's company, and never leave a hole", () => {
    expect(orderEditRu.changedBy({ who: "staff", name: "Анна" }, "14:20")).toBe("Анна изменил(а) заказ (14:20).");
    expect(orderEditRu.changedBy({ who: "studio" }, "14:20")).toBe("Студия изменила заказ (14:20).");
    for (const t of [orderEditRu, orderEditRo, orderEditEn]) {
      for (const who of ["self", "studio", "cabinet", "unknown", "dealer", "client"] as const) {
        const text = t.changedBy({ who }, null);
        expect(text).not.toMatch(/undefined|null| {2}/);
        expect(text.endsWith(".")).toBe(true);
      }
    }
  });
});
