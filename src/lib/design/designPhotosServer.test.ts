import { beforeEach, describe, expect, it, vi } from "vitest";

const stored = new Set<string>();
const copyObject = vi.fn(async (src: string, dest: string) => {
  if (src.includes("boom")) throw new Error("R2 down");
  if (!stored.has(src)) return false;
  stored.add(dest);
  return true;
});
vi.mock("@/lib/r2", () => ({
  isLocalObjectStorage: () => false,
  getObjectMeta: async (key: string) => (stored.has(key) ? { contentType: "image/jpeg", size: 1 } : null),
  copyObject: (src: string, dest: string) => copyObject(src, dest),
}));
vi.mock("@/lib/local-storage", () => ({ readLocalFile: vi.fn(), saveLocalFile: vi.fn() }));

const { persistDesignPhotos } = await import("./designPhotosServer");
const { createImageElement } = await import("./defaults");
const { emptyDesignDoc } = await import("./doc");

const canvas = { width: 100, height: 100 };
const live = "uploads/1765000000000-aaaaaaaa-live.jpg";
const copied = "uploads/1765000000001-bbbbbbbb-copied.jpg";
const gone = "uploads/1765000000002-cccccccc-gone.jpg";
const broken = "uploads/1765000000003-dddddddd-boom.jpg";

describe("persistDesignPhotos", () => {
  beforeEach(() => {
    stored.clear();
    copyObject.mockClear();
    stored.add(live);
    stored.add("designs/photos/1765000000001-bbbbbbbb-copied.jpg");
  });

  it("copies live uploads, reuses earlier copies, leaves missing / failing ones as they are", async () => {
    const doc = {
      ...emptyDesignDoc(),
      elements: [live, copied, gone, broken, "catalog/design-assets/x.png"].map((k) =>
        createImageElement(canvas, k, k.startsWith("catalog/") ? "asset" : "upload"),
      ),
    };
    const { doc: next, moves } = await persistDesignPhotos(doc);
    expect(moves.map((m) => m.status)).toEqual(["copied", "reused", "missing", "error"]);
    expect(next.elements.map((e) => (e as { fileKey: string }).fileKey)).toEqual([
      "designs/photos/1765000000000-aaaaaaaa-live.jpg",
      "designs/photos/1765000000001-bbbbbbbb-copied.jpg",
      gone,
      broken,
      "catalog/design-assets/x.png",
    ]);
    expect(copyObject).toHaveBeenCalledTimes(3); // not for the reused one
    expect(stored.has("designs/photos/1765000000000-aaaaaaaa-live.jpg")).toBe(true);
  });

  it("is a no-op without uploads/ photos (no storage calls)", async () => {
    const doc = emptyDesignDoc();
    const res = await persistDesignPhotos(doc);
    expect(res.doc).toBe(doc);
    expect(res.moves).toEqual([]);
    expect(copyObject).not.toHaveBeenCalled();
  });
});
