import { describe, expect, it } from "vitest";
import { ownFileProblem, studioOnlyEditor } from "./designLine";

const layout = { templateId: "photo-text", text: "", fontFamily: "Inter", textColor: "#000", backgroundColor: "#fff", photoUrls: [], photoSettings: [] };
const oldEditor = { editor: "mug" as const, layout };
const studio = (editor: "mug" | "thermos" | "mousepad" | "puzzle", approved = true) => ({
  editor,
  layout: { ...layout, templateId: "studio:foto" },
  ...(approved ? { studio: { v: 1 as const, docId: "d1", approvedAt: "2026-12-15T10:00:00.000Z", checks: [] } } : {}),
});

describe("studioOnlyEditor", () => {
  it("mug / notebook / pen lines by their kind, UV items by their product's Studio kind", () => {
    expect(studioOnlyEditor("mug")).toBe("mug");
    expect(studioOnlyEditor("notebook")).toBe("notebook");
    expect(studioOnlyEditor("pen")).toBe("pen");
    expect(studioOnlyEditor("uv", "thermos")).toBe("thermos");
    expect(studioOnlyEditor("uv", "pen")).toBe("pen");
    expect(studioOnlyEditor("uv", null)).toBeNull();
    // Cushions and puzzles keep their own upload.
    expect(studioOnlyEditor("sublimation", "pillow")).toBeNull();
    // A mouse pad's design is measured as a mug's is.
    expect(studioOnlyEditor("sublimation", "mousepad")).toBe("mousepad");
    expect(studioOnlyEditor("uv", "mousepad")).toBeNull();
    expect(studioOnlyEditor("sheetShop")).toBeNull();
  });
});

describe("ownFileProblem (a design skips the size check, so it must be real)", () => {
  it("passes an approved Studio design and an old-editor design of the line's own kind; no design is not its business", () => {
    expect(ownFileProblem({ editor: "mug", quoteKind: "mug", design: studio("mug") })).toBeNull();
    expect(ownFileProblem({ editor: "mug", quoteKind: "mug", design: oldEditor })).toBeNull();
    expect(ownFileProblem({ editor: "thermos", quoteKind: "uv", design: studio("thermos") })).toBeNull();
    expect(ownFileProblem({ editor: "mug", quoteKind: "mug" })).toBeNull();
    expect(ownFileProblem({ editor: null, quoteKind: "sheetShop", design: oldEditor })).toBeNull();
  });

  it("refuses a made-up design: another kind, a Studio one never approved, an old-editor one on a UV item", () => {
    expect(ownFileProblem({ editor: "mug", quoteKind: "mug", design: { ...oldEditor, editor: "pen" as const } })).toBe("own_file_needs_design");
    expect(ownFileProblem({ editor: "mug", quoteKind: "mug", design: studio("mug", false) })).toBe("own_file_needs_design");
    expect(ownFileProblem({ editor: "thermos", quoteKind: "uv", design: { ...oldEditor, editor: "thermos" as const } })).toBe("own_file_needs_design");
    expect(ownFileProblem({ editor: "mug", quoteKind: "uv", design: oldEditor })).toBe("own_file_needs_design");
    expect(ownFileProblem({ editor: "mousepad", quoteKind: "sublimation", design: studio("mousepad") })).toBeNull();
    expect(ownFileProblem({ editor: "mousepad", quoteKind: "sublimation", design: { ...oldEditor, editor: "mousepad" as const } })).toBe("own_file_needs_design");
    expect(ownFileProblem({ editor: "mousepad", quoteKind: "sublimation", design: studio("puzzle") })).toBe("own_file_needs_design");
  });
});
