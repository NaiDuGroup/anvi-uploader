import { around, bez, blob, circle, heart, join, line, mirrorX, pen, polygon, rect, ring, shape, shift, star, swell, turn } from "./draw.mjs";
import { ellipse, roundRect } from "./flatten.mjs";

const GOLD = "#c79a3f";
const NAVY = "#24405f";
const scallop = (r, n, k = 1.05) => {
  const p = Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)]);
  const h = (Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) / 2) * k;
  return `M${p[0].join(" ")}${p.map((_, i) => `A${h} ${h} 0 0 1 ${p[(i + 1) % n].join(" ")}`).join("")}Z`;
};
const shieldPath = (s) => `M0 ${-130 * s}C${36 * s} ${-108 * s} ${74 * s} ${-100 * s} ${108 * s} ${-102 * s}C${114 * s} ${-10 * s} ${92 * s} ${88 * s} 0 ${140 * s}C${-92 * s} ${88 * s} ${-114 * s} ${-10 * s} ${-108 * s} ${-102 * s}C${-74 * s} ${-100 * s} ${-36 * s} ${-108 * s} 0 ${-130 * s}Z`;
const poly = (n, r, deg = -90) => Array.from({ length: n }, (_, i) => [r * Math.cos(((deg + (360 / n) * i) * Math.PI) / 180), r * Math.sin(((deg + (360 / n) * i) * Math.PI) / 180)]);

/** Polygon with rounded corners. */
const soft = (pts, r, color) => shape(`${pts.map((p, i) => {
  const [a, b] = [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]];
  const to = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return `${p[0] + ((q[0] - p[0]) * r) / l} ${p[1] + ((q[1] - p[1]) * r) / l}`; };
  return `${i ? "L" : "M"}${to(a)}Q${p.join(" ")} ${to(b)}`;
}).join("")}Z`, color);

export const BADGES = {
  "badge-burst": () => star(0, 0, 150, "#e8483f", 16, 0.84),
  "badge-burst-fine": () => [star(0, 0, 150, GOLD, 36, 0.92), ring(0, 0, 126, 3, "#f7ebcd")],
  "badge-burst-pop": () => [star(4, 6, 146, "#2f2f2f", 12, 0.72), star(0, 0, 146, "#ffd23f", 12, 0.72)],
  "badge-seal": () => [shape(scallop(140, 24), NAVY), ring(0, 0, 124, 2.6, "#ffffff"), ring(0, 0, 117, 1.4, "#ffffff")],
  "badge-flower": () => [shape(scallop(118, 10, 1.02), "#f3b6c0"), circle(0, 0, 108, "#fff6f2")],
  "badge-rings": () => [ring(0, 0, 150, 7, NAVY), join(around(circle(0, -134, 3.6, NAVY), 36)), ring(0, 0, 124, 2.6, NAVY)],
  "badge-stars": () => [circle(0, 0, 150, NAVY), ring(0, 0, 141, 2.4, GOLD), ring(0, 0, 104, 2.4, GOLD), ...Array.from({ length: 5 }, (_, i) => shift(star(0, 0, 13, GOLD), 122 * Math.sin((i - 2) * 0.42), -122 * Math.cos((i - 2) * 0.42))), circle(-108, 58, 4, GOLD), circle(108, 58, 4, GOLD)],
  "badge-shield": () => [shape(shieldPath(1), NAVY), shape(shieldPath(0.92) + shieldPath(0.885), GOLD, true)],
  "badge-award": () => [mirrorX(polygon([[-6, 60], [-64, 44], [-92, 184], [-60, 172], [-38, 198]], "#8f1d2a")), shape(scallop(98, 20), "#c8323c"), circle(0, 0, 80, "#fff6e4"), ring(0, 0, 75, 2.6, "#c79a3f")],
  "badge-hexagon": () => [polygon(poly(6, 150), "#2b7a78"), shape(`M${poly(6, 138).map((p) => p.join(" ")).join("L")}ZM${poly(6, 134).map((p) => p.join(" ")).join("L")}Z`, "#e6f2ef", true)],
  "badge-ribbon": () => [circle(0, 0, 120, "#f3dfae"), ring(0, 0, 112, 3, "#8a6726"), mirrorX([polygon([[-150, -14], [-104, -14], [-104, 42], [-150, 42], [-136, 14]], "#a5752a"), polygon([[-124, 28], [-104, 28], [-104, 42]], "#6b4a17")]), rect(-124, -28, 248, 56, "#c79a3f"), star(0, -66, 20, "#8a6726"), star(-36, -60, 12, "#8a6726"), star(36, -60, 12, "#8a6726"), star(0, 66, 20, "#8a6726"), star(-36, 60, 12, "#8a6726"), star(36, 60, 12, "#8a6726")],
  "price-tag": () => [shape(`M14 0H190L262 74L190 148H14A14 14 0 0 1 0 134V14A14 14 0 0 1 14 0Z${ellipse(212, 74, 13)}`, "#e8483f", true), shape("M18 8H186L250 74L186 140H18A10 10 0 0 1 8 130V18A10 10 0 0 1 18 8ZM18 11A7 7 0 0 0 11 18V130A7 7 0 0 0 18 137H184.7L245.8 74L184.7 11Z", "#ffd9d0", true)],

  "speech-round": () => [shape("M150 0C232 0 298 42 298 96C298 150 232 192 150 192C134 192 119 190 105 187C88 208 62 222 34 224C48 212 56 194 56 172C22 154 2 127 2 96C2 42 68 0 150 0Z", "#2f2f2f"), shape("M150 7C228 7 291 47 291 96C291 145 228 185 150 185C133 185 117 183 102 180C90 196 73 208 53 214C61 201 64 185 63 168C29 151 9 125 9 96C9 47 72 7 150 7Z", "#ffffff")],
  "speech-square": () => shape("M26 0H274A26 26 0 0 1 300 26V150A26 26 0 0 1 274 176H118L66 222V176H26A26 26 0 0 1 0 150V26A26 26 0 0 1 26 0Z", "#3a6fb5"),
  "speech-outline": () => shape("M26 0H274A26 26 0 0 1 300 26V150A26 26 0 0 1 274 176H118L62 226V176H26A26 26 0 0 1 0 150V26A26 26 0 0 1 26 0ZM26 6A20 20 0 0 0 6 26V150A20 20 0 0 0 26 170H68V212.6L115.7 170H274A20 20 0 0 0 294 150V26A20 20 0 0 0 274 6Z", "#2f2f2f", true),
  "speech-cloud": () => {
    const c = (k, color) => join([[88, 92, 58], [150, 62, 60], [214, 84, 58], [222, 128, 46], [156, 140, 56], [92, 134, 48]].map(([x, y, r]) => circle(x, y, r + k, color)));
    return [c(0, "#2f2f2f"), circle(70, 206, 15, "#2f2f2f"), circle(42, 234, 9, "#2f2f2f"), c(-6, "#ffffff"), circle(70, 206, 9.5, "#ffffff"), circle(42, 234, 4.5, "#ffffff")];
  },
  "speech-shout": () => {
    const pts = (k) => [[150, 26], [172, 0], [190, 30], [232, 8], [232, 42], [286, 36], [262, 72], [300, 92], [258, 108], [278, 146], [228, 140], [222, 176], [180, 150], [158, 178], [136, 152], [70, 210], [96, 146], [40, 156], [54, 118], [0, 108], [44, 84], [14, 46], [66, 52], [70, 12], [116, 36]].map(([x, y]) => [150 + (x - 150) * k, 96 + (y - 96) * k]);
    return [polygon(pts(1), "#2f2f2f"), polygon(pts(0.9), "#ffe14d")];
  },
  "speech-heart": () => [shape("M34 0H226A34 34 0 0 1 260 34V126A34 34 0 0 1 226 160H150L130 188L110 160H34A34 34 0 0 1 0 126V34A34 34 0 0 1 34 0Z", "#e8546a"), heart(130, 82, 92, "#ffffff")],

  "shape-circle": () => circle(0, 0, 150, "#f2b8a0"),
  "shape-square": () => shape(roundRect(0, 0, 300, 300, 36), "#9cc3c7"),
  "shape-star": () => star(0, 0, 150, "#e9b949", 5, 0.45),
  "shape-star-round": () => soft(poly(5, 150).flatMap((p, i) => [p, poly(5, 78, -54)[i]]), 26, "#f4a6b4"),
  "shape-half": () => shape("M0 150A150 150 0 0 1 300 150Z", "#7fa99b"),
  "shape-arch": () => shape("M0 300V110A110 110 0 0 1 220 110V300Z", "#d9b7a0"),
  "shape-blob-1": () => blob([[160, 4], [262, 40], [296, 140], [236, 226], [130, 236], [40, 206], [4, 118], [60, 34]], "#f6c9b8"),
  "shape-blob-2": () => blob([[90, 10], [180, 44], [276, 24], [298, 120], [230, 196], [140, 180], [60, 214], [4, 130], [24, 50]], "#b9d8d0"),
  "shape-blob-3": () => blob([[70, 24], [150, 4], [226, 48], [232, 130], [290, 206], [214, 270], [120, 250], [30, 256], [4, 160], [40, 96]], "#d6cbe8"),
  "shape-stroke": () => blob([[6, 34], [60, 10], [150, 16], [240, 4], [296, 26], [290, 74], [226, 84], [140, 80], [60, 92], [10, 74]], "#f3d9a4"),
  "shape-flower": () => shape(scallop(100, 8, 1.03), "#e8a7c3"),
  "shape-sparkle": () => shape("M150 0C160 96 204 140 300 150C204 160 160 204 150 300C140 204 96 160 0 150C96 140 140 96 150 0Z", GOLD),
  "arrow-hand": () => {
    const f = bez([0, 90], [60, 10], [160, 0], [262, 66]);
    return join([pen(f, (t) => 5 + 4 * Math.sin(Math.PI * t), "#2f2f2f", 14), pen(bez([264, 68], [244, 64], [226, 66], [206, 72]), 7, "#2f2f2f", 6), pen(bez([264, 68], [258, 48], [256, 30], [260, 10]), 7, "#2f2f2f", 6)]);
  },
  "underline-hand": () => join([pen(bez([0, 14], [100, 2], [200, 0], [300, 8]), swell(9, 3), "#e8546a", 12), pen(bez([40, 32], [120, 20], [200, 18], [262, 24]), swell(7, 2), "#e8546a", 10)]),
  "circle-hand": () => pen((t) => { const a = -2 + t * 7.1; const k = 1 + 0.07 * t; return [150 * k * Math.cos(a) + 8 * t, 82 * k * Math.sin(a) - 9 * t]; }, (t) => 2 + 4.5 * Math.sin(Math.PI * t) ** 0.6, "#c8323c", 40),
  "wifi": () => [circle(0, 0, 15, "#2b2b2b"), ...[52, 92, 132].map((r) => pen((t) => { const a = ((-135 + 90 * t) * Math.PI) / 180; return [r * Math.cos(a), r * Math.sin(a)]; }, 22, "#2b2b2b", 8))],
  "infinity": () => pen((t) => { const a = t * 2 * Math.PI + Math.PI / 4; const k = 150 / (1 + Math.sin(a) ** 2); return [k * Math.cos(a), k * 1.15 * Math.sin(a) * Math.cos(a)]; }, (t) => 13 + 9 * Math.abs(Math.sin(t * 2 * Math.PI)), "#2b2b2b", 48),
  "rays": () => join(around(turn(line(0, -84, 0, -136, 9, "#e9a13b"), 0), 14)),
  "dots-grid": () => join(Array.from({ length: 48 }, (_, i) => circle((i % 8) * 40, Math.floor(i / 8) * 40, 6, "#9aa3ad"))),
};
