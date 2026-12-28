// Small drawing kit for our own graphics. A shape = { segs, color, e }.
import { ellipse, roundRect } from "./flatten.mjs";
import { multiply, parsePath, transform } from "./path.mjs";

const rad = (deg) => (deg * Math.PI) / 180;
const f2 = (v) => Math.round(v * 1000) / 1000;

export const shape = (d, color, e = false) => ({ segs: parsePath(d), color, e });
export const circle = (x, y, r, color) => shape(ellipse(x, y, r), color);
export const oval = (x, y, rx, ry, color) => shape(ellipse(x, y, rx, ry), color);
export const rect = (x, y, w, h, color, r = 0) => shape(roundRect(x, y, w, h, r), color);
export const ring = (x, y, r, t, color) => shape(ellipse(x, y, r) + ellipse(x, y, r - t), color, true);
export const ovalRing = (x, y, rx, ry, t, color) => shape(ellipse(x, y, rx, ry) + ellipse(x, y, rx - t, ry - t), color, true);
export const rectRing = (x, y, w, h, t, color, r = 0) =>
  shape(roundRect(x, y, w, h, r) + roundRect(x + t, y + t, w - 2 * t, h - 2 * t, Math.max(0, r - t)), color, true);
export const polygon = (pts, color) => shape(`M${pts.map(([x, y]) => `${f2(x)} ${f2(y)}`).join("L")}Z`, color);

const apply = (list, m) => list.flat(Infinity).map((s) => ({ ...s, segs: transform(s.segs, m) }));
export const shift = (list, x, y) => apply([list], [1, 0, 0, 1, x, y]);
export const scale = (list, sx, sy = sx, x = 0, y = 0) => apply([list], [sx, 0, 0, sy, x - sx * x, y - sy * y]);
export const turn = (list, deg, x = 0, y = 0) => {
  const [c, s] = [Math.cos(rad(deg)), Math.sin(rad(deg))];
  return apply([list], multiply(multiply([1, 0, 0, 1, x, y], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -x, -y]));
};
/** The list and its mirror image about the vertical x = x. */
export const mirrorX = (list, x = 0) => [...[list].flat(Infinity), ...scale(list, -1, 1, x, 0)];
export const mirrorY = (list, y = 0) => [...[list].flat(Infinity), ...scale(list, 1, -1, 0, y)];
export const around = (list, n, x = 0, y = 0) => Array.from({ length: n }, (_, i) => turn(list, (360 / n) * i, x, y)).flat();
export const paint = (list, color) => [list].flat(Infinity).map((s) => ({ ...s, color }));

/** Smooth curve through points (Catmull-Rom). */
export function smooth(pts, closed = false, move = true) {
  const n = pts.length;
  const at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = move ? `M${f2(pts[0][0])} ${f2(pts[0][1])}` : `L${f2(pts[0][0])} ${f2(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p, a, b, q] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${[a[0] + (b[0] - p[0]) / 6, a[1] + (b[1] - p[1]) / 6, b[0] - (q[0] - a[0]) / 6, b[1] - (q[1] - a[1]) / 6, b[0], b[1]].map(f2).join(" ")}`;
  }
  return closed ? `${d}Z` : d;
}
export const blob = (pts, color) => shape(smooth(pts, true), color);

/** t -> point on a cubic. */
export const bez = (a, b, c, d) => (t) => {
  const u = 1 - t;
  return [0, 1].map((i) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i]);
};
/** t -> point on a smooth curve through the points. */
export const spline = (...pts) => {
  const n = pts.length - 1;
  const at = (i) => pts[Math.max(0, Math.min(n, i))];
  return (t) => {
    const i = Math.min(n - 1, Math.floor(t * n));
    const [p, a, b, q] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return bez(a, [a[0] + (b[0] - p[0]) / 6, a[1] + (b[1] - p[1]) / 6], [b[0] - (q[0] - a[0]) / 6, b[1] - (q[1] - a[1]) / 6], b)(t * n - i);
  };
};
/** Spiral around x, y: radius r0 -> r1, angle a0 -> a1 (degrees). */
export const spiral = (x, y, r0, r1, a0, a1, pow = 1) => (t) => {
  const r = r0 + (r1 - r0) * t ** pow;
  const a = rad(a0 + (a1 - a0) * t);
  return [x + r * Math.cos(a), y + r * Math.sin(a)];
};
export const chain = (...fs) => (t) => {
  const i = Math.min(fs.length - 1, Math.floor(t * fs.length));
  return fs[i](t * fs.length - i);
};
export const direction = (f, t) => {
  const [a, b] = [f(Math.max(0, t - 0.002)), f(Math.min(1, t + 0.002))];
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
};

/** Pen line along f; width is a number or t -> number. Round ends where it is not sharp. */
export function pen(f, width, color, n = 24) {
  const w = typeof width === "function" ? width : () => width;
  const left = [];
  const right = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, y] = f(t);
    const a = rad(direction(f, t));
    const h = w(t) / 2;
    left.push([x + Math.sin(a) * h, y - Math.cos(a) * h]);
    right.push([x - Math.sin(a) * h, y + Math.cos(a) * h]);
  }
  right.reverse();
  const cap = (h, [x, y]) => (h > 0.15 ? `A${f2(h)} ${f2(h)} 0 0 1 ${f2(x)} ${f2(y)}` : "");
  return shape(`${smooth(left)}${cap(w(1) / 2, right[0])}${smooth(right, false, false)}${cap(w(0) / 2, left[0])}Z`, color);
}
/** Straight pen line with round ends. */
export const line = (x1, y1, x2, y2, w, color) => pen(bez([x1, y1], [x1 + (x2 - x1) / 3, y1 + (y2 - y1) / 3], [x1 + ((x2 - x1) * 2) / 3, y1 + ((y2 - y1) * 2) / 3], [x2, y2]), w, color, 1);
/** Width that swells in the middle and is sharp at both ends. */
export const swell = (max, min = 0) => (t) => min + (max - min) * Math.sin(Math.PI * t) ** 0.8;
export const taper = (a, b) => (t) => a + (b - a) * t;

/** Leaf from x, y in the direction deg. */
export function leaf(x, y, deg, len, wide, color, belly = 0.4) {
  const h = wide / 2;
  const d = `M0 0C${f2(len * belly * 0.45)} ${f2(-h * 1.25)} ${f2(len * (belly + 0.25))} ${f2(-h * 1.2)} ${len} 0C${f2(len * (belly + 0.25))} ${f2(h * 1.2)} ${f2(len * belly * 0.45)} ${f2(h * 1.25)} 0 0Z`;
  return shift(turn(shape(d, color), deg), x, y);
}
export function star(x, y, r, color, n = 5, inner = 0.4, start = -90) {
  return polygon(Array.from({ length: n * 2 }, (_, i) => {
    const a = rad(start + (180 / n) * i);
    const q = i % 2 ? r * inner : r;
    return [x + q * Math.cos(a), y + q * Math.sin(a)];
  }), color);
}
/** Heart, w wide, centred. */
export function heart(x, y, w, color, deg = 0) {
  return shift(turn(scale(shape("M0 38C-9 31-48 7-48-16C-48-32-37-42-24-42C-13-42-4-35 0-26C4-35 13-42 24-42C37-42 48-32 48-16C48 7 9 31 0 38Z", color), w / 96), deg), x, y);
}
export const drop = (x, y, deg, len, wide, color) => leaf(x, y, deg, len, wide, color, 0.62);

/** One path of many overlapping shapes of one colour. */
export function join(list, color) {
  const all = [list].flat(Infinity);
  const segs = [];
  for (const s of all) {
    if (s.e) throw new Error("join needs solid shapes");
    segs.push(...(signedArea(s.segs) < 0 ? reverse(s.segs) : s.segs));
  }
  return { segs, color: color ?? all[0].color, e: false };
}
function signedArea(segs) {
  const p = segs.flatMap((s) => { const r = []; for (let i = 1; i < s.length; i += 2) r.push([s[i], s[i + 1]]); return r; });
  return p.reduce((t, a, i) => { const b = p[(i + 1) % p.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0);
}
function reverse(segs) {
  const out = [];
  let sub = [];
  const flush = () => {
    if (!sub.length) return;
    const pts = sub.map((s) => s.slice(-2));
    out.push(["M", ...pts[pts.length - 1]]);
    for (let i = sub.length - 1; i > 0; i--) out.push(sub[i][0] === "C" ? ["C", sub[i][3], sub[i][4], sub[i][1], sub[i][2], ...pts[i - 1]] : ["L", ...pts[i - 1]]);
    out.push(["Z"]);
    sub = [];
  };
  for (const s of segs) {
    if (s[0] === "Z") flush();
    else sub.push(s);
  }
  flush();
  return out;
}

/** Bends shapes: every edge is sampled and drawn again through fn(x, y). */
export function warp(list, fn, n = 6) {
  return [list].flat(Infinity).map((s) => {
    let d = "";
    let cur = [0, 0];
    let start = cur;
    const edge = (f) => { d += smooth(Array.from({ length: n + 1 }, (_, i) => fn(...f(i / n))), false, false); };
    for (const [k, ...p] of s.segs) {
      if (k === "M") {
        cur = p;
        start = p;
        d += `M${fn(...p).map(f2).join(" ")}`;
      } else if (k === "Z") {
        if (Math.hypot(cur[0] - start[0], cur[1] - start[1]) > 1e-6) { const a = cur; edge((t) => [a[0] + (start[0] - a[0]) * t, a[1] + (start[1] - a[1]) * t]); }
        d += "Z";
        cur = start;
      } else if (k === "L") { const a = cur; edge((t) => [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]); cur = p; }
      else { edge(bez(cur, p.slice(0, 2), p.slice(2, 4), p.slice(4))); cur = p.slice(4); }
    }
    return shape(d, s.color, s.e);
  });
}

/** Part of a closed curve with x < at (or > at), straight cut. */
export function cutX(s, at, less) {
  const inside = (x) => (less ? x < at : x > at);
  const out = [];
  let cur = null;
  const add = (q) => {
    const mid = bez([q[0], q[1]], q.slice(2, 4), q.slice(4, 6), q.slice(6))(0.5);
    if (!inside(mid[0])) return;
    out.push([out.length ? "L" : "M", q[0], q[1]], ["C", ...q.slice(2)]);
  };
  for (const [k, ...p] of s.segs) {
    if (k === "M") cur = p;
    if (k !== "C") continue;
    const f = bez(cur, p.slice(0, 2), p.slice(2, 4), p.slice(4));
    const cuts = [0];
    for (let i = 0; i < 400; i++) {
      let [a, b] = [i / 400, (i + 1) / 400];
      if ((f(a)[0] - at) * (f(b)[0] - at) >= 0) continue;
      for (let j = 0; j < 40; j++) { const m = (a + b) / 2; if ((f(a)[0] - at) * (f(m)[0] - at) <= 0) b = m; else a = m; }
      cuts.push(a);
    }
    cuts.push(1);
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [cuts[i - 1], cuts[i]];
      const der = (t) => [0, 1].map((j) => (f(Math.min(1, t + 1e-5))[j] - f(Math.max(0, t - 1e-5))[j]) / (Math.min(1, t + 1e-5) - Math.max(0, t - 1e-5)));
      const [A, B, da, db] = [f(a), f(b), der(a), der(b)];
      const h = (b - a) / 3;
      add([...A, A[0] + da[0] * h, A[1] + da[1] * h, B[0] - db[0] * h, B[1] - db[1] * h, ...B]);
    }
    cur = p.slice(4);
  }
  return { ...s, segs: [...out, ["Z"]] };
}

/** Embroidery: rows of characters -> outlines of the filled cells, one path per colour. */
export function stitches(rows, cell, colors, x0 = 0, y0 = 0) {
  return Object.entries(colors).map(([ch, color]) => {
    const on = (x, y) => rows[y]?.[x] === ch;
    const next = new Map();
    const add = (a, b) => { const k = a.join(); if (!next.has(k)) next.set(k, []); next.get(k).push(b); };
    rows.forEach((row, y) => [...row].forEach((c, x) => {
      if (c !== ch) return;
      if (!on(x, y - 1)) add([x, y], [x + 1, y]);
      if (!on(x + 1, y)) add([x + 1, y], [x + 1, y + 1]);
      if (!on(x, y + 1)) add([x + 1, y + 1], [x, y + 1]);
      if (!on(x - 1, y)) add([x, y + 1], [x, y]);
    }));
    let d = "";
    for (const [k, list] of next) while (list.length) {
      const start = k.split(",").map(Number);
      const pts = [start];
      let from = start;
      let p = list.pop();
      while (p.join() !== k) {
        const options = next.get(p.join());
        // At a corner touch turn right, so that diagonal cells stay separate squares.
        const dir = [p[0] - from[0], p[1] - from[1]];
        const best = options.findIndex((q) => q[0] - p[0] === -dir[1] && q[1] - p[1] === dir[0]);
        const q = options.splice(Math.max(0, best), 1)[0];
        if ((q[0] - p[0]) * dir[1] !== (q[1] - p[1]) * dir[0]) pts.push(p);
        from = p;
        p = q;
      }
      d += `M${pts.map(([x, y]) => `${f2(x0 + x * cell)} ${f2(y0 + y * cell)}`).join("L")}Z`;
    }
    return d ? shape(d, color) : null;
  }).filter(Boolean);
}
