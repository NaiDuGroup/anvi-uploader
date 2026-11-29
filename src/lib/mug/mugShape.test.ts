import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MUG_SHAPE_DEFAULTS, MUG_SHAPE_PRESETS, parseMugShape } from "./mugShape";
import { buildMug, mugFrameHalfExtents, mugLabelPlacement, MUG_UNIT_PER_CM } from "./mugGeometry";
import { MUG_HANDLE_BLEND_ATTR } from "./mug3dMaterials";
import { mugAttributesJson, parseMugAttributes } from "./mugVariantAttributes";

describe("parseMugShape", () => {
  it("falls back to the standard 330 ml mug for old data", () => {
    expect(parseMugShape({})).toEqual(MUG_SHAPE_DEFAULTS);
  });

  it("clamps sizes and rejects an unknown handle", () => {
    expect(parseMugShape({ bodyHeightCm: 99, topDiameterCm: "8.25", bottomDiameterCm: 1, handleStyle: "loop" })).toEqual({
      bodyHeightCm: 30,
      topDiameterCm: 8.3,
      bottomDiameterCm: 4,
      handleStyle: "classic",
    });
  });

  it("round-trips through item attributes", () => {
    const a = parseMugAttributes({ bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7, handleStyle: "heart" });
    const back = parseMugAttributes(mugAttributesJson(a));
    expect(back).toMatchObject({ bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7, handleStyle: "heart" });
  });
});

describe("buildMug", () => {
  it("names the parts like the old GLB so colours apply", () => {
    const names = buildMug(MUG_SHAPE_DEFAULTS).group.children.map((c) => c.name).sort();
    expect(names).toEqual(["Mug_Body", "Mug_Fringe", "Mug_Handle", "Mug_Inside"]);
  });

  it("heart handle: one strap that fades from the body colour at the wall", () => {
    const { group } = buildMug({ ...MUG_SHAPE_DEFAULTS, handleStyle: "heart" });
    const names = group.children.map((c) => c.name);
    expect(names.filter((n) => n === "Mug_Handle")).toHaveLength(1);
    expect(names).not.toContain("Mug_HandleJoint");
    const blend = (group.getObjectByName("Mug_Handle") as THREE.Mesh).geometry.getAttribute(MUG_HANDLE_BLEND_ATTR);
    const values = Array.from(blend.array as Float32Array);
    expect(Math.min(...values)).toBe(0);
    expect(Math.max(...values)).toBe(1);
  });

  it("classic handle is the handle colour right up to the wall", () => {
    const { group } = buildMug(MUG_SHAPE_DEFAULTS);
    const blend = (group.getObjectByName("Mug_Handle") as THREE.Mesh).geometry.getAttribute(MUG_HANDLE_BLEND_ATTR);
    expect(Math.min(...Array.from(blend.array as Float32Array))).toBe(1);
  });

  it("heart handle reaches about 4.8 cm out like the real mug", () => {
    const h = mugFrameHalfExtents({ ...MUG_SHAPE_DEFAULTS, handleStyle: "heart" });
    // radius 4.1 + reach (4.0 × 1.12 + 0.33 half strap) + 0.6 air
    expect(h.halfWidth / MUG_UNIT_PER_CM).toBeCloseTo(4.1 + 4.81 + 0.6, 1);
  });

  it.each(["classic", "heart"] as const)("%s handle ends stay inside the wall, never through the inner wall", (handleStyle) => {
    for (const shape of [
      { ...MUG_SHAPE_DEFAULTS, handleStyle },
      { bodyHeightCm: 7, topDiameterCm: 7, bottomDiameterCm: 7, handleStyle },
      { bodyHeightCm: 11.5, topDiameterCm: 9, bottomDiameterCm: 6.5, handleStyle },
    ]) {
      const { group } = buildMug(shape);
      const pos = (group.getObjectByName("Mug_Handle") as THREE.Mesh).geometry.getAttribute("position");
      const rb = shape.bottomDiameterCm / 2;
      const rt = shape.topDiameterCm / 2;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) / MUG_UNIT_PER_CM;
        const r = Math.hypot(pos.getX(i), pos.getZ(i)) / MUG_UNIT_PER_CM;
        const outer = rb + ((rt - rb) * y) / shape.bodyHeightCm;
        // Thickest wall is 0.45 cm at the foot.
        expect(r).toBeGreaterThan(outer - 0.45);
      }
    }
  });

  it("lip meets the outer and inner wall on the same vertices (no crack)", () => {
    const { group } = buildMug(MUG_SHAPE_DEFAULTS);
    const ring = (name: string) => {
      const pos = (group.getObjectByName(name) as THREE.Mesh).geometry.getAttribute("position");
      const pts = new Set<string>();
      for (let i = 0; i < pos.count; i++) pts.add(`${pos.getX(i).toFixed(7)},${pos.getY(i).toFixed(7)},${pos.getZ(i).toFixed(7)}`);
      return pts;
    };
    const rim = ring("Mug_Fringe");
    const shared = (name: string) => [...ring(name)].filter((p) => rim.has(p)).length;
    // One full ring of lathe vertices on each side.
    expect(shared("Mug_Body")).toBeGreaterThanOrEqual(160);
    expect(shared("Mug_Inside")).toBeGreaterThanOrEqual(160);
  });

  it("leaves the handle out for a tumbler", () => {
    const tumbler = MUG_SHAPE_PRESETS.find((p) => p.key === "tumbler")!.shape;
    expect(buildMug(tumbler).group.children.map((c) => c.name)).not.toContain("Mug_Handle");
  });

  it("is as tall as the body height (body + rim on top)", () => {
    const { group } = buildMug(MUG_SHAPE_DEFAULTS);
    const box = new THREE.Box3()
      .setFromObject(group.getObjectByName("Mug_Body")!)
      .union(new THREE.Box3().setFromObject(group.getObjectByName("Mug_Fringe")!));
    expect(box.max.y - box.min.y).toBeCloseTo(9.6 * MUG_UNIT_PER_CM, 4);
  });
});

describe("mugLabelPlacement", () => {
  it("wraps the print by its real width: 21 cm on an 8.2 cm mug ≈ 293°", () => {
    const l = mugLabelPlacement(MUG_SHAPE_DEFAULTS, { widthCm: 21, heightCm: 9.6 });
    expect((l.thetaLength * 180) / Math.PI).toBeCloseTo(293.4, 0);
    expect(l.thetaStart).toBeCloseTo(-l.thetaLength / 2);
  });

  it("never covers the handle side", () => {
    const l = mugLabelPlacement(MUG_SHAPE_DEFAULTS, { widthCm: 40, heightCm: 9.6 });
    expect((l.thetaLength * 180) / Math.PI).toBeCloseTo(330, 3);
  });

  it("print band sits on the outer wall: radius, height and centre from the print size", () => {
    const l = mugLabelPlacement(MUG_SHAPE_DEFAULTS, { widthCm: 20, heightCm: 9 });
    expect(l.height / MUG_UNIT_PER_CM).toBeCloseTo(9, 5);
    expect(l.centerY / MUG_UNIT_PER_CM).toBeCloseTo(4.8, 5);
    expect(l.radiusTop / MUG_UNIT_PER_CM).toBeCloseTo(4.15, 5);
    expect(l.radiusBottom / MUG_UNIT_PER_CM).toBeCloseTo(4.15, 5);
  });

  it("keeps the legacy 300° wrap without a print size", () => {
    expect((mugLabelPlacement(MUG_SHAPE_DEFAULTS).thetaLength * 180) / Math.PI).toBeCloseTo(300, 3);
  });
});

describe("mugFrameHalfExtents", () => {
  it("fits the handle on either side and grows for a tall tumbler", () => {
    const std = mugFrameHalfExtents(MUG_SHAPE_DEFAULTS);
    // 4.1 cm radius + handle reach must both fit in the half-width.
    expect(std.halfWidth).toBeGreaterThan((4.1 + 3.4) * MUG_UNIT_PER_CM);
    const tumbler = MUG_SHAPE_PRESETS.find((p) => p.key === "tumbler")!.shape;
    const t = mugFrameHalfExtents(tumbler);
    expect(t.halfHeight).toBeGreaterThan(std.halfHeight * 1.3);
    expect(t.halfWidth).toBeLessThan(std.halfWidth);
  });
});
