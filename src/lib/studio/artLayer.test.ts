import { describe, expect, it } from "vitest";
import { adaptStudioDoc } from "./adapt";
import { apparelLayerPrints } from "./apparel";
import { addLayer, emptyStudioDoc, parseStudioDoc, type StudioArtLayer, type StudioDoc, type StudioTextLayer } from "./document";
import { artPlace, newArtLayer, newTextLayer } from "./layerFactory";
import { surfaceOver } from "./mugInk";
import { evaluateStudioQuality, studioInkFor } from "./quality";
import { carryOverTemplate } from "./smartFields";
import { studioSurfaces, surfaceBase } from "./surfaces";
import { turnThermosDoc } from "./turnThermos";

const ART: StudioArtLayer["art"] = { w: 20, h: 10, colors: ["#c0392b", "#ffffff"], paths: [{ d: "M0 0H20V10H0Z", c: 0 }, { d: "M5 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z", c: 1, e: 1 }] };
const specs = studioSurfaces("mug");
const mug = (): StudioDoc => emptyStudioDoc("mug", specs.map(surfaceBase));
const heart = (over: Partial<StudioArtLayer> = {}): StudioArtLayer => ({ ...newArtLayer(specs[0]!, ART, { id: "heart", name: "Сердце", place: "figure" }), ...over });
const withArt = (l: StudioArtLayer, d = mug()): StudioDoc => addLayer(d, d.surfaces[0]!.id, l);
const artsOf = (d: StudioDoc) => d.surfaces.flatMap((s) => s.layers.filter((l): l is StudioArtLayer => l.kind === "art"));

describe("library graphics in a design", () => {
  it("are saved with the design, drawing and colours, and read back the same", () => {
    const d = withArt(heart({ colors: ["#14213d", "#ffffff"], flipX: true }));
    expect(parseStudioDoc(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  it("refuse what is not a drawing", () => {
    const bad = (art: unknown) => parseStudioDoc(withArt({ ...heart(), art } as StudioArtLayer));
    expect(bad({ ...ART, paths: [{ d: "M0 0<script>", c: 0 }] })).toBeNull();
    expect(bad({ ...ART, paths: [] })).toBeNull();
    expect(bad({ ...ART, colors: ["red"] })).toBeNull();
    expect(parseStudioDoc(withArt(heart()))).not.toBeNull();
  });

  it("start in their own proportions: a figure beside, a frame inside the safe area, a long line across", () => {
    for (const kind of ["mug", "notebook", "thermos", "pen"] as const) {
      const s = studioSurfaces(kind)[0]!;
      for (const [section, art] of [["love", ART], ["frames", ART], ["frames", { ...ART, w: 200, h: 6 }]] as const) {
        const l = newArtLayer(s, art, { id: "x", name: "x", place: artPlace(section, art) });
        expect(l.w / l.h).toBeCloseTo(art.w / art.h, 5);
        expect(l.x).toBeGreaterThanOrEqual(0);
        expect(l.y).toBeGreaterThanOrEqual(0);
        expect(l.x + l.w).toBeLessThanOrEqual(s.widthMm + 1e-6);
        expect(l.y + l.h).toBeLessThanOrEqual(s.heightMm + 1e-6);
      }
    }
    expect(artPlace("frames", ART)).toBe("around");
    expect(artPlace("ribbons", { w: 200, h: 6 })).toBe("line");
  });

  it("stay when the customer picks another template, repeated ones too", () => {
    const old = withArt(heart({ colors: ["#14213d", "#ffffff"] }), withArt(heart()));
    const next = carryOverTemplate(old, mug());
    expect(artsOf(next).map((l) => l.colors[0])).toEqual(["#c0392b", "#14213d"]);
  });

  it("come along to the other way round of the thermos and back, with a new colour", () => {
    const [along] = studioSurfaces("thermos");
    const base = emptyStudioDoc("thermos", [surfaceBase(along!)]);
    const twin = emptyStudioDoc("thermos", [{ ...surfaceBase(along!), id: "tall", widthMm: along!.heightMm, heightMm: along!.widthMm }]);
    const there = turnThermosDoc(withArt(heart(), base), twin, null);
    expect(artsOf(there)).toHaveLength(1);
    const inked: StudioDoc = { ...there, surfaces: there.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "art" ? { ...l, colors: ["#1f6b3a", "#ffffff"] } : l)) })) };
    const second = addLayer(inked, "tall", heart());
    const back = turnThermosDoc(second, null, null);
    expect(artsOf(back).map((l) => l.colors[0]).sort()).toEqual(["#1f6b3a", "#c0392b"]);
  });

  it("go with the design to another product", () => {
    const s = studioSurfaces("notebook");
    expect(artsOf(adaptStudioDoc(withArt(heart()), "notebook", s))).toHaveLength(1);
  });

  it("count as something to print", () => {
    expect(evaluateStudioQuality(mug(), specs).map((i) => i.code)).toContain("designEmpty");
    expect(evaluateStudioQuality(withArt(heart()), specs)).toEqual([]);
    expect(apparelLayerPrints(heart())).toBe(true);
    expect(apparelLayerPrints(heart({ hidden: true }))).toBe(false);
  });

  it("are checked: cut off, or lost on the product only when every colour is", () => {
    expect(evaluateStudioQuality(withArt(heart({ x: 1000 })), specs)[0]).toMatchObject({ level: "red", code: "outside" });
    expect(evaluateStudioQuality(withArt(heart({ colors: ["#fefefe", "#ffffff"] })), specs).map((i) => i.code)).toEqual(["lowContrast"]);
    expect(evaluateStudioQuality(withArt(heart()), specs, { productColorHex: "#c0392b" })).toEqual([]);
  });

  it("around a text raise no warning; on the letters they do", () => {
    const text: StudioTextLayer = { ...newTextLayer(specs[0]!, "title", "Анна"), placeholder: false, by: "visitor" };
    const d = withArt(heart({ x: 60, y: 10, w: 90, h: 76 }), addLayer(mug(), "wrap", text));
    const codes = (covers: boolean) => evaluateStudioQuality(d, specs, { artCovers: () => covers }).map((i) => i.code);
    expect(codes(false)).toEqual([]);
    expect(codes(true)).toEqual(["overlap"]);
  });

  it("leave the ink of a text inside them to the product, and take the colour of a coloured mug", () => {
    const d = withArt(heart());
    const box = { x: 100, y: 40, w: 10, h: 10 };
    expect(studioInkFor(d.surfaces[0]!, box, "#101010")).toBe("#ffffff");
    expect(artsOf({ ...d, surfaces: [surfaceOver(d.surfaces[0]!, "#ff0000")] })[0]!.colors[1]).toBe("#ff0000");
  });
});
