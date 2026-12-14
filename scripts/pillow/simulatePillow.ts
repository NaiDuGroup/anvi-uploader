/**
 * The shape of a stuffed cushion, computed instead of modelled: two square
 * sheets of cloth sewn along their edges and filled until the cushion is about
 * a third as thick as it is wide. The cloth hardly stretches, so it gathers
 * along the seam and pulls the corners into points by itself.
 *
 *   npx tsx scripts/pillow/simulatePillow.ts     # writes src/lib/pillow/pillowShape.gen.ts
 *
 * Position-based dynamics on a grid, coarse to fine. No model of anyone else's is used.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

/** Filling, in cubes of half the flat cover (a cover blown up like a balloon holds 1.5). */
const VOLUME = Number(process.argv[2] ?? 1);

interface Cloth {
  n: number;
  /** x, y, z of every vertex: the front sheet, then the back one (its border row is the front's). */
  p: Float64Array;
  /** Vertex index of grid point (side, i, j). */
  id: Int32Array;
}

const at = (n: number, side: number, i: number, j: number): number => side * (n + 1) * (n + 1) + j * (n + 1) + i;

function makeCloth(n: number): Cloth {
  const g: number = (n + 1) * (n + 1);
  const id = new Int32Array(2 * g);
  for (let s = 0; s < 2; s++)
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const seam: boolean = i === 0 || j === 0 || i === n || j === n;
        id[at(n, s, i, j)] = at(n, seam ? 0 : s, i, j);
      }
  return { n, p: new Float64Array(2 * g * 3), id };
}

/** Repeatable noise: the same shape on every run. */
function rng(seed: number): () => number {
  let a: number = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t: number = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The next finer grid: midpoints of the coarse one. */
function refine(c: Cloth): Cloth {
  const f = makeCloth(c.n * 2);
  for (let s = 0; s < 2; s++)
    for (let j = 0; j <= f.n; j++)
      for (let i = 0; i <= f.n; i++) {
        const to: number = f.id[at(f.n, s, i, j)]! * 3;
        const i0: number = i >> 1, j0: number = j >> 1, i1: number = Math.min(c.n, i0 + (i & 1)), j1: number = Math.min(c.n, j0 + (j & 1));
        for (let k = 0; k < 3; k++) {
          let v = 0;
          for (const [a, b] of [[i0, j0], [i1, j0], [i0, j1], [i1, j1]] as const) v += c.p[c.id[at(c.n, s, a, b)]! * 3 + k]!;
          f.p[to + k] = v / 4;
        }
      }
  return f;
}

function relax(c: Cloth, iterations: number, opts: { bend: number; compress: number; noise: number; seed: number }): void {
  const { n, p, id } = c;
  const h: number = 2 / n;
  // Springs: [a, b, rest, stiffness when long, stiffness when short].
  const A: number[] = [], B: number[] = [], R: number[] = [], KL: number[] = [], KS: number[] = [];
  const add = (a: number, b: number, rest: number, long: number, short: number): void => {
    if (a === b) return;
    A.push(a); B.push(b); R.push(rest); KL.push(long); KS.push(short);
  };
  for (let s = 0; s < 2; s++)
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const a: number = id[at(n, s, i, j)]!;
        const seamRow: boolean = s === 1 && (j === 0 || j === n);
        const seamCol: boolean = s === 1 && (i === 0 || i === n);
        if (i < n && !seamRow) add(a, id[at(n, s, i + 1, j)]!, h, 1, opts.compress);
        if (j < n && !seamCol) add(a, id[at(n, s, i, j + 1)]!, h, 1, opts.compress);
        if (i < n && j < n) {
          add(a, id[at(n, s, i + 1, j + 1)]!, h * Math.SQRT2, 0.35, opts.compress * 0.35);
          add(id[at(n, s, i + 1, j)]!, id[at(n, s, i, j + 1)]!, h * Math.SQRT2, 0.35, opts.compress * 0.35);
        }
        // Stiffness against folding: the second neighbour is pushed away, never pulled.
        if (i + 2 <= n && !seamRow) add(a, id[at(n, s, i + 2, j)]!, h * 2, 0, opts.bend);
        if (j + 2 <= n && !seamCol) add(a, id[at(n, s, i, j + 2)]!, h * 2, 0, opts.bend);
      }
  const order: number[] = A.map((_, i) => i);
  const random = rng(opts.seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j: number = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const a = Int32Array.from(order, (o) => A[o]! * 3), b = Int32Array.from(order, (o) => B[o]! * 3);
  const r = Float64Array.from(order, (o) => R[o]!), kl = Float64Array.from(order, (o) => KL[o]!), ks = Float64Array.from(order, (o) => KS[o]!);
  for (let i = 0; i < p.length; i++) p[i]! += (random() - 0.5) * opts.noise * h;
  const used: number[] = [...new Set(id)].map((x) => x * 3);
  const seam: number[] = [];
  for (let i = 0; i <= n; i++) for (const v of [at(n, 0, i, 0), at(n, 0, i, n), at(n, 0, 0, i), at(n, 0, n, i)]) seam.push(v * 3);
  const prev = new Float64Array(p);
  const push = new Float64Array(p.length);
  let pressure = 0.02;
  let last = "";
  for (let it = 0; it < iterations; it++) {
    const keep: number = 0.94;
    for (let i = 0; i < p.length; i++) {
      const v: number = (p[i]! - prev[i]!) * keep;
      prev[i] = p[i]!;
      p[i]! += v;
    }
    // Filling: along the normals, a little stronger towards the bottom (the fibre settles).
    push.fill(0);
    for (let s = 0; s < 2; s++)
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const q = [id[at(n, s, i, j)]! * 3, id[at(n, s, i + 1, j)]! * 3, id[at(n, s, i + 1, j + 1)]! * 3, id[at(n, s, i, j + 1)]! * 3] as const;
          const ux = p[q[2]]! - p[q[0]]!, uy = p[q[2] + 1]! - p[q[0] + 1]!, uz = p[q[2] + 2]! - p[q[0] + 2]!;
          const vx = p[q[3]]! - p[q[1]]!, vy = p[q[3] + 1]! - p[q[1] + 1]!, vz = p[q[3] + 2]! - p[q[1] + 2]!;
          const sign: number = s === 0 ? 1 : -1;
          const nx = (uy * vz - uz * vy) * sign, ny = (uz * vx - ux * vz) * sign, nz = (ux * vy - uy * vx) * sign;
          for (const k of q) { push[k]! += nx; push[k + 1]! += ny; push[k + 2]! += nz; }
        }
    // Volume by the faces' normals; the pressure follows what is still missing.
    let volume = 0;
    for (let i = 0; i < p.length; i++) volume += push[i]! * p[i]!;
    volume /= 24;
    pressure = Math.max(0, Math.min(0.12, pressure + (VOLUME - volume) * 0.01));
    if (it === iterations - 1) last = `volume=${volume.toFixed(3)}`;
    const scale: number = pressure / (h * h * 4) * h * 0.5;
    for (let i = 0; i < p.length; i += 3) {
      const w: number = scale * (1 - 0.16 * p[i + 1]!);
      p[i]! += push[i]! * w; p[i + 1]! += push[i + 1]! * w; p[i + 2]! += push[i + 2]! * w;
    }
    // The cushion stays where it is and the seam close to one plane.
    let my = 0;
    for (const o of used) my += p[o + 1]!;
    my /= used.length;
    for (const o of used) { p[o + 1]! -= my; prev[o + 1]! -= my; }
    for (const o of seam) { p[o + 2]! *= 0.98; prev[o + 2]! *= 0.98; }
    for (let pass = 0; pass < 6; pass++)
      for (let k = 0; k < a.length; k++) {
        const i = a[k]!, j = b[k]!;
        const dx = p[j]! - p[i]!, dy = p[j + 1]! - p[i + 1]!, dz = p[j + 2]! - p[i + 2]!;
        const d: number = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const w: number = ((d - r[k]!) / d) * 0.5 * (d > r[k]! ? kl[k]! : ks[k]!);
        p[i]! += dx * w; p[i + 1]! += dy * w; p[i + 2]! += dz * w;
        p[j]! -= dx * w; p[j + 1]! -= dy * w; p[j + 2]! -= dz * w;
      }
  }
  console.log(`n=${n} pressure=${pressure.toFixed(4)} ${last} ${describe(c)}`);
}

function describe(c: Cloth): string {
  const { n, p, id } = c;
  const get = (s: number, i: number, j: number, k: number): string => p[id[at(n, s, i, j)]! * 3 + k]!.toFixed(3);
  const m: number = n / 2;
  return `thick ${get(0, m, m, 2)}/${get(1, m, m, 2)} edge mid x ${get(0, 0, m, 0)} ${get(0, n, m, 0)} y ${get(0, m, 0, 1)} ${get(0, m, n, 1)} corner ${get(0, n, n, 0)},${get(0, n, n, 1)},${get(0, n, n, 2)}`;
}

/** A light smoothing of the inside (the grid's own jitter), the seam stays. */
function smooth(c: Cloth, rounds: number, amount: number): void {
  const { n, p, id } = c;
  for (let r = 0; r < rounds; r++) {
    const src = new Float64Array(p);
    for (let s = 0; s < 2; s++)
      for (let j = 1; j < n; j++)
        for (let i = 1; i < n; i++) {
          const o: number = id[at(n, s, i, j)]! * 3;
          for (let k = 0; k < 3; k++) {
            const m: number = (src[id[at(n, s, i - 1, j)]! * 3 + k]! + src[id[at(n, s, i + 1, j)]! * 3 + k]! + src[id[at(n, s, i, j - 1)]! * 3 + k]! + src[id[at(n, s, i, j + 1)]! * 3 + k]!) / 4;
            p[o + k] = src[o + k]! + (m - src[o + k]!) * amount;
          }
        }
  }
}

/** The cushion sits: its bottom edge lies on the table instead of standing on two points. */
function sit(c: Cloth, reach: number): void {
  const { n, p, id } = c;
  const edge = Array.from({ length: n + 1 }, (_, i) => ({ x: p[id[at(n, 0, i, 0)]! * 3]!, y: p[id[at(n, 0, i, 0)]! * 3 + 1]! })).sort((a, b) => a.x - b.x);
  const edgeAt = (x: number): number => {
    const k: number = edge.findIndex((e) => e.x >= x);
    if (k <= 0) return (k === 0 ? edge[0]! : edge[n]!).y;
    const a = edge[k - 1]!, b = edge[k]!;
    return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(1e-6, b.x - a.x);
  };
  // The arch of the edge without its little waves.
  const arch = edge.map((e, i) => {
    let t = 0, w = 0;
    edge.forEach((o, k) => { const g: number = Math.exp(-(((k - i) / (n * 0.13)) ** 2)); t += o.y * g; w += g; });
    return { x: e.x, y: t / w };
  });
  arch.forEach((a, i) => (edge[i] = a));
  const flat: number = edge.reduce((t, e) => t + e.y, 0) / edge.length;
  for (const v of new Set(id)) {
    const y: number = p[v * 3 + 1]!;
    const own: number = edgeAt(p[v * 3]!);
    const w: number = Math.max(0, 1 - Math.max(0, y - own) / reach) ** 2;
    p[v * 3 + 1] = y + (flat - own) * 0.9 * w;
  }
}

let cloth = makeCloth(12);
for (let s = 0; s < 2; s++)
  for (let j = 0; j <= 12; j++)
    for (let i = 0; i <= 12; i++) {
      const o: number = cloth.id[at(12, s, i, j)]! * 3;
      const u: number = i / 6 - 1, v: number = j / 6 - 1;
      cloth.p[o] = u * 0.97; cloth.p[o + 1] = v * 0.97;
      cloth.p[o + 2] = (s === 0 ? 1 : -1) * 0.2 * (1 - u * u) * (1 - v * v);
    }
relax(cloth, 1500, { bend: 0.35, compress: 0.6, noise: 0.05, seed: 11 });
cloth = refine(cloth);
relax(cloth, 1500, { bend: 0.22, compress: 0.6, noise: 0.05, seed: 23 });
cloth = refine(cloth);
relax(cloth, 1500, { bend: 0.12, compress: 0.55, noise: 0.04, seed: 37 });
cloth = refine(cloth);
relax(cloth, 1100, { bend: 0.08, compress: 0.5, noise: 0.02, seed: 41 });
smooth(cloth, 2, 0.5);
sit(cloth, 0.42);
console.log(describe(cloth));

// ─── Packed for the browser: 16-bit steps between neighbours along a row ────
const { n, p, id } = cloth;
const STEP = 1 / 8192;
const out = new Int16Array(2 * (n + 1) * (n + 1) * 3);
let w = 0;
for (let k = 0; k < 3; k++)
  for (let s = 0; s < 2; s++)
    for (let j = 0; j <= n; j++) {
      let last = 0;
      for (let i = 0; i <= n; i++) {
        const q: number = Math.round(p[id[at(n, s, i, j)]! * 3 + k]! / STEP);
        out[w++] = q - last;
        last = q;
      }
    }
const file: string = path.resolve(__dirname, "../../src/lib/pillow/pillowShape.gen.ts");
writeFileSync(
  file,
  `// Generated by scripts/pillow/simulatePillow.ts — do not edit.\n/** Cells per side of the cushion's grid. */\nexport const PILLOW_SHAPE_CELLS = ${n};\n/** Half of the flat cover = 1. */\nexport const PILLOW_SHAPE_STEP = 1 / 8192;\n/** x of both sheets (front, back) row by row, then y, then z: 16-bit differences along each row, base64. */\nexport const PILLOW_SHAPE_DATA =\n  "${Buffer.from(out.buffer).toString("base64")}";\n`,
);
console.log(`${file}: ${Math.round((out.byteLength * 4) / 3 / 1024)} KB`);
