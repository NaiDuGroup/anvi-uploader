import { describe, expect, it } from "vitest";
import { pillowLineTiles } from "@/lib/pillow/pillowBatch";
import { checkPillowArtwork } from "@/lib/pillow/pillowArtwork";
import { PILLOW_FABRICS, PILLOW_FABRIC_HEX, pillowPrintShare, pillowSideFabric } from "@/lib/pillow/pillowFabric";
import { pillowHalfExtents, pillowMesh } from "@/lib/pillow/pillowMesh";
import { PILLOW_PRINT_GRID } from "@/lib/pillow/pillowPhotos.gen";
import { pillowPattern } from "@/lib/pillow/pillowTextures";
import { addLayer, emptyStudioDoc, fitDocToSurfaces, parseStudioDoc, type StudioDoc, type StudioImageLayer } from "./document";
import { pillowPrintBox, pillowBackdropBox } from "./pillowMockup";
import { addPillowBack, applyTemplateToSide, pillowHasBack, pillowSides, removePillowBack } from "./pillow";
import { studioUvItem } from "./productLine";
import { evaluateStudioQuality, studioQualityMessage } from "./quality";
import { docSurfaceBases, initialSurfaceBases, studioSurfaces } from "./surfaces";
import { SQUARE_TEMPLATES } from "./squareTemplates";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor } from "./templates";

const at = (cm: number) => studioSurfaces("pillow", { widthCm: cm, heightCm: cm, dpi: 300 });
const tpl = (id: string, cm = 27): StudioDoc => instantiateStudioTemplate(studioTemplateById(id)!, "pillow", at(cm), "ru", {}, "#ffffff");
const photo = (px: number, mm = 270): StudioImageLayer => ({ id: "p", kind: "image", x: 0, y: 0, w: mm, h: mm, rotation: 0, src: { localId: "a", naturalW: px, naturalH: px }, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });

describe("pillow surfaces", () => {
  it("exports exactly the files the A3 sheets take: 3189 px and 3425 px a side, both sides", () => {
    for (const [cm, px] of [[27, 3189], [29, 3425]] as const) {
      const specs = at(cm);
      expect(specs.map((s) => [s.id, s.pxW, s.pxH, s.dpi, s.optional ?? false])).toEqual([["front", px, px, 300, false], ["back", px, px, 300, true]]);
      // Nothing is trimmed off a cushion.
      expect(specs.every((s) => s.bleedMm === 0 && !s.trimmed && s.safeMm === 8)).toBe(true);
      expect(checkPillowArtwork({ width: px, height: px }, { widthCm: cm, heightCm: cm })).toMatchObject({ dpi: 300, lowRes: false, white: null });
    }
  });

  it("the sheets lay out front and back of every piece", () => {
    const f = (side: string) => ({ id: side, fileName: `${side}.png`, fileUrl: `uploads/1762250000000-${side}.png`, paperType: `sublimation:${side}`, copies: 2 });
    const line = { orderId: "o", orderNumber: 1, orderLineId: "l", files: [f("front"), f("back")], facts: { kind: "sublimation", data: { categoryCode: "pillows", twoSided: true, quantity: 2, printSize: { widthCm: 29, heightCm: 29 }, itemName: "P" } } };
    const r = pillowLineTiles(line as unknown as Parameters<typeof pillowLineTiles>[0]);
    if ("problem" in r) throw new Error(r.problem.code);
    expect(r.tiles.map((t) => t.side)).toEqual(["front", "front", "back", "back"]);
  });

  it("starts with the front only; the stand-in item carries the cover", () => {
    expect(initialSurfaceBases(at(27)).map((s) => s.id)).toEqual(["front"]);
    const item = studioUvItem("pillow", { simpleKind: "sublItem", printAreaCm: null, name: "P", slug: "p" }, { id: "v", hex: "#dccdb2", fabric: "linen", printCm: { widthCm: 29, heightCm: 29 } }, null);
    expect(item).toMatchObject({ printWidthCm: 29, printHeightCm: 29, printDpi: 300, fabric: "linen", bodyColorHex: "#dccdb2" });
  });
});

describe("pillow back", () => {
  it("copy has the front's design with its own layers; blank is empty; taking it off restores one side", () => {
    const doc = tpl("sq-bday");
    const copy = addPillowBack(doc, at(27), "copy");
    expect([pillowSides(doc), pillowSides(copy)]).toEqual([1, 2]);
    expect(copy.surfaces[1]!.layers).toHaveLength(doc.surfaces[0]!.layers.length);
    expect(copy.surfaces[1]!.background).toBe(doc.surfaces[0]!.background);
    const ids = copy.surfaces.flatMap((s) => s.layers.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(parseStudioDoc(copy)).not.toBeNull();
    expect(addPillowBack(doc, at(27), "blank").surfaces[1]).toMatchObject({ id: "back", background: null, layers: [] });
    expect(removePillowBack(copy)).toEqual(doc);
    expect(pillowHasBack(addPillowBack(copy, at(27), "blank"))).toBe(true);
  });

  it("another cover (27 → 29 → 27 cm): both sides follow, nothing is lost", () => {
    const doc = addPillowBack(tpl("sq-photo-names"), at(27), "copy");
    const linen = fitDocToSurfaces(doc, docSurfaceBases(doc, at(29)));
    expect(linen.surfaces.map((s) => [s.id, s.widthMm, s.layers.length])).toEqual([["front", 290, 3], ["back", 290, 3]]);
    const l0 = doc.surfaces[0]!.layers[0]!;
    expect(linen.surfaces[0]!.layers[0]!.w).toBeCloseTo((l0.w * 290) / 270, 6);
    const home = fitDocToSurfaces(linen, docSurfaceBases(linen, at(27)));
    for (const [i, s] of home.surfaces.entries()) for (const [j, l] of s.layers.entries()) expect(l.w).toBeCloseTo(doc.surfaces[i]!.layers[j]!.w, 6);
    // A photo over the whole print still covers it.
    const full = addLayer(emptyStudioDoc("pillow", initialSurfaceBases(at(27))), "front", photo(3000));
    const l = fitDocToSurfaces(full, docSurfaceBases(full, at(29))).surfaces[0]!.layers[0]!;
    for (const [got, want] of [[l.x, 0], [l.y, 0], [l.w, 290], [l.h, 290]] as const) expect(got).toBeCloseTo(want, 6);
  });

  it("a template goes on the side being edited, with its photo; the other side stays", () => {
    let doc = addPillowBack(tpl("sq-text"), at(27), "blank");
    doc = addLayer(doc, "back", photo(3000));
    const next = applyTemplateToSide(doc, tpl("sq-round"), "back");
    expect(next.surfaces[0]).toEqual(doc.surfaces[0]);
    expect(next.templateId).toBe("sq-text");
    expect(next.surfaces[1]!.id).toBe("back");
    expect(next.surfaces[1]!.layers.find((l) => l.kind === "image")).toMatchObject({ src: { localId: "a" }, mask: "circle" });
    expect(applyTemplateToSide(doc, tpl("sq-round"), "front").templateId).toBe("sq-round");
  });
});

describe("pillow checks", () => {
  const withPhoto = (px: number) => addLayer(emptyStudioDoc("pillow", initialSurfaceBases(at(27))), "front", photo(px));
  const levels = (d: StudioDoc) => evaluateStudioQuality(d, at(27)).map((i) => `${i.level}:${i.code}`);

  it("judges a photo at 150 dpi: a messenger photo passes, a tiny one is stopped", () => {
    expect(levels(withPhoto(1600))).toEqual([]);
    expect(levels(withPhoto(1100))).toEqual(["yellow:photoDpi"]);
    expect(levels(withPhoto(500))).toEqual(["red:photoDpi"]);
  });

  it("an empty back blocks and says which side it is", () => {
    const items = evaluateStudioQuality(addPillowBack(withPhoto(3200), at(27), "blank"), at(27));
    expect(items.map((i) => [i.level, i.code])).toEqual([["red", "designEmpty"]]);
    expect(studioQualityMessage(items[0]!, "ru").title).toMatch(/^Оборот: /);
  });

  it("says nothing about a cut line: a pillow print is not trimmed", () => {
    const off = (x: number): StudioDoc => {
      const d = tpl("sq-monogram");
      return { ...d, surfaces: d.surfaces.map((s) => ({ ...s, layers: s.layers.filter((l) => l.kind === "text").map((l) => ({ ...l, x })) })) };
    };
    const codes = [off(-20), off(3)].flatMap((d) => evaluateStudioQuality(d, at(27)).map((i) => i.code));
    expect(codes).toEqual(expect.arrayContaining(["printEdge", "pillowEdge"]));
    expect(codes.some((c) => c === "trim" || c === "safeZone")).toBe(false);
    for (const lang of ["ro", "ru", "en"] as const) for (const code of ["printEdge", "pillowEdge"] as const) expect(Object.values(studioQualityMessage({ code }, lang)).join(" ")).not.toMatch(/обрез|tăi|\bcut\b|trim/i);
  });

  it("white letters on bare linen are pointed out, navy ones are not", () => {
    const text = (color: string): StudioDoc => {
      const d = tpl("sq-text", 29);
      return { ...d, surfaces: d.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "text" ? { ...l, color } : l)) })) };
    };
    const codes = (d: StudioDoc) => evaluateStudioQuality(d, at(29), { productColorHex: PILLOW_FABRIC_HEX.linen }).map((i) => i.code);
    expect(codes(text("#ffffff"))).toContain("lowContrast");
    expect(codes(text("#14213d"))).not.toContain("lowContrast");
  });
});

describe("pillow templates", () => {
  it("cover photos, text, a collage and the New Year, for the cushion only", () => {
    expect(SQUARE_TEMPLATES.length).toBeGreaterThanOrEqual(10);
    expect(studioTemplatesFor("pillow").map((t) => t.id)).toEqual(SQUARE_TEMPLATES.map((t) => t.id));
    expect(studioTemplatesFor("pillow", { occasion: "xmas" }).length).toBeGreaterThanOrEqual(2);
    expect(studioTemplatesFor("mug").some((t) => t.id.startsWith("sq-"))).toBe(false);
  });
});

describe("the cushion itself", () => {
  it("both sheets meet along one seam, normals point outwards, print in the middle", () => {
    const [f, b] = [pillowMesh("front"), pillowMesh("back")];
    const row = f.cells + 1;
    for (let i = 0; i < row; i++) for (const v of [i, i * row, i * row + f.cells, f.cells * row + i]) for (let k = 0; k < 3; k++) expect(f.position[v * 3 + k]).toBeCloseTo(b.position[v * 3 + k]!, 3);
    const mid = ((f.cells / 2) * row + f.cells / 2) * 3;
    expect(f.normal[mid + 2]).toBeGreaterThan(0.9);
    expect(b.normal[mid + 2]).toBeLessThan(-0.9);
    // Seen from behind, the back reads left to right.
    expect(b.uv[0]).toBe(1);
    const e = pillowHalfExtents();
    expect(e.z * 2).toBeGreaterThan(0.4);
    expect(e.z * 2).toBeLessThan(0.9);
    expect(f.position.every(Number.isFinite)).toBe(true);
  });

  it("the print keeps its true share of the cover, in 3D and in the picture", () => {
    expect(pillowPrintShare("satin", 27)).toBeCloseTo(0.675);
    expect(pillowPrintShare("linen", 29)).toBeCloseTo(29 / 43);
    for (const f of PILLOW_FABRICS) {
      expect(PILLOW_PRINT_GRID[f]).toHaveLength(162);
      const box = pillowPrintBox(f);
      expect(box.w / box.h).toBeGreaterThan(0.93);
      expect(box.w / box.h).toBeLessThan(1.07);
      const bd = pillowBackdropBox(f, 270);
      expect(-bd.x / bd.w).toBeCloseTo(box.x);
    }
    expect(pillowSideFabric("sequin", "back")).toBe("satin");
    expect(pillowSideFabric("linen", "back")).toBe("linen");
  });

  it("patterns are drawn once per cover", () => {
    expect(pillowPattern("satin")).toBe(pillowPattern("satin"));
    expect(pillowPattern("sequin").size).toBe(512);
  });
});
