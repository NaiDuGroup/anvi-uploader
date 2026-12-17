import { describe, expect, it } from "vitest";
import { generatedLayoutOfKey } from "@/lib/files/generatedLayoutName";
import { addLayer, emptyStudioDoc, parseStudioDoc, type StudioDoc, type StudioImageLayer } from "./document";
import { pillowToFormat, puzzleIntoSafe, puzzleToSize } from "./pillowFormat";
import { HEART_AREA, HEART_CUBICS, HEART_DIP_Y, boxInsideHeart, heartPolygon, heartSvgPath, insideHeart, isPuzzleShape, traceHeart } from "@/lib/puzzle/puzzleShape";
import { puzzleFormatLabel } from "@/lib/puzzle/puzzleFormats";
import { PUZZLE_PIECES, puzzleGrid } from "./puzzleMockup";
import { evaluateStudioQuality, photoDpiNorm } from "./quality";
import {
  PUZZLE_SAFE_INSIDE_MM,
  docSurfaceBases,
  initialSurfaceBases,
  puzzleBleedSpecs,
  puzzleCanTurn,
  puzzleFormatOf,
  puzzleFormatSpecs,
  puzzleSpecs,
  specsForDoc,
  studioSurfaces,
  type StudioSurfaceSpec,
} from "./surfaces";
import { SQUARE_TEMPLATES } from "./squareTemplates";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor } from "./templates";
import { puzzleToFormat, setSlotText } from "./personalise";
import { fitDocTexts, heartTextBandWidth, type MeasureText } from "./textFit";
import { ptToMm, type StudioTextLayer } from "./document";

/** The PROMO card: print file 29,6 × 41,1 cm (kept upright on the card), 3 mm bleed. */
const card = puzzleBleedSpecs(studioSurfaces("puzzle", { widthCm: 29.6, heightCm: 41.1, dpi: 300 }), 3);
const tall = puzzleSpecs(card, "tall");
const photo = (w: number, h: number, mmW = 411, mmH = 296): StudioImageLayer => ({ id: "p", kind: "image", x: 0, y: 0, w: mmW, h: mmH, rotation: 0, src: { localId: "a", naturalW: w, naturalH: h }, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });
const withPhoto = (w: number, h: number): StudioDoc => addLayer(emptyStudioDoc("puzzle", initialSurfaceBases(card)), "front", photo(w, h));
/** The heart: 24,6 × 20,6 cm, 3 mm bleed, 52 pieces. The magnetic one: 19,5 × 28,5 cm, 5 mm bleed, 126 pieces. */
const heart = puzzleFormatSpecs(studioSurfaces("puzzle", { widthCm: 24.6, heightCm: 20.6, dpi: 300 }), { bleedMm: 3, pieces: 52, shape: "heart" });
const magnet = puzzleFormatSpecs(studioSurfaces("puzzle", { widthCm: 19.5, heightCm: 28.5, dpi: 300 }), { bleedMm: 5, pieces: 126 });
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
    expect(studioTemplatesFor("puzzle").map((t) => t.id)).toEqual(SQUARE_TEMPLATES.filter((t) => t.layouts.square).map((t) => t.id));
    expect(studioTemplatesFor("pillow").map((t) => t.id)).toEqual(studioTemplatesFor("puzzle").map((t) => t.id));
    expect(studioTemplatesFor("puzzle", { occasion: "xmas" }).length).toBeGreaterThan(1);
  });

  it("a full photo fills the whole file either way round; nothing leaves it; there and back changes nothing", () => {
    for (const specs of [card, tall]) {
      const [W, H] = [specs[0]!.widthMm, specs[0]!.heightMm];
      const full = instantiateStudioTemplate(studioTemplateById("sq-photo")!, "puzzle", specs, "ro").surfaces[0]!;
      expect([full.widthMm, full.heightMm]).toEqual([W, H]);
      expect([full.layers[0]!.x, full.layers[0]!.y, full.layers[0]!.w, full.layers[0]!.h].map(Math.round)).toEqual([0, 0, W, H]);
      for (const t of studioTemplatesFor("puzzle")) {
        const d = instantiateStudioTemplate(t, "puzzle", specs, "ru");
        for (const l of d.surfaces[0]!.layers) expect([l.x >= -1, l.y >= -1, l.x + l.w <= W + 1, l.y + l.h <= H + 1], `${t.id} ${l.kind}`).toEqual([true, true, true, true]);
      }
    }
    for (const t of studioTemplatesFor("puzzle")) {
      const wide = instantiateStudioTemplate(t, "puzzle", card, "ru");
      const home = pillowToFormat(pillowToFormat(wide, tall), card);
      home.surfaces[0]!.layers.forEach((l, i) => {
        const was = wide.surfaces[0]!.layers[i]!;
        for (const k of ["x", "y", "w", "h"] as const) expect(l[k], `${t.id} ${k}`).toBeCloseTo(was[k], 6);
      });
    }
  });
});

describe("every template on every puzzle format, either way round: nothing cut or near the cut", () => {
  const FORMATS = { classic: card, "classic upright": tall, magnetic: magnet, "magnetic upright": puzzleSpecs(magnet, "tall") } as const;
  const placed = (d: StudioDoc, specs: readonly StudioSurfaceSpec[]) =>
    evaluateStudioQuality(d, specs).filter((i) => !["photoEmpty", "designEmpty", "textPlaceholder"].includes(i.code)).map((i) => `${i.level}:${i.code}`);

  it("each opens clean in ro, ru and en (the heart has its own test above)", () => {
    for (const [name, specs] of Object.entries(FORMATS)) {
      for (const t of studioTemplatesFor("puzzle")) {
        for (const lang of ["ro", "ru", "en"] as const) expect(placed(instantiateStudioTemplate(t, "puzzle", specs, lang), specs), `${t.id} ${name} ${lang}`).toEqual([]);
      }
    }
  });

  it("the classic layouts already fit and are not shrunk; the magnetic ones are pulled in, keeping a full photo full", () => {
    for (const specs of [card, tall]) {
      for (const t of studioTemplatesFor("puzzle")) {
        const d = instantiateStudioTemplate(t, "puzzle", specs, "ru");
        expect(puzzleIntoSafe(d, specs), t.id).toBe(d);
      }
    }
    const full = instantiateStudioTemplate(studioTemplateById("sq-photo")!, "puzzle", magnet, "ru").surfaces[0]!.layers[0]!;
    expect([full.x, full.y, full.w, full.h].map(Math.round)).toEqual([0, 0, 285, 195]);
    // The 4-photo collage keeps its grid, smaller, inside the 10 mm safe line.
    const grid = instantiateStudioTemplate(studioTemplateById("sq-collage-4")!, "puzzle", magnet, "ru").surfaces[0]!.layers;
    for (const l of grid) expect([l.x >= 10, l.y >= 10, l.x + l.w <= 275, l.y + l.h <= 185], l.id).toEqual([true, true, true, true]);
  });

  it("a template design turned on the magnetic card stays inside its safe line", () => {
    for (const t of studioTemplatesFor("puzzle")) {
      const lying = instantiateStudioTemplate(t, "puzzle", magnet, "ru");
      const up = puzzleSpecs(magnet, "tall");
      expect(placed(puzzleIntoSafe(pillowToFormat(lying, up), up), up), t.id).toEqual([]);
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

describe("puzzle formats: the heart and the magnetic one", () => {
  it("each format has its print file, bleed, pieces and shape; the heart never stands upright", () => {
    expect(heart[0]).toMatchObject({ widthMm: 246, heightMm: 206, pxW: 2906, pxH: 2433, bleedMm: 3, safeMm: 8, pieces: 52, shape: "heart", bleedShade: true });
    expect(puzzleCanTurn(heart[0])).toBe(false);
    expect(puzzleSpecs(heart, "tall")).toEqual(heart);
    expect(puzzleFormatOf(heart[0])).toBe("wide");
    expect(magnet[0]).toMatchObject({ widthMm: 285, heightMm: 195, bleedMm: 5, safeMm: 10, pieces: 126 });
    expect(magnet[0]!.shape).toBeUndefined();
    expect(puzzleCanTurn(magnet[0])).toBe(true);
    expect(puzzleSpecs(magnet, "tall")[0]).toMatchObject({ widthMm: 195, heightMm: 285, pieces: 126 });
    // Another format drops the pieces and shape of the one before.
    expect(puzzleFormatSpecs(heart, { bleedMm: 3 })[0]).not.toHaveProperty("shape");
    expect(puzzleFormatSpecs(heart, { bleedMm: 3 })[0]).not.toHaveProperty("pieces");
  });

  it("a design moves to another format: a full photo still fills the new file, a text keeps its place and shrinks with it", () => {
    const text = { id: "t", kind: "text" as const, x: 155, y: 120, w: 100, h: 20, rotation: 0, text: "Ana", fontFamily: "Montserrat", bold: true, sizePt: 40, color: "#ffffff", align: "center" as const, lineHeight: 1.2 };
    const d = addLayer(withPhoto(4032, 3024), "front", text);
    const onHeart = puzzleToSize(d, heart);
    const s = onHeart.surfaces[0]!;
    expect([s.widthMm, s.heightMm, s.bleedMm, s.safeMm]).toEqual([246, 206, 3, 8]);
    const [p, t] = s.layers;
    expect([p!.x, p!.y, p!.w, p!.h].map((n) => Math.round(n))).toEqual([0, 0, 246, 206]);
    const k = Math.min(246 / 411, 206 / 296);
    expect(t!.w).toBeCloseTo(100 * k, 6);
    expect((t as typeof text).sizePt).toBeCloseTo(40 * k, 6);
    // Its middle where it was, in proportion.
    expect((t!.x + t!.w / 2) / 246).toBeCloseTo(205 / 411, 2);
    expect((t!.y + t!.h / 2) / 206).toBeCloseTo(130 / 296, 2);
    // Upright A3 → magnetic upright: the photo fills it too.
    const up = puzzleToSize(pillowToFormat(withPhoto(3024, 4032), tall), puzzleSpecs(magnet, "tall"));
    expect([up.surfaces[0]!.widthMm, up.surfaces[0]!.heightMm]).toEqual([195, 285]);
    expect(up.surfaces[0]!.layers[0]!.h).toBeCloseTo(285, 6);
    // The same size: nothing changes.
    expect(puzzleToSize(d, card)).toEqual(d);
  });

  it("an upright design on the heart lies again (its file only lies)", () => {
    const up = pillowToFormat(withPhoto(3024, 4032), tall);
    expect(specsForDoc(heart, up)[0]).toMatchObject({ widthMm: 246, heightMm: 206 });
    expect(docSurfaceBases(up, heart).map((x) => [x.widthMm, x.heightMm])).toEqual([[246, 206]]);
  });

  it("the heart's checks: a photo over it all is fine, a text in a corner of the file is out of the heart", () => {
    const d = addLayer(emptyStudioDoc("puzzle", initialSurfaceBases(heart)), "front", photo(4032, 3024, 246, 206));
    expect(levels(d, heart)).toEqual([]);
    const corner = addLayer(d, "front", { id: "t", kind: "text", x: 6, y: 6, w: 40, h: 12, rotation: 0, text: "Ana", fontFamily: "Montserrat", bold: true, sizePt: 24, color: "#ffffff", align: "left", lineHeight: 1.2 });
    expect(levels(corner, heart)).toContain("red:trim");
    const middle = addLayer(d, "front", { id: "t", kind: "text", x: 98, y: 90, w: 50, h: 16, rotation: 0, text: "Ana", fontFamily: "Montserrat", bold: true, sizePt: 24, color: "#ffffff", align: "center", lineHeight: 1.2 });
    expect(levels(middle, heart).filter((x) => x.endsWith(":trim") || x.endsWith(":safeZone"))).toEqual([]);
    // The same text on the rectangle of the magnetic puzzle (a corner inside the safe band) is fine there.
    const magnetDoc = addLayer(emptyStudioDoc("puzzle", initialSurfaceBases(magnet)), "front", { id: "t", kind: "text", x: 12, y: 12, w: 40, h: 12, rotation: 0, text: "Ana", fontFamily: "Montserrat", bold: true, sizePt: 24, color: "#14213d", align: "left", lineHeight: 1.2 });
    expect(levels(magnetDoc, magnet).filter((x) => x.endsWith(":trim") || x.endsWith(":safeZone"))).toEqual([]);
  });
});

describe("the heart's own templates", () => {
  const onHeart = studioTemplatesFor("puzzle", {}, "heart");
  /** What a template opens with may still ask for photos and words; nothing of it may be cut or near the cut. */
  const placed = (d: StudioDoc) => evaluateStudioQuality(d, heart).filter((i) => !["photoEmpty", "designEmpty", "textPlaceholder"].includes(i.code)).map((i) => `${i.level}:${i.code}`);

  it("every square template has a heart layout, and three are for the heart alone", () => {
    for (const t of studioTemplatesFor("puzzle")) expect(t.layouts.heart, t.id).toBeDefined();
    expect(onHeart.map((t) => t.id)).toEqual([...studioTemplatesFor("puzzle").map((t) => t.id), "heart-photo-names", "heart-two-photos", "heart-love"]);
    // Not on the cushion, nor on the rectangles.
    for (const id of ["heart-photo-names", "heart-two-photos", "heart-love"]) {
      expect(studioTemplatesFor("puzzle").some((t) => t.id === id)).toBe(false);
      expect(studioTemplatesFor("pillow").some((t) => t.id === id)).toBe(false);
    }
  });

  it("each opens on the heart's own file with nothing cut or near the cut, in every language", () => {
    for (const t of onHeart) {
      for (const lang of ["ro", "ru", "en"] as const) {
        const d = instantiateStudioTemplate(t, "puzzle", heart, lang);
        expect([d.surfaces[0]!.widthMm, d.surfaces[0]!.heightMm], t.id).toEqual([246, 206]);
        expect(placed(d), `${t.id} ${lang}`).toEqual([]);
      }
    }
    // The square layout shared out over the heart (what it was before) loses its bottom line to the cut.
    const square = puzzleToSize(instantiateStudioTemplate(studioTemplateById("sq-photo-names")!, "puzzle", card, "ru"), heart);
    expect(placed(square).length).toBeGreaterThan(0);
  });

  it("another format makes a template design again from its template, keeping the photo and the name", () => {
    const named = instantiateStudioTemplate(studioTemplateById("sq-round")!, "puzzle", card, "ru");
    const s0 = named.surfaces[0]!;
    const filled: StudioDoc = {
      ...named,
      surfaces: [{ ...s0, layers: s0.layers.map((l) => (l.kind === "image" ? { ...l, src: { localId: "a", naturalW: 4032, naturalH: 3024 } } : l.kind === "text" ? { ...l, text: "Мария", placeholder: false } : l)) }],
    };
    const toHeart = puzzleToFormat(filled, heart, undefined, "ru");
    const h = toHeart.surfaces[0]!;
    expect([h.widthMm, h.heightMm]).toEqual([246, 206]);
    expect(toHeart.id).toBe(named.id);
    expect(h.layers.find((l) => l.kind === "image")).toMatchObject({ src: { localId: "a" } });
    expect(h.layers.find((l) => l.kind === "text")).toMatchObject({ text: "Мария" });
    // The heart's layout: the name inside the heart, nothing cut.
    expect(placed(toHeart)).toEqual([]);
    const fresh = instantiateStudioTemplate(studioTemplateById("sq-round")!, "puzzle", heart, "ru").surfaces[0]!;
    expect(h.layers.map((l) => Math.round(l.y))).toEqual(fresh.layers.map((l) => Math.round(l.y)));
    // Back to the magnetic one: the square layout again; a design of no template is only shared out.
    const back = puzzleToFormat(toHeart, magnet, "heart", "ru");
    expect(back.surfaces[0]!.layers.find((l) => l.kind === "text")).toMatchObject({ text: "Мария" });
    const free = withPhoto(4032, 3024);
    expect(puzzleToFormat(free, heart, undefined, "ru")).toEqual(puzzleToSize(free, heart));
    // The same layout either way (the magnetic one and the classic share the square one): shared out, inside the safe line.
    expect(puzzleToFormat(filled, magnet, undefined, "ru")).toEqual(puzzleIntoSafe(puzzleToSize(filled, magnet), magnet));
  });

  it("a round photo or a little heart is judged by what it prints, not by its box", () => {
    const base = emptyStudioDoc("puzzle", initialSurfaceBases(heart));
    const round = (x: number, y: number, size: number): StudioImageLayer => ({ ...photo(4032, 3024, size, size), x, y, mask: "circle" });
    // A 150 mm circle in the middle: its lower box corners are past the heart, the circle is not.
    expect(levels(addLayer(base, "front", round(48, 33, 150)), heart).filter((x) => x.endsWith(":safeZone"))).toEqual([]);
    expect(levels(addLayer(base, "front", { ...round(48, 33, 150), mask: "rect" }), heart)).toContain("yellow:safeZone");
    // The same circle at the side crosses the cut.
    expect(levels(addLayer(base, "front", round(0, 33, 150)), heart)).toContain("yellow:safeZone");
  });
});

describe("a long name: it shrinks into its place, and what still sticks out is flagged", () => {
  /** Letters 0.6 of their size wide (as the other studio tests measure). */
  const measure: MeasureText = (l) => {
    const mm = ptToMm(l.sizePt);
    const lines = l.text.split("\n");
    return { w: Math.max(...lines.map((x) => x.length)) * 0.6 * mm + mm * 0.16, h: lines.length * mm * l.lineHeight + mm * 0.16 };
  };
  const LONG = "Александра и Константин";
  const SAMPLES = ["Анна и Макс", "Мария", "Ваше имя"];
  const nameLayer = (d: StudioDoc): StudioTextLayer => d.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text" && SAMPLES.includes(l.text))!;
  /** As «Оформление» does when the name is typed: the text set, the boxes fitted to their room. */
  const typed = (id: string, specs: typeof heart, fit = true) => {
    const d0 = fitDocTexts(instantiateStudioTemplate(studioTemplateById(id)!, "puzzle", specs, "ru"), measure, "all", specs);
    const d1 = setSlotText(d0, nameLayer(d0).id, LONG);
    return fit ? fitDocTexts(d1, measure, "all", specs) : fitDocTexts(d1, measure, "none");
  };
  const placed = (d: StudioDoc, specs: typeof heart) => evaluateStudioQuality(d, specs).filter((i) => i.code === "trim" || i.code === "safeZone" || i.code === "outside").map((i) => `${i.level}:${i.code}`);

  it("on the heart it shrinks to the room the heart leaves at its height, and nothing is near the cut", () => {
    for (const id of ["heart-photo-names", "sq-photo-names", "heart-two-photos", "heart-love", "sq-kids", "sq-round", "sq-heart"]) {
      const d = typed(id, heart);
      const t = d.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text" && l.text === LONG)!;
      expect(t, id).toBeDefined();
      expect(placed(d, heart), id).toEqual([]);
      if (id === "heart-photo-names" || id === "sq-photo-names") expect(t.w, id).toBeLessThan(246 * 0.7);
      // Never larger than the template had it.
      expect(t.sizePt, id).toBeLessThanOrEqual(nameLayer(instantiateStudioTemplate(studioTemplateById(id)!, "puzzle", heart, "ru")).sizePt);
    }
  });

  it("a child's name stops before the stars beside it, on the heart and on the classic puzzle", () => {
    for (const specs of [heart, card]) {
      const d = typed("sq-kids", specs);
      const layers = d.surfaces[0]!.layers;
      const t = layers.find((l): l is StudioTextLayer => l.kind === "text" && l.text === LONG)!;
      for (const star of layers.filter((l) => l.kind === "shape")) {
        const apart = star.x >= t.x + t.w || star.x + star.w <= t.x || star.y >= t.y + t.h || star.y + star.h <= t.y;
        expect(apart, `${specs[0]!.widthMm} star at ${Math.round(star.x)},${Math.round(star.y)}`).toBe(true);
      }
    }
  });

  it("not fitted (grown in the editor), it is flagged: the ends past the cut are red, even as wide as the file", () => {
    const d = typed("heart-photo-names", heart, false);
    const t = d.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text" && l.text === LONG)!;
    expect(t.w).toBeGreaterThan(246 * 0.8);
    expect(placed(d, heart)).toContain("red:trim");
    // A little longer than the room: past the safe heart only, a warning.
    const room = heartTextBandWidth(nameLayer(instantiateStudioTemplate(studioTemplateById("heart-photo-names")!, "puzzle", heart, "ru")), heart[0]!)!;
    expect(room).toBeGreaterThan(100);
    expect(room).toBeLessThan(200);
  });

  it("on the classic and the magnetic puzzle it shrinks inside the safe band as before: nothing new is flagged", () => {
    const before = (id: string, specs: typeof heart) => placed(fitDocTexts(instantiateStudioTemplate(studioTemplateById(id)!, "puzzle", specs, "ru"), measure, "all", specs), specs);
    for (const specs of [card, tall, magnet, puzzleSpecs(magnet, "tall")]) {
      for (const id of ["sq-photo-names", "sq-kids", "sq-round", "sq-heart"]) {
        const was = before(id, specs);
        for (const x of placed(typed(id, specs), specs)) expect(was, `${id} ${specs[0]!.widthMm}`).toContain(x);
      }
    }
  });
});

describe("the heart outline", () => {
  const poly = heartPolygon(64);

  it("stays inside its box and touches all four sides; it is wider than tall in the 240 × 200 blank", () => {
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(1);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(1);
    expect(Math.min(...xs)).toBeCloseTo(0, 2);
    expect(Math.max(...xs)).toBeCloseTo(1, 2);
    expect(Math.min(...ys)).toBeCloseTo(0, 2);
    expect(Math.max(...ys)).toBeCloseTo(1, 6);
  });

  it("is symmetric, with its tip at the bottom middle and the dip between the lobes at the top middle", () => {
    // Every point mirrored is on the outline too.
    for (const [x, y] of poly) expect(Math.min(...poly.map(([u, v]) => Math.hypot(u - (1 - x), v - y))), `${x},${y}`).toBeLessThan(0.02);
    expect(insideHeart(0.5, 0.5)).toBe(true);
    expect(insideHeart(0.5, 0.95)).toBe(true);
    expect(insideHeart(0.5, 0.05)).toBe(false);
    expect(insideHeart(0.27, 0.1)).toBe(true);
    expect(insideHeart(0.73, 0.1)).toBe(true);
    for (const corner of [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]]) expect(insideHeart(corner[0]!, corner[1]!)).toBe(false);
    expect(HEART_AREA).toBeGreaterThan(0.6);
    expect(HEART_AREA).toBeLessThan(0.8);
  });

  it("follows the PROMO blank (fitted to the supplier's photo): broad lobes, a V dip, a blunt tip", () => {
    const widthAt = (v: number): number => {
      let n = 0;
      for (let u = 0; u <= 1; u += 0.001) if (insideHeart(u, v)) n++;
      return n / 1000;
    };
    // Widest at about 42 % of the height, not up in the lobes.
    const rows = Array.from({ length: 81 }, (_, i) => 0.1 + i * 0.01);
    const widest = rows.reduce((a, b) => (widthAt(b) > widthAt(a) ? b : a));
    expect(widest).toBeGreaterThan(0.36);
    expect(widest).toBeLessThan(0.48);
    // A blunt tip: at 90 % of the height still almost half as wide as the blank, near the tip still a sixth.
    expect(widthAt(0.9)).toBeGreaterThan(0.4);
    expect(widthAt(0.975)).toBeGreaterThan(0.14);
    // The dip: 24 mm of the 200, reached at about 52° (a V, not a rounded notch).
    expect(HEART_DIP_Y * 200).toBeCloseTo(24.2, 0);
    const [c2, dip] = [HEART_CUBICS[2]![1], HEART_CUBICS[2]![2]];
    const deg = (Math.atan2((dip[1] - c2[1]) * 200, (dip[0] - c2[0]) * 240) * 180) / Math.PI;
    expect(deg).toBeGreaterThan(45);
    expect(deg).toBeLessThan(60);
    // The tip leaves almost level (a pointed heart leaves at 45°).
    const tip = HEART_CUBICS[0]![0];
    expect((Math.atan2((1 - tip[1]) * 200, (0.5 - tip[0]) * 240) * 180) / Math.PI).toBeLessThan(20);
  });

  it("draws into any box: canvas path, SVG path and the box check agree", () => {
    const calls: string[] = [];
    traceHeart({ moveTo: (x, y) => calls.push(`M${x},${y}`), bezierCurveTo: (...a) => calls.push(`C${a.join(",")}`), closePath: () => calls.push("Z") }, 3, 3, 240, 200);
    expect(calls[0]).toBe("M123,203");
    expect(calls.at(-1)).toBe("Z");
    expect(calls.filter((c) => c.startsWith("C"))).toHaveLength(6);
    expect(heartSvgPath(3, 3, 240, 200)).toMatch(/^M123 203C.*Z$/);
    expect(boxInsideHeart({ x: 100, y: 80, w: 40, h: 30 }, { x: 0, y: 0, w: 240, h: 200 })).toBe(true);
    expect(boxInsideHeart({ x: 0, y: 0, w: 40, h: 30 }, { x: 0, y: 0, w: 240, h: 200 })).toBe(false);
    expect(isPuzzleShape("heart")).toBe(true);
    expect(isPuzzleShape("star")).toBe(false);
  });
});

describe("drawn puzzle and its print file name", () => {
  it("about 300 pieces close to square, either way round", () => {
    expect(puzzleGrid(405, 290)).toEqual({ cols: 20, rows: 15 });
    expect(puzzleGrid(290, 405)).toEqual({ cols: 15, rows: 20 });
    expect(PUZZLE_PIECES).toBe(300);
    expect(puzzleGrid(0, 10)).toEqual({ cols: 1, rows: 1 });
  });

  it("126 pieces of the magnetic puzzle, 52 inside the heart", () => {
    const g = puzzleGrid(185, 275, 126);
    expect(g).toEqual({ cols: 9, rows: 14 });
    expect(g.cols * g.rows).toBe(126);
    expect(puzzleGrid(275, 185, 126)).toEqual({ cols: 14, rows: 9 });
    // The heart: a larger grid over its box, about 52 cells with their middle inside the heart.
    const h = puzzleGrid(240, 200, 52, "heart");
    let inside = 0;
    for (let r = 0; r < h.rows; r++) for (let c = 0; c < h.cols; c++) if (insideHeart((c + 0.5) / h.cols, (r + 0.5) / h.rows)) inside += 1;
    expect(inside).toBeGreaterThanOrEqual(46);
    expect(inside).toBeLessThanOrEqual(60);
  });

  it("the format cards: name, size and pieces from the label", () => {
    expect(puzzleFormatLabel("Inimă 24 × 20 cm, 52 piese")).toEqual({ name: "Inimă", size: "24 × 20 cm", pieces: "52 piese" });
    expect(puzzleFormatLabel("Классический 29 × 40,5 см, 300 деталей")).toEqual({ name: "Классический", size: "29 × 40,5 см", pieces: "300 деталей" });
    expect(puzzleFormatLabel("Magnetic 18.5 × 27.5 cm, 126 pieces")).toEqual({ name: "Magnetic", size: "18.5 × 27.5 cm", pieces: "126 pieces" });
    expect(puzzleFormatLabel("29 × 40,5 cm, 300 piese")).toEqual({ name: "", size: "29 × 40,5 cm", pieces: "300 piese" });
    expect(puzzleFormatLabel("Satin")).toEqual({ name: "Satin", size: "", pieces: "" });
  });

  it("the Studio's print file is recognised and renamed after the order like the others", () => {
    expect(generatedLayoutOfKey("shop-orders/1797349822291-Jy_X36e4-puzzle-layout-1797349822269.png")).toEqual({ kind: "puzzle", side: null, originalName: "puzzle-layout-1797349822269.png" });
    expect(generatedLayoutOfKey("uploads/1797349822291-Jy_X36e4-puzzle-studio-photo-1797349822269.jpg")).toBeNull();
  });
});
