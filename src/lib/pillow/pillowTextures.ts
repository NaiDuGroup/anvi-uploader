import type { PillowFabric } from "./pillowFabric";

/**
 * Small repeating patterns of the covers, drawn in code (nothing is
 * downloaded): relief and colour of the linen weave, the satin's fine ribs,
 * the overlapping sequins. Values are 0…1 over a tile whose edges meet. Pure.
 */

export interface PillowPattern {
  size: number;
  /** Tangent-space normals, RGBA. */
  normal: Uint8ClampedArray;
  /** Brightness of the cloth, multiplied over its colour, RGBA. */
  tone: Uint8ClampedArray;
  /** Tiles across the flat cover. */
  repeat: number;
}

function rng(seed: number): () => number {
  let a: number = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t: number = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise along one thread, closing on itself. */
function threadNoise(random: () => number, size: number, knots: number): Float32Array {
  const at: number[] = Array.from({ length: knots }, () => random());
  return Float32Array.from({ length: size }, (_, i) => {
    const x: number = (i / size) * knots;
    const k: number = Math.floor(x);
    const f: number = x - k;
    const s: number = f * f * (3 - 2 * f);
    return at[k % knots]! * (1 - s) + at[(k + 1) % knots]! * s;
  });
}

function fromHeight(size: number, height: Float32Array, strength: number, tone: Float32Array, repeat: number): PillowPattern {
  const normal = new Uint8ClampedArray(size * size * 4);
  const shade = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i: number = y * size + x;
      const dx: number = (height[y * size + ((x + 1) % size)]! - height[y * size + ((x + size - 1) % size)]!) * strength;
      const dy: number = (height[((y + 1) % size) * size + x]! - height[((y + size - 1) % size) * size + x]!) * strength;
      const l: number = Math.hypot(dx, dy, 1);
      normal.set([127.5 - (dx / l) * 127.5, 127.5 + (dy / l) * 127.5, 127.5 + 127.5 / l, 255], i * 4);
      const v: number = tone[i]! * 255;
      shade.set([v, v, v, 255], i * 4);
    }
  return { size, normal, tone: shade, repeat };
}

/** Plain weave of uneven yarn: every thread has its own thickness, tone and slubs. */
function linen(): PillowPattern {
  const size = 512;
  const threads = 64;
  const pitch: number = size / threads;
  const random = rng(5);
  const make = () => Array.from({ length: threads }, () => ({ tone: 0.82 + random() * 0.18, w: 0.8 + random() * 0.3, slub: threadNoise(random, size, 14) }));
  const warp = make();
  const weft = make();
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const a: number = Math.floor(x / pitch);
      const b: number = Math.floor(y / pitch);
      const fx: number = ((x + 0.5) % pitch) / pitch - 0.5;
      const fy: number = ((y + 0.5) % pitch) / pitch - 0.5;
      const over: boolean = (a + b) % 2 === 0;
      const t = over ? warp[a]! : weft[b]!;
      const along: number = over ? fy : fx;
      const across: number = over ? fx : fy;
      const slub: number = t.slub[over ? y : x]!;
      const width: number = t.w * (0.82 + slub * 0.36);
      const round: number = Math.sqrt(Math.max(0, 1 - (across / (0.5 * width)) ** 2));
      const bow: number = Math.cos(along * Math.PI * 0.9);
      height[y * size + x] = round * (0.45 + 0.55 * bow);
      tone[y * size + x] = t.tone * (0.9 + slub * 0.1) * (0.66 + 0.34 * round * (0.5 + 0.5 * bow));
    }
  return fromHeight(size, height, 1.5, tone, 4);
}

/** Satin: only the faintest ribs; its look is the sheen. */
function satin(): PillowPattern {
  const size = 256;
  const random = rng(9);
  const a: Float32Array = threadNoise(random, size, 128);
  const b: Float32Array = threadNoise(random, size, 12);
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      height[y * size + x] = a[(x + y) % size]! * 0.7 + b[y]! * 0.3;
      tone[y * size + x] = 0.985 + a[(x + y) % size]! * 0.015;
    }
  return fromHeight(size, height, 0.16, tone, 10);
}

/** Rows of round sequins, each overlapping the row below and tipped its own way. */
function sequin(size: number): PillowPattern {
  const across = 24;
  const pitch: number = size / across;
  const rows: number = across * 2;
  const rowH: number = size / rows;
  const radius: number = pitch * 0.62;
  const random = rng(17);
  const disks = Array.from({ length: rows * across }, () => ({ tx: (random() - 0.5) * 0.34, ty: (random() - 0.5) * 0.3, tone: 0.9 + random() * 0.1 }));
  const normal = new Uint8ClampedArray(size * size * 4);
  const tone = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let best = -1;
      let bestRow = -Infinity;
      let bx = 0;
      let by = 0;
      const r0: number = Math.floor(y / rowH);
      for (let r = r0 - 3; r <= r0 + 3; r++) {
        const cy: number = (r + 0.5) * rowH;
        const shift: number = (((r % 2) + 2) % 2) * 0.5;
        const c: number = Math.round(x / pitch - 0.5 - shift);
        const cx: number = (c + 0.5 + shift) * pitch;
        const dx: number = x + 0.5 - cx;
        const dy: number = y + 0.5 - cy;
        // Rows higher up (smaller y) lie over the ones below, like scales.
        if (dx * dx + dy * dy <= radius * radius && -r > bestRow) {
          bestRow = -r;
          best = (((r % rows) + rows) % rows) * across + (((c % across) + across) % across);
          bx = dx / radius;
          by = dy / radius;
        }
      }
      const i: number = (y * size + x) * 4;
      if (best < 0) {
        normal.set([128, 128, 255, 255], i);
        tone.set([150, 150, 150, 255], i);
        continue;
      }
      const d = disks[best]!;
      // A shallow cup, tipped: facets flash one by one as the cushion turns.
      const nx: number = d.tx + bx * 0.16;
      const ny: number = d.ty - 0.12 - by * 0.16;
      const l: number = Math.hypot(nx, ny, 1);
      normal.set([127.5 + (nx / l) * 127.5, 127.5 + (ny / l) * 127.5, 127.5 + 127.5 / l, 255], i);
      const edge: number = Math.hypot(bx, by);
      const hole: number = Math.hypot(bx, by + 0.55) < 0.1 ? 0.6 : 1;
      // Rim light, and the shadow the sequin above drops on the top of this one.
      const v: number = d.tone * (edge > 0.93 ? 0.8 : 1) * hole * (by < -0.1 ? 0.86 + 0.14 * Math.min(1, (by + 1) / 0.9) : 1) * 255;
      tone.set([v, v, v, 255], i);
    }
  return { size, normal, tone, repeat: 3.2 };
}

const drawn = new Map<string, PillowPattern>();

/** The pattern of a cover; `fine` draws the sequins at twice the resolution (big screens, the product pictures). */
export function pillowPattern(fabric: PillowFabric, fine = false): PillowPattern {
  const key = `${fabric}:${fine}`;
  let p: PillowPattern | undefined = drawn.get(key);
  if (!p) {
    p = fabric === "linen" ? linen() : fabric === "sequin" ? sequin(fine ? 1024 : 512) : satin();
    drawn.set(key, p);
  }
  return p;
}
