import { describe, expect, it } from "vitest";
import { adaptStudioDoc } from "./adapt";
import { BAND_TEMPLATES } from "./bandTemplates";
import { nodeMeasure } from "./cardTestKit";
import { contrastRatio } from "./contrast";
import { addLayer, emptyStudioDoc, layerBounds, parseStudioDoc, updateLayer, type Rect, type StudioDoc, type StudioShapeLayer, type StudioTextLayer } from "./document";
import { studioExportPlan } from "./exportPlan";
import { commit, initHistory, mapHistory, undo } from "./history";
import { newTextLayer, placeFree } from "./layerFactory";
import { hasMugViews, mugOpeningU, mugViewU, mugViewZones } from "./mugViews";
import { inkForProduct } from "./productInk";
import { evaluateStudioQuality } from "./quality";
import { setSlotText } from "./personalise";
import { studioSurfaces, surfaceBase } from "./surfaces";
import { instantiateStudioTemplate, studioTemplatesFor } from "./templates";
import { fitDocTexts } from "./textFit";
import { thermosPictureLayout } from "./thermosMockup";

const COLOURS = { white: "#ffffff", red: "#b3161b", gold: "#b8985a", black: "#1b1b1f" } as const;
const LANGS = ["ro", "ru", "en"] as const;
const specs = studioSurfaces("thermos");
const spec = specs[0]!;
const texts = (d: StudioDoc): StudioTextLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const shapes = (d: StudioDoc): StudioShapeLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioShapeLayer => l.kind === "shape");
const open = (id: string, lang: (typeof LANGS)[number], hex: string): StudioDoc =>
  fitDocTexts(instantiateStudioTemplate(BAND_TEMPLATES.find((t) => t.id === id)!, "thermos", specs, lang, {}, hex), nodeMeasure, "all");

describe("thermos surface", () => {
  it("is a 170 × 25 mm band: no seam, no handle strips, small margins, 300 dpi export", () => {
    expect(specs).toHaveLength(1);
    expect(spec).toMatchObject({ id: "band", widthMm: 170, heightMm: 25, dpi: 300, zones: [], seams: [], pxW: 2008, pxH: 295 });
    expect(spec.safeMm).toBeLessThanOrEqual(2);
    expect(spec.bleedMm).toBeLessThan(spec.safeMm);
    expect(studioExportPlan("thermos")).toMatchObject({ pxW: 2008, pxH: 295, dpi: 300, paperType: "thermos_layout" });
  });

  it("turns like a mug, in thirds of the band", () => {
    expect(hasMugViews("thermos")).toBe(true);
    expect(mugViewZones(spec).map((z) => z.w)).toEqual([170 / 3, 170 / 3, 170 / 3]);
    expect(mugViewU(spec, "front")).toBeCloseTo(0.5, 9);
    expect(mugViewU(spec, "left")).toBeCloseTo(1 / 6, 9);
  });

  it("opens where photo and message both show", () => {
    const photo = open("band-photo-text", "ro", COLOURS.white);
    const filled = { ...photo, surfaces: [{ ...photo.surfaces[0]!, layers: photo.surfaces[0]!.layers.map((l) => (l.kind === "image" ? { ...l, src: { key: "uploads/1730000000000-a.jpg", naturalW: 900, naturalH: 900 } } : l)) }] };
    // The photo's own middle is at 0.36: the text would be round the corner.
    expect(mugOpeningU(filled, spec)).toBeGreaterThan(0.4);
    expect(mugOpeningU(filled, spec)).toBeLessThan(0.55);
    expect(mugOpeningU(open("band-name", "ro", COLOURS.white), spec)).toBeCloseTo(0.5, 2);
  });

  it("adds texts big enough to print", () => {
    for (const preset of ["title", "subtitle", "body", "arc"] as const) expect(newTextLayer(spec, preset, "Text").sizePt, preset).toBeGreaterThanOrEqual(10);
    // Other products keep their sizes (a 12 × 3 cm pen case, a pen barrel).
    expect(newTextLayer({ widthMm: 120, heightMm: 30 }, "title", "T").sizePt).toBe(18.5);
    expect(newTextLayer({ widthMm: 50, heightMm: 6 }, "body", "T").sizePt).toBe(5);
  });
});

describe("a text added in the editor", () => {
  it("lands beside the template's message, not on it", () => {
    const d = open("band-photo-text", "ro", COLOURS.white);
    const others = d.surfaces[0]!.layers.map((l) => layerBounds(l));
    const t = placeFree({ ...newTextLayer(spec, "subtitle", "Subtitlu") }, others, spec);
    expect(others.some((o) => t.x < o.x + o.w && t.x + t.w > o.x && t.y < o.y + o.h && t.y + t.h > o.y)).toBe(false);
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.x + t.w).toBeLessThanOrEqual(170);
  });
});

describe("thermos templates", () => {
  it("has eight of its own, none borrowed from mugs or pens", () => {
    expect(studioTemplatesFor("thermos").map((t) => t.id)).toEqual(BAND_TEMPLATES.map((t) => t.id));
    expect(BAND_TEMPLATES).toHaveLength(8);
    for (const t of BAND_TEMPLATES) expect(Object.keys(t.layouts)).toEqual(["band"]);
  });

  for (const tpl of BAND_TEMPLATES) {
    it(`${tpl.id}: clean, readable and inside the band in four colours and three languages (real fonts)`, () => {
      for (const [name, hex] of Object.entries(COLOURS)) {
        for (const lang of LANGS) {
          const d = open(tpl.id, lang, hex);
          const at = `${name} ${lang}`;
          expect(parseStudioDoc(JSON.parse(JSON.stringify(d))), at).not.toBeNull();
          expect(d.surfaces[0]!.background, at).toBeNull();
          const found = evaluateStudioQuality(d, specs, { productColorHex: hex });
          expect(found.filter((i) => !["photoEmpty", "textPlaceholder"].includes(i.code)), at).toEqual([]);
          for (const t of texts(d)) {
            expect(t.sizePt, `${at} ${t.text}`).toBeGreaterThanOrEqual(10);
            expect(contrastRatio(t.color, hex)!, `${at} ${t.text}`).toBeGreaterThanOrEqual(4.5);
            // The message reads without turning the thermos: within ±40 mm of the front.
            expect(Math.abs(t.x - 85), `${at} ${t.text}`).toBeLessThan(40);
            expect(Math.abs(t.x + t.w - 85), `${at} ${t.text}`).toBeLessThan(45);
            // No figure, logo or photo under the letters.
            const b: Rect = layerBounds(t);
            for (const o of d.surfaces[0]!.layers) {
              if (o === t || o.kind === "text") continue;
              const r: Rect = layerBounds(o);
              const over = Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x) > 0.3 && Math.min(b.y + b.h, r.y + r.h) - Math.max(b.y, r.y) > 1;
              expect(over, `${at} «${t.text}» over ${o.kind}`).toBe(false);
            }
          }
          for (const s of shapes(d)) expect(contrastRatio(s.fill!, hex)!, `${at} ${s.shape}`).toBeGreaterThanOrEqual(2.1);
        }
      }
    });
  }

  it("a long name shrinks between the hearts instead of running over them", () => {
    const d0 = open("band-hearts", "ru", COLOURS.white);
    const name = texts(d0)[0]!;
    const d = fitDocTexts(setSlotText(d0, name.id, "Александра Константинопольская"), nodeMeasure, "all");
    const t = texts(d)[0]!;
    expect(t.sizePt).toBeLessThan(name.sizePt);
    expect(t.sizePt).toBeGreaterThanOrEqual(7);
    for (const h of shapes(d)) expect(t.x + t.w <= h.x || t.x >= h.x + h.w || h.y > t.y + t.h || h.y + h.h < t.y).toBe(true);
  });
});

describe("ink follows the thermos colour", () => {
  it("white or light on red and black, dark on white and gold — after any number of colour changes", () => {
    for (const tpl of BAND_TEMPLATES) {
      let d = open(tpl.id, "ro", COLOURS.red);
      for (const hex of [COLOURS.white, COLOURS.black, COLOURS.gold, COLOURS.red, COLOURS.gold, COLOURS.white]) {
        d = inkForProduct(d, hex);
        for (const t of texts(d)) expect(contrastRatio(t.color, hex)!, `${tpl.id} ${hex}`).toBeGreaterThanOrEqual(4.5);
        expect(inkForProduct(d, hex)).toBe(d);
      }
      // Back on white it is the template as designed, whatever colour it was opened on.
      const plain = open(tpl.id, "ro", COLOURS.white);
      expect(texts(d).map((t) => t.color)).toEqual(texts(plain).map((t) => t.color));
      expect(shapes(d).map((s) => s.fill)).toEqual(shapes(plain).map((s) => s.fill));
    }
  });

  it("keeps a colour the customer picked while it reads, and brings it back later", () => {
    let d = open("band-name", "ro", COLOURS.black);
    const id = texts(d)[0]!.id;
    d = updateLayer(d, id, { color: "#ffd400" });
    expect(texts(inkForProduct(d, COLOURS.red))[0]!.color).toBe("#ffd400");
    const onWhite = inkForProduct(d, COLOURS.white);
    expect(texts(onWhite)[0]!.color).toBe("#14213d");
    expect(texts(inkForProduct(onWhite, COLOURS.black))[0]!.color).toBe("#ffd400");
  });

  it("leaves texts on a photo, on a figure and on a background alone", () => {
    let d = emptyStudioDoc("thermos", specs.map(surfaceBase));
    d = addLayer(d, "band", { id: "p", kind: "image", x: 0, y: 0, w: 80, h: 25, rotation: 0, src: { key: "uploads/1730000000000-a.jpg", naturalW: 3000, naturalH: 900 }, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });
    d = addLayer(d, "band", { ...newTextLayer(spec, "subtitle", "Ana"), id: "onPhoto", x: 20, color: "#ffffff" });
    expect(inkForProduct(d, COLOURS.white)).toBe(d);
    const bg = { ...d, surfaces: [{ ...d.surfaces[0]!, background: "#14213d", layers: [{ ...newTextLayer(spec, "subtitle", "Ana"), color: "#ffffff" }] }] };
    expect(inkForProduct(bg, COLOURS.white)).toBe(bg);
  });

  it("gives a QR code its white field on dark bodies", () => {
    const qr = { id: "q", kind: "qr" as const, x: 2, y: 2, w: 21, h: 21, rotation: 0, qr: { type: "url" as const, data: { url: "anvi.md" } }, color: "#000000", background: null };
    const d = addLayer(emptyStudioDoc("thermos", specs.map(surfaceBase)), "band", qr);
    for (const hex of [COLOURS.red, COLOURS.black]) expect(inkForProduct(d, hex).surfaces[0]!.layers[0]).toMatchObject({ background: "#ffffff" });
    expect(inkForProduct(d, COLOURS.white)).toBe(d);
  });

  it("rewrites the undo history too: undo after a colour change stays readable", () => {
    const first = open("band-name", "ro", COLOURS.red);
    let h = commit(initHistory(first), setSlotText(first, texts(first)[0]!.id, "Ana"));
    h = mapHistory(h, (d) => inkForProduct(d, COLOURS.white));
    expect(texts(undo(h).present)[0]!.color).toBe("#14213d");
    expect(mapHistory(h, (d) => inkForProduct(d, COLOURS.white))).toBe(h);
  });

  it("goes to another product in its own colours, scaled, not stretched", () => {
    const red = open("band-hearts", "ro", COLOURS.red);
    expect(shapes(red)[0]!.fill).toBe("#ffffff");
    const mug = adaptStudioDoc(red, "mug", studioSurfaces("mug"), { productColorHex: "#ffffff" });
    expect(shapes(mug)[0]!.fill).toBe("#c62839");
    expect(shapes(mug)[0]!.w).toBeCloseTo(shapes(mug)[0]!.h, 6);
  });
});

describe("drawn thermos", () => {
  it("shows the whole thermos, a close-up of the band and the flat band side by side", () => {
    for (const [w, h] of [[240, 192], [480, 384], [600, 480]] as const) {
      const l = thermosPictureLayout({ widthMm: 170, heightMm: 25 }, w, h);
      const r = 3.25 * l.whole.k;
      expect(l.whole.cx - r).toBeGreaterThan(0);
      expect(l.whole.cx + r).toBeLessThan(l.close.x);
      expect(l.whole.y0 - 22.5 * l.whole.k - r * 0.17).toBeGreaterThan(0);
      expect(l.whole.y0 + r * 0.17).toBeLessThan(h);
      expect(l.close.x + l.close.w).toBeLessThan(w);
      expect(l.close.k).toBeGreaterThan(l.whole.k * 2);
      // The whole band height fits the close-up, the flat one keeps its proportions.
      expect(2.5 * l.close.k).toBeLessThan(l.close.h * 0.6);
      expect(l.flat.w / l.flat.h).toBeCloseTo(6.8, 6);
      expect(l.flat.y).toBeGreaterThan(l.close.y + l.close.h);
      expect(l.flat.y + l.flat.h).toBeLessThan(h);
    }
  });
});
