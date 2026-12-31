import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { mugLookKey, studioMugLook } from "@/lib/studio/mugLook";
import { MUG_MESH_BODY, MUG_MESH_HANDLE, MUG_MESH_INSIDE } from "./mug3dMaterials";
import { MUG_UNIT_PER_CM, buildMug, mugLabelGeometry, mugLabelPlacement } from "./mugGeometry";
import { buildGlbMug, mugGlbSource, type MugGlbSource } from "./mugGlb";
import { mugVariantToSnapshot, parseMugProductSnapshot } from "./mugProductSnapshot";
import { parseMugShape, type MugShape } from "./mugShape";
import { mugAttributesJson, parseMugAttributes } from "./mugVariantAttributes";

const SIZES = { bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7, handleStyle: "classic" } as const;
const R = 1.6;
const ROUND: MugShape = parseMugShape({ ...SIZES, baseRoundCm: R });
let src: MugGlbSource;

beforeAll(async () => {
  const buf = readFileSync(path.resolve(__dirname, "../../../public/mug_full_separated.glb"));
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
  src = mugGlbSource(gltf.scene)!;
});

/** Radius the outside may have at a height. */
function outer(y: number): number {
  return y >= R ? 4.35 : 4.35 - R + Math.sqrt(R * R - (R - y) ** 2);
}

function points(group: THREE.Group, name: string) {
  const g = (group.getObjectByName(name) as THREE.Mesh).geometry;
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  return Array.from({ length: p.count }, (_, i) => {
    const x = p.getX(i) / MUG_UNIT_PER_CM;
    const z = p.getZ(i) / MUG_UNIT_PER_CM;
    const r = Math.hypot(x, z);
    return { r, z, y: p.getY(i) / MUG_UNIT_PER_CM, nr: r > 1e-6 ? (n.getX(i) * x + n.getZ(i) * z) / r : 0, ny: n.getY(i) };
  });
}

describe("rounded lower edge: the field", () => {
  it("stays off ordinary mugs and mugs in cork, and is capped to the mug", () => {
    for (const v of [0, null, undefined, "", "abc", -1, 0.2]) expect(parseMugShape({ ...SIZES, baseRoundCm: v })).toEqual(SIZES);
    expect(parseMugShape({ ...SIZES, corkBaseHeightCm: 2, baseRoundCm: R })).not.toHaveProperty("baseRoundCm");
    expect(parseMugShape({ ...SIZES, baseRoundCm: 9 }).baseRoundCm).toBeLessThan(2.4);
  });

  it("round-trips through the card and the order snapshot, and changes the thumbnail", () => {
    const attributes = JSON.parse(JSON.stringify(mugAttributesJson(parseMugAttributes(ROUND))));
    const snap = mugVariantToSnapshot({
      id: "35081b0d-e141-481c-b896-609b1a39e4c8",
      sellPrice: null,
      avgCost: null,
      purchaseCost: null,
      item: { sku: "X", nameRo: "a", nameRu: "b", nameEn: "c", imageUrl: null, attributes },
    });
    expect(parseMugShape(parseMugProductSnapshot(JSON.parse(JSON.stringify(snap))))).toEqual(ROUND);
    expect(mugLookKey(studioMugLook({ ...ROUND }))).not.toBe(mugLookKey(studioMugLook({ ...SIZES })));
  });
});

describe("rounded lower edge in 3D", () => {
  it.each(["glb", "lathed"])("%s: stands on the table, follows the arc, keeps its height and the inside within", (kind) => {
    const { group } = kind === "glb" ? buildGlbMug(src, ROUND) : buildMug(ROUND);
    const box = new THREE.Box3().setFromObject(group);
    expect(box.min.y / MUG_UNIT_PER_CM).toBeCloseTo(0, 2);
    expect(box.max.y / MUG_UNIT_PER_CM).toBeCloseTo(12, 1);
    const body = points(group, MUG_MESH_BODY);
    for (const p of body.filter((q) => q.z > 0)) expect(p.r).toBeLessThan(outer(Math.max(0, p.y)) + 0.03);
    const onArc = body.filter((p) => p.z > 0 && p.y < R - 0.05 && p.r > 4.35 - R + 0.05 && Math.abs(p.r - outer(Math.max(0, p.y))) < 0.03);
    expect(onArc.length).toBeGreaterThan(50);
    for (const p of onArc) expect(p.nr > -0.05 && p.ny < 0.05).toBe(true); // outwards and down
    for (const p of points(group, MUG_MESH_INSIDE)) {
      expect(p.y).toBeGreaterThan(0.3);
      expect(p.r).toBeLessThan(outer(p.y) - 0.1);
      if (p.y < 1.5) expect(p.ny).toBeGreaterThan(-0.05); // the floor looks up
    }
  });

  it("the GLB handle joins the straight wall above the arc", () => {
    const { group } = buildGlbMug(src, ROUND);
    expect(Math.min(...points(group, MUG_MESH_HANDLE).map((p) => p.y))).toBeGreaterThan(R);
  });

  it("the print keeps its place and hugs the arc", () => {
    const print = { widthCm: 21, heightCm: 9.6 };
    const label = mugLabelPlacement(ROUND, print);
    expect(label).toEqual(mugLabelPlacement(SIZES, print));
    const pos = mugLabelGeometry(ROUND, label).getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const y = (pos.getY(i) + label.centerY) / MUG_UNIT_PER_CM;
      expect(Math.hypot(pos.getX(i), pos.getZ(i)) / MUG_UNIT_PER_CM).toBeCloseTo(outer(y) + 0.05, 1);
    }
  });
});
