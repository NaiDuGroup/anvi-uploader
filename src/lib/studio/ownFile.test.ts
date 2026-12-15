import { describe, expect, it } from "vitest";
import { handOwnFileToStudio, ownFileDoc, ownFileForStudio, ownFileOpens, ownFileZoneMatches, takeOwnFileForStudio } from "./ownFile";
import { studioSurfaces } from "./surfaces";

const photo = (w: number, h: number) => ({ localId: "p1", naturalW: w, naturalH: h, mime: "image/jpeg" });

describe("ownFileDoc", () => {
  it("a mug: the file over the whole 21 × 9.6 cm area, whatever its shape (order #11605: 1600 × 581)", () => {
    const specs = studioSurfaces("mug", { widthCm: 21, heightCm: 9.6, dpi: 300 });
    const d = ownFileDoc("mug", specs, photo(1600, 581));
    const s = d.surfaces[0]!;
    expect([s.widthMm, s.heightMm]).toEqual([210, 96]);
    expect(specs[0]).toMatchObject({ pxW: 2480, pxH: 1134 });
    expect(s.layers).toHaveLength(1);
    expect(s.layers[0]).toMatchObject({ kind: "image", x: 0, y: 0, w: 210, h: 96, rotation: 0, crop: { zoom: 1, ox: 0, oy: 0 }, src: { localId: "p1" } });
    // «cover»: filled, the customer chooses «whole» on the next step if wanted.
    expect((s.layers[0] as { fit?: string }).fit).toBeUndefined();
  });

  it("a thermos: a wide picture lies along the band, a tall one stands", () => {
    const specs = studioSurfaces("thermos", { widthCm: 17, heightCm: 2.5, dpi: 300 });
    const along = ownFileDoc("thermos", specs, photo(1700, 250)).surfaces[0]!;
    expect(along.widthMm).toBeGreaterThan(along.heightMm);
    const across = ownFileDoc("thermos", specs, photo(250, 1700)).surfaces[0]!;
    expect(across.heightMm).toBeGreaterThan(across.widthMm);
    expect(across.layers[0]).toMatchObject({ x: 0, y: 0, w: across.widthMm, h: across.heightMm });
  });
});

describe("own file hand-off (product page → Studio)", () => {
  const file = { name: "a.jpg" } as unknown as File;

  it("is taken once, by the same product only", () => {
    handOwnFileToStudio("mug", "cana", file, null, 1000);
    expect(takeOwnFileForStudio("mug", "other", 1000)).toBeNull();
    expect(takeOwnFileForStudio("mug", "cana", 2000)).toEqual({ file, layoutCm: null });
    expect(takeOwnFileForStudio("mug", "cana", 2000)).toBeNull();
  });

  it("is dropped after ten minutes", () => {
    handOwnFileToStudio("thermos", "t", file, null, 0);
    expect(takeOwnFileForStudio("thermos", "t", 11 * 60 * 1000)).toBeNull();
  });
});

describe("ownFileOpens", () => {
  it("pictures the Studio reads and PDFs, up to 40 MB", () => {
    expect(ownFileOpens({ type: "image/jpeg", name: "a.jpg", size: 1000 })).toBe(true);
    expect(ownFileOpens({ type: "", name: "a.PDF", size: 1000 })).toBe(true);
    expect(ownFileOpens({ type: "image/tiff", name: "a.tif", size: 1000 })).toBe(false);
    expect(ownFileOpens({ type: "image/svg+xml", name: "a.svg", size: 1000 })).toBe(false);
    expect(ownFileOpens({ type: "image/png", name: "a.png", size: 41 * 1024 * 1024 })).toBe(false);
  });

  it("a phone's «.jpg» without a type opens, with the type filled in; an unknown type does not", () => {
    expect(ownFileOpens({ type: "", name: "IMG_0001.JPG", size: 1000 })).toBe(true);
    expect(ownFileOpens({ type: "", name: "IMG_0001.heic", size: 1000 })).toBe(false);
    expect(ownFileOpens({ type: "", name: "IMG_0001", size: 1000 })).toBe(false);
    const fixed = ownFileForStudio(new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "" }));
    expect(fixed?.type).toBe("image/jpeg");
    expect(fixed?.name).toBe("photo.jpg");
    expect(ownFileForStudio(new File([new Uint8Array([1])], "logo.svg", { type: "image/svg+xml" }))).toBeNull();
  });
});

describe("the Studio's zone is the product page's size (`variant.layoutCm`)", () => {
  it("mug / notebook / pen: the Studio's print area from the same card as `catalogLayoutCm`", async () => {
    const { catalogLayoutCm } = await import("@/lib/storefront/catalogConfig");
    const { parseMugAttributes } = await import("@/lib/mug/mugVariantAttributes");
    const { parseNotebookAttributes } = await import("@/lib/notebook/notebookVariantAttributes");
    const { parsePenAttributes } = await import("@/lib/pen/penVariantAttributes");
    const { printOfItem } = await import("./surfaces");
    const parse = { mug: parseMugAttributes, notebook: parseNotebookAttributes, pen: parsePenAttributes } as const;
    const cards: Record<string, unknown>[] = [{}, { printWidthCm: 19.5, printHeightCm: 8.2, printDpi: 300 }, { printWidthCm: "5", printHeightCm: "0.6" }, { printWidthCm: 14.5, printHeightCm: 21 }];
    for (const kind of ["mug", "notebook", "pen"] as const) {
      for (const card of cards) {
        const spec = studioSurfaces(kind, printOfItem(kind, parse[kind](card)))[0]!;
        const page = catalogLayoutCm(kind, card);
        expect(page, `${kind} ${JSON.stringify(card)}`).not.toBeNull();
        expect(ownFileZoneMatches(page, spec), `${kind} ${JSON.stringify(card)}: ${JSON.stringify(page)} vs ${spec.widthMm}×${spec.heightMm}`).toBe(true);
      }
    }
  });

  it("another size is told apart; turned is the same; no page size is no question", () => {
    expect(ownFileZoneMatches({ widthCm: 21, heightCm: 9.6 }, { widthMm: 210, heightMm: 96 })).toBe(true);
    expect(ownFileZoneMatches({ widthCm: 2.5, heightCm: 17 }, { widthMm: 170, heightMm: 25 })).toBe(true);
    expect(ownFileZoneMatches({ widthCm: 20, heightCm: 9 }, { widthMm: 210, heightMm: 96 })).toBe(false);
    expect(ownFileZoneMatches(null, { widthMm: 210, heightMm: 96 })).toBe(true);
  });
});
