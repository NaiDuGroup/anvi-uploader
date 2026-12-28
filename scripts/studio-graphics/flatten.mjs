// SVG file -> flat list of filled shapes. Throws when the file uses something
// that cannot be reproduced exactly with plain fills.
import { bounds, encode, multiply, parsePath, transform } from "./path.mjs";

export const UNIT = 300; // the longer side of every graphic, 0.1 unit precision

const NAMED = { white: "#ffffff", black: "#000000", currentcolor: "#2b2b2b" };

export function hex(value) {
  const v = value.trim().toLowerCase();
  if (NAMED[v]) return NAMED[v];
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  throw new Error(`colour ${value}`);
}

function matrix(text) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, name, body] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = body.trim().split(/[\s,]+/).map(Number);
    if (n.some((x) => !Number.isFinite(x))) throw new Error("transform");
    let t;
    if (name === "matrix") t = n;
    else if (name === "translate") t = [1, 0, 0, 1, n[0], n[1] ?? 0];
    else if (name === "scale") t = [n[0], 0, 0, n[1] ?? n[0], 0, 0];
    else if (name === "rotate") {
      const r = (n[0] * Math.PI) / 180;
      const [c, s] = [Math.cos(r), Math.sin(r)];
      t = multiply(multiply([1, 0, 0, 1, n[1] ?? 0, n[2] ?? 0], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -(n[1] ?? 0), -(n[2] ?? 0)]);
    } else throw new Error(`transform ${name}`);
    m = multiply(m, t);
  }
  return m;
}

export function ellipse(cx, cy, rx, ry = rx) {
  return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`;
}

export function roundRect(x, y, w, h, rx = 0, ry = rx) {
  rx = Math.min(rx, w / 2);
  ry = Math.min(ry, h / 2);
  if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  const a = `A${rx} ${ry} 0 0 1 `;
  return `M${x + rx} ${y}H${x + w - rx}${a}${x + w} ${y + ry}V${y + h - ry}${a}${x + w - rx} ${y + h}H${x + rx}${a}${x} ${y + h - ry}V${y + ry}${a}${x + rx} ${y}Z`;
}

const BANNED = ["filter", "mask", "clip-path", "style", "class"];

const blend = (top, under, a) => `#${[1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * a + parseInt(under.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("")}`;

/** `over`: the one colour that lies under the half-transparent details of this drawing.
 *  -> { box: [x, y, w, h], shapes: [{ segs, color, e }] } */
export function readSvg(text, { over } = {}) {
  const shapes = [];
  let box = null;
  let skip = 0;
  const stack = [{ m: [1, 0, 0, 1, 0, 0], fill: "black", rule: "nonzero", stroke: "none", alpha: 1 }];
  for (const [, close, tag, body, self] of text.matchAll(/<(\/?)([a-zA-Z][\w:]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (tag === "defs" || tag === "title") {
      if (!self) skip += close ? -1 : 1;
      continue;
    }
    if (skip) continue;
    if (close) {
      if (tag === "g" || tag === "svg") stack.pop();
      continue;
    }
    const at = Object.fromEntries([...body.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], m[2] ?? m[3]]));
    for (const b of BANNED) if (at[b] !== undefined) throw new Error(b);
    const up = stack[stack.length - 1];
    const alpha = up.alpha * Number(at.opacity ?? 1) * Number(at["fill-opacity"] ?? 1);
    if (alpha !== 1 && !over) throw new Error("opacity");
    const st = {
      m: at.transform ? multiply(up.m, matrix(at.transform)) : up.m,
      fill: at.fill ?? up.fill,
      rule: at["fill-rule"] ?? up.rule,
      stroke: at.stroke ?? up.stroke,
      alpha,
    };
    if (tag === "svg") box = at.viewBox.split(/[\s,]+/).map(Number);
    if (tag === "svg" || tag === "g") {
      if (!self) stack.push(st);
      continue;
    }
    const n = (k) => Number(at[k] ?? 0);
    let d;
    if (tag === "path") d = at.d;
    else if (tag === "circle") d = ellipse(n("cx"), n("cy"), n("r"));
    else if (tag === "ellipse") d = ellipse(n("cx"), n("cy"), n("rx"), n("ry"));
    else if (tag === "rect") d = roundRect(n("x"), n("y"), n("width"), n("height"), Number(at.rx ?? at.ry ?? 0), Number(at.ry ?? at.rx ?? 0));
    else if (tag === "polygon") d = `M${at.points}Z`;
    else throw new Error(`<${tag}>`);
    if (st.stroke !== "none") throw new Error("stroke");
    if (st.fill === "none" || !d) continue;
    shapes.push({ segs: transform(parsePath(d), st.m), color: alpha === 1 ? hex(st.fill) : blend(hex(st.fill), over, alpha), e: st.rule === "evenodd" });
  }
  if (!box) throw new Error("no viewBox");
  return { box, shapes };
}

function lab(c) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const colorDistance = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

// Delta E76 up to which two colours may become one; a colour that covers under
// 2% of the drawing may move further, nobody can see the difference there.
const MAX_MERGE = 8;
const MAX_MERGE_TINY = 20;

/** Rough covered area (control polygon, overlaps counted twice). */
function area(segs) {
  let sum = 0;
  let sub = [];
  const close = () => {
    let a = 0;
    for (let i = 0; i < sub.length; i++) {
      const [p, q] = [sub[i], sub[(i + 1) % sub.length]];
      a += p[0] * q[1] - q[0] * p[1];
    }
    sum += a / 2;
    sub = [];
  };
  for (const s of segs) {
    if (s[0] === "M") close();
    for (let i = 1; i < s.length; i += 2) sub.push([s[i], s[i + 1]]);
  }
  close();
  return Math.abs(sum);
}

/** Shapes -> GraphicArt + the placement needed to compare it with the source. */
export function toArt(shapes, { merged = [], keep = "" } = {}) {
  let colors = [...new Set(shapes.map((s) => s.color))];
  const swap = new Map(colors.map((c) => [c, c]));
  if (keep) {
    // Hand-made palette: "ffc83d,000000;7d4533>000000" - these colours stay, the
    // listed ones move where told, the rest go to the nearest one that stays.
    const [stay, moves = []] = keep.split(";").map((t) => t.split(",").filter(Boolean));
    const to = new Map(moves.map((m) => m.split(">").map((c) => `#${c}`)));
    colors = stay.map((c) => `#${c}`);
    for (const c of swap.keys()) {
      const near = colors.includes(c) ? c : (to.get(c) ?? colors.reduce((a, b) => (colorDistance(c, b) < colorDistance(c, a) ? b : a)));
      if (!colors.includes(near)) throw new Error(`palette ${near}`);
      if (near !== c) merged.push([0, near, c]);
      swap.set(c, near);
    }
  }
  const areas = new Map(colors.map((c) => [c, shapes.filter((s) => s.color === c).reduce((t, s) => t + area(s.segs), 0)]));
  const whole = [...areas.values()].reduce((a, b) => a + b, 0);
  while (colors.length > 8) {
    let best = [Infinity];
    for (let i = 0; i < colors.length; i++)
      for (let j = i + 1; j < colors.length; j++) {
        const [stay, drop] = areas.get(colors[i]) >= areas.get(colors[j]) ? [colors[i], colors[j]] : [colors[j], colors[i]];
        const dist = colorDistance(stay, drop);
        const share = areas.get(drop) / whole;
        const cost = dist / (share < 0.02 ? MAX_MERGE_TINY : MAX_MERGE);
        if (cost < best[0]) best = [cost, stay, drop];
      }
    if (best[0] > 1) throw new Error(`${colors.length} colours, closest ${best[0].toFixed(2)} of the limit`);
    areas.set(best[1], areas.get(best[1]) + areas.get(best[2]));
    merged.push([Number(best[0].toFixed(2)), best[1], best[2]]);
    for (const [k, v] of swap) if (v === best[2]) swap.set(k, best[1]);
    colors = colors.filter((c) => c !== best[2]);
  }
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    const b = bounds(s.segs);
    if (!b.every(Number.isFinite)) continue;
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  const k = UNIT / Math.max(x1 - x0, y1 - y0);
  const paths = [];
  for (const s of shapes) {
    const segs = transform(s.segs, [k, 0, 0, k, -x0 * k, -y0 * k]);
    const d = encode(segs);
    if (!d) continue;
    const c = colors.indexOf(swap.get(s.color));
    const b = bounds(segs);
    const last = paths[paths.length - 1];
    // Neighbours of one colour that do not touch are one path: same picture, smaller file.
    if (last && last.c === c && last.boxes.every((o) => o[2] < b[0] || b[2] < o[0] || o[3] < b[1] || b[3] < o[1]) && last.e === s.e) {
      last.segs.push(...segs);
      last.boxes.push(b);
    } else paths.push({ segs, c, e: s.e, boxes: [b] });
  }
  const r = (v) => Math.round(v * 10) / 10;
  const art = {
    w: r((x1 - x0) * k),
    h: r((y1 - y0) * k),
    colors,
    paths: paths.map((p) => ({ d: encode(p.segs), c: p.c, ...(p.e ? { e: 1 } : {}) })),
  };
  // Only colours that are really used, in order of appearance.
  const used = [...new Set(art.paths.map((p) => p.c))];
  art.colors = used.map((i) => colors[i]);
  for (const p of art.paths) p.c = used.indexOf(p.c);
  return { art, place: [x0, y0, 1 / k] };
}

export function checkArt(art) {
  if (art.paths.length > 60) throw new Error(`${art.paths.length} paths`);
  const len = art.paths.reduce((s, p) => s + p.d.length, 0);
  if (len > 8000) throw new Error(`${len} characters`);
  if (!(art.w > 0 && art.h > 0)) throw new Error("empty");
}
