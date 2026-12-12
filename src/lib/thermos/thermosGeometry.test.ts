import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { MUG_UNIT_PER_CM } from "@/lib/mug/mugGeometry";
import { buildThermos, THERMOS_MESH, thermosFrameHalfExtents, thermosLabelGeometry, thermosLabelPlacement, thermosPrintShare } from "./thermosGeometry";
import { THERMOS, THERMOS_BODY_BOTTOM_CM, THERMOS_BODY_TOP_CM, THERMOS_PRINT_CENTER_CM, thermosDigitSegments, thermosDisplay, thermosLook } from "./thermosShape";

const PRINT = { widthCm: 17, heightCm: 2.5 };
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

describe("thermos print band", () => {
  it("covers 17 of 20.4 cm, facing the camera, with a ~3.4 cm gap at the back", () => {
    const l = thermosLabelPlacement(PRINT);
    const around = Math.PI * THERMOS.diameterCm;
    expect(thermosPrintShare(PRINT)).toBeCloseTo(17 / around, 6);
    expect(around - (l.thetaLength / (2 * Math.PI)) * around).toBeCloseTo(3.42, 1);
    expect(l.thetaStart + l.thetaLength / 2).toBeCloseTo(0, 9);
    const p = thermosLabelGeometry(l).getAttribute("position");
    let back = Infinity;
    for (let i = 0; i < p.count; i++) back = Math.min(back, Math.abs(Math.PI - Math.abs(Math.atan2(p.getX(i), p.getZ(i)))));
    expect(back).toBeCloseTo((Math.PI * 2 - l.thetaLength) / 2, 4);
  });

  it("keeps its real height in the middle of the body and follows the one constant", () => {
    const l = thermosLabelPlacement(PRINT);
    expect(cm(l.height)).toBeCloseTo(2.5, 6);
    expect(cm(l.centerY)).toBeCloseTo(THERMOS_PRINT_CENTER_CM, 6);
    expect(THERMOS_PRINT_CENTER_CM).toBeCloseTo((THERMOS_BODY_BOTTOM_CM + THERMOS_BODY_TOP_CM) / 2, 6);
    expect(cm(thermosLabelPlacement(PRINT, 14).centerY)).toBeCloseTo(14, 6);
    // Never over the ring or the foot.
    expect(cm(thermosLabelPlacement(PRINT, 99).centerY)).toBeCloseTo(THERMOS_BODY_TOP_CM - 1.25, 6);
    expect(cm(thermosLabelPlacement(PRINT, 0).centerY)).toBeCloseTo(THERMOS_BODY_BOTTOM_CM + 1.25, 6);
  });

  it("frames the whole thermos, or closely the band", () => {
    expect(cm(thermosFrameHalfExtents().halfHeight) * 2).toBeGreaterThan(THERMOS.heightCm);
    const close = thermosFrameHalfExtents(true, PRINT);
    expect(cm(close.halfHeight) * 2).toBeLessThan(THERMOS.heightCm / 2);
    expect(cm(close.halfWidth) * 2).toBeGreaterThan(THERMOS.diameterCm);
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
