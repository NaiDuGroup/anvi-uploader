import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { MUG_UNIT_PER_CM } from "@/lib/mug/mugGeometry";
import { buildThermos, THERMOS_MESH, thermosFrameHalfExtents, thermosLabelGeometry, thermosLabelPlacement, thermosPrintShare, thermosRangeOffset, thermosStage } from "./thermosGeometry";
import { standingOfFile } from "./thermosPrint";
import { THERMOS, THERMOS_BODY_BOTTOM_CM, THERMOS_BODY_TOP_CM, THERMOS_PRINT_CENTER_CM, thermosDigitSegments, thermosDisplay, thermosLook } from "./thermosShape";

const PRINT = { widthCm: 2.5, heightCm: 17 };
const WHITE = { bodyHex: "#ffffff", metallic: false };
const cm = (v: number) => v / MUG_UNIT_PER_CM;
const mesh = (g: THREE.Group, name: string) => g.getObjectByName(name) as THREE.Mesh;
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

describe("thermos model", () => {
  it("is a straight cylinder 6.5 × 22.5 cm standing on the table", () => {
    const b = box(buildThermos(WHITE));
    expect(cm(b.max.x - b.min.x)).toBeCloseTo(THERMOS.diameterCm, 2);
    expect(cm(b.max.z - b.min.z)).toBeCloseTo(THERMOS.diameterCm, 2);
    expect(cm(b.min.y)).toBeCloseTo(0, 5);
    expect(cm(b.max.y)).toBeGreaterThanOrEqual(THERMOS.heightCm);
    expect(cm(b.max.y)).toBeLessThan(THERMOS.heightCm + 0.1);
  });

  it("has the lid, ring, foot and display, and nothing of a mug", () => {
    const g = buildThermos(WHITE);
    expect(g.children.map((c) => c.name).sort()).toEqual(Object.values(THERMOS_MESH).sort());
    const lid = box(mesh(g, THERMOS_MESH.lid));
    expect(cm(lid.max.y - lid.min.y)).toBeCloseTo(THERMOS.lidCm, 2);
    const ring = box(mesh(g, THERMOS_MESH.ring));
    expect(cm(ring.max.y)).toBeCloseTo(cm(lid.min.y), 4);
    expect(cm(ring.min.y)).toBeCloseTo(cm(box(mesh(g, THERMOS_MESH.body)).max.y), 4);
    // The ring is let in, the display sits inside the rim.
    expect(ring.max.x).toBeLessThan(lid.max.x);
    expect(cm(box(mesh(g, THERMOS_MESH.disc)).max.x)).toBeCloseTo(THERMOS.diameterCm / 2 - THERMOS.discInsetCm, 2);
  });

  it("is closed on top: the display reaches the axis", () => {
    const disc = mesh(buildThermos(WHITE), THERMOS_MESH.disc).geometry.getAttribute("position");
    let min = Infinity;
    for (let i = 0; i < disc.count; i++) min = Math.min(min, Math.hypot(disc.getX(i), disc.getZ(i)));
    expect(min).toBeLessThan(1e-9);
  });

  it("paints body and lid in the colour, gold as metal, the rest black", () => {
    const gold = buildThermos({ bodyHex: "#b8985a", metallic: true });
    const mat = (g: THREE.Group, n: string) => mesh(g, n).material as THREE.MeshPhysicalMaterial;
    for (const n of [THERMOS_MESH.body, THERMOS_MESH.lid]) {
      expect(`#${mat(gold, n).color.getHexString()}`).toBe("#b8985a");
      expect(mat(gold, n).metalness).toBeGreaterThan(0.4);
      expect(mat(buildThermos(WHITE), n).metalness).toBe(0);
    }
    for (const n of [THERMOS_MESH.base, THERMOS_MESH.ring, THERMOS_MESH.disc]) expect(mat(gold, n).color.getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(0.1);
  });

  it("normals point outwards (no dark or see-through wall)", () => {
    const g = buildThermos(WHITE);
    for (const n of [THERMOS_MESH.body, THERMOS_MESH.lid]) {
      const geom = mesh(g, n).geometry;
      const p = geom.getAttribute("position");
      const nrm = geom.getAttribute("normal");
      let checked = 0;
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i), p.getZ(i));
        if (cm(r) < THERMOS.diameterCm / 2 - 0.001) continue;
        expect(p.getX(i) * nrm.getX(i) + p.getZ(i) * nrm.getZ(i)).toBeGreaterThan(0);
        checked++;
      }
      expect(checked).toBeGreaterThan(100);
    }
  });
});

describe("thermos print", () => {
  it("is one patch on the front: 2.5 cm wide, 17 cm tall, about 1 cm free above and below", () => {
    const l = thermosLabelPlacement(PRINT);
    expect(thermosPrintShare(PRINT)).toBeCloseTo(2.5 / (Math.PI * THERMOS.diameterCm), 6);
    expect(l.thetaStart + l.thetaLength / 2).toBeCloseTo(0, 9);
    const g = thermosLabelGeometry(l, "along");
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(cm(b.max.y - b.min.y)).toBeCloseTo(17, 5);
    // All of it faces the camera, nothing goes round the side.
    expect(cm(b.max.x - b.min.x)).toBeGreaterThan(2.4);
    expect(cm(b.max.x - b.min.x)).toBeLessThan(2.5);
    expect(cm(b.min.z)).toBeGreaterThan(3);
    const top = cm(l.centerY) + 8.5;
    expect(THERMOS_BODY_TOP_CM - top).toBeGreaterThan(0.8);
    expect(THERMOS_BODY_TOP_CM - top).toBeLessThan(1.3);
    expect(top - 17 - THERMOS_BODY_BOTTOM_CM).toBeCloseTo(THERMOS_BODY_TOP_CM - top, 6);
  });

  it("follows the one position constant, never over the ring or the foot", () => {
    expect(cm(thermosLabelPlacement(PRINT).centerY)).toBeCloseTo(THERMOS_PRINT_CENTER_CM, 6);
    expect(cm(thermosLabelPlacement(PRINT, 10.2).centerY)).toBeCloseTo(10.2, 6);
    expect(cm(thermosLabelPlacement(PRINT, 99).centerY)).toBeCloseTo(THERMOS_BODY_TOP_CM - 8.5, 6);
    expect(cm(thermosLabelPlacement(PRINT, 0).centerY)).toBeCloseTo(THERMOS_BODY_BOTTOM_CM + 8.5, 6);
  });

  /** Texture point (share from the left, share from the top of the design) at a corner of the patch seen from the front. */
  const at = (layout: "along" | "across", side: "left" | "right", end: "lid" | "foot") => {
    const g = thermosLabelGeometry(thermosLabelPlacement(PRINT), layout);
    const p = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    let best = -1;
    let score = -Infinity;
    for (let i = 0; i < p.count; i++) {
      const v = (side === "right" ? p.getX(i) : -p.getX(i)) + (end === "lid" ? p.getY(i) : -p.getY(i));
      if (v > score) [best, score] = [i, v];
    }
    return [uv.getX(best), 1 - uv.getY(best)].map((v) => Math.round(v * 1000) / 1000);
  };
  it("an upright design stands as drawn, not mirrored", () => {
    expect(at("across", "left", "lid")).toEqual([0, 0]);
    expect(at("across", "right", "lid")).toEqual([1, 0]);
    expect(at("across", "left", "foot")).toEqual([0, 1]);
  });
  it("a design along it is turned 90° clockwise: starts at the lid, tops of the letters to the right", () => {
    expect(at("along", "right", "lid")).toEqual([0, 0]);
    expect(at("along", "right", "foot")).toEqual([1, 0]);
    expect(at("along", "left", "lid")).toEqual([0, 1]);
    // The same corner in the print file's own terms.
    for (const [fx, fy] of [[0, 0], [1, 0], [0, 1]] as const) {
      const s = standingOfFile(fx, fy);
      expect(at("along", s.x === 1 ? "right" : "left", s.y === 0 ? "lid" : "foot")).toEqual([fx, fy]);
    }
  });

  it("frames the whole thermos, an upright design close up, or the lying thermos", () => {
    expect(cm(thermosFrameHalfExtents().halfHeight) * 2).toBeGreaterThan(THERMOS.heightCm);
    const close = thermosFrameHalfExtents("close", { fromCm: 5, toCm: 9 });
    expect(cm(close.halfHeight) * 2).toBeLessThan(THERMOS.heightCm / 2);
    expect(cm(close.halfWidth) * 2).toBeGreaterThan(THERMOS.diameterCm);
    const lying = thermosFrameHalfExtents("lying");
    expect(cm(lying.halfWidth) * 2).toBeGreaterThan(THERMOS.heightCm);
    expect(cm(lying.halfHeight)).toBeLessThan(6);
    expect(cm(thermosStage(true).floorY)).toBeCloseTo(-THERMOS.diameterCm / 2, 6);
    // The middle of the design comes to the middle of the view.
    const l = thermosLabelPlacement(PRINT);
    expect(cm(l.centerY) - THERMOS.heightCm / 2 + 8.5 - 7 + cm(thermosRangeOffset(PRINT, { fromCm: 5, toCm: 9 }))).toBeCloseTo(0, 6);
  });
});

describe("thermos display and look", () => {
  it("draws 19 °C in seven-segment strokes inside the display", () => {
    expect(thermosDigitSegments("1", 1, 2, 0.1)).toHaveLength(2);
    expect(thermosDigitSegments("9", 1, 2, 0.1)).toHaveLength(6);
    expect(thermosDigitSegments("8", 1, 2, 0.1)).toHaveLength(7);
    expect(thermosDigitSegments("?", 1, 2, 0.1)).toHaveLength(0);
    const d = thermosDisplay("19");
    const r = THERMOS.diameterCm / 2 - THERMOS.discInsetCm;
    for (const s of d.strokes) for (const [x, y] of [[s.x0, s.y0], [s.x1, s.y1]] as const) expect(Math.hypot(x, y)).toBeLessThan(r * 0.7);
  });

  it("takes colour and paint from the item, else the picked colour", () => {
    expect(thermosLook({ bodyColorHex: "#B8985A", metallic: true })).toEqual({ bodyHex: "#b8985a", metallic: true });
    expect(thermosLook(null, "#b3161b")).toEqual({ bodyHex: "#b3161b", metallic: false });
    expect(thermosLook({ bodyColorHex: "red" }, null)).toEqual({ bodyHex: "#ffffff", metallic: false });
  });
});
