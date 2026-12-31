import * as THREE from "three";

/**
 * Pressed cork for the cup under a mug: granules of 1–3 mm, each with its own
 * shade, darker seams and specks. Painted once into a small tile (no per-pixel
 * noise in the shader, which phones would pay for every frame) and shared by
 * all mugs on the page.
 */

/** The tile covers this much of the cork (cm): it goes twice round an 8.4 cm mug. */
export const CORK_TILE_CM = { width: 13.2, height: 3.3 } as const;
const W = 1024;
const H = 256;

function hash(x: number, y: number, seed: number): number {
  let h: number = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Granules on a `cols × rows` grid that repeats at its edges: seed points and one shade number each. */
class Granules {
  /** Of the last `at`: distance to the nearest seed, how far the seam is, the granule's number 0…1. */
  near = 0;
  edge = 0;
  id = 0;
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly ids: Float32Array;
  constructor(
    private readonly cols: number,
    private readonly rows: number,
    seed: number,
  ) {
    const n: number = cols * rows;
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.ids = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x: number = i % cols;
      const y: number = (i - x) / cols;
      this.sx[i] = hash(x, y, seed);
      this.sy[i] = hash(x, y, seed + 1);
      this.ids[i] = hash(x, y, seed + 2);
    }
  }
  /** (u, v) in 0…1 of the tile. */
  at(u: number, v: number): void {
    const x: number = u * this.cols;
    const y: number = v * this.rows;
    const cx: number = Math.floor(x);
    const cy: number = Math.floor(y);
    let a = 99;
    let b = 99;
    let best = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const row: number = ((cy + dy + this.rows) % this.rows) * this.cols;
      for (let dx = -1; dx <= 1; dx++) {
        const i: number = row + ((cx + dx + this.cols) % this.cols);
        const px: number = cx + dx + this.sx[i]! - x;
        const py: number = cy + dy + this.sy[i]! - y;
        const d: number = px * px + py * py;
        if (d < a) {
          b = a;
          a = d;
          best = i;
        } else if (d < b) b = d;
      }
    }
    this.near = Math.sqrt(a);
    this.edge = Math.sqrt(b) - this.near;
    this.id = this.ids[best]!;
  }
}

function smoothstep(a: number, b: number, x: number): number {
  const t: number = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** sRGB pixels of the tile (RGBA). Pure. */
export function corkPixels(w: number = W, h: number = H): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  const big = new Granules(88, 22, 11);
  const small = new Granules(212, 53, 47);
  const dark = [158, 115, 70];
  const light = [197, 152, 100];
  const speck = [112, 76, 45];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      big.at(x / w, y / h);
      small.at(x / w, y / h);
      const shade: number = smoothstep(0.1, 0.9, big.id);
      const tone: number = (0.91 + 0.16 * small.id) * (0.86 + 0.14 * smoothstep(0, 0.12, big.edge));
      const s: number = small.id > 0.93 ? 0.7 * smoothstep(0.55, 0.25, small.near) : 0;
      const at: number = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v: number = (dark[c]! + (light[c]! - dark[c]!) * shade) * tone;
        px[at + c] = Math.round(Math.min(255, v + (speck[c]! - v) * s));
      }
      px[at + 3] = 255;
    }
  }
  return px;
}

let tile: THREE.DataTexture | null = null;

export function corkTexture(): THREE.DataTexture {
  if (tile) return tile;
  const t = new THREE.DataTexture(corkPixels(), W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  tile = t;
  return t;
}
