import { describe, expect, it } from "vitest";
import { adaptStudioDoc } from "./adapt";
import { logoLostShare, logoPixels } from "./logoSampler";
import { BAND_TEMPLATES } from "./bandTemplates";
import { nodeMeasure } from "./cardTestKit";
import { contrastRatio } from "./contrast";
import { addLayer, emptyStudioDoc, imageDrawRect, layerBounds, parseStudioDoc, updateLayer, type Rect, type StudioDoc, type StudioImageLayer, type StudioShapeLayer, type StudioTextLayer } from "./document";
import { studioExportPlan } from "./exportPlan";
import { commit, initHistory, mapHistory, undo } from "./history";
import { newImageLayer, newQrLayer, newTextLayer, placeFree, placePhotoOnStrip } from "./layerFactory";
import { fieldsFromDoc } from "./smartFields";
import { turnThermosDoc } from "./turnThermos";
import { hasMugViews } from "./mugViews";
import { inkForProduct } from "./productInk";
import { evaluateStudioQuality, studioQualityMessage } from "./quality";
import { fillStarterPhotos, personaliseSlots, setSlotPhoto, setSlotText, switchTemplateKeepTyped } from "./personalise";
import { docSurfaceBases, specsForDoc, studioSurfaces, surfaceBase, thermosSpecs } from "./surfaces";
import { TALL_TEMPLATES, thermosTwinTemplateId } from "./tallTemplates";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor } from "./templates";
import { fitDocTexts } from "./textFit";
import { thermosPictureLayout } from "./thermosMockup";
import { initialsOf, lineBreaks, lineHeightFor, plainSlotText } from "./thermosText";
import { THERMOS_PRINT_CENTER_CM } from "@/lib/thermos/thermosShape";
import { docThermosLayout, thermosContentRange } from "@/lib/thermos/thermosPrint";

const COLOURS = { white: "#ffffff", red: "#b3161b", gold: "#b8985a", black: "#1b1b1f" } as const;
const LANGS = ["ro", "ru", "en"] as const;
const specs = studioSurfaces("thermos");
const spec = specs[0]!;
const tallSpecs = thermosSpecs(specs, "across");
const THERMOS_TEMPLATES = [...BAND_TEMPLATES, ...TALL_TEMPLATES];
const isTall = (id: string): boolean => TALL_TEMPLATES.some((t) => t.id === id);
const texts = (d: StudioDoc): StudioTextLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const shapes = (d: StudioDoc): StudioShapeLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioShapeLayer => l.kind === "shape");
const open = (id: string, lang: (typeof LANGS)[number], hex: string): StudioDoc =>
  fitDocTexts(instantiateStudioTemplate(THERMOS_TEMPLATES.find((t) => t.id === id)!, "thermos", specs, lang, {}, hex), nodeMeasure, "all");

describe("thermos surface", () => {
  it("is a 170 × 25 mm band: no seam, no handle strips, small margins, 300 dpi export", () => {
    expect(specs).toHaveLength(1);
    expect(spec).toMatchObject({ id: "band", widthMm: 170, heightMm: 25, dpi: 300, zones: [], seams: [], pxW: 2008, pxH: 295 });
    expect(spec.safeMm).toBeLessThanOrEqual(2);
    expect(spec.bleedMm).toBeLessThan(spec.safeMm);
    expect(studioExportPlan("thermos")).toMatchObject({ pxW: 2008, pxH: 295, dpi: 300, paperType: "thermos_layout" });
  });

  it("stands upright for short texts: the same area on its end, turned into the same file", () => {
    expect(tallSpecs).toEqual([{ ...spec, id: "tall", widthMm: 25, heightMm: 170, pxW: 295, pxH: 2008, turned: true }]);
    expect(thermosSpecs(tallSpecs, "along")).toEqual(specs);
    expect(thermosSpecs(tallSpecs, "across")).toEqual(tallSpecs);
    const up = emptyStudioDoc("thermos", tallSpecs.map(surfaceBase));
    expect(specsForDoc(specs, up)).toEqual(tallSpecs);
    expect(docSurfaceBases(up, specs)).toEqual(tallSpecs.map(surfaceBase));
    expect(docThermosLayout(up)).toBe("across");
    // Other products are never turned; drafts made when the print went round the body open along it.
    const mug = studioSurfaces("mug");
    expect(thermosSpecs(mug, "across")).toEqual(mug);
    expect(docThermosLayout(emptyStudioDoc("thermos", specs.map(surfaceBase)))).toBe("along");
    expect(hasMugViews("thermos")).toBe(false);
  });

  it("finds where the content is, from the lid", () => {
    const band = emptyStudioDoc("thermos", specs.map(surfaceBase)).surfaces[0]!;
    const t = { ...newTextLayer(spec, "subtitle", "Ana"), x: 30, w: 20, y: 5, h: 10 };
    expect(thermosContentRange(band)).toBeNull();
    expect(thermosContentRange({ ...band, layers: [t] })).toEqual({ from: 30, to: 50 });
    const up = { ...emptyStudioDoc("thermos", tallSpecs.map(surfaceBase)).surfaces[0]!, layers: [{ ...t, x: 2, w: 20, y: 60, h: 10, rotation: 90 }] };
    const range = thermosContentRange(up)!;
    expect([range.from, range.to].map((v) => Math.round(v))).toEqual([55, 75]);
    expect(thermosContentRange({ ...up, layers: [{ ...up.layers[0]!, hidden: true }] })).toBeNull();
  });

  it("adds texts big enough to print", () => {
    for (const area of [spec, tallSpecs[0]!]) {
      for (const preset of ["title", "subtitle", "body", "arc"] as const) {
        const t = newTextLayer(area, preset, "Text");
        expect(t.sizePt, `${area.id} ${preset}`).toBeGreaterThanOrEqual(10);
        expect(t.sizePt, `${area.id} ${preset}`).toBeLessThan(30);
        expect(t.rotation).toBe(0);
        expect(t.w).toBeLessThanOrEqual(area.widthMm * 0.9);
      }
    }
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
  it("has its own in two groups, none borrowed from mugs or pens", () => {
    expect(studioTemplatesFor("thermos").map((t) => t.id)).toEqual(THERMOS_TEMPLATES.map((t) => t.id));
    for (const t of BAND_TEMPLATES) expect(Object.keys(t.layouts)).toEqual(["band"]);
    for (const t of TALL_TEMPLATES) expect(Object.keys(t.layouts)).toEqual(["tall"]);
    expect(TALL_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    for (const kind of ["mug", "notebook", "pen"] as const) expect(studioTemplatesFor(kind).filter((t) => THERMOS_TEMPLATES.includes(t))).toEqual([]);
    // Each twin exists and goes the other way round.
    for (const t of THERMOS_TEMPLATES) {
      const twin = thermosTwinTemplateId(t.id);
      if (twin) expect(isTall(twin), t.id).toBe(!isTall(t.id));
    }
    expect(thermosTwinTemplateId("up-name")).toBe("band-name");
    expect(thermosTwinTemplateId("xmas-snow")).toBeNull();
  });

  it("never says the print goes round the thermos", () => {
    for (const t of THERMOS_TEMPLATES) for (const n of Object.values(t.name)) expect(n).not.toMatch(/împrejur|по кругу|окружн|round/i);
  });

  for (const tpl of THERMOS_TEMPLATES) {
    it(`${tpl.id}: clean, readable and inside the print in four colours and three languages (real fonts)`, () => {
      for (const [name, hex] of Object.entries(COLOURS)) {
        for (const lang of LANGS) {
          const d = open(tpl.id, lang, hex);
          const at = `${name} ${lang}`;
          expect(parseStudioDoc(JSON.parse(JSON.stringify(d))), at).not.toBeNull();
          expect(d.surfaces[0]!.background, at).toBeNull();
          const area = specsForDoc(specs, d)[0]!;
          expect(area.id, at).toBe(isTall(tpl.id) ? "tall" : "band");
          const found = evaluateStudioQuality(d, [area], { productColorHex: hex });
          expect(found.filter((i) => !["photoEmpty", "textPlaceholder"].includes(i.code)), at).toEqual([]);
          for (const t of texts(d)) {
            expect(t.sizePt, `${at} ${t.text}`).toBeGreaterThanOrEqual(10);
            expect(contrastRatio(t.color, hex)!, `${at} ${t.text}`).toBeGreaterThanOrEqual(4.5);
            // Nothing is drawn sideways: the surface itself is turned.
            expect(t.rotation, `${at} ${t.text}`).toBe(0);
            // No figure, logo or photo under the letters.
            const b: Rect = layerBounds(t);
            for (const o of d.surfaces[0]!.layers) {
              // (The ring of the monogram is meant to be round its letters.)
              if (o === t || o.kind === "text" || (o.kind === "shape" && o.shape === "ellipse" && !o.fill)) continue;
              const r: Rect = layerBounds(o);
              const over = Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x) > 0.3 && Math.min(b.y + b.h, r.y + r.h) - Math.max(b.y, r.y) > 1;
              expect(over, `${at} «${t.text}» over ${o.kind}`).toBe(false);
            }
          }
          for (const s of shapes(d)) expect(contrastRatio((s.fill ?? s.stroke)!, hex)!, `${at} ${s.shape}`).toBeGreaterThanOrEqual(3);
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
    for (const [id, minWidth] of [["band-logo", 60], ["band-logo-text", 40], ["up-logo", 21]] as const) {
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

  it("a narrow logo stands up against the name beside it; a wide one fills the spot", () => {
    const d = open("band-logo-text", "ro", COLOURS.white);
    const logo = (x: StudioDoc) => x.surfaces[0]!.layers.find((l): l is StudioImageLayer => l.kind === "image")!;
    const put = (x: StudioDoc, naturalW: number, naturalH: number) => fitDocTexts(setSlotPhoto(x, logo(x).id, { src: { localId: "l", naturalW, naturalH } }), nodeMeasure, "all");
    const square = put(d, 600, 600);
    expect(logo(square).w).toBeCloseTo(logo(square).h, 6);
    expect(texts(square)[0]!.x - (logo(square).x + logo(square).w)).toBeLessThan(6);
    const wideLogo = logo(put(square, 1500, 500));
    expect(wideLogo.x).toBeCloseTo(logo(d).x, 6);
    expect(wideLogo.w).toBeCloseTo(logo(d).w, 6);
    // Upright: a wide logo comes down to the line over the name.
    const up = put(open("up-logo", "ro", COLOURS.white), 1500, 500);
    expect(logo(up).h).toBeCloseTo(logo(up).w / 3, 6);
    expect(shapes(up)[0]!.y - (logo(up).y + logo(up).h)).toBeLessThan(5);
    expect(logo(put(up, 600, 600)).h).toBeCloseTo(logo(up).w, 0);
    // Moved by hand: stays there.
    const moved = updateLayer(square, logo(square).id, { x: 3 });
    expect(logo(put(moved, 1500, 500)).x).toBe(3);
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
  it("75–90 characters shrink to fit and get the small-text advice", () => {
    for (const n of [75, 90]) {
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

describe("a thermos text takes the largest size that fits", () => {
  const name = (d: StudioDoc) => texts(d).find((t) => t.bind === "name")!;
  const typed = (d: StudioDoc, v: string) => fitDocTexts(setSlotText(d, name(d).id, v), nodeMeasure, "all");

  it("a long name shrinks, a short one after it is large again — along and upright", () => {
    for (const id of ["band-name", "band-hearts", "up-name", "up-photo", "up-letters"]) {
      const d0 = typed(open(id, "ro", COLOURS.white), "Ana");
      const long = typed(d0, "Constantin-Alexandru");
      expect(name(long).sizePt, id).toBeLessThan(name(d0).sizePt + 0.01);
      expect(name(typed(long, "Ana")), id).toEqual(name(d0));
      expect(fitDocTexts(d0, nodeMeasure, "all"), id).toBe(d0);
    }
    // A size the customer set stays.
    const d = typed(open("up-name", "ro", COLOURS.white), "Ana");
    const own = fitDocTexts(updateLayer(d, name(d).id, { sizePt: 14 }), nodeMeasure, "all");
    expect(name(own).sizePt).toBe(14);
  });

  it("upright: a name goes on two or three lines instead of shrinking, the field still shows it as typed", () => {
    const d = typed(open("up-name", "ro", COLOURS.white), "Ana Maria Popescu");
    expect(name(d).text).toBe("Ana\nMaria\nPopescu");
    expect(plainSlotText(name(d), true)).toBe("Ana Maria Popescu");
    expect(name(d).sizePt).toBeGreaterThan(14);
    expect(name(d).x).toBeGreaterThanOrEqual(1.5);
    expect(name(d).x + name(d).w).toBeLessThanOrEqual(23.5);
    // A space just typed is not lost.
    expect(plainSlotText(name(typed(d, "Ana ")), true)).toBe("Ana ");
    const c = open("up-logo", "ro", COLOURS.white);
    const company = fitDocTexts(setSlotText(c, texts(c)[0]!.id, "Dr. Romaniuc clinică stomatologică"), nodeMeasure, "all");
    const t = texts(company)[0]!;
    expect(t.text.split("\n").length).toBe(3);
    // It grew to three lines and still stays under the gold line.
    for (const s of shapes(company)) expect(t.y).toBeGreaterThanOrEqual(s.y + s.h);
  });

  it("letters stand one under another, the monogram follows the name", () => {
    const l = typed(open("up-letters", "ru", COLOURS.white), "Анна");
    expect(name(l).text).toBe("А\nН\nН\nА");
    expect(plainSlotText(name(l), true)).toBe("Анна");
    const ten = name(typed(l, "Константин"));
    expect(ten.y).toBeGreaterThanOrEqual(1.5);
    expect(ten.y + ten.h).toBeLessThanOrEqual(168.5);
    const m = typed(open("up-monogram", "ro", COLOURS.white), "Ana Maria");
    expect(texts(m).find((t) => t.name === "initial")!.text).toBe("AM");
    expect(initialsOf("ștefan & ioana")).toBe("ȘI");
    expect(personaliseSlots(m).map((s) => (s.kind === "text" ? s.field : s.kind))).toEqual(["name"]);
  });

  it("too long for 2 cm: advises the other way round instead of «make it larger»", () => {
    const d = typed(open("up-name", "ro", COLOURS.white), "Konstantinopolskaia");
    const found = evaluateStudioQuality(d, tallSpecs, { productColorHex: COLOURS.white }).map((i) => i.code);
    expect(found).toContain("textUprightSmall");
    expect(found).not.toContain("textTiny");
    for (const lang of LANGS) expect(studioQualityMessage({ code: "textUprightSmall", vars: { pt: 9 } }, lang).fix).toMatch(/de-a lungul|вдоль|along/);
  });

  it("the other way round keeps the name, the photo and the logo", () => {
    const photo = { localId: "p", naturalW: 900, naturalH: 900 };
    for (const id of ["up-name", "up-letters", "up-monogram", "up-photo", "up-date"]) {
      const d = typed(fillStarterPhotos(open(id, "ro", COLOURS.red), [photo]), "Ana Maria");
      const there = fitDocTexts(switchTemplateKeepTyped(d, open(thermosTwinTemplateId(id)!, "ro", COLOURS.red)), nodeMeasure, "all");
      expect(docThermosLayout(there), id).toBe("along");
      expect(name(there).text.toLowerCase(), id).toBe("ana maria");
      const back = fitDocTexts(switchTemplateKeepTyped(there, open(id, "ro", COLOURS.red)), nodeMeasure, "all");
      expect(plainSlotText(name(back), true).toLowerCase(), id).toBe("ana maria");
      for (const x of [there, back]) {
        const s = x.surfaces[0]!;
        for (const l of s.layers) {
          const b = layerBounds(l);
          expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= s.widthMm && b.y + b.h <= s.heightMm, `${id} ${l.kind} ${JSON.stringify(b)}`).toBe(true);
        }
        if (id === "up-photo") expect(s.layers.some((l) => l.kind === "image" && l.src?.localId === "p")).toBe(true);
      }
    }
  });

  it("an upright design goes to a mug and a notebook as a group, whole", () => {
    const d = typed(open("up-date", "ro", COLOURS.red), "Ana & Mihai");
    for (const kind of ["mug", "notebook", "pen"] as const) {
      const to = studioSurfaces(kind);
      const a = adaptStudioDoc(d, kind, to, { productColorHex: "#ffffff" }).surfaces[0]!;
      expect(a.id).toBe(to[0]!.id);
      for (const l of a.layers) {
        const b = layerBounds(l);
        expect(b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= a.widthMm + 0.5 && b.y + b.h <= a.heightMm + 0.5, `${kind} ${l.kind}`).toBe(true);
      }
    }
  });
});

describe("along ↔ upright keeps everything typed", () => {
  const fresh = (id: string | null, hex: string = COLOURS.white) => (id ? instantiateStudioTemplate(THERMOS_TEMPLATES.find((t) => t.id === id)!, "thermos", specs, "ro", {}, hex) : null);
  const turn = (d: StudioDoc, hex: string = COLOURS.white) => fitDocTexts(turnThermosDoc(d, fresh(thermosTwinTemplateId(d.templateId), hex), hex), nodeMeasure, "all");
  const of = (d: StudioDoc, bind: string) => texts(d).find((t) => t.bind === bind);
  const type = (d: StudioDoc, bind: string, v: string) => fitDocTexts(setSlotText(d, of(d, bind)!.id, v), nodeMeasure, "all");
  const reload = (d: StudioDoc) => parseStudioDoc(JSON.parse(JSON.stringify(d)))!;

  it("a design without a logo turns upright with no empty logo place; one that has the place keeps it", () => {
    const logos = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l) => l.kind === "image" && l.bind === "logo");
    const typed = type(type(open("band-company", "ro", COLOURS.white), "company", "Dor de Cafea"), "phone", "+373 69 123 456");
    const up = turn(typed);
    expect(up.templateId).toBe("up-logo");
    expect(logos(up)).toEqual([]);
    expect(of(up, "company")!.text.replace(/\n/g, " ")).toBe("Dor de Cafea");
    expect(evaluateStudioQuality(up, thermosSpecs(specs, "across"), { productColorHex: COLOURS.white }).filter((i) => i.level === "red")).toEqual([]);
    expect(turn(up).templateId).toBe("band-company");
    expect(logos(turn(open("band-logo-text", "ro", COLOURS.white)))).toHaveLength(1);
  });

  it("phone and website wait while there is no room, and come back with the same template", () => {
    for (const [id, field, value] of [["band-company", "phone", "+373 69 123 456"], ["band-logo-text", "site", "dordecafea.md"]] as const) {
      const d = type(type(open(id, "ro", COLOURS.white), "company", "Dor de Cafea"), field, value);
      const up = turn(d);
      expect(up.templateId).toBe("up-logo");
      expect(plainSlotText(of(up, "company")!, true)).toBe("Dor de Cafea");
      // Said, not dropped silently.
      expect(up.kept, id).toEqual({ [field]: value });
      const renamed = type(reload(up), "company", "Dor de Ceai");
      const back = turn(renamed);
      expect(back.templateId).toBe(id);
      expect(of(back, "company")).toMatchObject({ text: "Dor de Ceai", placeholder: false });
      expect(of(back, field)).toMatchObject({ text: value, placeholder: false });
      expect(back.kept).toBeUndefined();
      // Untouched in between: exactly the design it was.
      expect(turn(up).surfaces[0]).toEqual(d.surfaces[0]);
      // Back and forth again, still complete.
      expect(of(turn(turn(back)), field)!.text).toBe(value);
    }
  });

  it("every template comes back as it was left: places, colours, photos, codes and own texts", () => {
    const photo = { localId: "p1", naturalW: 900, naturalH: 600 };
    for (const tpl of THERMOS_TEMPLATES) {
      if (!thermosTwinTemplateId(tpl.id)) continue;
      let d = fitDocTexts(fillStarterPhotos(open(tpl.id, "ro", COLOURS.white), [photo]), nodeMeasure, "all");
      for (const t of texts(d)) if (t.bind) d = type(d, t.bind, t.bind === "name" ? "Ștefan Ânăscu" : `x ${t.bind}`);
      const first = d.surfaces[0]!.layers.find((l) => l.name !== "initial")!;
      d = updateLayer(d, first.id, { opacity: 0.7 });
      expect(turn(reload(turn(d))).surfaces[0], tpl.id).toEqual(reload(d).surfaces[0]);
      expect(turn(turn(d)).templateId).toBe(tpl.id);
    }
  });

  it("what is changed or added the other way round is kept too", () => {
    const d = type(open("up-date", "ro", COLOURS.red), "name", "Ana & Mihai");
    const date = texts(d).find((t) => !t.bind)!;
    const dated = fitDocTexts(setSlotText(d, date.id, "20.06\n2027"), nodeMeasure, "all");
    const along = turn(dated, COLOURS.red);
    const there = texts(along).find((t) => t.text.includes("20.06"))!;
    expect(there).toBeDefined();
    const photo = placePhotoOnStrip(newImageLayer(specs[0]!, { localId: "n", naturalW: 500, naturalH: 500 }), along.surfaces[0]!.layers.map((l) => layerBounds(l)), specs[0]!);
    const edited = addLayer(updateLayer(along, there.id, { text: "21.06\n2027" }), "band", photo);
    const back = turn(edited, COLOURS.red);
    expect(texts(back).find((t) => !t.bind)!.text).toBe("21.06\n2027");
    const added = back.surfaces[0]!.layers.filter((l) => l.kind === "image");
    expect(added).toHaveLength(1);
    const b = layerBounds(added[0]!);
    expect(b.x >= 0 && b.x + b.w <= 25 && b.y >= 0 && b.y + b.h <= 170).toBe(true);
  });

  it("follows the colour picked in between, and another template still gets the kept phone", () => {
    const d = type(open("band-company", "ro", COLOURS.red), "phone", "069000000");
    const up = turn(d, COLOURS.red);
    const white = turn(inkForProduct(up, COLOURS.white), COLOURS.white);
    expect(of(white, "company")!.color).toBe("#14213d");
    const other = switchTemplateKeepTyped(up, fresh("band-company")!);
    expect(other.turned).toBeUndefined();
    expect(of(other, "phone")).toMatchObject({ text: "069000000", placeholder: false });
    expect(switchTemplateKeepTyped(up, fresh("band-winter")!).kept).toEqual({ phone: "069000000" });
  });

  it("letters one under another give the name back as it was typed", () => {
    const d = type(open("up-letters", "ro", COLOURS.white), "name", "Ana-Maria");
    expect(of(d, "name")!.text.startsWith("A\nN\nA")).toBe(true);
    expect(of(turn(d), "name")!.text).toBe("Ana-Maria");
    expect(fieldsFromDoc(d).name).toBe("Ana-Maria");
    // Retyped in capitals: capitals.
    expect(plainSlotText(of(type(d, "name", "ANA-MARIA"), "name")!, true)).toBe("ANA-MARIA");
  });
});

describe("an upright strip has room", () => {
  const tall = tallSpecs[0]!;
  it("double names break at the hyphen, in the monogram too", () => {
    const d = (id: string) => {
      const o = open(id, "ru", COLOURS.white);
      return fitDocTexts(setSlotText(o, texts(o).find((t) => t.bind === "name")!.id, "Александра-Виктория"), nodeMeasure, "all");
    };
    for (const id of ["up-name", "up-monogram", "up-photo"]) {
      const n = texts(d(id)).find((t) => t.bind === "name")!;
      expect(n.text, id).toBe("Александра-\nВиктория");
      expect(plainSlotText(n, true), id).toBe("Александра-Виктория");
    }
    expect(texts(d("up-monogram")).find((t) => t.name === "initial")!.text).toBe("АВ");
    expect(lineBreaks("Ana - Maria")).not.toContain("Ana -\n Maria");
    expect(lineBreaks("+373-69")).toEqual(["+373-69"]);
  });

  it("ț and ș never touch an accented capital on the next line", () => {
    for (const [a, b] of [["Frățiș", "Ăsta"], ["Ș", "Â"], ["Куц", "Йод"]] as const) expect(lineHeightFor(`${a}\n${b}`, 1.05)).toBeGreaterThanOrEqual(1.27);
    expect(lineHeightFor("Ana\nsora", 1.2)).toBe(1.2);
    const o = open("up-name", "ro", COLOURS.white);
    const t = (v: string) => texts(fitDocTexts(setSlotText(o, texts(o)[0]!.id, v), nodeMeasure, "all"))[0]!;
    expect(t("Ionuț Ânăscu Băț").lineHeight).toBeGreaterThanOrEqual(1.3);
    // Back to the template's spacing with other letters.
    const wide = setSlotText(fitDocTexts(setSlotText(o, texts(o)[0]!.id, "Ionuț Ânăscu Băț"), nodeMeasure, "all"), texts(o)[0]!.id, "Ana");
    expect(texts(fitDocTexts(wide, nodeMeasure, "all"))[0]!.lineHeight).toBe(texts(o)[0]!.lineHeight);
  });

  it("a photo or a code goes to a free place along the whole strip", () => {
    const apart = (r: Rect, others: Rect[]) => others.every((o) => r.x >= o.x + o.w || r.x + r.w <= o.x || r.y >= o.y + o.h || r.y + r.h <= o.y);
    for (const tpl of THERMOS_TEMPLATES) {
      let d = open(tpl.id, "ro", COLOURS.white);
      const area = specsForDoc(specs, d)[0]!;
      for (let i = 0; i < 2; i++) {
        const others = d.surfaces[0]!.layers.map((l) => layerBounds(l));
        const p = placePhotoOnStrip(newImageLayer(area, { localId: `p${i}`, naturalW: 800, naturalH: 600 }), others, area);
        // (The name in letters and the long wish fill their strip.)
        if (!["up-letters", "band-wish", "band-logo", "band-winter", "band-hearts", "band-birthday", "band-logo-text", "band-photo-text"].includes(tpl.id)) expect(apart(layerBounds(p), others), `${tpl.id} ${i}`).toBe(true);
        expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= area.widthMm && p.y + p.h <= area.heightMm, `${tpl.id} ${i}`).toBe(true);
        d = addLayer(d, area.id, p);
      }
    }
    const qr = newQrLayer(tall, { type: "url", data: { url: "https://anvi.md" } });
    expect(qr.w).toBeLessThanOrEqual(22);
    expect(qr.x).toBeGreaterThanOrEqual(tall.safeMm);
    const busy = open("up-photo", "ro", COLOURS.white).surfaces[0]!.layers.map((l) => layerBounds(l));
    expect(apart(layerBounds(placeFree(qr, busy, tall)), busy)).toBe(true);
    const withQr = addLayer(open("up-name", "ro", COLOURS.white), "tall", placeFree(qr, [], tall));
    expect(evaluateStudioQuality(withQr, [tall], { productColorHex: COLOURS.white }).filter((i) => i.layerId === qr.id)).toEqual([]);
  });
});

describe("drawn thermos", () => {
  it("shows the whole thermos standing and, beside it, the print close enough to read", () => {
    for (const [w, h] of [[240, 192], [480, 384], [600, 480]] as const) {
      for (const [layout, range] of [["along", { from: 5, to: 165 }], ["along", { from: 60, to: 110 }], ["along", null], ["across", { from: 60, to: 90 }], ["across", { from: 5, to: 165 }]] as const) {
        const l = thermosPictureLayout(layout, range, w, h);
        const r = 3.25 * l.whole.k;
        expect(l.whole.cx - r).toBeGreaterThan(0);
        expect(l.whole.cx + r).toBeLessThan(l.close.x);
        expect(l.whole.y0 - 22.5 * l.whole.k - r * 0.17).toBeGreaterThan(0);
        expect(l.whole.y0 + r * 0.17).toBeLessThan(h);
        expect(l.close.x + l.close.w).toBeLessThan(w);
        expect(l.close.y).toBeGreaterThan(0);
        expect(l.close.y + l.close.h).toBeLessThanOrEqual(h);
        // The content is in the close-up (the print starts about 1 cm under the ring: 18.4 cm above the table).
        const top = THERMOS_PRINT_CENTER_CM + 8.5;
        if (range) {
          expect(l.close.toCm).toBeGreaterThanOrEqual(top - range.from / 10);
          expect(l.close.fromCm).toBeLessThanOrEqual(top - range.to / 10);
        }
        expect((l.close.toCm - l.close.fromCm) * l.close.k).toBeCloseTo(layout === "along" ? l.close.w : l.close.h, 6);
      }
    }
  });
});
