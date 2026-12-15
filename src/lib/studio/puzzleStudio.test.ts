import { describe, expect, it } from "vitest";
import { generatedLayoutOfKey } from "@/lib/files/generatedLayoutName";
import { addLayer, emptyStudioDoc, parseStudioDoc, type StudioDoc, type StudioImageLayer } from "./document";
import { pillowToFormat } from "./pillowFormat";
import { PUZZLE_PIECES, puzzleGrid } from "./puzzleMockup";
import { evaluateStudioQuality, photoDpiNorm } from "./quality";
import {
  PUZZLE_SAFE_INSIDE_MM,
  docSurfaceBases,
  initialSurfaceBases,
  puzzleBleedSpecs,
  puzzleFormatOf,
  puzzleSpecs,
  specsForDoc,
  studioSurfaces,
} from "./surfaces";
import { SQUARE_TEMPLATES } from "./squareTemplates";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor } from "./templates";

/** The PROMO card: print file 29,6 × 41,1 cm (kept upright on the card), 3 mm bleed. */
const card = puzzleBleedSpecs(studioSurfaces("puzzle", { widthCm: 29.6, heightCm: 41.1, dpi: 300 }), 3);
const tall = puzzleSpecs(card, "tall");
const photo = (w: number, h: number, mmW = 411, mmH = 296): StudioImageLayer => ({ id: "p", kind: "image", x: 0, y: 0, w: mmW, h: mmH, rotation: 0, src: { localId: "a", naturalW: w, naturalH: h }, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });
const withPhoto = (w: number, h: number): StudioDoc => addLayer(emptyStudioDoc("puzzle", initialSurfaceBases(card)), "front", photo(w, h));
const levels = (d: StudioDoc, specs = card) => evaluateStudioQuality(d, specs).map((i) => `${i.level}:${i.code}`);

describe("puzzle surface", () => {
  it("is one print file, lying by default, whichever way the card keeps it", () => {
    expect(card).toHaveLength(1);
    expect(card[0]).toMatchObject({ id: "front", widthMm: 411, heightMm: 296, pxW: 4854, pxH: 3496, dpi: 300, bleedMm: 3, safeMm: 3 + PUZZLE_SAFE_INSIDE_MM, bleedShade: true });
    expect(studioSurfaces("puzzle", { widthCm: 41.1, heightCm: 29.6, dpi: 300 })[0]).toMatchObject({ widthMm: 411, heightMm: 296 });
    expect(puzzleFormatOf(card[0])).toBe("wide");
    expect(tall[0]).toMatchObject({ widthMm: 296, heightMm: 411, pxW: 3496, pxH: 4854 });
    expect(puzzleFormatOf(tall[0])).toBe("tall");
    expect(puzzleSpecs(tall, "wide")).toEqual(card);
    // Another card's bleed (5 mm on the old formats) follows the card.
    expect(puzzleBleedSpecs(card, 5)[0]).toMatchObject({ bleedMm: 5, safeMm: 5 + PUZZLE_SAFE_INSIDE_MM });
    expect(puzzleBleedSpecs(card, null)).toEqual(card);
  });

  it("an upright design stays upright when opened again and for its print file", () => {
    const up = pillowToFormat(instantiateStudioTemplate(studioTemplateById("sq-photo")!, "puzzle", card, "ro"), tall);
    expect(docSurfaceBases(up, card).map((s) => [s.widthMm, s.heightMm])).toEqual([[296, 411]]);
    expect(specsForDoc(card, up)[0]).toMatchObject({ pxW: 3496, pxH: 4854 });
    expect(parseStudioDoc(JSON.parse(JSON.stringify(up)))).not.toBeNull();
  });
});

describe("puzzle templates: the cushion's, shared out over the print file", () => {
  it("offers them all, New Year ones too", () => {
    expect(studioTemplatesFor("puzzle").map((t) => t.id)).toEqual(SQUARE_TEMPLATES.map((t) => t.id));
    expect(studioTemplatesFor("puzzle", { occasion: "xmas" }).length).toBeGreaterThan(1);
  });

  it("a full photo fills the whole file either way round; nothing leaves it; there and back changes nothing", () => {
    for (const specs of [card, tall]) {
      const [W, H] = [specs[0]!.widthMm, specs[0]!.heightMm];
      const full = instantiateStudioTemplate(studioTemplateById("sq-photo")!, "puzzle", specs, "ro").surfaces[0]!;
      expect([full.widthMm, full.heightMm]).toEqual([W, H]);
      expect([full.layers[0]!.x, full.layers[0]!.y, full.layers[0]!.w, full.layers[0]!.h].map(Math.round)).toEqual([0, 0, W, H]);
      for (const t of SQUARE_TEMPLATES) {
        const d = instantiateStudioTemplate(t, "puzzle", specs, "ru");
        for (const l of d.surfaces[0]!.layers) expect([l.x >= -1, l.y >= -1, l.x + l.w <= W + 1, l.y + l.h <= H + 1], `${t.id} ${l.kind}`).toEqual([true, true, true, true]);
      }
    }
    for (const t of SQUARE_TEMPLATES) {
      const wide = instantiateStudioTemplate(t, "puzzle", card, "ru");
      const home = pillowToFormat(pillowToFormat(wide, tall), card);
      home.surfaces[0]!.layers.forEach((l, i) => {
        const was = wide.surfaces[0]!.layers[i]!;
        for (const k of ["x", "y", "w", "h"] as const) expect(l[k], `${t.id} ${k}`).toBeCloseTo(was[k], 6);
      });
    }
  });
});

describe("puzzle checks: a photo judged at 150 dpi on 41 cm", () => {
  it("a phone photo passes, a messenger one is warned about, a tiny one is stopped", () => {
    expect(photoDpiNorm("puzzle", 300)).toBe(150);
    expect(levels(withPhoto(4032, 3024))).toEqual([]);
    expect(levels(withPhoto(1600, 1200))).toEqual(["yellow:photoDpi"]);
    expect(levels(withPhoto(480, 360))).toEqual(["red:photoDpi"]);
  });

  it("an empty photo spot stops the order, the sample texts of a template print as they are", () => {
    const empty = instantiateStudioTemplate(studioTemplateById("sq-photo")!, "puzzle", card, "ro");
    expect(levels(empty)).toContain("red:photoEmpty");
    const named = instantiateStudioTemplate(studioTemplateById("sq-photo-names")!, "puzzle", card, "ro");
    expect(levels(named).filter((x) => x.startsWith("red:") && x !== "red:photoEmpty")).toEqual([]);
  });

  it("a text in the band past the edge of the puzzle is pointed out", () => {
    const d = addLayer(withPhoto(4032, 3024), "front", { id: "t", kind: "text", x: 1, y: 140, w: 80, h: 12, rotation: 0, text: "Ana", fontFamily: "Montserrat", bold: true, sizePt: 24, color: "#ffffff", align: "left", lineHeight: 1.2 });
    expect(levels(d).some((x) => x.endsWith(":safeZone") || x.endsWith(":trim"))).toBe(true);
  });
});

describe("drawn puzzle and its print file name", () => {
  it("about 300 pieces close to square, either way round", () => {
    expect(puzzleGrid(405, 290)).toEqual({ cols: 20, rows: 15 });
    expect(puzzleGrid(290, 405)).toEqual({ cols: 15, rows: 20 });
    expect(PUZZLE_PIECES).toBe(300);
    expect(puzzleGrid(0, 10)).toEqual({ cols: 1, rows: 1 });
  });

  it("the Studio's print file is recognised and renamed after the order like the others", () => {
    expect(generatedLayoutOfKey("shop-orders/1797349822291-Jy_X36e4-puzzle-layout-1797349822269.png")).toEqual({ kind: "puzzle", side: null, originalName: "puzzle-layout-1797349822269.png" });
    expect(generatedLayoutOfKey("uploads/1797349822291-Jy_X36e4-puzzle-studio-photo-1797349822269.jpg")).toBeNull();
  });
});
