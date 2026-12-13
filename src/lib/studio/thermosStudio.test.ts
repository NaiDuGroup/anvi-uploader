import { describe, expect, it } from "vitest";
import { adaptStudioDoc } from "./adapt";
import { logoLostShare, logoPixels } from "./logoSampler";
import { BAND_TEMPLATES } from "./bandTemplates";
import { nodeMeasure } from "./cardTestKit";
import { contrastRatio } from "./contrast";
import { addLayer, emptyStudioDoc, imageDrawRect, layerBounds, parseStudioDoc, updateLayer, type Rect, type StudioDoc, type StudioImageLayer, type StudioShapeLayer, type StudioTextLayer } from "./document";
import { studioExportPlan } from "./exportPlan";
import { commit, initHistory, mapHistory, undo } from "./history";
import { newTextLayer, placeFree } from "./layerFactory";
import { hasMugViews, mugOpeningU, mugViewU, mugViewZones } from "./mugViews";
import { inkForProduct } from "./productInk";
import { evaluateStudioQuality, studioQualityMessage } from "./quality";
import { fillStarterPhotos, setSlotText } from "./personalise";
import { studioSurfaces, surfaceBase } from "./surfaces";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor } from "./templates";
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
          for (const s of shapes(d)) expect(contrastRatio(s.fill!, hex)!, `${at} ${s.shape}`).toBeGreaterThanOrEqual(3);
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

describe("logo spots", () => {
  const wide = { localId: "wide", naturalW: 1500, naturalH: 500 };
  it("show a 3 : 1 logo whole, at a useful size; photo spots still fill their box", () => {
    for (const [id, minWidth] of [["band-logo", 58], ["band-logo-text", 35]] as const) {
      const d = open(id, "ro", COLOURS.white);
      const l = d.surfaces[0]!.layers.find((x): x is StudioImageLayer => x.kind === "image")!;
      expect(l).toMatchObject({ bind: "logo", fit: "contain" });
      const r = imageDrawRect(l, wide.naturalW, wide.naturalH);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(l.w + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(l.h + 1e-9);
      expect(r.w, id).toBeGreaterThan(minWidth);
      // A wide logo on the start screen lands in the same spot: whole as well.
      const filled = fillStarterPhotos(d, [wide]).surfaces[0]!.layers.find((x): x is StudioImageLayer => x.kind === "image")!;
      expect(filled).toMatchObject({ src: wide, fit: "contain" });
    }
    const photo = open("band-photo-text", "ro", COLOURS.white).surfaces[0]!.layers.find((x): x is StudioImageLayer => x.kind === "image")!;
    expect(photo.fit).toBeUndefined();
    const cover = imageDrawRect(photo, wide.naturalW, wide.naturalH);
    expect(cover.w).toBeGreaterThan(photo.w * 2);
    expect(cover.h).toBeCloseTo(photo.h, 6);
  });

  it("zoom from the whole logo inwards; only a side past the edge can be panned", () => {
    const box = { w: 40, h: 20, fit: "contain" as const, crop: { zoom: 1, ox: 0.5, oy: 0 } };
    expect(imageDrawRect(box, 1500, 500)).toEqual({ x: 0, y: (20 - 40 / 3) / 2, w: 40, h: 40 / 3 });
    const zoomed = imageDrawRect({ ...box, crop: { zoom: 2, ox: 1, oy: 1 } }, 1500, 500);
    expect(zoomed.w).toBe(80);
    expect(zoomed.x).toBe(0);
  });

  it("mugs, notebooks and pens show logos whole too; cards and flyers keep their own fitting", () => {
    for (const [tpl, kind] of [["corp-logo-band", "mug"], ["corp-logo-band", "notebook"], ["corp-logo-band", "pen"]] as const) {
      const d = instantiateStudioTemplate(studioTemplateById(tpl)!, kind, studioSurfaces(kind), "ro");
      expect(d.surfaces[0]!.layers.find((l) => l.kind === "image"), kind).toMatchObject({ bind: "logo", fit: "contain" });
    }
    const card = studioTemplatesFor("card").map((t) => instantiateStudioTemplate(t, "card", studioSurfaces("card"), "ro").surfaces[0]!.layers).flat();
    expect(card.some((l) => l.kind === "image" && l.bind === "logo")).toBe(true);
    expect(card.filter((l) => l.kind === "image" && l.fit)).toEqual([]);
  });
});

describe("a logo in the colour of the thermos", () => {
  /** `n` clear pixels, then runs of colours. */
  const pixels = (clear: number, ...runs: [string, number][]): number[] => [
    ...Array.from({ length: clear }, () => [0, 0, 0, 0]).flat(),
    ...runs.flatMap(([hex, n]) => Array.from({ length: n }, () => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255]).flat()),
  ];
  const lost = (data: number[], under: string) => logoLostShare(logoPixels(data)!, under);

  it("dark on black and white on white are lost, the other way round they show", () => {
    expect(lost(pixels(50, ["#101014", 50]), COLOURS.black)).toBe(1);
    expect(lost(pixels(50, ["#ffffff", 50]), COLOURS.white)).toBe(1);
    expect(lost(pixels(50, ["#101014", 50]), COLOURS.white)).toBe(0);
    expect(lost(pixels(50, ["#ffffff", 50]), COLOURS.red)).toBe(0);
  });

  it("a dark logo on red or black is lost, mid-tones and gold on white are not", () => {
    for (const navy of ["#000080", "#1f2a5c", "#1b2a6b", "#14532d", "#5b2a86"]) {
      expect(lost(pixels(50, [navy, 50]), COLOURS.red), navy).toBe(1);
      expect(lost(pixels(50, [navy, 50]), COLOURS.black), navy).toBe(1);
      expect(lost(pixels(50, [navy, 50]), COLOURS.white), navy).toBe(0);
      expect(lost(pixels(50, [navy, 50]), COLOURS.gold), navy).toBe(0);
    }
    for (const ink of ["#c9a24b", "#d4af37", "#ffd400", "#f28c28", "#4aa3df", "#0072ce", "#e30613"]) {
      expect(lost(pixels(50, [ink, 50]), COLOURS.white), ink).toBe(0);
      expect(lost(pixels(50, [ink, 50]), COLOURS.black), ink).toBe(0);
    }
    for (const ink of ["#0072ce", "#009640", "#4aa3df", "#c9a24b", "#808080"]) expect(lost(pixels(50, [ink, 50]), COLOURS.red), ink).toBe(0);
    for (const ink of ["#0072ce", "#009640", "#e30613", "#4aa3df"]) expect(lost(pixels(50, [ink, 50]), COLOURS.gold), ink).toBe(0);
    // Navy with a white and a green part on red: most of it is told apart.
    expect(lost(pixels(50, ["#000080", 60], ["#ffffff", 25], ["#009640", 15]), COLOURS.red)).toBeLessThan(0.7);
  });

  it("a multicolour logo with dark parts and an opaque picture are not reported", () => {
    const d = fillStarterPhotos(open("band-logo", "ro", COLOURS.black), [{ localId: "l", naturalW: 900, naturalH: 900 }]);
    const codes = (share: number | null) => evaluateStudioQuality(d, specs, { productColorHex: COLOURS.black, imageLostShare: () => share }).filter((i) => i.code === "logoContrast").map((i) => i.level);
    expect(codes(lost(pixels(50, ["#101014", 50], ["#1b7f5c", 30], ["#ffffff", 20]), COLOURS.black))).toEqual([]);
    expect(codes(lost(pixels(50, ["#101014", 95], ["#ff0000", 5]), COLOURS.black))).toEqual(["yellow"]);
    expect(logoPixels(pixels(1, ["#101014", 99]))).toBeNull();
    expect(codes(null)).toEqual([]);
    for (const lang of LANGS) expect(studioQualityMessage({ code: "logoContrast" }, lang).fix.length).toBeGreaterThan(30);
  });
});

describe("very long lines", () => {
  it("60–75 characters shrink to fit and get the small-text advice", () => {
    for (const n of [60, 75]) {
      const d0 = open("band-hearts", "ro", COLOURS.white);
      const d = fitDocTexts(setSlotText(d0, texts(d0)[0]!.id, "Pentru cel mai bun coleg din lume cu mult drag de la toata echipa noastra".padEnd(n, "a").slice(0, n)), nodeMeasure, "all");
      const item = evaluateStudioQuality(d, specs, { productColorHex: COLOURS.white }).find((i) => i.code === "textTiny")!;
      expect(texts(d)[0]!.sizePt).toBeLessThan(9);
      expect(item, String(n)).toMatchObject({ level: "yellow", vars: { min: 9 } });
      for (const lang of LANGS) expect(studioQualityMessage(item, lang).fix).toContain("9 pt");
    }
    // Other products keep the 7 pt limit.
    const mug = studioSurfaces("mug");
    const t = { ...newTextLayer(mug[0]!, "body", "Ana"), sizePt: 8 };
    expect(evaluateStudioQuality(addLayer(emptyStudioDoc("mug", mug.map(surfaceBase)), "wrap", t), mug).filter((i) => i.code === "textTiny")).toEqual([]);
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

  it("never changes a colour the customer picked, and warns when it is hard to read", () => {
    let d = open("band-hearts", "ro", COLOURS.black);
    const name = texts(d)[0]!;
    const star = shapes(d)[0]!;
    // As the colour panels write it: the colour, and the automatic mark gone.
    d = updateLayer(updateLayer(d, name.id, { color: "#ffd400", autoInk: undefined }), star.id, { fill: "#2f6fed", autoInk: undefined });
    for (const hex of [COLOURS.white, COLOURS.red, COLOURS.gold, COLOURS.white, COLOURS.black]) {
      d = inkForProduct(d, hex);
      expect(texts(d)[0]!.color, hex).toBe("#ffd400");
      expect(shapes(d)[0]!.fill, hex).toBe("#2f6fed");
    }
    const warned = (doc: StudioDoc, hex: string) => evaluateStudioQuality(doc, specs, { productColorHex: hex }).filter((i) => i.code === "lowContrast" && i.layerId === name.id).map((i) => i.level);
    expect(warned(d, COLOURS.white).length).toBe(1);
    expect(warned(d, COLOURS.black)).toEqual([]);
    // Navy picked by hand on the red body: 2.4 : 1, hard to read, said so — and left alone.
    const navy = updateLayer(d, name.id, { color: "#14213d", autoInk: undefined });
    expect(inkForProduct(navy, COLOURS.red).surfaces[0]!.layers.find((l) => l.id === name.id)).toMatchObject({ color: "#14213d" });
    expect(warned(navy, COLOURS.red)).toEqual(["yellow"]);
  });

  it("a colour picked by hand that equals the automatic one is still the customer's", () => {
    const d0 = open("band-name", "ro", COLOURS.black);
    const id = texts(d0)[0]!.id;
    expect(texts(d0)[0]!.color).toBe("#ffffff");
    const d = updateLayer(d0, id, { color: "#ffffff", autoInk: undefined });
    expect(inkForProduct(d, COLOURS.white)).toBe(d);
  });

  it("designs without marks (older drafts and cart lines) are never recoloured", () => {
    const d0 = open("band-birthday", "ro", COLOURS.white);
    const old: StudioDoc = { ...d0, surfaces: d0.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => { const c = { ...l } as { autoInk?: unknown }; delete c.autoInk; return c as typeof l; }) })) };
    for (const hex of Object.values(COLOURS)) expect(inkForProduct(old, hex)).toBe(old);
  });

  it("marks survive saving, so colours still follow after a reload", () => {
    const saved = parseStudioDoc(JSON.parse(JSON.stringify(open("band-hearts", "ro", COLOURS.red))))!;
    expect(shapes(inkForProduct(saved, COLOURS.white))[0]!.fill).toBe("#c62839");
  });

  it("gold stays gold on red, in a lighter tone that shows", () => {
    const star = shapes(open("band-birthday", "ro", COLOURS.red))[0]!;
    expect(star.fill).toBe("#ffd25e");
    expect(contrastRatio(star.fill!, COLOURS.red)!).toBeGreaterThan(4);
    expect(shapes(open("band-birthday", "ro", COLOURS.white))[0]!.fill).toBe("#b98a14");
  });

  it("leaves texts on a photo, on a figure and on a background alone", () => {
    let d = emptyStudioDoc("thermos", specs.map(surfaceBase));
    d = addLayer(d, "band", { id: "p", kind: "image", x: 0, y: 0, w: 80, h: 25, rotation: 0, src: { key: "uploads/1730000000000-a.jpg", naturalW: 3000, naturalH: 900 }, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });
    d = addLayer(d, "band", { ...newTextLayer(spec, "subtitle", "Ana"), id: "onPhoto", x: 20, color: "#ffffff" });
    expect(inkForProduct(d, COLOURS.white)).toBe(d);
    const bg = { ...d, surfaces: [{ ...d.surfaces[0]!, background: "#14213d", layers: [{ ...newTextLayer(spec, "subtitle", "Ana"), color: "#ffffff" }] }] };
    expect(inkForProduct(bg, COLOURS.white)).toBe(bg);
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
