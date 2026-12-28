import { around, bez, circle, chain, drop, heart, join, leaf, line, mirrorX, mirrorY, ovalRing, pen, polygon, rect, rectRing, ring, shape, shift, smooth, spiral, star, stitches, swell, taper, turn } from "./draw.mjs";
import { ellipse, roundRect } from "./flatten.mjs";

const INK = "#2f2f2f";
const GOLD = "#b58a3c";
const GREEN = "#4f7a52";
const SAGE = "#8aa582";
const RED = "#c1272d";
const BLACK = "#222222";
const ROSE = "#d9808f";
const NAVY = "#27406b";

const four = (list, w, h) => mirrorY(mirrorX(list, w / 2), h / 2);
const diamond = (x, y, rx, ry, color) => polygon([[x - rx, y], [x, y - ry], [x + rx, y], [x, y + ry]], color);
/** Rectangle whose corners are cut by quarter circles. */
const notched = (x, y, w, h, r) => `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 0 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 0 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 0 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 0 ${x + r} ${y}Z`;
const arch = (x, y, w, h) => `M${x} ${y + h}V${y + w / 2}A${w / 2} ${w / 2} 0 0 1 ${x + w} ${y + w / 2}V${y + h}Z`;
const hexagon = (x, y, r) => `M${Array.from({ length: 6 }, (_, i) => `${x + r * Math.cos(((i * 60 - 90) * Math.PI) / 180)} ${y + r * Math.sin(((i * 60 - 90) * Math.PI) / 180)}`).join("L")}Z`;

/** Scroll that starts at 0,0 runs to the right and curls up at the end. */
const curl = (len, r, color, w = 4) => [
  pen(chain(bez([0, 0], [len * 0.35, 0], [len * 0.6, r * 0.9], [len, r * 0.9]), spiral(len, 0, r * 0.9, r * 0.22, 90, -330, 0.8)), (t) => 0.8 + w * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 1.2, color, 40),
  circle(len + r * 0.1, r * 0.03, r * 0.24, color),
];

/** Corner ornament in the top left corner of a frame. */
const cornerScroll = (color) => {
  const arm = [
    pen(chain(bez([8, 8], [30, 10], [44, 22], [62, 18]), spiral(60, 9, 9.2, 2.4, 78, -290)), (t) => 1 + 2.8 * Math.sin(Math.PI * t), color, 13),
    circle(61, 8.6, 2.6, color),
    pen(bez([20, 9], [34, 4], [40, 0], [52, -2]), swell(2.6), color, 4),
    leaf(27, 13, 42, 17, 7, color),
  ];
  return [arm, arm.flat().map((s) => ({ ...s, segs: s.segs.map(([k, ...p]) => [k, ...p.flatMap((_, i) => (i % 2 ? [] : [p[i + 1], p[i]]))]) })), drop(5, 5, 45, 22, 9, color)];
};

const sprig = (color, dark) => {
  const stem = bez([0, 0], [22, -2], [48, 2], [78, 16]);
  const out = [pen(stem, taper(2.4, 0.8), dark, 10)];
  for (let i = 0; i < 6; i++) {
    const t = 0.12 + i * 0.15;
    const [x, y] = stem(t);
    const a = i * 4;
    out.push(leaf(x, y, a - 48, 21 - i * 1.6, 9 - i * 0.6, i % 2 ? color : dark), leaf(x + 3, y, a + 52, 20 - i * 1.6, 8.5 - i * 0.6, i % 2 ? dark : color));
  }
  out.push(leaf(...stem(1), 24, 15, 6.5, color));
  return out;
};

/** Repeats a tile `n` times; `half` rows are mirrored down (last row is the axis). */
const tiles = (half, n, end = 1) => {
  const rows = [...half, ...half.slice(0, -1).reverse()];
  return rows.map((r) => r.repeat(n) + r.slice(0, end));
};
const border = (half, n, end, colors = { r: RED, b: BLACK }) => stitches(tiles(half, n, end), 3, colors);

const perforated = (w, h, r, step) => {
  // Postage stamp edge: half circles bitten out of a rectangle.
  const nx = Math.round(w / step);
  const ny = Math.round(h / step);
  const [sx, sy] = [w / nx, h / ny];
  let d = "M0 0";
  const bite = (n, dx, dy) => {
    for (let i = 0; i < n; i++) {
      const s = dx ? sx : sy;
      const flatPart = (s - 2 * r) / 2;
      d += `l${dx * flatPart} ${dy * flatPart}a${r} ${r} 0 0 0 ${dx * 2 * r} ${dy * 2 * r}l${dx * flatPart} ${dy * flatPart}`;
    }
  };
  bite(nx, 1, 0);
  bite(ny, 0, 1);
  bite(nx, -1, 0);
  bite(ny, 0, -1);
  return `${d}Z`;
};

const dividerSides = (from, to, color, w = 2.6) => mirrorX(pen(bez([from, 0], [from + 10, 0], [to - 10, 0], [to, 0]), (t) => (1 - t) * w + 0.25, color, 2));

export const FRAMES = {
  "frame-double": () => [rectRing(0, 0, 300, 200, 5, INK), rectRing(10, 10, 280, 180, 1.6, INK)],
  "frame-rounded": () => [rectRing(0, 0, 300, 200, 4, GOLD, 24), rectRing(9, 9, 282, 182, 1.6, GOLD, 16)],
  "frame-ticket": () => [shape(notched(0, 0, 300, 200, 26) + notched(4, 4, 292, 192, 26.5), GOLD, true), shape(notched(11, 11, 278, 178, 27) + notched(12.6, 12.6, 274.8, 174.8, 27.2), GOLD, true), four(circle(9, 9, 5, GOLD), 300, 200)],
  "frame-deco": () => {
    const w = 300, h = 200;
    const c = [
      rect(24, 0, 126, 2.4, GOLD), rect(0, 24, 2.4, 76, GOLD),
      rect(24, 0, 2.4, 14, GOLD), rect(12, 12, 14.4, 2.4, GOLD), rect(12, 12, 2.4, 14.4, GOLD), rect(0, 24, 14.4, 2.4, GOLD),
      rect(36, 8, 114, 1.2, GOLD), rect(8, 36, 1.2, 64, GOLD),
      rect(36, 8, 1.2, 17, GOLD), rect(24, 24, 13.2, 1.2, GOLD), rect(24, 24, 1.2, 13.2, GOLD), rect(8, 36, 17.2, 1.2, GOLD),
      diamond(6, 6, 6, 6, GOLD),
    ];
    return four(c, w, h);
  },
  "frame-corners": () => four([join([rect(0, 0, 62, 5, INK), rect(0, 0, 5, 62, INK)]), join([rect(12, 12, 38, 1.8, INK), rect(12, 12, 1.8, 38, INK)]), circle(56, 12.9, 2.4, INK), circle(12.9, 56, 2.4, INK)], 300, 200),
  "frame-scrolls": () => [four(cornerScroll(INK), 300, 200), mirrorY(rect(76, 7, 148, 1.8, INK), 100), mirrorX(rect(7, 76, 1.8, 48, INK), 150)],
  "frame-circle": () => [ring(150, 150, 150, 5, INK), ring(150, 150, 139, 1.8, INK)],
  "frame-circle-dots": () => [ring(150, 150, 150, 3, GOLD), join(around(circle(150, 13, 3.4, GOLD), 48, 150, 150)), ring(150, 150, 127, 1.8, GOLD)],
  "frame-scallop": () => {
    const n = 24, r = 138;
    const pts = Array.from({ length: n }, (_, i) => [150 + r * Math.cos((i / n) * 2 * Math.PI), 150 + r * Math.sin((i / n) * 2 * Math.PI)]);
    const k = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) / 2;
    return [shape(`M${pts[0].join(" ")}${pts.map((_, i) => `A${k * 1.02} ${k * 1.02} 0 0 1 ${pts[(i + 1) % n].join(" ")}`).join("")}Z${ellipse(150, 150, 128)}`, ROSE, true), ring(150, 150, 122, 2, ROSE)];
  },
  "frame-oval": () => {
    const top = [diamond(110, 0, 4, 7, GOLD), mirrorX(shift(curl(26, 7, GOLD, 2.4), 118, 0), 110)];
    return [ovalRing(110, 150, 104, 144, 3.4, GOLD), ovalRing(110, 150, 96, 136, 1.4, GOLD), mirrorY(shift(top, 0, -4), 150)];
  },
  "frame-dashed": () => {
    const out = [];
    const [w, h, r, t] = [300, 200, 22, 4];
    const dash = (x, y, a) => shift(turn(rect(-7, -t / 2, 14, t, INK, t / 2), a), x, y);
    for (let i = 0; i < 11; i++) out.push(dash(32 + i * 23.6, 2, 0), dash(32 + i * 23.6, h - 2, 0));
    for (let i = 0; i < 7; i++) out.push(dash(2, 32 + i * 22.667, 90), dash(w - 2, 32 + i * 22.667, 90));
    const arcDash = pen((a) => { const q = Math.PI + ((0.24 + a * 0.52) * Math.PI) / 2; return [r + 2 + r * Math.cos(q), r + 2 + r * Math.sin(q)]; }, t, INK, 3);
    return [out, four(arcDash, w, h)];
  },
  "frame-hexagon": () => [shape(hexagon(150, 150, 150) + hexagon(150, 150, 144), INK, true), shape(hexagon(150, 150, 137) + hexagon(150, 150, 135), INK, true)],
  "frame-arch": () => [shape(arch(0, 0, 200, 300) + arch(4, 4, 192, 292), GOLD, true), shape(arch(11, 11, 178, 278) + arch(12.6, 12.6, 174.8, 274.8), GOLD, true)],
  "frame-leaves": () => {
    const c = [sprig(SAGE, GREEN), sprig(SAGE, GREEN).flat().map((s) => ({ ...s, segs: s.segs.map(([k, ...p]) => [k, ...p.flatMap((_, i) => (i % 2 ? [] : [p[i + 1], p[i]]))]) }))];
    return [rectRing(8, 8, 284, 184, 2, GREEN), shift(c, 6, 6), turn(shift(c, 6, 6), 180, 150, 100)];
  },
  "frame-stamp": () => shape(`${perforated(300, 220, 5, 16)}${roundRect(16, 16, 268, 188)}`, NAVY, true),
  "frame-photo": () => [shape(roundRect(0, 0, 250, 300, 5) + roundRect(16, 16, 218, 218), "#e4dfd6", true), rectRing(16, 16, 218, 218, 1.6, "#b9b2a6")],
  "frame-film": () => {
    const holes = Array.from({ length: 12 }, (_, i) => roundRect(9 + i * 24.4, 7, 13, 15, 3) + roundRect(9 + i * 24.4, 178, 13, 15, 3)).join("");
    return shape(`${roundRect(0, 0, 300, 200, 4)}${holes}${roundRect(10, 30, 280, 140, 4)}`, BLACK, true);
  },
  "frame-hearts": () => {
    const f = (t) => { const a = t * 2 * Math.PI; return [150 + (147 * 16 * Math.sin(a) ** 3) / 16, 130 - (147 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 16]; };
    const N = 2000;
    let len = 0;
    const acc = [0];
    for (let i = 1; i <= N; i++) { const [a, b] = [f((i - 1) / N), f(i / N)]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); acc.push(len); }
    return Array.from({ length: 34 }, (_, i) => { const j = acc.findIndex((v) => v >= (len * i) / 34); return heart(...f(j / N), i % 2 ? 13 : 18, i % 2 ? "#ef8fa0" : "#d72f46"); });
  },
  "frame-stitch": () => {
    const W = 75, H = 51;
    const g = Array.from({ length: H }, () => Array(W).fill("."));
    const put = (x, y, c) => { for (const [u, v] of [[x, y], [W - 1 - x, y], [x, H - 1 - y], [W - 1 - x, H - 1 - y]]) g[v][u] = c; };
    for (let x = 0; x <= 37; x++) {
      put(x, 0, "r");
      put(x, 8, "r");
      const k = Math.abs(((x - 37 + 600) % 6) - 3); // 0..3
      if (x > 8) { put(x, 4 - (3 - k) + 0, "r"); put(x, 4 + (3 - k), "r"); if (k === 3) put(x, 4, "b"); }
    }
    for (let y = 0; y <= 25; y++) {
      put(0, y, "r");
      if (y >= 8) put(8, y, "r");
      const k = Math.abs(((y - 25 + 600) % 6) - 3);
      if (y > 8) { put(4 - (3 - k), y, "r"); put(4 + (3 - k), y, "r"); if (k === 3) put(4, y, "b"); }
    }
    for (let i = 0; i <= 8; i++) { put(8, i, "r"); put(i, 8, "r"); }
    const cross = ["b.....b", ".r.r.r.", "..rrr..", ".rrbrr.", "..rrr..", ".r.r.r.", "b.....b"];
    cross.forEach((row, y) => [...row].forEach((c, x) => put(x + 1, y + 1, c)));
    return stitches(g.map((r) => r.join("")), 4, { r: RED, b: BLACK });
  },

  "divider-diamond": () => [dividerSides(24, 150, INK), diamond(0, 0, 9, 9, INK), mirrorX(diamond(17, 0, 4, 4, INK))],
  "divider-scrolls": () => [mirrorX([shift(curl(46, 11, INK, 3.4), 10, 0), pen(bez([42, 9], [80, 14], [100, 0], [150, 1]), (t) => 3.2 * (1 - t) + 0.3, INK, 12), leaf(62, 8, -28, 20, 7, INK)]), drop(0, 12, -90, 24, 10, INK)],
  "divider-heart": () => [dividerSides(26, 150, RED, 2.8), heart(0, 1, 26, RED), mirrorX(circle(20, 0, 2.2, RED))],
  "divider-dots": () => Array.from({ length: 15 }, (_, i) => circle((i - 7) * 17, 0, 6.2 - Math.abs(i - 7) * 0.68, GOLD)),
  "divider-wave": () => pen((t) => [t * 300, 9 * Math.sin(t * Math.PI * 12)], 4, "#2f7fa8", 72),
  "divider-leaves": () => {
    const side = [pen(bez([8, 0], [50, 0], [100, 0], [140, 0]), taper(2, 1), GREEN, 2)];
    for (let i = 0; i < 7; i++) { const x = 18 + i * 17; const k = 1 - i * 0.07; side.push(leaf(x, 0, -38, 20 * k, 8.5 * k, i % 2 ? SAGE : GREEN), leaf(x, 0, 38, 20 * k, 8.5 * k, i % 2 ? GREEN : SAGE)); }
    side.push(leaf(137, 0, 0, 15, 6, GREEN));
    return [mirrorX(side), circle(0, 0, 5, GOLD)];
  },
  "divider-loops": () => pen((t) => { const a = (t - 0.5) * 2 * Math.PI * 5; const k = Math.sin(Math.PI * t); return [(t - 0.5) * 300 - 15 * k * Math.sin(a), 13 * k * Math.cos(a)]; }, (t) => 0.6 + 2.8 * Math.sin(Math.PI * t), INK, 130),
  "divider-stars": () => [dividerSides(44, 150, GOLD), star(0, 0, 13, GOLD), mirrorX(star(27, 1, 8, GOLD))],
  "divider-arrow": () => [line(20, 0, 282, 0, 2.6, INK), polygon([[300, 0], [276, -10], [282, 0], [276, 10]], INK), Array.from({ length: 5 }, (_, i) => mirrorY(polygon([[i * 9 + 8, 0], [i * 9, -10], [i * 9 + 5, -10], [i * 9 + 13, 0]], INK)))],
  "divider-swash": () => {
    const side = [pen(chain(spiral(34, -2, 4, 15, 200, 460), bez([33.2, 13], [70, 10], [96, -14], [150, -5])), (t) => 0.7 + 3.6 * Math.sin(Math.PI * t) ** 1.3, GOLD, 44), circle(32, -3, 3.8, GOLD), pen(bez([58, 8], [84, 14], [104, 10], [122, 2]), swell(2.6), GOLD, 12)];
    return [mirrorX(side), diamond(0, 4, 5, 9, GOLD), mirrorX(circle(11, 5, 2.2, GOLD))];
  },
  "divider-brush": () => {
    const top = [[0, 9], [14, 3], [40, 1], [80, 2.5], [130, 0], [190, 2], [240, 0.5], [282, 3], [300, 1]];
    const low = [[294, 6], [300, 9], [278, 12], [286, 16], [230, 17], [170, 20], [110, 18], [60, 21], [24, 20], [30, 17], [6, 15]];
    return shape(`${smooth(top)}${smooth(low, false, false)}Z`, "#e8a33d");
  },
  "divider-branch": () => {
    const stem = bez([0, 4], [90, -10], [200, 16], [286, 0]);
    const out = [pen(stem, taper(2.6, 1), GREEN, 16)];
    for (let i = 0; i < 13; i++) { const t = 0.05 + i * 0.072; const [x, y] = stem(t); out.push(leaf(x, y, i % 2 ? 40 : -40, 28 - i * 0.7, 10, i % 3 === 1 ? SAGE : GREEN)); }
    return [out, leaf(...stem(1), -4, 18, 7, GREEN)];
  },
  "divider-ornament": () => [mirrorX([pen(chain(bez([0, 14], [20, 14], [22, -8], [44, -8]), spiral(44, 1, 9, 2.4, -90, 260)), (t) => 1 + 3 * Math.sin(Math.PI * t), NAVY, 40), circle(43.5, 1, 2.8, NAVY), pen(bez([26, 0], [60, 24], [96, 6], [150, 6]), (t) => 0.3 + 3 * Math.sin(Math.PI * Math.min(1, t + 0.12)) ** 1.1, NAVY, 16), circle(72, -2, 2.4, NAVY), circle(82, 0, 1.7, NAVY)]), diamond(0, -2, 5, 8, NAVY)],

  "stitch-diamonds": () => border(["bbbbbbbbbbbb", "............", ".....r......", "....rrr.....", "...rr.rr...b", "..rr.b.rr...", ".rr.bbb.rr.."], 8, 11),
  "stitch-stars": () => border(["r.r.r.r.r.r.r.", "..............", "...rr...rr....", "...rrr.rrr...b", "..rr.r.r.rr...", ".rrrrr.rrrrr..", "...rrr.rrr...b", "......b......."], 7, 13),
  "stitch-cross": () => border(["rrrrrrrrrr", "..........", "....b.....", "...rrr....", ".r..r..r..", "brrrrrrrb.", ".........."].slice(0, 6), 10, 9),
  "stitch-hooks": () => border(["bbbbbbbbbbbbbbbb", "................", ".rrr.....rrr....", ".r.rr...rr.r....", "...rr...rr.....b", "....rr.rr.....bb", ".....rrr.......b", "..rrrrbrrrr....."], 6, 13),
  "stitch-waves": () => border(["r.....r.....", "rr...rrr...r", ".rr.rr.rr.rr", "..rrr...rrr.", "b..r..b..r..", "bb...bbb...b"].slice(0, 5), 8, 1),
  "stitch-flowers": () => stitches(["..............", "....rr.rr.....", "...rrrrrrr....", "...rrrbrrr....", "....rbbbr.....", "...rrrbrrr....", "...rrrrrrr....", "....rr.rr.....", "......g.......", "..gg..g..gg...", ".gggg.g.gggg..", "...ggggggg....", "......g.......", "gggggggggggggg"].map((r) => r.repeat(7).slice(0, 97)), 3, { r: RED, b: "#e3a62f", g: "#2f6b3c" }),
};
