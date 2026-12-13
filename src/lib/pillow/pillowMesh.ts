import { PILLOW_SHAPE_CELLS, PILLOW_SHAPE_DATA, PILLOW_SHAPE_STEP } from "./pillowShape.gen";

/**
 * The stuffed cushion as plain number arrays (no three.js): the computed cloth
 * (`pillowShape.gen.ts`) unpacked, with normals and the shade of the folds.
 * Half of the flat cover = 1; the front looks to +z, y is up. Pure.
 */

export type PillowMeshSide = "front" | "back";

export interface PillowMesh {
  cells: number;
  position: Float32Array;
  normal: Float32Array;
  /** Place on the flat cover, 0…1 from its bottom-left corner as one looks at this side. */
  uv: Float32Array;
  /** 1 = open cloth, less in the bottom of a fold and by the seam. */
  shade: Float32Array;
  index: Uint16Array;
}

function unpack(): Float32Array {
  const raw: string = atob(PILLOW_SHAPE_DATA);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const steps = new Int16Array(bytes.buffer);
  const row: number = PILLOW_SHAPE_CELLS + 1;
  const out = new Float32Array(steps.length);
  let last = 0;
  for (let i = 0; i < steps.length; i++) {
    last = i % row === 0 ? steps[i]! : last + steps[i]!;
    out[i] = last * PILLOW_SHAPE_STEP;
  }
  return out;
}

let shape: Float32Array | null = null;
const built: Partial<Record<PillowMeshSide, PillowMesh>> = {};

export function pillowMesh(side: PillowMeshSide): PillowMesh {
  return (built[side] ??= build(side));
}

function build(side: PillowMeshSide): PillowMesh {
  shape ??= unpack();
  const n: number = PILLOW_SHAPE_CELLS;
  const row: number = n + 1;
  const count: number = row * row;
  const back: boolean = side === "back";
  const position = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  for (let j = 0; j < row; j++)
    for (let i = 0; i < row; i++) {
      const v: number = j * row + i;
      for (let k = 0; k < 3; k++) position[v * 3 + k] = shape[k * 2 * count + (back ? count : 0) + v]!;
      uv[v * 2] = back ? 1 - i / n : i / n;
      uv[v * 2 + 1] = j / n;
    }
  const index = new Uint16Array(n * n * 6);
  let w = 0;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a: number = j * row + i;
      const b: number = a + 1;
      const c: number = a + row + 1;
      const d: number = a + row;
      index.set(back ? [a, c, b, a, d, c] : [a, b, c, a, c, d], w);
      w += 6;
    }
  const normal = normals(position, index);
  return { cells: n, position, normal, uv, index, shade: shades(position, normal, row) };
}

function normals(p: Float32Array, index: Uint16Array): Float32Array {
  const out = new Float32Array(p.length);
  for (let t = 0; t < index.length; t += 3) {
    const a: number = index[t]! * 3;
    const b: number = index[t + 1]! * 3;
    const c: number = index[t + 2]! * 3;
    const ux: number = p[b]! - p[a]!;
    const uy: number = p[b + 1]! - p[a + 1]!;
    const uz: number = p[b + 2]! - p[a + 2]!;
    const vx: number = p[c]! - p[a]!;
    const vy: number = p[c + 1]! - p[a + 1]!;
    const vz: number = p[c + 2]! - p[a + 2]!;
    for (const k of [a, b, c]) {
      out[k]! += uy * vz - uz * vy;
      out[k + 1]! += uz * vx - ux * vz;
      out[k + 2]! += ux * vy - uy * vx;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l: number = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    out[i]! /= l;
    out[i + 1]! /= l;
    out[i + 2]! /= l;
  }
  return out;
}

/** How deep a point lies under the cloth around it, at two distances: folds and the seam are darker. */
function shades(p: Float32Array, normal: Float32Array, row: number): Float32Array {
  const out = new Float32Array(row * row);
  const clamp = (v: number): number => Math.max(0, Math.min(row - 1, v));
  for (let j = 0; j < row; j++)
    for (let i = 0; i < row; i++) {
      const v: number = (j * row + i) * 3;
      let dark = 0;
      for (const [reach, weight] of [[2, 1.5], [5, 0.75]] as const) {
        let lift = 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]] as const) {
          const o: number = (clamp(j + Math.round(dj * reach)) * row + clamp(i + Math.round(di * reach))) * 3;
          const dx: number = p[o]! - p[v]!;
          const dy: number = p[o + 1]! - p[v + 1]!;
          const dz: number = p[o + 2]! - p[v + 2]!;
          const d: number = Math.hypot(dx, dy, dz);
          if (d > 1e-6) lift += (dx * normal[v]! + dy * normal[v + 1]! + dz * normal[v + 2]!) / d;
        }
        dark += Math.max(0, lift / 8) * weight;
      }
      out[j * row + i] = Math.max(0.35, 1 - dark);
    }
  return out;
}

/** The seam line, once round, as points of the front sheet's border. */
export function pillowSeam(): Float32Array {
  const m: PillowMesh = pillowMesh("front");
  const row: number = m.cells + 1;
  const ring: number[] = [];
  for (let i = 0; i < m.cells; i++) ring.push(i);
  for (let j = 0; j < m.cells; j++) ring.push(j * row + m.cells);
  for (let i = m.cells; i > 0; i--) ring.push(m.cells * row + i);
  for (let j = m.cells; j > 0; j--) ring.push(j * row);
  const out = new Float32Array(ring.length * 3);
  ring.forEach((v, i) => out.set(m.position.subarray(v * 3, v * 3 + 3), i * 3));
  return out;
}

/** Outer size of the stuffed cushion (half-width, half-height, half-depth). */
export function pillowHalfExtents(): { x: number; y: number; z: number; bottom: number } {
  const out = { x: 0, y: 0, z: 0, bottom: 0 };
  for (const side of ["front", "back"] as const) {
    const p: Float32Array = pillowMesh(side).position;
    for (let i = 0; i < p.length; i += 3) {
      out.x = Math.max(out.x, Math.abs(p[i]!));
      out.y = Math.max(out.y, Math.abs(p[i + 1]!));
      out.z = Math.max(out.z, Math.abs(p[i + 2]!));
      out.bottom = Math.min(out.bottom, p[i + 1]!);
    }
  }
  return out;
}
