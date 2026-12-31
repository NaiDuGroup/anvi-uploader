import { createCanvas } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import type { ShopSimpleKind } from "@/lib/storefront/types";
import { nodeAssets, nodeMeasure, registerCardFonts } from "./cardTestKit";
import { emptyStudioDoc, parseStudioDoc, updateLayer, type StudioDoc, type StudioKind, type StudioLayer, type StudioTextLayer } from "./document";
import { mapHistory, commit, initHistory, undo } from "./history";
import { newTextLayer } from "./layerFactory";
import { whiteOnMug } from "./mugInk";
import { photoLayoutsFor } from "./photoLayouts";
import { inkAfterMove, inkForProduct, startInk } from "./productInk";
import { evaluateStudioQuality } from "./quality";
import { drawPrintArea } from "./render";
import { initialSurfaceBases, studioSurfaces, thermosSpecs, type StudioSurfaceSpec } from "./surfaces";
import { instantiateStudioTemplate, studioTemplatesFor } from "./templates";
import { fitDocTexts } from "./textFit";
import { printsWhiteInk } from "./whiteInk";

/** Order #12322: a navy name with the strong shadow on a blue notebook. */
const NAVY = "#14213d";
const BLUE = "#17579a";
const LIGHT = "#ece8dd";
const STRONG = { color: "#000000", blurMm: 2, dxMm: 0.7, dyMm: 0.9 };

beforeAll(() => registerCardFonts());

function withText(kind: StudioKind, p: Partial<StudioTextLayer> = {}): StudioDoc {
  const d = emptyStudioDoc(kind, initialSurfaceBases(studioSurfaces(kind)));
  const s = d.surfaces[0]!;
  const t: StudioTextLayer = { ...newTextLayer(s, "title", "Анна"), sizePt: 24, color: NAVY, ...p };
  const m = nodeMeasure(t);
  return { ...d, surfaces: [{ ...s, layers: [{ ...t, ...m, x: (s.widthMm - m.w) / 2, y: (s.heightMm - m.h) / 2 }] }] };
}
const text = (d: StudioDoc): StudioTextLayer => d.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text")!;

function pixels(d: StudioDoc, spec: StudioSurfaceSpec): Buffer {
  const [w, h] = [Math.round(spec.widthMm * 8), Math.round(spec.heightMm * 8)];
  const c = createCanvas(w, h);
  drawPrintArea(c.getContext("2d") as unknown as CanvasRenderingContext2D, d.surfaces[0]!, spec, nodeAssets, w, h, { asPrinted: true });
  return Buffer.from(c.getContext("2d").getImageData(0, 0, w, h).data);
}

describe("products printed over white ink", () => {
  it("notebook, pen, thermos, apparel and the UV mugs; not sublimation or paper", () => {
    for (const k of ["notebook", "pen", "thermos", "apparel"] as const) expect(printsWhiteInk(k), k).toBe(true);
    for (const k of ["mug", "pillow", "puzzle", "mousepad", "card", "flyer"] as const) expect(printsWhiteInk(k, { simpleKind: "mug" as ShopSimpleKind }), k).toBe(false);
    expect(printsWhiteInk("mug", { simpleKind: "uvItem" })).toBe(true);
  });

  it("their surfaces say so, the upright thermos too", () => {
    for (const k of ["notebook", "pen", "thermos"] as const) expect(studioSurfaces(k)[0]!.whiteInk, k).toBe(true);
    expect(thermosSpecs(studioSurfaces("thermos"), "across")[0]!.whiteInk).toBe(true);
    for (const k of ["mug", "pillow", "puzzle", "mousepad", "card", "flyer"] as const) expect(studioSurfaces(k).some((s) => s.whiteInk), k).toBe(false);
  });

  it("a shadow saved in a design is not drawn there: the file is the one without it", () => {
    for (const kind of ["notebook", "pen", "thermos"] as const) {
      const spec = studioSurfaces(kind)[0]!;
      const size = kind === "notebook" ? {} : { sizePt: 12 };
      const saved = parseStudioDoc(JSON.parse(JSON.stringify(withText(kind, { ...size, shadow: STRONG }))))!;
      expect(text(saved).shadow, kind).toEqual(STRONG);
      const plain = { ...saved, surfaces: [{ ...saved.surfaces[0]!, layers: [{ ...text(saved), shadow: undefined }] }] };
      expect(pixels(saved, spec).equals(pixels(plain, spec)), kind).toBe(true);
      expect(pixels(saved, { ...spec, whiteInk: false }).equals(pixels(plain, spec)), kind).toBe(false);
    }
  });

  it("a sublimation mug keeps its shadow, a UV mug does not", () => {
    const spec = studioSurfaces("mug")[0]!;
    const [shadowed, plain] = [withText("mug", { shadow: STRONG }), withText("mug")];
    expect(pixels(shadowed, spec).equals(pixels(plain, spec))).toBe(false);
    expect(pixels(shadowed, { ...spec, whiteInk: true }).equals(pixels(plain, spec))).toBe(true);
  });
});

describe("see-through layers over white ink", () => {
  const spec = studioSurfaces("notebook")[0]!;

  it("a see-through text saved in a design is printed solid; a sublimation mug keeps it", () => {
    const [pale, solid] = [withText("notebook", { opacity: 0.4 }), withText("notebook")];
    expect(text(parseStudioDoc(JSON.parse(JSON.stringify(pale)))!).opacity).toBe(0.4);
    expect(pixels(pale, spec).equals(pixels(solid, spec))).toBe(true);
    const mug = studioSurfaces("mug")[0]!;
    expect(pixels(withText("mug", { opacity: 0.4 }), mug).equals(pixels(withText("mug"), mug))).toBe(false);
  });

  it("a band of a template keeps its opacity: solid, it would hide the photo", () => {
    const d = emptyStudioDoc("notebook", initialSurfaceBases([spec]));
    const band = (opacity?: number): StudioDoc => ({
      ...d,
      surfaces: [{ ...d.surfaces[0]!, layers: [{ id: "band", kind: "shape", shape: "rect", x: 20, y: 20, w: 60, h: 30, rotation: 0, fill: "#ffffff", ...(opacity ? { opacity } : {}) }] }],
    });
    expect(pixels(band(0.5), spec).equals(pixels(band(), spec))).toBe(false);
  });
});

describe("letters hard to read on the body colour", () => {
  const level = (d: StudioDoc, color: string, specs = studioSurfaces(d.kind)) => evaluateStudioQuality(d, specs, { productColorHex: color }).find((i) => i.code === "lowContrast")?.level;

  it("navy on the blue notebook of order #12322 warns in yellow, with its shadow too", () => {
    expect(level(withText("notebook"), BLUE)).toBe("yellow");
    expect(level(withText("notebook", { shadow: STRONG }), BLUE)).toBe("yellow");
    expect(level(withText("notebook", { color: "#ffffff" }), BLUE)).toBeUndefined();
    // An outline that reads keeps the letters readable.
    expect(level(withText("notebook", { stroke: { color: "#ffffff", widthMm: 0.4 } }), BLUE)).toBeUndefined();
  });

  it("the same on a pen and a UV mug; a sublimation mug and a white cover as before", () => {
    expect(level(withText("pen", { sizePt: 12 }), BLUE)).toBe("yellow");
    expect(level(withText("mug"), BLUE, studioSurfaces("mug").map((s) => ({ ...s, whiteInk: true })))).toBe("yellow");
    expect(level(withText("mug"), BLUE)).toBeUndefined();
    // Gold on white, 2.4 : 1.
    expect(level(withText("notebook", { color: "#c9a227" }), "#ffffff")).toBeUndefined();
  });

  it("over an empty photo spot of a walk-in layout too: nothing is printed there", () => {
    const specs = studioSurfaces("notebook").map((s) => ({ ...s, walkIn: true }));
    for (const tpl of photoLayoutsFor("notebook")) {
      for (const hex of [BLUE, LIGHT, "#1b1b1f", "#ffffff"]) {
        const d = fitDocTexts(instantiateStudioTemplate(tpl, "notebook", specs, "ru", { name: "Анна" }, hex), nodeMeasure, "all", specs);
        expect(level(d, hex, specs), `${tpl.id} ${hex}`).toBeUndefined();
        if (hex === BLUE && text(d)) expect(level(updateLayer(d, text(d).id, { color: NAVY }), hex, specs), tpl.id).toBe("yellow");
      }
    }
  });

  it("no built-in template warns on any body colour because of it", () => {
    // The site's body colours, light to dark, and the middle tones where neither ink is far away.
    const bodies = ["#ffffff", "#f3efe0", LIGHT, "#e8d1a6", "#d5baa7", "#ffe400", "#b8985a", "#a6443e", "#b63935", "#dc002e", "#48844c", "#2f7a4a", BLUE, "#0060a9", "#2f6fd0", "#2f3fc8", "#7b4fa0", "#808080", "#4d3f3c", "#1f2a4d", "#001d43", "#1b1b1f"];
    for (const kind of ["notebook", "pen", "mug"] as const) {
      const specs = studioSurfaces(kind).map((s) => ({ ...s, whiteInk: true }));
      if (kind === "mug") expect(whiteOnMug(kind, { simpleKind: "uvItem" }, BLUE)).toBeUndefined();
      for (const tpl of [...photoLayoutsFor(kind), ...studioTemplatesFor(kind)]) {
        for (const hex of bodies) {
          const d = fitDocTexts(instantiateStudioTemplate(tpl, kind, specs, "ru", { name: "Анна" }, hex), nodeMeasure, "all", specs);
          const found = (whiteInk: boolean) => evaluateStudioQuality(d, specs.map((s) => ({ ...s, whiteInk })), { productColorHex: hex }).filter((i) => i.code === "lowContrast");
          expect(found(true), `${kind} ${tpl.id} ${hex}`).toEqual(found(false));
        }
      }
    }
  }, 120_000);
});

describe("the caption of a photo layout follows the cover", () => {
  const specs = studioSurfaces("notebook");
  const fit = (d: StudioDoc) => fitDocTexts(d, nodeMeasure, "all", specs);
  const open = (id: string, hex: string) => fit(instantiateStudioTemplate(photoLayoutsFor("notebook").find((t) => t.id === id)!, "notebook", specs, "ru", { name: "Анна" }, hex));
  const setPhoto = (d: StudioDoc, on: boolean): StudioDoc =>
    fit({ ...d, surfaces: d.surfaces.map((s) => ({ ...s, layers: s.layers.map((l): StudioLayer => (l.kind === "image" ? { ...l, src: on ? { localId: "p", naturalW: 3000, naturalH: 4000 } : null } : l)) })) });

  it("no photo: readable on every cover, and back", () => {
    for (const id of ["foto-panorama", "foto-split-horizontal"]) {
      const light = open(id, LIGHT);
      expect(text(light).color, id).toBe(NAVY);
      const blue = fit(inkForProduct(light, BLUE));
      expect(text(blue).color, id).toBe("#ffffff");
      expect(text(blue).room!.inks, id).toEqual({ photo: "#ffffff", bare: "#ffffff" });
      expect(text(fit(inkForProduct(blue, LIGHT))).color, id).toBe(NAVY);
      expect(inkForProduct(blue, BLUE), id).toBe(blue);
    }
  });

  it("with a photo the letters over it stay; without it again they read on the new cover", () => {
    const blue = fit(inkForProduct(setPhoto(open("foto-panorama", BLUE), true), LIGHT));
    expect(text(blue).color).toBe("#ffffff");
    expect(text(setPhoto(blue, false)).color).toBe(NAVY);
  });

  it("every undo step follows", () => {
    const first = open("foto-panorama", LIGHT);
    const h = mapHistory(commit(initHistory(first), updateLayer(first, text(first).id, { bold: false })), (d) => inkForProduct(d, BLUE));
    expect(text(h.present).color).toBe("#ffffff");
    expect(text(undo(h).present).color).toBe("#ffffff");
  });

  it("a colour picked by hand stays, also the Studio's own navy (the panel drops the inks)", () => {
    const d = open("foto-panorama", LIGHT);
    const t = text(d);
    expect(text(inkForProduct(updateLayer(d, t.id, { color: "#b5532f" }), BLUE)).color).toBe("#b5532f");
    const picked = updateLayer(d, t.id, { color: NAVY, room: { ...t.room!, inks: undefined } });
    expect(text(fit(inkForProduct(picked, BLUE))).color).toBe(NAVY);
    expect(text(setPhoto(picked, true)).color).toBe(NAVY);
  });
});

describe("a text dragged between a photo and the bare cover", () => {
  const W = 140;
  const photo: StudioLayer = { id: "photo", kind: "image", x: 0, y: 0, w: W, h: 80, rotation: 0, src: { localId: "p", naturalW: 3000, naturalH: 2000 }, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } };
  const at = (y: number, p: Partial<StudioTextLayer>): StudioDoc => {
    const d = withText("notebook", { id: "t", ...p });
    return { ...d, surfaces: [{ ...d.surfaces[0]!, layers: [photo, { ...text(d), y }] }] };
  };
  const moved = (d: StudioDoc, y: number, body: string, sampled: string | null = "#f0f0f0") => text(inkAfterMove(d, updateLayer(d, "t", { y }), body, () => sampled));

  it("takes the ink that reads there, and goes on following the cover", () => {
    // Navy over a pale photo, dropped on the blue cover.
    const over = at(30, { color: NAVY, autoInk: { base: NAVY, shown: NAVY } });
    const t = moved(over, 150, BLUE);
    expect(t).toMatchObject({ color: "#ffffff", autoInk: { base: NAVY, shown: "#ffffff" } });
    expect(startInk({ ...t, color: NAVY }, LIGHT).color).toBe(NAVY);
    // And back over the pale photo; a photo not loaded yet says nothing.
    const off = at(150, { color: "#ffffff", autoInk: { base: NAVY, shown: "#ffffff" } });
    expect(moved(off, 30, BLUE).color).toBe(NAVY);
    expect(moved(off, 30, BLUE, null).color).toBe("#ffffff");
  });

  it("a colour picked by hand, a move on the same ground and another change leave it", () => {
    expect(moved(at(30, { color: NAVY }), 150, BLUE).color).toBe(NAVY);
    expect(moved(at(30, { color: NAVY, autoInk: { base: NAVY, shown: "#ffffff" } }), 150, BLUE).color).toBe(NAVY);
    const over = at(30, { color: NAVY, autoInk: { base: NAVY, shown: NAVY } });
    for (const next of [updateLayer(over, "t", { y: 40 }), updateLayer(over, "t", { bold: false })]) expect(inkAfterMove(over, next, BLUE, () => "#000000")).toBe(next);
  });

  it("a caption with two inks takes the other one", () => {
    const room = { w: 0.9, h: 0.1, cx: 0.5, cy: 0.2, inks: { photo: "#ffffff", bare: NAVY } };
    expect(moved(at(30, { color: "#ffffff", room }), 150, LIGHT).color).toBe(NAVY);
    expect(moved(at(150, { color: NAVY, room }), 30, LIGHT).color).toBe("#ffffff");
    expect(moved(at(30, { color: "#b5532f", room }), 150, LIGHT).color).toBe("#b5532f");
  });
});
