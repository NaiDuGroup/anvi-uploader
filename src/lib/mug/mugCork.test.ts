import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { studioMugLook, mugLookKey } from "@/lib/studio/mugLook";
import { mugMockupGeometry } from "@/lib/studio/productMockup";
import { applyMugCeramicMaterials, MUG_MESH_BODY, MUG_MESH_CORK, MUG_MESH_HANDLE, MUG_MESH_LID } from "./mug3dMaterials";
import { corkPixels } from "./mugCorkTexture";
import { MUG_UNIT_PER_CM, buildMug, handleReachCm, mugFrameHalfExtents, mugLabelGeometry, mugLabelPlacement } from "./mugGeometry";
import { mugHas3dThumbs, mugHasCork, mugUsesGlb } from "./mugGlbConfig";
import { mugVariantToSnapshot, parseMugProductSnapshot } from "./mugProductSnapshot";
import { MUG_SHAPE_DEFAULTS, parseMugShape, type MugShape } from "./mugShape";
import { mugAttributesJson, parseMugAttributes } from "./mugVariantAttributes";

const SIZES = { bodyHeightCm: 10.6, topDiameterCm: 8.4, bottomDiameterCm: 8.4, handleStyle: "classic" };
/** CORK-320, print 21 × 8. */
const CORK: MugShape = parseMugShape({ ...SIZES, corkBaseHeightCm: 2.75, hasLid: true });
const PRINT = { widthCm: 21, heightCm: 8 };

function boxCm(o: THREE.Object3D | undefined): THREE.Box3 {
  const b = new THREE.Box3().setFromObject(o!);
  return new THREE.Box3(b.min.divideScalar(MUG_UNIT_PER_CM), b.max.divideScalar(MUG_UNIT_PER_CM));
}

describe("cork fields", () => {
  it("are read with their hundredths and stay off mugs without them", () => {
    expect(CORK).toEqual({ ...SIZES, corkBaseHeightCm: 2.75, hasLid: true });
    for (const v of [0, null, undefined, "", "abc", -1, Number.NaN]) {
      expect(parseMugShape({ ...SIZES, corkBaseHeightCm: v, hasLid: false })).toEqual(SIZES);
    }
  });

  it("leave ceramic to print on", () => {
    expect(parseMugShape({ ...SIZES, corkBaseHeightCm: 25 }).corkBaseHeightCm).toBeCloseTo(6.36, 5);
    expect(parseMugShape({ ...SIZES, corkBaseHeightCm: 0.1 }).corkBaseHeightCm).toBe(0.5);
  });

  it("round-trip through the card and the order snapshot; an ordinary mug stores nothing new", () => {
    const source = (attributes: unknown) => ({
      id: "35081b0d-e141-481c-b896-609b1a39e4c8",
      sellPrice: null,
      avgCost: null,
      purchaseCost: null,
      item: { sku: "CORK-320", nameRo: "a", nameRu: "b", nameEn: "c", imageUrl: null, attributes },
    });
    const card = JSON.parse(JSON.stringify(mugAttributesJson(parseMugAttributes(CORK))));
    expect(card).toMatchObject({ corkBaseHeightCm: 2.75, hasLid: true });
    const snap = parseMugProductSnapshot(JSON.parse(JSON.stringify(mugVariantToSnapshot(source(card)))));
    expect(parseMugShape(snap)).toEqual(CORK);

    const plain = mugAttributesJson(parseMugAttributes({}));
    const plainSnap = mugVariantToSnapshot(source(plain));
    for (const o of [plain, plainSnap]) {
      expect(o).not.toHaveProperty("corkBaseHeightCm");
      expect(o).not.toHaveProperty("hasLid");
    }
  });

  it("make another thumbnail picture", () => {
    const key = (x: object) => mugLookKey(studioMugLook({ ...SIZES, ...x }));
    expect(new Set([key({}), key({ corkBaseHeightCm: 2.75 }), key({ corkBaseHeightCm: 2.75, hasLid: true }), key({ corkBaseHeightCm: 3 })]).size).toBe(4);
  });
});

describe("cork-base mug in 3D", () => {
  it("is lathed, not the GLB, and still gets 3D thumbnails", () => {
    expect(mugHasCork(CORK)).toBe(true);
    expect(mugUsesGlb(CORK)).toBe(false);
    expect(mugHas3dThumbs(CORK)).toBe(true);
    expect(mugHasCork(MUG_SHAPE_DEFAULTS)).toBe(false);
    expect(mugUsesGlb(MUG_SHAPE_DEFAULTS)).toBe(true);
  });

  it("stands on the cork: cork below, ceramic and handle above", () => {
    const { group } = buildMug(CORK, PRINT);
    const cork = boxCm(group.getObjectByName(MUG_MESH_CORK));
    expect(cork.min.y).toBeCloseTo(0, 3);
    expect(cork.max.y).toBeCloseTo(2.75, 3);
    const body = boxCm(group.getObjectByName(MUG_MESH_BODY));
    expect(body.min.y).toBeGreaterThan(2.65);
    expect(boxCm(group.getObjectByName(MUG_MESH_HANDLE)).min.y).toBeGreaterThan(2.75);
    expect(boxCm(group).max.y).toBeLessThan(10.6 + 0.4);
  });

  it("the lid never comes down over the outside wall", () => {
    const lid = boxCm(buildMug(CORK).group.getObjectByName(MUG_MESH_LID));
    expect(lid.min.y).toBeGreaterThan(9.4);
    expect(lid.max.z).toBeLessThan(4.2);
    expect(buildMug({ ...CORK, hasLid: undefined }).group.getObjectByName(MUG_MESH_LID)).toBeUndefined();
  });

  it("faces of every part look outwards", () => {
    const { group } = buildMug(CORK);
    const up = (name: string) => {
      const n = (group.getObjectByName(name) as THREE.Mesh).geometry.getAttribute("normal");
      let s = 0;
      for (let i = 0; i < n.count; i++) s += n.getY(i);
      return s / n.count;
    };
    expect(up(MUG_MESH_LID)).toBeGreaterThan(0.5);
    expect(up(MUG_MESH_CORK)).toBeLessThan(0);
  });

  it.each([
    [PRINT, CORK],
    [{ widthCm: 21, heightCm: 6 }, CORK],
    [PRINT, { ...CORK, bodyHeightCm: 9 }],
  ])("the print %j sits on the ceramic only, in its own proportions", (print, shape) => {
    const l = mugLabelPlacement(shape, print);
    const low = (l.centerY - l.height / 2) / MUG_UNIT_PER_CM;
    const top = (l.centerY + l.height / 2) / MUG_UNIT_PER_CM;
    expect(low).toBeGreaterThan(shape.corkBaseHeightCm!);
    expect(top).toBeLessThan(shape.bodyHeightCm);
    const widthCm = l.thetaLength * (shape.topDiameterCm / 2);
    expect(widthCm / (l.height / MUG_UNIT_PER_CM)).toBeCloseTo(print.widthCm / print.heightCm, 5);
    const geom = mugLabelGeometry(shape, l);
    const y = geom.getAttribute("position");
    for (let i = 0; i < y.count; i++) expect(Number.isFinite(y.getX(i))).toBe(true);
  });

  it("the handle stays in the frame", () => {
    expect(mugFrameHalfExtents(CORK).halfWidth / MUG_UNIT_PER_CM).toBeGreaterThan(4.2 + handleReachCm(CORK));
  });

  it("cork and lid keep their own look whatever the finish", () => {
    const { group } = buildMug(CORK);
    applyMugCeramicMaterials(group, { bodyColorHex: "#ff0000", handleColorHex: "#00ff00", surface: { finish: "glitter" } });
    const cork = (group.getObjectByName(MUG_MESH_CORK) as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(cork.map).toBeTruthy();
    expect(cork.metalness).toBe(0);
    const lid = (group.getObjectByName(MUG_MESH_LID) as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(lid.color.getHexString()).toBe("f7f7f5");
  });

  it("the cork tile is brown and has grain", () => {
    const px = corkPixels(256, 64);
    const sum = [0, 0, 0];
    let min = 255;
    let max = 0;
    for (let i = 0; i < px.length; i += 4) {
      for (let c = 0; c < 3; c++) sum[c]! += px[i + c]!;
      min = Math.min(min, px[i]!);
      max = Math.max(max, px[i]!);
    }
    expect(sum[0]!).toBeGreaterThan(sum[1]!);
    expect(sum[1]!).toBeGreaterThan(sum[2]!);
    expect(max - min).toBeGreaterThan(60);
  });
});

describe("cork-base mug drawn flat", () => {
  it("keeps the print off the cork", () => {
    const g = mugMockupGeometry({ shape: CORK, print: PRINT }, 80, 320, 280);
    expect(g.corkHeight).toBeCloseTo(2.75 * g.k, 5);
    expect(g.labelTop + g.labelHeight).toBeLessThan(g.yBottom - g.corkHeight);
    expect(g.labelTop).toBeGreaterThan(g.yTop);
    expect(mugMockupGeometry({ shape: MUG_SHAPE_DEFAULTS, print: null }, 96, 320, 280)).toMatchObject({ corkHeight: 0, radiusMm: 41 });
  });
});
