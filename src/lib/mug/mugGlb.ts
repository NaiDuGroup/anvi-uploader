import * as THREE from "three";
import { MUG_AO_ATTR, MUG_MESH_BODY, MUG_MESH_FRINGE, MUG_MESH_HANDLE, MUG_MESH_INSIDE } from "./mug3dMaterials";
import {
  MUG_UNIT_PER_CM,
  handleMesh,
  handleReachCm,
  mugFrameHalfExtents,
  mugInsideOcclusionAt,
  mugLabelPlacement,
  type BuiltMug,
  type MugPrintArea,
} from "./mugGeometry";
import type { MugShape } from "./mugShape";

/**
 * The studio's own mug model (`mug_full_separated.glb`: body, rim, handle,
 * inside) fitted to each catalog mug's sizes, for the customer 3D (Studio
 * «Оформление» / «Проверка» on both sites). The admin catalog preview and the
 * print files don't use it.
 *
 * - The body is scaled to the mug's height and diameter (a slight taper is
 *   followed), so the print band from `mugLabelPlacement` sits on the wall
 *   exactly as on the lathed mug: same print size, place and seam.
 * - The handle keeps its proportions: heights follow the body (the joints
 *   stay on the joint pads), its reach and strap grow more slowly.
 * - Heart handles: the GLB body (pads smoothed away) with the traced heart
 *   handle from `mugGeometry.ts`; no handle: pads smoothed, handle hidden.
 *
 * On / off and which mugs: `mugGlbConfig.ts`.
 */
export { MUG_3D_GLB_ENABLED, MUG_GLB_URL, mugHasCork, mugUsesGlb } from "./mugGlbConfig";

/** GLB sizes (model units, Y up, handle towards −Z). */
const GLB_BOTTOM_Y = 0.002776;
const GLB_TOP_Y = 0.153067;
const GLB_RADIUS = 0.061167;
/** Joint pads for the handle stick out past the wall only on the handle side, at these heights. */
const GLB_PAD_EPS = 0.00015;

export type MugGlbSource = {
  body: THREE.BufferGeometry;
  fringe: THREE.BufferGeometry;
  handle: THREE.BufferGeometry;
  inside: THREE.BufferGeometry;
};

/** The four part geometries of the loaded GLB scene (null when a part is missing). */
export function mugGlbSource(scene: THREE.Object3D): MugGlbSource | null {
  const get = (name: string): THREE.BufferGeometry | null => {
    const o = scene.getObjectByName(name);
    return o instanceof THREE.Mesh ? (o.geometry as THREE.BufferGeometry) : null;
  };
  const body = get(MUG_MESH_BODY);
  const fringe = get(MUG_MESH_FRINGE);
  const handle = get(MUG_MESH_HANDLE);
  const inside = get(MUG_MESH_INSIDE);
  return body && fringe && handle && inside ? { body, fringe, handle, inside } : null;
}

function radiusCmAt(shape: MugShape, yCm: number): number {
  const rb = shape.bottomDiameterCm / 2;
  const rt = shape.topDiameterCm / 2;
  return rb + ((rt - rb) * Math.min(Math.max(yCm, 0), shape.bodyHeightCm)) / shape.bodyHeightCm;
}

type Fit = {
  shape: MugShape;
  /** Vertical scale (GLB → scene units). */
  sy: number;
  /** Radial scale at the middle of the body. */
  sMid: number;
  /** Handle reach / pad scale and handle width scale. */
  kh: number;
  kw: number;
};

function fitOf(shape: MugShape): Fit {
  const H = shape.bodyHeightCm * MUG_UNIT_PER_CM;
  const sy = H / (GLB_TOP_Y - GLB_BOTTOM_Y);
  const sMid = (radiusCmAt(shape, shape.bodyHeightCm / 2) * MUG_UNIT_PER_CM) / GLB_RADIUS;
  // A handle that grows with the mug, but slower than a tall mug grows (no huge ear on a 450 ml).
  const raw = Math.sqrt(sy * sMid);
  const kh = raw > 1 ? 1 + (raw - 1) * 0.6 : raw;
  return { shape, sy, sMid, kh, kw: Math.min(kh, sMid) };
}

/** Scene-unit height of a GLB height. */
const yOf = (fit: Fit, y: number): number => (y - GLB_BOTTOM_Y) * fit.sy;
/** Wall radius (scene units) at a scene height. */
const wallAt = (fit: Fit, y: number): number => radiusCmAt(fit.shape, y / MUG_UNIT_PER_CM) * MUG_UNIT_PER_CM;

/**
 * Body, rim and inside: heights scaled to the mug, radii to its wall. The pads
 * keep their own bulge (scaled like the handle) or, with no classic handle,
 * are pressed flat into the wall.
 */
function fitRound(src: THREE.BufferGeometry, fit: Fit, pads: "keep" | "flat"): THREE.BufferGeometry {
  const g = src.clone();
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const nrm = g.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = yOf(fit, pos.getY(i));
    const r = Math.hypot(x, z);
    const wall = wallAt(fit, y);
    const s = wall / GLB_RADIUS;
    const pad = r > GLB_RADIUS + GLB_PAD_EPS;
    const r2 = pad ? (pads === "keep" ? wall + (r - GLB_RADIUS) * fit.kh : wall) : r * s;
    const k = r > 1e-9 ? r2 / r : 0;
    pos.setXYZ(i, x * k, y, z * k);
    if (nrm) {
      if (pad && pads === "flat") n.set(x, 0, z);
      else n.set(nrm.getX(i) / s, nrm.getY(i) / fit.sy, nrm.getZ(i) / s);
      n.normalize();
      nrm.setXYZ(i, n.x, n.y, n.z);
    }
  }
  pos.needsUpdate = true;
  if (nrm) nrm.needsUpdate = true;
  else g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** The GLB handle on the scaled wall: heights follow the body, reach and width the handle scale. */
function fitHandle(src: THREE.BufferGeometry, fit: Fit): THREE.BufferGeometry {
  const g = src.clone();
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const nrm = g.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = yOf(fit, pos.getY(i));
    // Distance out from the wall straight behind (the handle is on −Z).
    const out = -z - Math.sqrt(Math.max(0, GLB_RADIUS * GLB_RADIUS - x * x));
    const x2 = x * fit.kw;
    const wall = wallAt(fit, y);
    const z2 = -(Math.sqrt(Math.max(0, wall * wall - x2 * x2)) + out * fit.kh);
    pos.setXYZ(i, x2, y, z2);
    if (nrm) {
      n.set(nrm.getX(i) / fit.kw, nrm.getY(i) / fit.sy, nrm.getZ(i) / fit.kh).normalize();
      nrm.setXYZ(i, n.x, n.y, n.z);
    }
  }
  pos.needsUpdate = true;
  if (nrm) nrm.needsUpdate = true;
  else g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Inside: occlusion down the cup, as on the lathed mug. */
function addInsideOcclusion(g: THREE.BufferGeometry, fit: Fit): void {
  const pos = g.getAttribute("position");
  const H = fit.shape.bodyHeightCm;
  const width = 2 * radiusCmAt(fit.shape, H / 2) * (0.057211 / GLB_RADIUS);
  const ao = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) ao[i] = mugInsideOcclusionAt(Math.max(0, H - 0.15 - pos.getY(i) / MUG_UNIT_PER_CM), width);
  g.setAttribute(MUG_AO_ATTR, new THREE.BufferAttribute(ao, 1));
}

/** The traced heart handle, its ends kept inside the GLB's thinner wall (never showing in the cup). */
function heartHandle(fit: Fit): THREE.Mesh | null {
  const mesh = handleMesh(fit.shape);
  if (!mesh) return null;
  const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  const innerShare = 0.057211 / GLB_RADIUS;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, z);
    const wall = wallAt(fit, y);
    const minR = wall * innerShare + (wall - wall * innerShare) * 0.4;
    if (r < minR && r > 1e-9) pos.setXYZ(i, (x * minR) / r, y, (z * minR) / r);
  }
  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  return mesh;
}

function named(geometry: THREE.BufferGeometry, name: string): THREE.Mesh {
  const m = new THREE.Mesh(geometry);
  m.name = name;
  return m;
}

/**
 * The GLB mug at this mug's sizes, in the lathed mug's frame (bottom at y = 0,
 * handle on −Z, the print centred on +Z), with the same print band.
 */
export function buildGlbMug(src: MugGlbSource, shape: MugShape, print?: MugPrintArea | null): BuiltMug {
  const fit = fitOf(shape);
  const classic = shape.handleStyle === "classic";
  const group = new THREE.Group();
  group.add(named(fitRound(src.body, fit, classic ? "keep" : "flat"), MUG_MESH_BODY));
  group.add(named(fitRound(src.fringe, fit, "flat"), MUG_MESH_FRINGE));
  const inside = fitRound(src.inside, fit, "flat");
  addInsideOcclusion(inside, fit);
  group.add(named(inside, MUG_MESH_INSIDE));
  if (classic) group.add(named(fitHandle(src.handle, fit), MUG_MESH_HANDLE));
  else if (shape.handleStyle === "heart") {
    const heart = heartHandle(fit);
    if (heart) group.add(heart);
  }
  return {
    group,
    label: mugLabelPlacement(shape, print),
    height: shape.bodyHeightCm * MUG_UNIT_PER_CM,
  };
}

/** How far the GLB classic handle sticks out past the wall (cm). */
export function glbHandleReachCm(shape: MugShape): number {
  if (shape.handleStyle !== "classic") return handleReachCm(shape);
  return ((0.122438 - GLB_RADIUS) * fitOf(shape).kh) / MUG_UNIT_PER_CM;
}

/** Camera extents for the GLB mug: as the lathed mug's, widened if its handle reaches further. */
export function glbMugFrameHalfExtents(shape: MugShape): { halfHeight: number; halfWidth: number } {
  const base = mugFrameHalfExtents(shape);
  const r = Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2;
  const want = (r + glbHandleReachCm(shape) + 0.4) * MUG_UNIT_PER_CM;
  return { halfHeight: base.halfHeight, halfWidth: Math.max(base.halfWidth, want) };
}
