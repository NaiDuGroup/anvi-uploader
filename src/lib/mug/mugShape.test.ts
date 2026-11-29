import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MUG_SHAPE_DEFAULTS, MUG_SHAPE_PRESETS, parseMugShape } from "./mugShape";
import { buildMug, handleReachCm, mugFrameHalfExtents, mugLabelGeometry, mugLabelPlacement, MUG_UNIT_PER_CM } from "./mugGeometry";
import { MUG_AO_ATTR, MUG_HANDLE_BLEND_ATTR } from "./mug3dMaterials";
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
    // 4.0 × 1.12 + 0.33 half strap
    expect(handleReachCm({ ...MUG_SHAPE_DEFAULTS, handleStyle: "heart" })).toBeCloseTo(4.81, 1);
  });

  it("a tall mug's handle doesn't grow as fast as its height", () => {
    const std = handleReachCm(MUG_SHAPE_DEFAULTS);
    const tall = handleReachCm({ ...MUG_SHAPE_DEFAULTS, bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7 });
    expect(tall / std).toBeLessThan(1.15);
    expect(tall).toBeGreaterThan(std);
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

  it("inside gets darker towards the floor, the outside has no occlusion", () => {
    const { group } = buildMug(MUG_SHAPE_DEFAULTS);
    const inside = (group.getObjectByName("Mug_Inside") as THREE.Mesh).geometry;
    const ao = inside.getAttribute(MUG_AO_ATTR);
    const pos = inside.getAttribute("position");
    let top = 0;
    let bottom = 0;
    for (let i = 0; i < ao.count; i++) {
      if (pos.getY(i) > pos.getY(top)) top = i;
      if (pos.getY(i) < pos.getY(bottom)) bottom = i;
    }
    expect(ao.getX(top)).toBeCloseTo(1, 5);
    expect(ao.getX(bottom)).toBeLessThan(0.7);
    expect(ao.getX(bottom)).toBeGreaterThan(0.4);
    expect((group.getObjectByName("Mug_Body") as THREE.Mesh).geometry.getAttribute(MUG_AO_ATTR)).toBeUndefined();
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

describe("mugLabelGeometry", () => {
  it("maps the print exactly like a plain cylinder and hugs the rounded foot edge", () => {
    const l = mugLabelPlacement(MUG_SHAPE_DEFAULTS, { widthCm: 21, heightCm: 9.6 });
    const g = mugLabelGeometry(MUG_SHAPE_DEFAULTS, l);
    const segs = (g as THREE.CylinderGeometry).parameters.heightSegments;
    const plain = new THREE.CylinderGeometry(l.radiusTop, l.radiusBottom, l.height, 128, segs, true, l.thetaStart, l.thetaLength);
    expect(Array.from(g.getAttribute("uv").array)).toEqual(Array.from(plain.getAttribute("uv").array));
    const pos = g.getAttribute("position");
    let minR = Infinity;
    let maxR = 0;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i)) / MUG_UNIT_PER_CM;
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
    }
    expect(maxR).toBeCloseTo(4.15, 4); // middle: unchanged, 0.05 cm over the 4.1 cm wall
    expect(minR).toBeLessThan(4.12); // bottom edge pulled in over the rounded foot
  });
});

describe("mugFrameHalfExtents", () => {
  it("keeps the viewer's scale: same frame as before for the catalogue mugs", () => {
    const w = (shape: Partial<typeof MUG_SHAPE_DEFAULTS>) =>
      mugFrameHalfExtents({ ...MUG_SHAPE_DEFAULTS, ...shape }).halfWidth / MUG_UNIT_PER_CM;
    // Values the live viewer used: radius + old handle reach (classic 3.85, heart 4.2·k + 0.42) + 0.6.
    expect(w({})).toBeCloseTo(4.1 + 3.85 + 0.6, 5);
    expect(w({ handleStyle: "heart" })).toBeCloseTo(4.1 + 4.62 + 0.6, 5);
    expect(w({ bodyHeightCm: 7, topDiameterCm: 7.2, bottomDiameterCm: 7.2 })).toBeCloseTo(3.6 + 3.85 + 0.6, 5);
    expect(w({ bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7 })).toBeCloseTo(4.35 + 3.85 + 0.6, 5);
  });

  it.each(["classic", "heart"] as const)("always fits the %s handle while the mug turns", (handleStyle) => {
    for (const [h, top, bottom] of [
      [7, 7.2, 7.2],
      [8, 8.5, 8.5],
      [9.6, 8.2, 8.2],
      [12, 8.7, 8.7],
      [11.5, 9, 6.5],
      [17, 7.5, 6.8],
      [4, 9, 9],
    ] as const) {
      const shape = { bodyHeightCm: h, topDiameterCm: top, bottomDiameterCm: bottom, handleStyle };
      const half = mugFrameHalfExtents(shape).halfWidth / MUG_UNIT_PER_CM;
      expect(Math.max(top, bottom) / 2 + handleReachCm(shape)).toBeLessThan(half);
    }
  });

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
