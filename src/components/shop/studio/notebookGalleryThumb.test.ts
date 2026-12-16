import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { registerCardFonts, nodeAssets } from "@/lib/studio/cardTestKit";
import { contrastRatio } from "@/lib/studio/contrast";
import type { StudioTextLayer } from "@/lib/studio/document";
import { studioSurfaces } from "@/lib/studio/surfaces";
import { instantiateStudioTemplate, studioTemplateById } from "@/lib/studio/templates";
import { NOTEBOOK_SHEET, drawProductPicture, galleryInkColor, galleryLook, type StudioProductLook } from "./StudioProductPicture";

/** Owner 2026-12-16: notebook gallery thumbnails on a light sheet, never filled with the cover colour. */
const RED = "#9b1c2c";
const BLACK = "#1b1b1b";
const specs = studioSurfaces("notebook");
const nbLook = (color: string): StudioProductLook => ({ kind: "notebook", mug: null, color, key: `notebook:${color}` });

function thumb(id: string, cover: string, inGallery: boolean): Canvas {
  registerCardFonts();
  const ink: string | null = inGallery ? galleryInkColor("notebook", cover) : cover;
  const doc = instantiateStudioTemplate(studioTemplateById(id)!, "notebook", specs, "ru", { name: "Анна Мария" }, ink);
  const out = createCanvas(200, 250);
  const scratch = createCanvas(10, 10);
  const look: StudioProductLook = inGallery ? galleryLook(nbLook(cover)) : nbLook(cover);
  drawProductPicture(out as unknown as HTMLCanvasElement, 200, 250, doc, specs[0]!, nodeAssets, look, scratch as unknown as HTMLCanvasElement, "#f3f1ee");
  return out;
}
const px = (c: Canvas, x: number, y: number): string => {
  const d = c.getContext("2d").getImageData(x, y, 1, 1).data;
  return `#${[d[0], d[1], d[2]].map((v) => v!.toString(16).padStart(2, "0")).join("")}`;
};

describe("notebook gallery thumbnails", () => {
  it("do not paint the cover colour: a white sheet on red and black notebooks", () => {
    for (const cover of [RED, BLACK]) {
      // Near the top-left corner of the cover (it fills 84 % × 88 % of the picture).
      const c = thumb("nb-signature", cover, true);
      expect(px(c, 30, 40), cover).toBe(NOTEBOOK_SHEET);
      expect(px(c, 170, 220), cover).toBe(NOTEBOOK_SHEET);
    }
  });

  it("the same picture whatever the cover colour (one cache key)", () => {
    expect(galleryLook(nbLook(RED)).key).toBe(galleryLook(nbLook(BLACK)).key);
    expect(thumb("nb-monogram", RED, true).toBuffer("image/png").equals(thumb("nb-monogram", BLACK, true).toBuffer("image/png"))).toBe(true);
  });

  it("inks are picked for a light cover: dark, readable text", () => {
    for (const id of ["nb-signature", "nb-profession", "nb-monogram"]) {
      const doc = instantiateStudioTemplate(studioTemplateById(id)!, "notebook", specs, "ru", { name: "Анна Мария" }, galleryInkColor("notebook", BLACK));
      for (const l of doc.surfaces[0]!.layers.filter((x): x is StudioTextLayer => x.kind === "text")) expect(contrastRatio(l.color, NOTEBOOK_SHEET), `${id} ${l.color}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("empty photo spots are marked light grey", () => {
    const c = thumb("nb-photo-title", BLACK, true);
    const d = c.getContext("2d").getImageData(0, 0, 200, 250).data;
    let grey = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] === 0xe8 && d[i + 1] === 0xec && d[i + 2] === 0xf2) grey++;
    expect(grey).toBeGreaterThan(500);
  });

  it("outside the gallery the cover keeps its colour; other products are untouched", () => {
    expect(px(thumb("nb-signature", RED, false), 30, 40)).toBe(RED);
    const pen: StudioProductLook = { kind: "pen", mug: null, color: RED, key: "pen:pen:" + RED };
    expect(galleryLook(pen)).toBe(pen);
    expect(galleryInkColor("mug", RED)).toBe(RED);
    expect(galleryInkColor("thermos", null)).toBeNull();
  });
});
