import * as THREE from "three";
import { MUG_HANDLE_BLEND_ATTR, MUG_MESH_BODY, MUG_MESH_FRINGE, MUG_MESH_HANDLE, MUG_MESH_INSIDE } from "./mug3dMaterials";
import type { MugShape } from "./mugShape";

/**
 * Builds a mug from its sizes instead of loading a GLB per model: body, lip
 * and inside are lathed from one profile (tapered wall, thin half-round lip,
 * rounded foot with a recessed underside), the handle is a flat swept strap.
 * Meshes keep the GLB names so `applyMugCeramicMaterials` colours them.
 *
 * Scene units: 1 cm = UNIT (a standard 9.6 cm mug is 0.15 high, like the old GLB).
 * The handle points to −Z, away from the camera; the print wraps around +Z.
 */

export const MUG_UNIT_PER_CM = 0.15 / 9.6;

const SEGMENTS = 160;
/** Wall thickness: thicker at the foot, thin at the lip (cm). */
const WALL_BOTTOM_CM = 0.45;
const WALL_TOP_CM = 0.3;
/** Radius of the half-round lip: exactly half the wall at the top. */
const LIP_CM = WALL_TOP_CM / 2;
/** Outer edge radius at the foot (cm). */
const BASE_EDGE_CM = 0.3;
/** Underside: the centre is recessed by this much inside a narrow foot ring (cm). */
const FOOT_RECESS_CM = 0.25;
const FOOT_RING_CM = 1.0;
const FLOOR_CM = 0.75;
const INNER_FILLET_CM = 0.7;
/** Max share of the circumference the print may cover (rest is the handle gap). */
const MAX_PRINT_ARC = 330 / 360;
/** Legacy framing when the print size is unknown: 300° wrap, 97% of the height. */
const LEGACY_ARC_DEG = 300;
const LEGACY_HEIGHT_SHARE = 0.97;

export type MugPrintArea = { widthCm: number; heightCm: number };

export type MugLabelPlacement = {
  radiusTop: number;
  radiusBottom: number;
  height: number;
  centerY: number;
  thetaStart: number;
  thetaLength: number;
};

export type BuiltMug = {
  group: THREE.Group;
  label: MugLabelPlacement;
  /** Body height in scene units (the group is NOT re-centred). */
  height: number;
};


function radiusAt(shape: MugShape, yCm: number): number {
  const rb = shape.bottomDiameterCm / 2;
  const rt = shape.topDiameterCm / 2;
  return rb + ((rt - rb) * yCm) / shape.bodyHeightCm;
}

/** Wall thickness at a height; exactly WALL_TOP_CM where the lip starts. */
function wallAt(shape: MugShape, yCm: number): number {
  const yLip = shape.bodyHeightCm - LIP_CM;
  const t = Math.min(1, Math.max(0, yCm / yLip));
  return WALL_BOTTOM_CM + (WALL_TOP_CM - WALL_BOTTOM_CM) * t;
}

function innerRadiusAt(shape: MugShape, yCm: number): number {
  return radiusAt(shape, yCm) - wallAt(shape, yCm);
}

function lathe(pointsCm: THREE.Vector2[], name: string): THREE.Mesh {
  const pts = pointsCm.map((p) => new THREE.Vector2(p.x * MUG_UNIT_PER_CM, p.y * MUG_UNIT_PER_CM));
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, SEGMENTS));
  mesh.name = name;
  return mesh;
}

function arc(cx: number, cy: number, r: number, fromRad: number, toRad: number, steps: number): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = fromRad + ((toRad - fromRad) * i) / steps;
    out.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return out;
}

function bodyMeshes(shape: MugShape): THREE.Mesh[] {
  const H = shape.bodyHeightCm;
  const rb = radiusAt(shape, 0);
  const yLip = H - LIP_CM;

  // Outside: recessed underside → narrow foot ring → tight rounded edge → wall up to the lip.
  const outside: THREE.Vector2[] = [
    new THREE.Vector2(0, FOOT_RECESS_CM),
    new THREE.Vector2(rb - FOOT_RING_CM, FOOT_RECESS_CM),
  ];
  const ringR = FOOT_RECESS_CM;
  outside.push(...arc(rb - FOOT_RING_CM + ringR, FOOT_RECESS_CM, ringR, Math.PI, Math.PI * 1.5, 6).slice(1));
  outside.push(new THREE.Vector2(rb - BASE_EDGE_CM, 0));
  outside.push(...arc(rb - BASE_EDGE_CM, BASE_EDGE_CM, BASE_EDGE_CM, -Math.PI / 2, 0, 10).slice(1));
  const wallSteps = 24;
  for (let i = 1; i < wallSteps; i++) {
    const y = BASE_EDGE_CM + ((yLip - BASE_EDGE_CM) * i) / wallSteps;
    outside.push(new THREE.Vector2(radiusAt(shape, y), y));
  }

  // Lip: one thin half-round from the outer wall over the top to the inner wall.
  const rt = radiusAt(shape, yLip);
  const rim = arc(rt - LIP_CM, yLip, LIP_CM, 0, Math.PI, 16);
  // Shared seam points, copied so the meshes meet without a crack.
  rim[0] = new THREE.Vector2(rt, yLip);
  rim[rim.length - 1] = new THREE.Vector2(rt - 2 * LIP_CM, yLip);
  outside.push(rim[0]!.clone());

  // Inside: straight (tapered) wall down from the lip → rounded floor → centre.
  const inside: THREE.Vector2[] = [rim[rim.length - 1]!.clone()];
  const yFillet = FLOOR_CM + INNER_FILLET_CM;
  for (let i = 1; i <= wallSteps; i++) {
    const y = yLip - ((yLip - yFillet) * i) / wallSteps;
    inside.push(new THREE.Vector2(innerRadiusAt(shape, y), y));
  }
  const rFloor = innerRadiusAt(shape, yFillet);
  inside.push(...arc(rFloor - INNER_FILLET_CM, yFillet, INNER_FILLET_CM, 0, -Math.PI / 2, 8).slice(1));
  inside.push(new THREE.Vector2(0, FLOOR_CM));

  return [lathe(outside, MUG_MESH_BODY), lathe(rim, MUG_MESH_FRINGE), lathe(inside, MUG_MESH_INSIDE)];
}

type HandleSpec = {
  /** Centre line: [distance out from the wall (cm), height from the bottom (cm)] on a refHeightCm mug. */
  path: readonly (readonly [number, number])[];
  refHeightCm: number;
  /** Thickness in the handle's plane and across it (cm), along the strap and at the wall. */
  thick: number;
  thickJoint: number;
  wide: number;
  wideJoint: number;
  /** Distance from the wall over which the joint flare fades (cm). */
  flare: number;
  /** Stretch of the outward distance. */
  reach: number;
  /** Body-coloured base at the wall: fade [from, to] cm out; null = handle colour to the wall. */
  baseFade: readonly [number, number] | null;
};

/** Flat strap "ear" handle traced from the MC001 photo (7 cm mug); top joint below the rim. */
const CLASSIC_HANDLE: HandleSpec = {
  path: [
    [-0.3, 5.2],
    [0.0, 5.25],
    [0.45, 5.5],
    [1.0, 5.66],
    [1.6, 5.58],
    [2.08, 5.2],
    [2.36, 4.6],
    [2.42, 3.9],
    [2.26, 3.25],
    [1.85, 2.66],
    [1.25, 2.22],
    [0.6, 1.97],
    [0.0, 1.88],
    [-0.3, 1.86],
  ],
  refHeightCm: 7,
  thick: 0.66,
  thickJoint: 1.05,
  wide: 1.05,
  wideJoint: 1.25,
  flare: 0.75,
  reach: 1,
  baseFade: null,
};

/**
 * Heart handle traced from the CIRCMI-320 photo (9.6 cm mug): from the top
 * joint the band dips into a deep cleft, rises over one full lobe, swings out
 * and runs down to the lower joint, which is the heart's sharp point. Heart
 * sublimation mugs have a short white (body-coloured) base at the wall.
 */
const HEART_HANDLE: HandleSpec = {
  path: [
    [-0.3, 7.7],
    [0.0, 7.72],
    [0.35, 7.76],
    [0.8, 7.7],
    [1.15, 7.42],
    [1.38, 7.0],
    [1.52, 6.7],
    [1.72, 6.74],
    [2.1, 7.02],
    [2.6, 7.2],
    [3.15, 7.18],
    [3.62, 6.94],
    [3.94, 6.45],
    [4.0, 5.85],
    [3.8, 5.3],
    [3.35, 4.8],
    [2.5, 4.25],
    [1.5, 3.8],
    [0.65, 3.52],
    [0.0, 3.45],
    [-0.3, 3.45],
  ],
  refHeightCm: 9.6,
  thick: 0.66,
  thickJoint: 0.92,
  wide: 1.05,
  wideJoint: 1.15,
  flare: 0.45,
  reach: 1.12,
  baseFade: [0.22, 0.42],
};

function handleSpec(shape: MugShape): HandleSpec | null {
  if (shape.handleStyle === "none") return null;
  return shape.handleStyle === "heart" ? HEART_HANDLE : CLASSIC_HANDLE;
}

/** Path scale for this mug: the handle grows with the body height. */
function handleScale(shape: MugShape, spec: HandleSpec): number {
  return shape.bodyHeightCm / spec.refHeightCm;
}

/** Strap thickness doesn't grow as fast as the path on tall mugs. */
function handleThickScale(k: number): number {
  return Math.min(Math.max(k, 0.8), 1.4);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Handle as one swept strap on the −Z side, in the x = 0 plane: a flat
 * superellipse section that flares where it meets the wall. Ends are pushed
 * out to stay inside the wall thickness, so they never show on the inside.
 */
function handleMesh(shape: MugShape): THREE.Mesh | null {
  const spec = handleSpec(shape);
  if (!spec) return null;
  const k = handleScale(shape, spec);
  const kt = handleThickScale(k);
  const curve = new THREE.CatmullRomCurve3(
    spec.path.map(([d, h]) => {
      const y = h * k;
      return new THREE.Vector3(0, y, -(radiusAt(shape, y) + d * k * spec.reach));
    }),
    false,
    "centripetal",
    0.5,
  );
  const NS = 240;
  const NR = 28;
  const SUPER = 2 / 2.25; // superellipse n = 2.25: flatter faces, rounded edges
  const outFromWall = (p: THREE.Vector3) => -p.z - radiusAt(shape, p.y);
  const side = new THREE.Vector3(1, 0, 0);
  const pos = new Float32Array((NS + 1) * NR * 3);
  const blend = new Float32Array((NS + 1) * NR);
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const N = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= NS; i++) {
    const u = i / NS;
    curve.getPointAt(u, P);
    curve.getTangentAt(u, T).normalize();
    N.crossVectors(side, T).normalize(); // in the handle plane, across the strap
    const d = outFromWall(P);
    const f = 1 - smoothstep(0, spec.flare * k, Math.max(0, d));
    const t = (spec.thick + (spec.thickJoint - spec.thick) * f * f) * kt;
    const w = (spec.wide + (spec.wideJoint - spec.wide) * f) * kt;
    const mix = spec.baseFade ? smoothstep(spec.baseFade[0] * k, spec.baseFade[1] * k, d) : 1;
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const cx = Math.sign(ca) * Math.pow(Math.abs(ca), SUPER);
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), SUPER);
      v.copy(P).addScaledVector(N, (cx * t) / 2).addScaledVector(side, (sy * w) / 2);
      // Keep the ends inside the wall: never closer to the axis than the inner wall.
      const r = Math.hypot(v.x, v.z);
      const minR = innerRadiusAt(shape, v.y) + 0.08;
      if (r < minR && r > 1e-6) {
        v.x *= minR / r;
        v.z *= minR / r;
      }
      const at = (i * NR + j) * 3;
      pos[at] = v.x * MUG_UNIT_PER_CM;
      pos[at + 1] = v.y * MUG_UNIT_PER_CM;
      pos[at + 2] = v.z * MUG_UNIT_PER_CM;
      blend[i * NR + j] = mix;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * NR + j;
      const b = i * NR + ((j + 1) % NR);
      const c = (i + 1) * NR + j;
      const d = (i + 1) * NR + ((j + 1) % NR);
      // Winding with outward normals (N × side × T order of the ring).
      idx.push(a, b, c, b, d, c);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geom.setAttribute(MUG_HANDLE_BLEND_ATTR, new THREE.BufferAttribute(blend, 1));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  ensureOutwardNormals(geom, curve, NS, NR);
  const mesh = new THREE.Mesh(geom);
  mesh.name = MUG_MESH_HANDLE;
  return mesh;
}

/** Flips the winding if the normals point into the strap. */
function ensureOutwardNormals(geom: THREE.BufferGeometry, curve: THREE.Curve<THREE.Vector3>, NS: number, NR: number): void {
  const mid = (NS / 2) * NR;
  const pos = geom.getAttribute("position");
  const nrm = geom.getAttribute("normal");
  const centre = curve.getPointAt(0.5).multiplyScalar(MUG_UNIT_PER_CM);
  const p = new THREE.Vector3().fromBufferAttribute(pos, mid);
  const n = new THREE.Vector3().fromBufferAttribute(nrm, mid);
  if (n.dot(p.sub(centre)) >= 0) return;
  const index = geom.getIndex()!;
  const arr = index.array as Uint16Array | Uint32Array;
  for (let i = 0; i < arr.length; i += 3) {
    const tmp = arr[i + 1]!;
    arr[i + 1] = arr[i + 2]!;
    arr[i + 2] = tmp;
  }
  index.needsUpdate = true;
  geom.computeVertexNormals();
}

/** Where the design wraps: physical print size on the body, centred on the front. */
export function mugLabelPlacement(shape: MugShape, print?: MugPrintArea | null): MugLabelPlacement {
  const H = shape.bodyHeightCm;
  const usableH = H * LEGACY_HEIGHT_SHARE;
  const heightCm = print ? Math.min(print.heightCm, usableH) : usableH;
  const centerCm = H / 2;
  const yTop = centerCm + heightCm / 2;
  const yBottom = centerCm - heightCm / 2;
  const avgDiameter = radiusAt(shape, centerCm) * 2;
  const share = print
    ? Math.min(print.widthCm / (Math.PI * avgDiameter), MAX_PRINT_ARC)
    : LEGACY_ARC_DEG / 360;
  const thetaLength = share * Math.PI * 2;
  const lift = 0.05;
  return {
    radiusTop: (radiusAt(shape, yTop) + lift) * MUG_UNIT_PER_CM,
    radiusBottom: (radiusAt(shape, yBottom) + lift) * MUG_UNIT_PER_CM,
    height: heightCm * MUG_UNIT_PER_CM,
    centerY: centerCm * MUG_UNIT_PER_CM,
    // Centred on +Z (θ = 0 faces the camera); the gap sits around the handle.
    thetaStart: -thetaLength / 2,
    thetaLength,
  };
}

export function buildMug(shape: MugShape, print?: MugPrintArea | null): BuiltMug {
  const group = new THREE.Group();
  for (const m of bodyMeshes(shape)) group.add(m);
  const handle = handleMesh(shape);
  if (handle) group.add(handle);
  return {
    group,
    label: mugLabelPlacement(shape, print),
    height: shape.bodyHeightCm * MUG_UNIT_PER_CM,
  };
}

/** How far the handle sticks out past the body wall (cm), including the strap thickness. */
export function handleReachCm(shape: MugShape): number {
  const spec = handleSpec(shape);
  if (!spec) return 0;
  const k = handleScale(shape, spec);
  const maxOut = Math.max(...spec.path.map(([d]) => d));
  return maxOut * k * spec.reach + (spec.thick * handleThickScale(k)) / 2;
}

/**
 * Half-height and half-width the camera must fit, in scene units. The mug
 * spins on its axis, so the handle can swing to either side; a little air
 * is added all round.
 */
export function mugFrameHalfExtents(shape: MugShape): { halfHeight: number; halfWidth: number } {
  const r = Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2;
  return {
    halfHeight: (shape.bodyHeightCm / 2 + 1.5) * MUG_UNIT_PER_CM,
    halfWidth: (r + handleReachCm(shape) + 0.6) * MUG_UNIT_PER_CM,
  };
}

/** Floor height and contact-shadow area for the studio (scene units; the mug stands centred on Y). */
export function mugStage(shape: MugShape): { floorY: number; shadowScale: number; shadowFar: number } {
  const r = Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2;
  return {
    floorY: (-shape.bodyHeightCm / 2) * MUG_UNIT_PER_CM,
    shadowScale: (r + handleReachCm(shape)) * 2 * 1.8 * MUG_UNIT_PER_CM,
    shadowFar: shape.bodyHeightCm * MUG_UNIT_PER_CM,
  };
}
