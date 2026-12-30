import * as THREE from "three";
import { MUG_AO_ATTR, MUG_HANDLE_BLEND_ATTR, MUG_MESH_BODY, MUG_MESH_CORK, MUG_MESH_FRINGE, MUG_MESH_HANDLE, MUG_MESH_INSIDE, MUG_MESH_LID } from "./mug3dMaterials";
import { CORK_TILE_CM } from "./mugCorkTexture";
import { mugCeramicBaseCm, type MugShape } from "./mugShape";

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
/** Cork-base mug: rounded lower edge of the ceramic, above a thin groove over the cork (cm). */
const CORK_EDGE_CM = 0.32;
const CORK_GROOVE_CM = 0.04;
/** The cork cup stands this much proud of the ceramic (cm). */
const CORK_PROUD_CM = 0.03;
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

/** Radius of the outer lower edge (cm): the card's rounding, else the ordinary tight edge. */
function baseEdgeCm(shape: MugShape): number {
  return shape.baseRoundCm ?? BASE_EDGE_CM;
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

  const cork = mugCeramicBaseCm(shape);
  const edge = baseEdgeCm(shape);
  const outside: THREE.Vector2[] = [];
  let yWall = edge;
  if (cork > 0) {
    // Outside of a cork-base mug: the rounded lower edge sits in a thin groove on the cork → wall up to the lip.
    yWall = cork + CORK_GROOVE_CM + CORK_EDGE_CM;
    const r = radiusAt(shape, yWall);
    outside.push(new THREE.Vector2(r - 0.6, cork - 0.05), ...arc(r - CORK_EDGE_CM, yWall, CORK_EDGE_CM, -Math.PI / 2, 0, 12));
  } else {
    const ring = FOOT_RING_CM + edge - BASE_EDGE_CM;
    // Outside: recessed underside → narrow foot ring → tight rounded edge → wall up to the lip.
    outside.push(new THREE.Vector2(0, FOOT_RECESS_CM), new THREE.Vector2(rb - ring, FOOT_RECESS_CM));
    const ringR = FOOT_RECESS_CM;
    outside.push(...arc(rb - ring + ringR, FOOT_RECESS_CM, ringR, Math.PI, Math.PI * 1.5, 6).slice(1));
    outside.push(new THREE.Vector2(rb - edge, 0));
    outside.push(...arc(rb - edge, edge, edge, -Math.PI / 2, 0, edge > BASE_EDGE_CM ? 24 : 10).slice(1));
  }
  const wallSteps = 24;
  for (let i = 1; i < wallSteps; i++) {
    const y = yWall + ((yLip - yWall) * i) / wallSteps;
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
  // The floor rounds with a rounded lower edge, so the wall keeps its thickness there.
  const fillet = Math.max(INNER_FILLET_CM, edge - 0.1);
  const yFillet = FLOOR_CM + fillet;
  for (let i = 1; i <= wallSteps; i++) {
    const y = yLip - ((yLip - yFillet) * i) / wallSteps;
    inside.push(new THREE.Vector2(innerRadiusAt(shape, y), y));
  }
  const rFloor = innerRadiusAt(shape, yFillet);
  inside.push(...arc(rFloor - fillet, yFillet, fillet, 0, -Math.PI / 2, 8).slice(1));
  inside.push(new THREE.Vector2(0, FLOOR_CM));

  const insideMesh = lathe(inside, MUG_MESH_INSIDE);
  setProfileAttribute(insideMesh, MUG_AO_ATTR, insideOcclusion(shape, inside, yLip));
  const bodyMesh = lathe(outside, MUG_MESH_BODY);
  const meshes = [bodyMesh, lathe(rim, MUG_MESH_FRINGE), insideMesh];
  if (cork > 0) {
    // The groove over the cork is in shadow.
    setProfileAttribute(bodyMesh, MUG_AO_ATTR, outside.map((p) => 0.55 + 0.45 * smoothstep(cork, cork + 0.3, p.y)));
    meshes.push(corkMesh(shape, cork));
  }
  return meshes;
}

/** The cork cup: near-vertical top, a big round shoulder down to a smaller flat bottom (traced from the CORK-320 photos). */
function corkMesh(shape: MugShape, cork: number): THREE.Mesh {
  const rc = radiusAt(shape, cork) + CORK_PROUD_CM;
  const flat = rc * 0.71;
  const shoulder = cork * 0.727;
  const profile: THREE.Vector2[] = [new THREE.Vector2(0, 0.02), new THREE.Vector2(flat, 0)];
  for (let i = 1; i <= 20; i++) {
    const a = (i / 20) * (Math.PI / 2);
    profile.push(new THREE.Vector2(flat + (rc - flat) * Math.sin(a), shoulder * (1 - Math.cos(a))));
  }
  const bevel = Math.min(0.08, cork * 0.1);
  profile.push(new THREE.Vector2(rc, cork - bevel), new THREE.Vector2(rc - bevel, cork), new THREE.Vector2(rc - 0.73, cork));
  const mesh = lathe(profile, MUG_MESH_CORK);
  // The granules keep their size: a whole number of tiles round, the way along the profile in cm up.
  const along: number[] = [0];
  for (let i = 1; i < profile.length; i++) along.push(along[i - 1]! + profile[i]!.distanceTo(profile[i - 1]!));
  const uv = mesh.geometry.getAttribute("uv") as THREE.BufferAttribute;
  const round = Math.max(1, Math.round((2 * Math.PI * rc) / CORK_TILE_CM.width));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, along[i % profile.length]! / CORK_TILE_CM.height);
  return mesh;
}

/**
 * Drink-through lid sunk into the rim: a disc below the lip with two thumb
 * hollows, and a tab over the rim at the handle. It never comes down over the
 * outside wall, so it does not hide the print.
 */
function lidMesh(shape: MugShape): THREE.Mesh {
  const H = shape.bodyHeightCm;
  const rin = innerRadiusAt(shape, H - LIP_CM);
  const s = rin / 3.86; // traced on an 8.4 cm mug
  const NR = 56;
  const NA = 144;
  const pos: number[] = [];
  const tone: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= NR; i++) {
    for (let j = 0; j < NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const fromHandle = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      const tab = 1 - smoothstep(0.2, 0.62, fromHandle);
      const r = (i / NR) * (rin - 0.03 + 0.5 * smoothstep(0.7, 1, tab));
      const x = r * Math.sin(a);
      const z = -r * Math.cos(a);
      let y = H - 0.75 + 0.12 * smoothstep(rin - 0.5, rin - 0.25, r);
      y += tab * 0.95 * smoothstep(rin - 1.9 * s, rin + 0.05, r) - 0.1 * smoothstep(rin + 0.15, rin + 0.47, r);
      for (const side of [-1, 1]) y -= 0.22 * (1 - smoothstep(0.55, 1, Math.hypot(x / (1.5 * s), (z - (side * 1.55 + 0.35) * s) / (0.95 * s))));
      pos.push(x * MUG_UNIT_PER_CM, y * MUG_UNIT_PER_CM, z * MUG_UNIT_PER_CM);
      // Shade in the well and the hollows: white plastic in a white cup would show no relief otherwise.
      const c = 0.5 + 0.5 * smoothstep(H - 1, H - 0.1, y);
      tone.push(c, c, c);
    }
  }
  for (let i = 0; i < NR; i++) {
    for (let j = 0; j < NA; j++) {
      const a = i * NA + j;
      const b = i * NA + ((j + 1) % NA);
      idx.push(a, b, a + NA, b, b + NA, a + NA);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute("color", new THREE.Float32BufferAttribute(tone, 3));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom);
  mesh.name = MUG_MESH_LID;
  return mesh;
}

/**
 * Ambient occlusion down the inside of the cup (1 = open, lower = darker):
 * the opening is the only "sky", so it gets darker with depth relative to
 * the width. Kept gentle so coloured insides stay their colour.
 */
function insideOcclusion(shape: MugShape, profile: THREE.Vector2[], yLip: number): number[] {
  const width = 2 * innerRadiusAt(shape, shape.bodyHeightCm / 2);
  return profile.map((p) => mugInsideOcclusionAt(yLip - p.y, width));
}

/** Inside occlusion at `depthCm` below the lip of a cup `widthCm` wide (1 = open). Shared with the GLB mug. */
export function mugInsideOcclusionAt(depthCm: number, widthCm: number): number {
  const k = depthCm / widthCm;
  const open = 1 / (1 + 1.6 * k * k + 0.9 * k);
  return 1 - MUG_INSIDE_AO_STRENGTH * (1 - open);
}

/** Share of full occlusion applied inside the cup. */
const MUG_INSIDE_AO_STRENGTH = 0.42;

/** One value per profile point, repeated around a lathe (vertex i ↔ point i % n). */
function setProfileAttribute(mesh: THREE.Mesh, name: string, perPoint: number[]): void {
  const count = mesh.geometry.getAttribute("position").count;
  const arr = new Float32Array(count);
  for (let i = 0; i < count; i++) arr[i] = perPoint[i % perPoint.length]!;
  mesh.geometry.setAttribute(name, new THREE.BufferAttribute(arr, 1));
}

type HandleSpec = {
  /** Centre line: [distance out from the wall (cm), height from the bottom (cm)] on a refHeightCm mug. */
  path: readonly (readonly [number, number])[];
  refHeightCm: number;
  /** Where the ceramic starts on that mug (cm): the top of its cork, 0 without one. */
  refBaseCm: number;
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
  refBaseCm: 0,
  thick: 0.66,
  thickJoint: 0.8,
  wide: 1.05,
  wideJoint: 1.15,
  flare: 0.9,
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
  refBaseCm: 0,
  thick: 0.66,
  thickJoint: 0.78,
  wide: 1.05,
  wideJoint: 1.12,
  flare: 0.6,
  reach: 1.12,
  baseFade: [0.22, 0.42],
};

/** Big D handle of the cork-base mug, traced from the CORK-320 photos (10.6 cm mug, cork 2.75 cm): it stays on the ceramic. */
const CORK_HANDLE: HandleSpec = {
  path: [
    [-0.25, 9.0],
    [0, 9.05],
    [0.7, 9.15],
    [1.5, 9.12],
    [2.3, 8.8],
    [2.85, 8.15],
    [3.05, 7.2],
    [2.98, 6.2],
    [2.7, 5.2],
    [2.15, 4.4],
    [1.4, 3.95],
    [0.6, 3.75],
    [0, 3.68],
    [-0.25, 3.66],
  ],
  refHeightCm: 10.6,
  refBaseCm: 2.75,
  thick: 0.85,
  thickJoint: 1.1,
  wide: 1.3,
  wideJoint: 1.5,
  flare: 0.7,
  reach: 1,
  baseFade: null,
};

function handleSpec(shape: MugShape): HandleSpec | null {
  if (shape.handleStyle === "none") return null;
  if (shape.handleStyle === "heart") return HEART_HANDLE;
  return mugCeramicBaseCm(shape) > 0 ? CORK_HANDLE : CLASSIC_HANDLE;
}

/** Height scale for this mug: the handle spans the same share of the ceramic height. */
function handleScale(shape: MugShape, spec: HandleSpec): number {
  return (shape.bodyHeightCm - mugCeramicBaseCm(shape)) / (spec.refHeightCm - spec.refBaseCm);
}

/** Diameter of the reference mugs the handle paths were traced from (cm). */
const HANDLE_REF_DIAMETER_CM = 7.2;

/**
 * Size scale for the handle's reach and strap: follows the height on usual
 * mugs, but a low wide cup still gets a handle sized to its width, and tall
 * mugs (450 ml, 12 cm+) grow slowly past 1.4× instead of getting a huge ear.
 */
function handleSizeScale(shape: MugShape, k: number): number {
  const byWidth = (0.85 * Math.max(shape.topDiameterCm, shape.bottomDiameterCm)) / HANDLE_REF_DIAMETER_CM;
  const s = Math.max(k, byWidth);
  return s <= 1.4 ? s : 1.4 + (s - 1.4) * 0.4;
}

/** Strap thickness doesn't grow as fast as the path on tall mugs, nor shrink to a wire on small ones. */
function handleThickScale(k: number): number {
  return Math.min(Math.max(k, 0.8), 1.4);
}

/** Radius (cm, before kt) of the rounded fillet where the strap meets the wall. */
const HANDLE_FILLET_CM = 0.12;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Handle as one swept strap on the −Z side, in the x = 0 plane: a flat
 * superellipse section that flares where it meets the wall. Ends are pushed
 * out to stay inside the wall thickness, so they never show on the inside.
 */
export function handleMesh(shape: MugShape): THREE.Mesh | null {
  const spec = handleSpec(shape);
  if (!spec) return null;
  const k = handleScale(shape, spec);
  const kr = handleSizeScale(shape, k);
  const kt = handleThickScale(kr);
  const fillet = HANDLE_FILLET_CM * kt;
  const curve = new THREE.CatmullRomCurve3(
    spec.path.map(([d, h]) => {
      const y = mugCeramicBaseCm(shape) + (h - spec.refBaseCm) * k;
      return new THREE.Vector3(0, y, -(radiusAt(shape, y) + d * kr * spec.reach));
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
  // Up along the wall in the handle plane (x = 0, handle on −Z): the wall leans out by dr/dy.
  const drdy = (shape.topDiameterCm - shape.bottomDiameterCm) / 2 / shape.bodyHeightCm;
  const wallDir = new THREE.Vector3(0, 1, -drdy).normalize();
  const wallDirNeg = wallDir.clone().negate();
  /** Distance from the wall over which the section turns flat to it (cm). */
  const rootCm = 0.8 * kr;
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
    // Root: near the wall the section turns to lie flat along the wall, so the strap meets it
    // squarely (a swept section tilted with the curve would fold into a hook / spur there).
    const toWall = 1 - smoothstep(0, rootCm, Math.max(0, d));
    if (toWall > 0) {
      if (wallDir.dot(N) < 0) N.lerp(wallDirNeg, toWall);
      else N.lerp(wallDir, toWall);
      N.normalize();
    }
    // Joint: the strap widens smoothly towards the wall, and a small
    // quarter-circle fillet right at the wall lets it grow out of the glaze instead of looking stuck on.
    // Steepest at the wall, easing out: a concave flare with no shoulder or neck.
    const fl = 1 - Math.min(1, Math.max(0, d) / (spec.flare * kr));
    const f = fl * fl;
    // Measured from just inside the glaze, so the fillet's flat start (a disc edge) stays hidden.
    const fd = Math.min(fillet, Math.max(0, d + 0.04 * kt));
    const grow = fillet - Math.sqrt(Math.max(0, fillet * fillet - (fillet - fd) * (fillet - fd)));
    const t = (spec.thick + (spec.thickJoint - spec.thick) * f) * kt + 2 * grow;
    const w = (spec.wide + (spec.wideJoint - spec.wide) * f) * kt + 2 * grow;
    const mix = spec.baseFade ? smoothstep(spec.baseFade[0] * kr, spec.baseFade[1] * kr, d) : 1;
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

/** How far the print band floats above the glaze (cm). */
const LABEL_LIFT_CM = 0.05;

/** Outer surface radius at a height, including the rounded foot edge and the lip. */
function outerSurfaceRadiusAt(shape: MugShape, yCm: number): number {
  const yLip = shape.bodyHeightCm - LIP_CM;
  const cork = mugCeramicBaseCm(shape);
  if (cork > 0) {
    const yWall = cork + CORK_GROOVE_CM + CORK_EDGE_CM;
    if (yCm < yWall) {
      const dy = Math.min(CORK_EDGE_CM, yWall - yCm);
      return radiusAt(shape, yWall) - CORK_EDGE_CM + Math.sqrt(CORK_EDGE_CM * CORK_EDGE_CM - dy * dy);
    }
  } else if (yCm < baseEdgeCm(shape)) {
    const dy = baseEdgeCm(shape) - Math.max(0, yCm);
    return radiusAt(shape, 0) - baseEdgeCm(shape) + Math.sqrt(Math.max(0, baseEdgeCm(shape) ** 2 - dy * dy));
  }
  if (yCm > yLip) {
    const dy = Math.min(LIP_CM, yCm - yLip);
    return radiusAt(shape, yLip) - LIP_CM + Math.sqrt(Math.max(0, LIP_CM * LIP_CM - dy * dy));
  }
  return radiusAt(shape, yCm);
}

/**
 * Print band mesh (centred on its own origin; place it at `label.centerY`).
 * The UVs are the plain cylinder's, so the design maps exactly as before; only
 * where the band reaches the rounded foot edge or the lip is it pulled in to
 * hug the glaze instead of sticking out past it.
 */
export function mugLabelGeometry(shape: MugShape, label: MugLabelPlacement): THREE.BufferGeometry {
  const heightSegments = Math.max(8, Math.ceil(label.height / MUG_UNIT_PER_CM / 0.1));
  const geom = new THREE.CylinderGeometry(
    label.radiusTop,
    label.radiusBottom,
    label.height,
    128,
    heightSegments,
    true,
    label.thetaStart,
    label.thetaLength,
  );
  const pos = geom.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const yCm = (pos.getY(i) + label.centerY) / MUG_UNIT_PER_CM;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const want = (outerSurfaceRadiusAt(shape, yCm) + LABEL_LIFT_CM) * MUG_UNIT_PER_CM;
    if (r > 1e-9 && want < r) pos.setXYZ(i, (x * want) / r, pos.getY(i), (z * want) / r);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Where the design wraps: physical print size on the body, centred on the front.
 * On a cork-base mug it sits on the ceramic, never on the cork; a print higher
 * than the ceramic is shown smaller as a whole, so the design keeps its proportions.
 */
export function mugLabelPlacement(shape: MugShape, print?: MugPrintArea | null): MugLabelPlacement {
  const base = mugCeramicBaseCm(shape);
  const H = shape.bodyHeightCm - base;
  const usableH = H * LEGACY_HEIGHT_SHARE;
  const heightCm = print ? Math.min(print.heightCm, usableH) : usableH;
  const centerCm = base + H / 2;
  const fit = print && base > 0 ? heightCm / print.heightCm : 1;
  const yTop = centerCm + heightCm / 2;
  const yBottom = centerCm - heightCm / 2;
  const avgDiameter = radiusAt(shape, centerCm) * 2;
  const share = print
    ? Math.min((print.widthCm * fit) / (Math.PI * avgDiameter), MAX_PRINT_ARC)
    : LEGACY_ARC_DEG / 360;
  const thetaLength = share * Math.PI * 2;
  return {
    radiusTop: (radiusAt(shape, yTop) + LABEL_LIFT_CM) * MUG_UNIT_PER_CM,
    radiusBottom: (radiusAt(shape, yBottom) + LABEL_LIFT_CM) * MUG_UNIT_PER_CM,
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
  if (shape.hasLid) group.add(lidMesh(shape));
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
  const kr = handleSizeScale(shape, k);
  return maxOut * kr * spec.reach + (spec.thick * handleThickScale(kr)) / 2;
}

/** Air around the mug in the frame (cm). */
const FRAME_AIR_CM = 0.6;

/**
 * Handle room the camera keeps beside the body (cm). Stable per handle style
 * (the values the viewer has always used), so a mug with a shorter handle
 * isn't zoomed in; only a handle longer than that (plus most of the air) widens it.
 */
function frameHandleAllowanceCm(shape: MugShape): number {
  if (shape.handleStyle === "none") return 0;
  const legacy = shape.handleStyle === "heart" ? 4.2 * (shape.bodyHeightCm / 9.6) + 0.42 : 3.85;
  return Math.max(legacy, handleReachCm(shape) - FRAME_AIR_CM * 0.7);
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
    halfWidth: (r + frameHandleAllowanceCm(shape) + FRAME_AIR_CM) * MUG_UNIT_PER_CM,
  };
}

/** Floor height and contact-shadow area for the studio (scene units; the mug stands centred on Y). */
export function mugStage(shape: MugShape): { floorY: number; shadowScale: number; shadowFar: number } {
  const r = Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2;
  return {
    floorY: (-shape.bodyHeightCm / 2) * MUG_UNIT_PER_CM,
    shadowScale: (r + frameHandleAllowanceCm(shape)) * 2 * 1.8 * MUG_UNIT_PER_CM,
    shadowFar: shape.bodyHeightCm * MUG_UNIT_PER_CM,
  };
}
