import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { createCanvas as makeCanvas } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { registerCardFonts, nodeAssets } from "@/lib/studio/cardTestKit";
import { contrastRatio } from "@/lib/studio/contrast";
import type { StudioDoc, StudioKind, StudioTextLayer } from "@/lib/studio/document";
import { studioMugLook } from "@/lib/studio/mugLook";
import { photoLayoutsFor } from "@/lib/studio/photoLayouts";
import { layerQrMatrix } from "@/lib/studio/qr";
import { studioSurfaces, type StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { STUDIO_TEMPLATES, instantiateStudioTemplate, studioTemplateById, studioTemplatesFor, templateKinds } from "@/lib/studio/templates";
import { GALLERY_SURFACE, MUG_GALLERY_LOOK, PICTURE_ASPECT, drawProductPicture, galleryInkColor, galleryLook, gallerySpecs, mugThumbCenter, mugThumbLayout, thumbAspect, withGallerySampleQr, type MugGalleryLook, type StudioProductLook } from "./StudioProductPicture";

/**
 * Owner 2026-12-16: template galleries are never repainted in the product
 * colour — mug / pen / thermos in white, notebook on a white sheet; a
 * template's own background stays; the real colour comes back after the pick.
 */
const RED = "#c0182c";
const BLACK = "#141414";
const GOLD = "#c9a646";

const mugSpecs = (body: string | null): StudioSurfaceSpec[] => studioSurfaces("mug", { widthCm: 21, heightCm: 9.6, dpi: 300 }).map((s) => ({ ...s, whiteAs: body && body !== "#ffffff" ? body : undefined }));

function lookOf(kind: StudioKind, color: string): StudioProductLook {
  if (kind === "mug") {
    const mug = studioMugLook({ bodyColorHex: color, handleColorHex: color, innerColorHex: color }, {});
    return { kind, mug, color, wrapRadiusMm: 40, key: `mug:${color}` };
  }
  if (kind === "thermos") return { kind, mug: null, thermos: { bodyHex: color, metallic: false }, color, key: `thermos:${color}` };
  if (kind === "pen") return { kind, mug: null, color, penShape: "pen", key: `pen:pen:${color}` };
  return { kind, mug: null, color, key: `${kind}:${color}` };
}

function specsOf(kind: StudioKind, color: string): readonly StudioSurfaceSpec[] {
  return kind === "mug" ? mugSpecs(color) : studioSurfaces(kind);
}

/** The doc + picture as the gallery (or, `gallery = false`, the later steps) makes them; mugs by the white rule unless told. */
function picture(kind: StudioKind, tplId: string, color: string, gallery: boolean, mugs: MugGalleryLook = "white"): { doc: StudioDoc; c: Canvas } {
  registerCardFonts();
  const real = specsOf(kind, color);
  const specs = gallery ? gallerySpecs(kind, real, mugs) : real;
  const ink: string | null = gallery ? galleryInkColor(kind, color, mugs) : color;
  const doc = instantiateStudioTemplate(studioTemplateById(tplId) ?? photoLayoutsFor(kind).find((t) => t.id === tplId)!, kind, specs, "ru", { name: "Анна Мария" }, ink);
  const w = 240;
  const h = Math.round(w / PICTURE_ASPECT[kind]);
  const out = createCanvas(w, h);
  const scratch = createCanvas(10, 10);
  const look: StudioProductLook = gallery ? galleryLook(lookOf(kind, color), mugs) : lookOf(kind, color);
  drawProductPicture(out as unknown as HTMLCanvasElement, w, h, doc, { ...specs[0]!, walkIn: undefined }, nodeAssets, look, scratch as unknown as HTMLCanvasElement, "#f3f1ee");
  return { doc, c: out };
}

/** Pixels within a small distance of `hex`. */
function near(c: Canvas, hex: string, tol = 18): number {
  const t = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - t[0]!) <= tol && Math.abs(d[i + 1]! - t[1]!) <= tol && Math.abs(d[i + 2]! - t[2]!) <= tol) n++;
  return n;
}

const greySpots = (c: Canvas): number => {
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - 0xe8) <= 3 && Math.abs(d[i + 1]! - 0xec) <= 3 && Math.abs(d[i + 2]! - 0xf2) <= 3) n++;
  return n;
};

/** A text template of each kind on a white / no background (the surface shows). */
const TEXT_TPL: Record<"mug" | "pen" | "thermos" | "notebook", string> = { mug: "corp-minimal", pen: "corp-minimal", thermos: "band-name", notebook: "nb-signature" };
const COLOURED = ["mug", "pen", "thermos", "notebook"] as const;

describe("template gallery thumbnails: no product colour (mugs: with the «white» switch)", () => {
  // The mockups make helper canvases with document.createElement.
  beforeAll(() => vi.stubGlobal("document", { createElement: () => makeCanvas(1, 1) }));

  for (const kind of COLOURED) {
    it(`${kind}: red / black / gold products give one white picture`, () => {
      const id = TEXT_TPL[kind];
      const red = picture(kind, id, RED, true).c;
      const black = picture(kind, id, BLACK, true).c;
      const gold = picture(kind, id, GOLD, true).c;
      expect(red.toBuffer("image/png").equals(black.toBuffer("image/png")), `${kind} ${id}`).toBe(true);
      expect(red.toBuffer("image/png").equals(gold.toBuffer("image/png")), `${kind} ${id}`).toBe(true);
      expect(galleryLook(lookOf(kind, RED), "white").key).toBe(galleryLook(lookOf(kind, BLACK), "white").key);
      // The real picture shows the colour; the gallery one does not.
      expect(near(picture(kind, id, RED, false).c, RED), `${kind} real`).toBeGreaterThan(200);
      expect(near(red, RED), `${kind} gallery`).toBe(0);
      // A white surface is there.
      expect(near(red, GALLERY_SURFACE, 2), `${kind} white`).toBeGreaterThan(400);
    });

    it(`${kind}: every template is inked for the light surface (contrast ≥ 4.5 where the inks are automatic)`, () => {
      const specs = gallerySpecs(kind, specsOf(kind, BLACK), "white");
      const white = specsOf(kind, "#ffffff");
      for (const tpl of studioTemplatesFor(kind).filter((t) => !t.onBody)) {
        const doc = instantiateStudioTemplate(tpl, kind, specs, "ru", { name: "Анна Мария" }, galleryInkColor(kind, BLACK, "white"));
        const s = doc.surfaces[0]!;
        const texts = s.layers.filter((l): l is StudioTextLayer => l.kind === "text" && !l.hidden);
        // Exactly the design a white product gets.
        const onWhite = instantiateStudioTemplate(tpl, kind, white, "ru", { name: "Анна Мария" }, "#ffffff").surfaces[0]!;
        expect(s.background, `${kind} ${tpl.id}`).toBe(onWhite.background);
        expect(texts.map((l) => l.color), `${kind} ${tpl.id}`).toEqual(onWhite.layers.filter((l): l is StudioTextLayer => l.kind === "text" && !l.hidden).map((l) => l.color));
        // A mug template keeps its own accent colours (a gold company name on a white mug); elsewhere the inks are picked for the surface.
        if (kind === "mug") continue;
        for (const l of texts.filter((x) => !x.room)) {
          const over = s.layers.slice(0, s.layers.indexOf(l)).some((x) => (x.kind === "shape" || x.kind === "image") && x.x <= l.x && x.y <= l.y && x.x + x.w >= l.x + l.w && x.y + x.h >= l.y + l.h);
          if (!over) expect(contrastRatio(l.color, s.background ?? GALLERY_SURFACE), `${kind} ${tpl.id} ${l.color}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it("a template's own printed background stays (navy on a black mug / pen), only the product colour goes", () => {
    for (const kind of ["mug", "pen"] as const) {
      const navy = STUDIO_TEMPLATES.find((t) => templateKinds(t).includes(kind) && t.background === "#0f1a30")!;
      expect(navy, kind).toBeDefined();
      const g = picture(kind, navy.id, BLACK, true);
      expect(g.doc.surfaces[0]!.background, kind).toBe("#0f1a30");
      expect(near(g.c, "#0f1a30", 6), kind).toBeGreaterThan(300);
    }
    // On a coloured mug the real document still drops it (UV on the body colour): print files unchanged.
    const navy = STUDIO_TEMPLATES.find((t) => templateKinds(t).includes("mug") && t.background === "#0f1a30")!;
    expect(instantiateStudioTemplate(navy, "mug", mugSpecs(BLACK), "ru", {}, BLACK).surfaces[0]!.background).toBeNull();
  });

  it("empty photo spots are grey with «+» on mug, pen and notebook thumbnails", () => {
    const mugPhoto = studioTemplateById("bday-photo");
    expect(mugPhoto).toBeDefined();
    expect(greySpots(picture("mug", mugPhoto!.id, BLACK, true).c)).toBeGreaterThan(300);
    expect(greySpots(picture("notebook", "nb-photo-title", BLACK, true).c)).toBeGreaterThan(300);
    // Outside the gallery (the cart, Проверка) an empty spot stays blank.
    expect(greySpots(picture("mug", mugPhoto!.id, BLACK, false).c)).toBe(0);
  });

  it("an empty QR shows a sample code in the thumbnail (not a dashed grey spot); the real document keeps it empty", () => {
    const tpl = studioTemplateById("corp-contact-qr")!;
    const specs = gallerySpecs("mug", mugSpecs(RED), "white");
    const doc = instantiateStudioTemplate(tpl, "mug", specs, "ru", {}, galleryInkColor("mug", RED, "white"));
    const qrs = doc.surfaces[0]!.layers.filter((l) => l.kind === "qr");
    expect(qrs.length).toBeGreaterThan(0);
    expect(qrs.every((l) => l.kind === "qr" && layerQrMatrix(l) == null)).toBe(true);
    const shown = withGallerySampleQr(doc);
    expect(shown.surfaces[0]!.layers.filter((l) => l.kind === "qr").every((l) => l.kind === "qr" && layerQrMatrix(l) != null)).toBe(true);
    expect(doc.surfaces[0]!.layers.filter((l) => l.kind === "qr").every((l) => l.kind === "qr" && layerQrMatrix(l) == null)).toBe(true);
    // Drawn: many navy modules on the flat print.
    registerCardFonts();
    const draw = (d: StudioDoc) => {
      const out = createCanvas(600, 280);
      drawProductPicture(out as unknown as HTMLCanvasElement, 600, 280, d, { ...specs[0]!, walkIn: false }, nodeAssets, { kind: "card", mug: null, color: "#fff", key: "x" }, createCanvas(10, 10) as unknown as HTMLCanvasElement, "#ffffff", undefined, 1);
      return near(out, "#14213d", 30);
    };
    expect(draw(shown)).toBeGreaterThan(draw(doc) + 500);
    // A design with no empty QR is returned as it is.
    const plain = instantiateStudioTemplate(studioTemplateById("corp-minimal")!, "mug", specs, "ru", {}, "#ffffff");
    expect(withGallerySampleQr(plain)).toBe(plain);
  });

  it("mugs in the chosen model's look (`MUG_GALLERY_LOOK`, on since 2026-12-21): its own colours, inks and white rule", () => {
    const look = lookOf("mug", BLACK);
    expect(MUG_GALLERY_LOOK).toBe("model");
    const g = galleryLook(look);
    expect(g.mug).toBe(look.mug);
    expect(g.color).toBe(BLACK);
    expect(g.key).not.toBe(galleryLook(lookOf("mug", RED)).key);
    expect(galleryInkColor("mug", BLACK)).toBe(BLACK);
    const real = mugSpecs(GOLD);
    expect(gallerySpecs("mug", real)).toBe(real);
    // Only mugs have the switch; the other products stay white.
    expect(galleryInkColor("pen", BLACK, "model")).toBe(GALLERY_SURFACE);
    expect(galleryLook(lookOf("thermos", BLACK), "model").thermos!.bodyHex).toBe(GALLERY_SURFACE);
    expect(galleryLook(look, "white").mug!.bodyHex).toBe(GALLERY_SURFACE);
  });

  it("a mug thumbnail: the mug above, the whole wrap below, inside the picture; other products keep their shape", () => {
    for (const kind of ["pen", "thermos", "notebook", "pillow", "puzzle", "mousepad", "card", "flyer", "apparel"] as const) expect(thumbAspect(kind), kind).toBe(PICTURE_ASPECT[kind]);
    for (const [cw, ch] of [[21, 9.6], [21, 8], [19, 7], [22, 12.5]])
      for (const w of [120, 158, 257, 520]) {
        const h = Math.round(w / thumbAspect("mug"));
        const at = mugThumbLayout(w, h, { widthMm: cw! * 10, heightMm: ch! * 10 });
        expect(at.wrap.x).toBeGreaterThan(0);
        expect(at.wrap.x + at.wrap.w).toBeLessThan(w);
        expect(at.wrap.y + at.wrap.h).toBeLessThan(h);
        expect(at.wrap.w / at.wrap.h).toBeCloseTo(cw! / ch!, 0);
        // The mug keeps more than half of the picture.
        expect(at.wrap.y / h).toBeGreaterThan(0.55);
      }
  });

  it("the thumbnail turns to the photos; with none, to the marked spots", () => {
    const tpl = photoLayoutsFor("mug").find((t) => t.id === "foto-photo-text")!;
    const spec = mugSpecs(null)[0]!;
    const doc = instantiateStudioTemplate(tpl, "mug", [spec], "ru", {}, GALLERY_SURFACE);
    const spot = doc.surfaces[0]!.layers.find((l) => l.kind === "image")!;
    expect(mugThumbCenter(doc, spec.widthMm, 40)).toBeLessThan(spec.widthMm / 2);
    const filled: StudioDoc = { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.id === spot.id && l.kind === "image" ? { ...l, src: { localId: "a", naturalW: 3, naturalH: 2, mime: "image/jpeg" } } : l)) })) };
    expect(mugThumbCenter(filled, spec.widthMm, 40)).toBe(mugThumbCenter(doc, spec.widthMm, 40));
  });

  it("a gold mug's «white is not printed» is left out of the white gallery only", () => {
    const real = mugSpecs(GOLD);
    expect(real[0]!.whiteAs).toBe(GOLD);
    expect(gallerySpecs("mug", real, "white")[0]!.whiteAs).toBeUndefined();
    expect(real[0]!.whiteAs).toBe(GOLD);
  });

  it("pillows, puzzles, cards and flyers are untouched (no product colour there)", () => {
    for (const kind of ["pillow", "puzzle", "mousepad", "card", "flyer", "apparel"] as const) {
      const look: StudioProductLook = { kind, mug: null, color: RED, key: `${kind}:x` };
      expect(galleryLook(look), kind).toBe(look);
      expect(galleryInkColor(kind, RED), kind).toBe(RED);
      expect(galleryInkColor(kind, null), kind).toBeNull();
      const specs = studioSurfaces(kind);
      expect(gallerySpecs(kind, specs), kind).toBe(specs);
    }
  });
});
