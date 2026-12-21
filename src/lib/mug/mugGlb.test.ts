import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { MUG_MESH_BODY, MUG_MESH_FRINGE, MUG_MESH_HANDLE, MUG_MESH_INSIDE } from "./mug3dMaterials";
import { MUG_UNIT_PER_CM, mugLabelPlacement } from "./mugGeometry";
import { buildGlbMug, glbHandleReachCm, mugGlbSource, mugUsesGlb, type MugGlbSource } from "./mugGlb";
import { MUG_SHAPE_DEFAULTS, type MugShape } from "./mugShape";

let src: MugGlbSource;

beforeAll(async () => {
  const buf = readFileSync(path.resolve(__dirname, "../../../public/mug_full_separated.glb"));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new GLTFLoader().parseAsync(ab, "");
  const s = mugGlbSource(gltf.scene);
  if (!s) throw new Error("GLB parts missing");
  src = s;
});

function box(mesh: THREE.Object3D | undefined): THREE.Box3 {
  return new THREE.Box3().setFromObject(mesh!);
}

/** Largest wall radius (cm) at heights away from the handle joints. */
function wallRadiusCm(group: THREE.Group): number {
  const body = group.getObjectByName(MUG_MESH_BODY) as THREE.Mesh;
  const pos = body.geometry.getAttribute("position");
  let r = 0;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < 0) continue; // the front half: no joint pads there
    r = Math.max(r, Math.hypot(pos.getX(i), pos.getZ(i)));
  }
  return r / MUG_UNIT_PER_CM;
}

const MC001: MugShape = { bodyHeightCm: 7, topDiameterCm: 7.2, bottomDiameterCm: 7.2, handleStyle: "classic" };
const TALL450: MugShape = { bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7, handleStyle: "classic" };

describe("mugUsesGlb", () => {
  it("takes straight mugs and leaves clearly conical ones lathed", () => {
    expect(mugUsesGlb(MUG_SHAPE_DEFAULTS)).toBe(true);
    expect(mugUsesGlb({ topDiameterCm: 7.5, bottomDiameterCm: 6.8 })).toBe(false); // CMT, 9%
    expect(mugUsesGlb({ topDiameterCm: 8.2, bottomDiameterCm: 7.7 })).toBe(true); // 6%
  });
});

describe("buildGlbMug", () => {
  it.each([
    ["320 ml", MUG_SHAPE_DEFAULTS],
    ["180 ml MC001", MC001],
    ["450 ml", TALL450],
  ])("fits the %s mug to its sizes, standing on y = 0", (_, shape) => {
    const mug = buildGlbMug(src, shape);
    const b = box(mug.group);
    expect(b.min.y).toBeCloseTo(0, 5);
    expect(b.max.y / MUG_UNIT_PER_CM).toBeCloseTo(shape.bodyHeightCm, 2);
    expect(wallRadiusCm(mug.group)).toBeCloseTo(shape.topDiameterCm / 2, 1);
    expect(mug.height).toBeCloseTo(shape.bodyHeightCm * MUG_UNIT_PER_CM, 6);
  });

  it("keeps the print band of the lathed mug (same size, place and seam)", () => {
    const print = { widthCm: 21, heightCm: 9.6 };
    for (const shape of [MUG_SHAPE_DEFAULTS, MC001, TALL450]) {
      expect(buildGlbMug(src, shape, print).label).toEqual(mugLabelPlacement(shape, print));
    }
  });

  it("names the parts for the materials; the handle sits on −Z, the print faces +Z", () => {
    const mug = buildGlbMug(src, MUG_SHAPE_DEFAULTS);
    for (const n of [MUG_MESH_BODY, MUG_MESH_FRINGE, MUG_MESH_INSIDE, MUG_MESH_HANDLE]) expect(mug.group.getObjectByName(n)).toBeTruthy();
    const h = box(mug.group.getObjectByName(MUG_MESH_HANDLE));
    expect(h.max.z).toBeLessThan(0);
    expect(-h.min.z / MUG_UNIT_PER_CM).toBeCloseTo(4.1 + glbHandleReachCm(MUG_SHAPE_DEFAULTS), 1);
    // The joints stay within the body height.
    expect(h.min.y).toBeGreaterThan(0);
    expect(h.max.y).toBeLessThan(mug.height);
  });

  it("does not stretch the handle with the mug: a 450 ml handle grows less than the mug", () => {
    const k = glbHandleReachCm(TALL450) / glbHandleReachCm(MUG_SHAPE_DEFAULTS);
    expect(k).toBeGreaterThan(1);
    expect(k).toBeLessThan(TALL450.bodyHeightCm / MUG_SHAPE_DEFAULTS.bodyHeightCm);
  });

  it("heart handle: the traced heart on the GLB body, joint pads pressed flat", () => {
    const mug = buildGlbMug(src, { ...MUG_SHAPE_DEFAULTS, handleStyle: "heart" });
    const handle = mug.group.getObjectByName(MUG_MESH_HANDLE) as THREE.Mesh;
    expect(handle.geometry.getAttribute("handleBlend")).toBeTruthy(); // the heart's body-coloured base
    const body = mug.group.getObjectByName(MUG_MESH_BODY) as THREE.Mesh;
    const pos = body.geometry.getAttribute("position");
    let maxR = 0;
    for (let i = 0; i < pos.count; i++) maxR = Math.max(maxR, Math.hypot(pos.getX(i), pos.getZ(i)));
    expect(maxR / MUG_UNIT_PER_CM).toBeLessThan(4.13); // the pads stand ~0.25 cm out on a classic mug
    // Handle ends stay inside the wall, never in the cup.
    const hp = handle.geometry.getAttribute("position");
    let minR = Infinity;
    for (let i = 0; i < hp.count; i++) minR = Math.min(minR, Math.hypot(hp.getX(i), hp.getZ(i)));
    expect(minR / MUG_UNIT_PER_CM).toBeGreaterThan(4.1 * (0.057211 / 0.061167));
  });

  it("no handle: the handle is left out", () => {
    const mug = buildGlbMug(src, { ...MUG_SHAPE_DEFAULTS, handleStyle: "none" });
    expect(mug.group.getObjectByName(MUG_MESH_HANDLE)).toBeUndefined();
  });

  it("inside gets the occlusion attribute (darker down the cup)", () => {
    const mug = buildGlbMug(src, MUG_SHAPE_DEFAULTS);
    const inside = mug.group.getObjectByName(MUG_MESH_INSIDE) as THREE.Mesh;
    expect(inside.geometry.getAttribute("mugAo")).toBeTruthy();
  });

  it("does not change the loaded GLB geometry (clones it)", () => {
    const before = Array.from((src.body.getAttribute("position").array as Float32Array).slice(0, 30));
    buildGlbMug(src, MC001);
    expect(Array.from((src.body.getAttribute("position").array as Float32Array).slice(0, 30))).toEqual(before);
  });
});
