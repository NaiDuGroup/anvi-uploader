import { around, bez, blob, chain, circle, cutX, drop, heart, join, leaf, line, mirrorX, pen, polygon, rect, ring, scale, shape, shift, spline, star, stitches, swell, taper, turn } from "./draw.mjs";
import { ellipse, roundRect } from "./flatten.mjs";
import { bow } from "./own-ribbons.mjs";

const RED = "#d5323b";
const RED2 = "#9c1f2b";
const WHITE = "#ffffff";
const PALE = "#e9e6e2";
const GOLD = "#e0b04a";
const GOLD2 = "#b88a2e";
const GREEN = "#4f7a52";
const DARK = "#2f5b3c";
const SAGE = "#8aa582";
const BROWN = "#8a5a34";
const ICE = "#4aa3d8";

// ---------------------------------------------------------------- snowflakes
const flake = (arm, extra = []) => [join([...around(arm, 6), ...extra])];
const twigs = (list, w) => list.flatMap(([y, l, a]) => [-1, 1].map((s) => line(0, -y, s * l * Math.sin((a * Math.PI) / 180), -y - l * Math.cos((a * Math.PI) / 180), w, ICE)));

// ------------------------------------------------------------------ martisor
/** Twisted red and white cord along f. */
const cord = (f, n, w = 7) => {
  const out = [pen(f, w, RED, 30)];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const [x, y] = f(t);
    const [a, b] = [f(Math.max(0, t - 0.004)), f(Math.min(1, t + 0.004))];
    const deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    out.push(shift(turn(shape(`M${-w * 0.7} ${w * 0.44}C${-w * 0.35} ${w * 0.1} ${w * 0.1} ${-w * 0.2} ${w * 0.15} ${-w * 0.44}H${w * 0.75}C${w * 0.6} ${-w * 0.1} ${w * 0.1} ${w * 0.3} ${-w * 0.1} ${w * 0.44}Z`, WHITE), deg), x, y));
  }
  return out;
};
const tassel = (x, y, color, dark, deg = 0, s = 1) => {
  const skirt = "M-13 24C-17 44 -23 70 -27 92L-19 88L-14 95L-8 89L-2 96L4 89L10 95L16 88L26 92C22 70 17 44 13 24Z";
  return shift(turn(scale([
    shape(skirt, color),
    [-13, -4, 5, 14].map((v) => pen(bez([v * 0.4, 30], [v * 0.6, 48], [v * 0.9, 62], [v * 1.15, 80]), swell(2), dark, 4)),
    circle(0, 10, 13, color),
    shape(roundRect(-14, 18, 28, 8, 4), dark),
  ], s), deg), x, y);
};
const PALE2 = "#c9c2ba";
const martisorPair = (x, y, s = 1) => [tassel(x - 30 * s, y, RED, RED2, 10, s), tassel(x + 30 * s, y + 6 * s, PALE, PALE2, -10, s)];

// ---------------------------------------------------------------------- eggs
const EGG = { w: 100, h: 132 };
const eggAt = (a) => [EGG.w * Math.cos(a) * (1 - 0.17 * Math.sin(a)), -EGG.h * Math.sin(a)];
const eggHalf = (y) => {
  const s = Math.max(-1, Math.min(1, -y / EGG.h));
  return EGG.w * Math.sqrt(1 - s * s) * (1 - 0.17 * s);
};
const egg = (color) => blob(Array.from({ length: 28 }, (_, i) => eggAt((i / 28) * 2 * Math.PI)), color);
/** Band of the egg between two curves y = f(x). */
const eggBand = (up, low, color, n = 24) => {
  const edge = (f, side) => { let y = f(side * 100); for (let i = 0; i < 40; i++) y = f(side * eggHalf(y)); return y; };
  const run = (f, from, to) => Array.from({ length: n + 1 }, (_, i) => { const x = from + ((to - from) * i) / n; return [x, f(x)]; });
  const [uL, uR, lL, lR] = [edge(up, -1), edge(up, 1), edge(low, -1), edge(low, 1)];
  const side = (a, b, s) => Array.from({ length: 5 }, (_, i) => { const y = a + ((b - a) * (i + 1)) / 6; return [s * eggHalf(y), y]; });
  const pts = [...run(up, -eggHalf(uL), eggHalf(uR)), ...side(uR, lR, 1), ...run(low, eggHalf(lR), -eggHalf(lL)), ...side(lL, uL, -1)];
  return polygon(pts, color);
};
const flat = (y) => () => y;
const wave = (y, a, k, p = 0) => (x) => y + a * Math.sin(x * k + p);
const zig = (y, a, step) => (x) => y + a * (Math.abs((((x / step) % 1) + 1) % 1 - 0.5) * 4 - 1);
const shine = (color) => pen((t) => { const a = Math.PI * (0.7 + 0.2 * t); const [x, y] = eggAt(a); return [x * 0.8, y * 0.82]; }, swell(9), color, 8);

const bauble = (light, dark, trim, deco) => [
  ring(0, -128, 13, 4, GOLD2), shape("M-20 -98V-112A4 4 0 0 1 -16 -116H16A4 4 0 0 1 20 -112V-98Z", GOLD), rect(-20, -104, 40, 4, GOLD2),
  circle(0, 0, 100, light),
  shape("M52 -85.4A100 100 0 1 1 -85.4 52A112 112 0 0 0 52 -85.4Z", dark),
  deco, pen((t) => { const a = Math.PI * (1.05 + 0.32 * t); return [80 * Math.cos(a), 80 * Math.sin(a)]; }, swell(9), trim, 8),
];

const fir = (len, n, color, dark) => {
  const f = bez([0, 0], [len * 0.35, -6], [len * 0.7, -4], [len, 10]);
  const out = [];
  for (const [side, c] of [[-1, dark], [1, color]]) for (let k = 0; k < 2; k++) out.push(join(Array.from({ length: n }, (_, i) => { const t = 0.03 + (i / n) * 0.95; const [x, y] = f(t); const l = (46 - 24 * t) * (k ? 0.86 : 1); return leaf(x + k * 4, y, 6 * t + side * (k ? 34 : 50), l, 5.6, k ? color : c); })));
  return [out, leaf(...f(0.98), 8, 26, 6, color), pen(f, taper(5, 1.6), BROWN, 8)];
};

export const THINGS = {
  // ------------------------------------------------------------------- love
  "wedding-rings": () => {
    const r = (x, y) => [shape(ellipse(x, y, 74) + ellipse(x, y, 58), GOLD, true), shape(ellipse(x, y, 66.5) + ellipse(x, y, 63.5), "#f7e2ac", true), shape(ellipse(x, y, 59.5) + ellipse(x, y, 57), GOLD2, true)];
    // The second ring goes over the first one, then a piece of the first is laid on top.
    const flatArc = (R1, R2, c) => { const p = (R, a) => `${84 + R * Math.cos((a * Math.PI) / 180)} ${110 + R * Math.sin((a * Math.PI) / 180)}`; return shape(`M${p(R1, -66)}A${R1} ${R1} 0 0 1 ${p(R1, -20)}L${p(R2, -20)}A${R2} ${R2} 0 0 0 ${p(R2, -66)}Z`, c); };
    return [r(84, 110), r(176, 110), flatArc(74, 58, GOLD), flatArc(66.5, 63.5, "#f7e2ac"), flatArc(59.5, 57, GOLD2), shift([polygon([[-20, -16], [-11, -26], [11, -26], [20, -16], [0, 8]], "#bfe6f2"), polygon([[-20, -16], [-8, -16], [0, 8]], "#8ccbe0"), polygon([[8, -16], [20, -16], [0, 8]], "#6fb4cd"), polygon([[-8, -16], [0, -26], [8, -16]], WHITE)], 84, 34)];
  },
  "heart-outline": () => ({ ...heart(0, 0, 100, RED)[0], segs: [...heart(0, 0, 100, RED)[0].segs, ...heart(0, -0.6, 87, RED)[0].segs], e: true }),
  "heart-swash": () => join([
    pen(chain(bez([3, 53], [-30, 20], [-78, -6], [-54, -40]), bez([-54, -40], [-38, -62], [-4, -48], [1, -14])), (t) => 0.8 + 6.4 * Math.sin(Math.PI * t) ** 1.3, RED2, 24),
    pen(chain(bez([0, -12], [8, -52], [46, -64], [60, -38]), bez([60, -38], [76, -6], [30, 28], [0, 52]), bez([0, 52], [-26, 72], [-72, 78], [-92, 54]), bez([-92, 54], [-104, 36], [-80, 22], [-72, 40])), (t) => 0.8 + 6.8 * Math.sin(Math.PI * Math.min(1, t * 1.3)) ** 1.2 + 0.8 * t, RED2, 40),
  ]),
  "hearts-scatter": () => [[40, 60, 62, -14, RED], [112, 26, 34, 12, "#ef8fa0"], [168, 78, 50, 16, "#e8546a"], [96, 118, 40, 8, "#f4b9c2"], [226, 34, 40, -10, RED], [250, 104, 30, 14, "#ef8fa0"], [180, 144, 30, -16, RED], [30, 140, 26, 18, "#e8546a"], [136, 168, 20, 0, "#ef8fa0"], [236, 160, 22, -8, "#f4b9c2"], [70, 186, 18, -12, RED]].map(([x, y, w, a, c]) => heart(x, y, w, c, a)),

  // --------------------------------------------------------------- birthday
  "balloons-bunch": () => {
    const b = (x, y, r, c, d, l, to) => [pen(bez([x, y + r * 1.2], [x + (to - x) * 0.1, y + r * 1.9], [to, 200], [to, 268]), 1.8, "#8d8d8d", 8), polygon([[x, y + r * 1.12], [x - 7, y + r * 1.3], [x + 7, y + r * 1.3]], d), shape(`M${x} ${y - r * 1.1}C${x + r * 0.62} ${y - r * 1.1} ${x + r} ${y - r * 0.62} ${x + r} ${y - r * 0.05}C${x + r} ${y + r * 0.6} ${x + r * 0.45} ${y + r * 1.16} ${x} ${y + r * 1.2}C${x - r * 0.45} ${y + r * 1.16} ${x - r} ${y + r * 0.6} ${x - r} ${y - r * 0.05}C${x - r} ${y - r * 0.62} ${x - r * 0.62} ${y - r * 1.1} ${x} ${y - r * 1.1}Z`, c), pen(bez([x - r * 0.62, y - r * 0.1], [x - r * 0.62, y - r * 0.45], [x - r * 0.4, y - r * 0.72], [x - r * 0.12, y - r * 0.8]), swell(r * 0.16), l, 6)];
    return [b(62, 92, 42, "#3aa6c9", "#3aa6c9", WHITE, 128), b(196, 88, 42, "#f0b429", "#f0b429", WHITE, 132), b(98, 58, 44, "#e8546a", "#e8546a", WHITE, 130), b(158, 54, 44, "#7a5cc0", "#7a5cc0", WHITE, 130), b(128, 112, 45, "#4caf6d", "#4caf6d", WHITE, 130), shift(scale(bow(0, 0, 0.36, "#e8546a", "#b93e59"), 1), 130, 236)];
  },
  "party-hat": () => [shape("M100 22L176 214C152 230 48 230 24 214Z", "#3aa6c9"), shape("M66.4 107L79.8 73.2C98 92 122 96 134.7 109.8L148 143.4C124 134 92 126 66.4 107Z", "#ffd23f"), shape("M35.8 184L49 151C76 176 124 178 161.4 177L173.5 207.6C132 214 72 208 35.8 184Z", "#ffd23f"), blob(Array.from({ length: 20 }, (_, i) => { const a = (i / 20) * 2 * Math.PI; const r = i % 2 ? 21 : 28; return [100 + r * Math.cos(a), 22 + r * Math.sin(a)]; }), "#e8546a"), join(Array.from({ length: 9 }, (_, i) => circle(26 + i * 18.5, 217 + 9 * Math.sin((i / 8) * Math.PI), 12, "#e8546a")))],
  "bunting": () => {
    const f = bez([0, 0], [90, 62], [210, 62], [300, 0]);
    const colors = ["#e8546a", "#ffd23f", "#3aa6c9", "#4caf6d", "#e0713c"];
    return [Array.from({ length: 9 }, (_, i) => { const [a, b] = [f(0.035 + i * 0.105), f(0.125 + i * 0.105)]; const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const [dx, dy] = [b[0] - a[0], b[1] - a[1]]; return polygon([a, b, [mx - dy * 1.35, my + dx * 1.35]], colors[i % 5]); }), pen(f, 3, "#5b4a42", 14)];
  },
  "confetti": () => {
    const c = ["#e8546a", "#ffd23f", "#3aa6c9", "#4caf6d", "#e0713c", "#7a5cc0"];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const out = [];
    for (let i = 0; i < 37; i++) {
      const [x, y] = [14 + (i % 8) * 38 + rnd() * 24, 12 + Math.floor(i / 8) * 34 + rnd() * 20];
      const k = c[Math.floor(rnd() * 6)];
      const kind = Math.floor(rnd() * 4);
      if (kind === 0) out.push(circle(x, y, 4.4, k));
      else if (kind === 1) out.push(shift(turn(rect(-6, -2.8, 12, 5.6, k, 1), rnd() * 180), x, y));
      else if (kind === 2) out.push(shift(turn(polygon([[-5, 4.5], [5, 4.5], [0, -5]], k), rnd() * 120), x, y));
      else out.push(shift(turn(pen((t) => [(t - 0.5) * 22, 3.6 * Math.sin(t * 4 * Math.PI)], 2.8, k, 8), rnd() * 180), x, y));
    }
    return out;
  },
  "birthday-candle": () => [shape("M50 0C62 20 76 34 76 52A26 26 0 0 1 24 52C24 34 40 22 50 0Z", "#ffb13b"), shape("M51 28C58 40 64 46 64 57A14 14 0 0 1 36 57C36 47 46 40 51 28Z", "#ffe48a"), rect(47.6, 66, 4.8, 26, "#4a3b36", 2.4), rect(26, 88, 48, 210, "#f7a8b8", 5), ...[0, 1, 2, 3].map((i) => shape(`M26 ${122 + i * 48}L74 ${98 + i * 48}V${116 + i * 48}L26 ${140 + i * 48}Z`, "#e8546a"))],

  // ----------------------------------------------------------------- winter
  "snowflake-star": () => flake([line(0, 0, 0, -140, 9, ICE), ...twigs([[92, 42, 52], [60, 34, 52]], 8), circle(0, -140, 10, ICE)], [circle(0, 0, 18, ICE)]),
  "snowflake-lace": () => [flake([line(0, -30, 0, -128, 5, ICE), ...twigs([[104, 24, 48], [82, 34, 48], [58, 22, 48]], 5), polygon([[0, -150], [9, -136], [0, -122], [-9, -136]], ICE)]), shape(`${star(0, 0, 52, ICE, 6, 0.6).segs.map(([k, ...p]) => k + p.join(" ")).join("")}${ellipse(0, 0, 16)}`, ICE, true)],
  "santa-hat": () => [shape("M34 150C38 70 96 12 168 18C226 24 262 70 268 128C250 112 232 104 214 104C222 120 226 136 226 150Z", RED), shape("M168 60C186 72 204 88 214 104C222 120 226 136 226 150H196C196 116 186 84 168 60Z", RED2), circle(268, 146, 27, "#f4f1ee"), shape("M259 170.5A27 27 0 0 0 292 158A32 32 0 0 1 250 166Z", "#d5d0cb"), shape(roundRect(14, 140, 232, 50, 25), "#f4f1ee"), shape("M16 172C24 184 32 190 39 190H221C232 190 244 180 246 168C236 176 230 177 221 177H39C30 177 24 176 16 172Z", "#d5d0cb")],
  "bauble-red": () => bauble(RED, "#ab2430", "#f19aa0", [star(0, 0, 40, "#f6d27a", 8, 0.42)]),
  "bauble-gold": () => bauble("#e0b04a", "#bd8c2f", "#fbe7b5", [shape(`M-99 -14L${Array.from({ length: 11 }, (_, i) => `${-99 + i * 19.8} ${i % 2 ? 14 : -14}`).join("L")}L${Array.from({ length: 11 }, (_, i) => `${99 - i * 19.8} ${i % 2 ? 24 : -4}`).join("L")}Z`, "#fff6dc"), ...[-60, -30, 0, 30, 60].map((x) => circle(x, 48 - Math.abs(x) * 0.1, 5, "#fff6dc")), ...[-60, -30, 0, 30, 60].map((x) => circle(x, -36 + Math.abs(x) * 0.1, 5, "#fff6dc"))]),
  "candy-cane": () => {
    const f = (t) => { const L = [150, Math.PI * 46]; const s = t * (L[0] + L[1] + 18); if (s < L[0]) return [100, 240 - s]; const a = (s - L[0]) / 46; if (a < Math.PI) return [54 + 46 * Math.cos(a), 90 - 46 * Math.sin(a)]; return [8, 90 + (a - Math.PI) * 46]; };
    const out = [pen(f, 32, "#f7f3f0", 44)];
    for (let i = 0; i < 8; i++) {
      const p = (t, o) => { const [x, y] = f(t); const [a, b] = [f(t - 0.003), f(t + 0.003)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [x - ((b[1] - a[1]) / l) * o, y + ((b[0] - a[0]) / l) * o]; };
      const t = 0.05 + i * 0.121;
      const edge = (a, b, oa, ob) => Array.from({ length: 5 }, (_, j) => p(a + ((b - a) * j) / 4, oa + ((ob - oa) * j) / 4));
      out.push(polygon([...edge(t, t + 0.05, 16, 16), ...edge(t + 0.05 - 0.035, t - 0.035, -16, -16)], RED));
    }
    return [out, bow(100, 150, 0.62, GREEN, DARK)];
  },
  "gingerbread-man": () => {
    const c = "#b9773f";
    const body = join([circle(100, 56, 50, c), shape(roundRect(66, 84, 68, 110, 30), c), pen(bez([84, 124], [60, 122], [40, 118], [22, 112]), 40, c, 3), pen(bez([116, 124], [140, 122], [160, 118], [178, 112]), 40, c, 3), pen(bez([88, 178], [80, 200], [70, 218], [60, 234]), 44, c, 3), pen(bez([112, 178], [120, 200], [130, 218], [140, 234]), 44, c, 3)]);
    const ice = (a, b, d, e) => pen(bez(a, b, d, e), 4.4, "#fff6ea", 4);
    return [body, circle(82, 48, 6, "#4a2c1a"), circle(118, 48, 6, "#4a2c1a"), pen(bez([80, 68], [90, 80], [110, 80], [120, 68]), 4.6, "#fff6ea", 6), circle(70, 64, 6, "#e88a7d"), circle(130, 64, 6, "#e88a7d"), circle(100, 128, 6.6, RED), circle(100, 150, 6.6, GREEN), ice([18, 98], [24, 104], [22, 116], [28, 126]), ice([182, 98], [176, 104], [178, 116], [172, 126]), ice([46, 214], [56, 214], [68, 226], [78, 230]), ice([154, 214], [144, 214], [132, 226], [122, 230]), shift(bow(0, 0, 0.42, RED, RED2, false), 100, 104)];
  },
  "fir-branch": () => [turn(fir(230, 14, "#4c8a57", DARK), 14), turn(shift(scale(fir(230, 10, "#4c8a57", DARK), 0.62), 60, 0), -28, 60, 0), shift(scale(bauble(RED, "#ab2430", "#f19aa0", []).filter((s) => ![GOLD2].includes(s.color)), 0.2), 112, 74)],
  "holly": () => {
    const h = (deg, c, v) => { const pts = [[0, 0], [20, -20], [30, -15], [44, -38], [58, -24], [80, -42], [90, -24], [112, -30], [116, -14], [142, 0]]; const low = pts.slice(1, -1).map(([x, y]) => [x, -y]).reverse(); const all = [...pts, ...low]; const d = all.map((p, i) => { const q = all[(i + 1) % all.length]; const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 * 0.8]; return `${i ? "" : `M${p.join(" ")}`}Q${m.join(" ")} ${q.join(" ")}`; }).join(""); return turn([shape(`${d}Z`, c), pen(bez([6, 0], [50, -3], [90, 2], [132, 0]), taper(3.4, 1), v, 3)], deg); };
    return [h(200, "#3f7d4b", "#8fc09a"), h(-20, "#3f7d4b", "#8fc09a"), h(-92, DARK, "#8fc09a"), circle(-14, 14, 19, RED), circle(20, 18, 19, RED), circle(4, -12, 19, RED), ...[[-20, 8], [14, 12], [-2, -18]].map(([x, y]) => circle(x, y, 4.6, "#f7b5b5"))];
  },
  "star-of-christmas": () => [polygon([[96, -66], [262, 96], [78, 4]], "#fbe7b5"), polygon([[84, -78], [286, 40], [70, -20]], "#f3cf7c"), star(60, -40, 74, GOLD, 8, 0.46), star(60, -40, 40, "#fff2cc", 8, 0.46)],
  "christmas-stocking": () => [shape("M70 40H172V170C172 188 164 196 148 206L78 246C52 260 18 248 12 222C6 198 22 186 44 176C62 168 70 160 70 146Z", RED), shape("M12 222C6 198 22 186 44 176C50 173.500 55 170.500 59 167C76 180 80 218 66 250C44 256 17 244 12 222Z", "#f4f1ee"), shape("M172 146V170C172 188 164 196 148 206L128 217.500C120 190 142 156 172 146Z", "#f4f1ee"), shape(roundRect(56, 6, 130, 48, 16), "#f4f1ee"), shape("M56 34C64 42 70 42 76 42H168C176 42 182 40 186 34V38A16 16 0 0 1 170 54H72A16 16 0 0 1 56 38Z", "#d5d0cb"), star(120, 104, 24, "#f6d27a"), pen(bez([176, 18], [204, -14], [214, 14], [182, 24]), 5, RED2, 8)],

  // ----------------------------------------------------------------- spring
  "martisor": () => [cord(bez([140, 74], [100, 90], [84, 116], [80, 146]), 9), cord(bez([160, 74], [196, 92], [212, 120], [218, 152]), 9), bow(150, 66, 1.05, RED, RED2, false), scale(bow(150, 66, 1.05, WHITE, PALE2, false), 0.62, 0.62, 150, 66), tassel(80, 146, RED, RED2, 6, 1.15), tassel(218, 152, PALE, PALE2, -6, 1.15)],
  "martisor-bow": () => {
    const loop = (c, d, k) => mirrorX([shape(`M0 0C${-20 * k} ${-40 * k} ${-92 * k} ${-56 * k} ${-104 * k} ${-24 * k}C${-112 * k} ${10 * k} ${-60 * k} ${30 * k} 0 0Z`, c), shape(`M${-14 * k} ${-6 * k}C${-34 * k} ${-26 * k} ${-76 * k} ${-36 * k} ${-84 * k} ${-18 * k}C${-88 * k} ${2 * k} ${-50 * k} ${10 * k} ${-14 * k} ${-6 * k}Z`, d)]);
    return [turn(scale(martisorPair(0, 92, 1), 1), 0), cord(bez([0, 4], [-10, 34], [-26, 60], [-30, 94]), 7, 6), cord(bez([0, 4], [10, 36], [26, 62], [30, 100]), 7, 6), shift(loop(RED, RED2, 1.1), 0, 0), shift(loop(PALE, PALE2, 0.72), 0, 2), shape(roundRect(-13, -15, 26, 30, 9), RED), rect(-13, -5, 26, 8, PALE)];
  },
  "martisor-flower": () => [cord(bez([0, 20], [-14, 60], [-34, 80], [-38, 118]), 9, 6), cord(bez([0, 20], [14, 60], [34, 80], [38, 126]), 9, 6), tassel(-38, 118, RED, RED2, 6, 0.95), tassel(38, 126, PALE, PALE2, -6, 0.95), leaf(0, 0, 150, 92, 34, GREEN), leaf(0, 0, 30, 92, 34, GREEN), around(shape("M0 0C-34 -14 -40 -66 0 -78C40 -66 34 -14 0 0Z", RED), 5), around(shape("M0 -8C-15 -18 -17 -44 0 -52C17 -44 15 -18 0 -8Z", WHITE), 5), circle(0, 0, 15, "#f6c945")],
  "martisor-cord": () => [cord((t) => [t * 300, 10 * Math.sin(t * 4 * Math.PI)], 30, 8)],
  "snowdrop": () => {
    const bloom = (x, y, s, deg) => shift(turn(scale([leaf(0, 4, 122, 62, 27, "#dfe6ea"), leaf(0, 4, 58, 62, 27, "#dfe6ea"), shape("M-9 30C-12 44 -8 52 0 50C8 52 12 44 9 30Z", "#7fae62"), leaf(0, 2, 90, 68, 31, "#f4f7f8"), shape("M-8 6C-10 -6 -6 -14 0 -16C6 -14 10 -6 8 6C4 10 -4 10 -8 6Z", GREEN)], s), deg), x, y);
    return [leaf(120, 292, -112, 190, 24, DARK), leaf(126, 292, -70, 200, 24, GREEN), leaf(122, 292, -92, 170, 20, SAGE), pen(spline([124, 290], [126, 200], [118, 110], [92, 52], [58, 44], [42, 66]), taper(7, 4), GREEN, 24), pen(spline([128, 290], [140, 210], [160, 140], [190, 110], [214, 116], [222, 134]), taper(6, 3.6), GREEN, 20), leaf(76, 42, -160, 42, 12, SAGE), leaf(198, 107, -40, 36, 11, SAGE), bloom(40, 82, 1.25, 8), bloom(224, 148, 1.05, -8)];
  },
  "egg-red": () => [egg("#c8232e"), shine("#ef8a8a")],
  "egg-stripes": () => [egg("#5fb3c8"), eggBand(flat(-84), flat(-62), "#ffe08a"), eggBand(zig(-26, 9, 25), zig(-8, 9, 25), WHITE, 32), eggBand(wave(26, 7, 0.13), wave(48, 7, 0.13), "#f27a8a", 32), eggBand(flat(82), flat(98), "#ffe08a")],
  "egg-dots": () => [egg("#f4a6b4"), ...[[0, -92, 10], [-44, -60, 12], [42, -56, 12], [0, -36, 13], [-66, -8, 13], [62, -4, 13], [-22, 18, 14], [30, 34, 13], [-62, 50, 12], [-8, 72, 13], [66, 60, 11], [36, 92, 11], [-38, 98, 10]].map(([x, y, r]) => circle(x, y, r, WHITE))],
  "egg-stitch": () => {
    const s = (rows, w, y, colors) => stitches(rows, w, colors, (-rows[0].length * w) / 2, y);
    const star8 = ["....r...r....", "...rrr.rrr...", "...rrr.rrr...", ".rr.rrbrr.rr.", "rrrr.bbb.rrrr", ".rr.bb.bb.rr.", "...bb.r.bb...", ".rr.bb.bb.rr.", "rrrr.bbb.rrrr", ".rr.rrbrr.rr.", "...rrr.rrr...", "...rrr.rrr...", "....r...r...."];
    return [egg("#fbf3e2"), eggBand(flat(-80), flat(-74), "#c1272d"), eggBand(flat(-56), flat(-50), "#c1272d"), s(["r..r..r..r..r..r..r"], 5, -67, { r: "#222222" }), s(star8, 6.4, -41.6, { r: "#c1272d", b: "#222222" }), mirrorX(s(["..r..", ".rrr.", "rrbrr", ".rrr.", "..r.."], 6, -15, { r: "#c1272d", b: "#222222" }).map((q) => shift(q, 66, 0)[0])), eggBand(flat(50), flat(56), "#c1272d"), eggBand(flat(78), flat(84), "#c1272d"), s(["r..r..r..r..r..r..r..r"], 5.4, 64, { r: "#222222" }), ];
  },
  "easter-cake": () => [shape("M52 108H208L200 232C199 240 194 244 186 244H74C66 244 61 240 60 232Z", "#c98544"), shape("M52 108H76L82 244H74C66 244 61 240 60 232Z", "#e0a562"), shape("M130 32C190 32 226 62 226 96C226 112 214 118 206 114C202 134 186 134 182 118C178 146 156 144 152 120C146 134 128 134 124 118C118 150 96 146 94 118C88 134 70 130 68 114C52 122 34 112 34 96C34 62 70 32 130 32Z", "#fff8ee"), ...[[80, 74, 30, RED], [112, 58, -40, "#4caf6d"], [146, 66, 10, "#ffc83d"], [182, 76, -30, RED], [104, 92, 60, "#ffc83d"], [140, 94, -20, "#3aa6c9"], [170, 100, 40, "#4caf6d"], [66, 96, -10, "#3aa6c9"], [200, 96, 70, "#ffc83d"], [156, 46, 60, "#3aa6c9"], [94, 44, 10, "#ffc83d"]].map(([x, y, a, c]) => shift(turn(rect(-7, -2.4, 14, 4.8, c, 2.4), a), x, y))],
  "easter-basket": () => {
    const e = (x, y, a, c) => shift(turn(scale(egg(c), 0.36), a), x, y);
    const weave = [];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) if ((i + r) % 2) { const y = 152 + r * 20; const w = 200 - r * 13; const x0 = 130 - w / 2; weave.push(rect(x0 + (i * w) / 9, y, w / 9, 20, "#a8713c")); }
    return [shape("M40 150C40 -26 220 -26 220 150H204C204 0 56 0 56 150Z", "#a8713c"), e(84, 116, -14, "#c8232e"), e(178, 116, 14, "#5fb3c8"), e(130, 104, 0, "#ffc83d"), leaf(60, 146, -120, 40, 16, GREEN), leaf(200, 146, -60, 40, 16, GREEN), e(106, 132, 8, "#f4a6b4"), e(156, 132, -8, "#8fc06a"), shape("M30 148H230L206 236H54Z", "#d9a15c"), weave, shape(roundRect(22, 138, 216, 18, 9), "#a8713c"), shape(roundRect(48, 228, 164, 12, 6), "#a8713c")];
  },
  "cross-latin": () => [join([shape(roundRect(84, 0, 32, 260, 8), GOLD), shape(roundRect(20, 66, 160, 32, 8), GOLD)]), join([rect(96.5, 14, 7, 232, "#f7e2ac", 3.5), rect(34, 78.5, 132, 7, "#f7e2ac", 3.5)])],
  "cross-orthodox": () => join([shape(roundRect(88, 0, 24, 280, 5), GOLD2), shape(roundRect(54, 34, 92, 22, 5), GOLD2), shape(roundRect(14, 80, 172, 24, 5), GOLD2), shape("M50 176L150 206V230L50 200Z", GOLD2)]),
  "willow-branch": () => {
    const f = spline([20, 296], [60, 210], [84, 120], [150, 20]);
    const g = bez([62, 204], [100, 170], [140, 150], [196, 96]);
    const bud = (x, y, a, s = 1) => shift(turn(scale([shape("M0 0C4 -16 16 -20 34 -12C46 -6 46 6 34 12C16 20 4 16 0 0Z", "#e4e2dc"), shape("M6 9C16 16 24 15 34 12C42 8 45 3 44 -1C36 8 20 12 6 9Z", "#c4c0b6"), shape("M-4 0C-2 -11 8 -14 16 -12C12 -6 12 6 16 12C8 14 -2 11 -4 0Z", "#7a4a2e")], s), a), x, y);
    return [pen(f, taper(7, 2.6), "#7a4a2e", 14), pen(g, taper(5, 2.2), "#7a4a2e", 8), [0.36, 0.5, 0.64, 0.78, 0.9].flatMap((t, i) => [bud(...f(t), i % 2 ? -104 : -20, 1.05 - i * 0.06)]), [0.28, 0.45, 0.72].map((t) => bud(...f(t), -112, 1)), [0.35, 0.6, 0.82].map((t, i) => bud(...g(t), i % 2 ? -86 : 4, 0.95)), bud(...f(0.985), -58, 0.9), bud(...g(0.98), -40, 0.9)];
  },

  // ----------------------------------------------------------------- nature
  "daisy": () => [join(around(shape("M0 -20C-22 -46 -20 -112 0 -124C20 -112 22 -46 0 -20Z", "#e3e8ee"), 12)), turn(join(around(shape("M0 -20C-17 -46 -15 -100 0 -110C15 -100 17 -46 0 -20Z", WHITE), 12)), 15), circle(0, 0, 34, "#f6b92c"), circle(-5, -5, 22, "#ffd457")],
  "poppy": () => [pen(bez([150, 150], [146, 210], [160, 250], [150, 300]), taper(6, 8), GREEN, 8), leaf(153, 256, -150, 92, 30, GREEN), leaf(153, 240, -34, 84, 28, DARK), shape("M150 30C104 -10 44 24 52 82C58 128 104 158 150 156C196 158 242 128 248 82C256 24 196 -10 150 30Z", "#c1272d"), shape("M150 156C110 158 70 138 58 102C84 84 120 88 150 112C180 88 216 84 242 102C230 138 190 158 150 156Z", "#e8483f"), shape("M150 30C172 50 176 84 150 112C124 84 128 50 150 30Z", "#e8483f"), circle(150, 104, 21, "#2b2b2b"), join(around(circle(150, 73, 3.6, "#2b2b2b"), 11, 150, 104))],
  "lavender": () => {
    const stalk = (x, a, s) => shift(turn(scale([pen(bez([0, 0], [4, -60], [-4, -120], [0, -250]), 4.6, GREEN, 6), leaf(0, -30, -130, 60, 11, SAGE), leaf(0, -40, -52, 60, 11, SAGE), join([0, 1, 2, 3, 4, 5].flatMap((i) => [drop(0, -134 - i * 21, -146, 25 - i * 1.6, 14, "#8d6cc4"), drop(0, -134 - i * 21, -34, 25 - i * 1.6, 14, "#8d6cc4")])), join([0, 1, 2, 3, 4, 5].map((i) => drop(0, -132 - i * 21, -90, 23 - i, 12, "#6a4ba3"))), drop(0, -256, -90, 22, 11, "#8d6cc4")], s), a), x, 280);
    return [stalk(112, -14, 0.88), stalk(188, 14, 0.88), stalk(150, 0, 1)];
  },
  "flower-pink": () => [leaf(150, 150, 25, 140, 46, GREEN), leaf(150, 150, 160, 136, 46, GREEN), leaf(150, 150, 95, 128, 42, SAGE), shift([join(around(shape("M0 0C-52 -20 -62 -92 -22 -104C-10 -108 -4 -100 0 -92C4 -100 10 -108 22 -104C62 -92 52 -20 0 0Z", "#f08ca4"), 5)), around(pen(bez([0, -24], [0, -40], [0, -54], [0, -70]), swell(6), "#c9506e", 5), 5), circle(0, 0, 21, "#f6c945"), join(around(circle(0, -13, 3, "#c98a1b"), 8))], 150, 130)],
  "flower-line": () => {
    const p = (f, w = 3.2) => pen(f, w, "#2f2f2f", 14);
    const petal = p(spline([0, -14], [-26, -34], [-34, -70], [-14, -90], [0, -84], [14, -90], [34, -70], [26, -34], [0, -14]));
    return [shift(around(petal, 5), 120, 100), ring(120, 100, 14, 3.2, "#2f2f2f"), p(spline([120, 178], [124, 220], [116, 262], [122, 300])), p(spline([120, 262], [150, 226], [196, 222], [214, 232], [186, 262], [146, 270], [120, 262])), p(spline([124, 262], [160, 250], [190, 240]), 2.4), p(spline([120, 286], [92, 250], [52, 244], [34, 254], [58, 284], [94, 294], [120, 286])), p(spline([116, 284], [84, 270], [58, 262]), 2.4)];
  },
  "branch-green": () => { const f = bez([20, 290], [60, 210], [90, 120], [70, 20]); return [pen(f, taper(5, 1.6), DARK, 10), [0, 1, 2, 3, 4, 5, 6].flatMap((i) => { const t = 0.16 + i * 0.115; const a = -62 - i * 6; return [leaf(...f(t), a - 52, 74 - i * 6, 28 - i * 2, GREEN), leaf(...f(t + 0.05), a + 50, 72 - i * 6, 27 - i * 2, SAGE)]; }), leaf(...f(1), -102, 44, 17, GREEN)]; },
  "branch-eucalyptus": () => { const f = bez([10, 280], [90, 230], [150, 130], [160, 14]); const c = ["#7fa394", "#9dbbae", "#5f8778"]; const round = (x, y, a, s, k) => shift(turn([shape(`M0 0C${s * 0.1} ${-s * 0.62} ${s * 0.9} ${-s * 0.66} ${s} 0C${s * 0.9} ${s * 0.66} ${s * 0.1} ${s * 0.62} 0 0Z`, c[k % 3]), pen(bez([0, 0], [s * 0.3, 0], [s * 0.5, 0], [s * 0.75, 0]), taper(2.4, 0.8), "#4b6d60", 2)], a), x, y); return [pen(f, taper(5, 2), "#4b6d60", 10), [0, 1, 2, 3, 4, 5, 6].flatMap((i) => { const t = 0.12 + i * 0.125; const a = -34 - i * 9; return [round(...f(t), a - 62, 62 - i * 5, i), round(...f(t + 0.03), a + 60, 60 - i * 5, i + 1)]; }), round(...f(1), -88, 30, 1)]; },
  "branch-berries": () => { const f = bez([30, 290], [50, 200], [110, 110], [190, 30]); return [pen(f, taper(5, 2), BROWN, 10), [0, 1, 2, 3, 4, 5].flatMap((i) => { const t = 0.14 + i * 0.14; const [x, y] = f(t); const s = i % 2 ? 1 : -1; const a = -70 + i * 5 + s * 58; const u = ((-70 + i * 5 - s * 62) * Math.PI) / 180; return [leaf(x, y, a, 66 - i * 4, 22, i % 3 ? "#7b8f5a" : "#a8763e"), line(x, y, x + 34 * Math.cos(u), y + 34 * Math.sin(u), 2.4, BROWN), circle(x + 40 * Math.cos(u), y + 40 * Math.sin(u), 11, RED), circle(x + 37 * Math.cos(u), y + 37 * Math.sin(u) - 3, 3, "#f7b5b5")] ; }), circle(196, 24, 11, RED), circle(193, 20, 3, "#f7b5b5")]; },
  "wheat": () => { const f = bez([60, 300], [66, 210], [84, 120], [120, 40]); return [pen(f, taper(5.4, 3), GOLD2, 10), leaf(...f(0.12), -36, 96, 15, GOLD2), Array.from({ length: 7 }, (_, i) => { const t = 0.46 + i * 0.082; const a = -74 + i * 3; const [x, y] = f(t); const s = 1 - i * 0.04; return [line(x, y, x + 96 * s * Math.cos(((a - 20) * Math.PI) / 180), y + 96 * s * Math.sin(((a - 20) * Math.PI) / 180), 1.8, GOLD2), line(x, y, x + 96 * s * Math.cos(((a + 20) * Math.PI) / 180), y + 96 * s * Math.sin(((a + 20) * Math.PI) / 180), 1.8, GOLD2), drop(x, y, a - 30, 50 * s, 20, GOLD), drop(x, y, a + 30, 50 * s, 20, "#efc66b")]; }), drop(...f(1), -66, 50, 18, GOLD)]; },

  // ------------------------------------------------------------------- food
  "coffee-beans": () => { const b = (x, y, a, s, c) => shift(turn(scale([shape(ellipse(0, 0, 58, 40), c), pen(bez([-56, 4], [-24, -22], [20, 24], [56, -4]), (t) => 3 + 5 * Math.sin(Math.PI * t), "#3a2115", 8)], s), a), x, y); return [b(66, 100, -38, 1, "#7a4a2b"), b(184, 66, 24, 1.05, "#8f5a34"), b(150, 162, -8, 1.1, "#6b3f24")]; },
  "wine-bottle": () => [shape("M46 6H74V84C74 104 104 112 104 146V280C104 292 98 298 86 298H34C22 298 16 292 16 280V146C16 112 46 104 46 84Z", "#2f4a34"), shape("M82 104C96 114 104 126 104 146V280C104 292 98 298 86 298H76C88 298 90 290 90 280V146C90 128 88 116 82 104Z", "#223726"), shape("M44 4A4 4 0 0 1 48 0H72A4 4 0 0 1 76 4V58H44Z", "#8f1d2a"), rect(42, 18, 36, 6, "#d9b25f"), shape("M16 168H104V250H16Z", "#f6ecd6"), rect(16, 174, 88, 2, "#b58a3c"), rect(16, 242, 88, 2, "#b58a3c"), shift(scale([circle(-10, 0, 7, "#8f1d2a"), circle(4, 0, 7, "#8f1d2a"), circle(-3, 11, 7, "#8f1d2a"), circle(11, 11, 7, "#8f1d2a"), circle(4, 22, 7, "#8f1d2a"), circle(-17, 11, 7, "#8f1d2a"), circle(-10, 22, 7, "#8f1d2a"), circle(-3, 33, 7, "#8f1d2a"), leaf(-2, -5, -40, 24, 13, "#5d8a4f")], 1), 62, 196)],
  "wine-barrel": () => { const c = "#b5793f"; return [shape("M40 0H200C222 36 230 72 230 105C230 138 222 174 200 210H40C18 174 10 138 10 105C10 72 18 36 40 0Z", c), [[74, 62], [105, 101], [135, 139], [166, 178]].map(([a, b]) => pen(bez([a, 0], [b - (120 - b) * 0.02 - (a < 120 ? 6 : -6), 60], [b - (a < 120 ? 6 : -6), 150], [a, 210]), 2.4, "#8a5628", 6)), shape("M27.500 24H212.500C216.500 33 220 42 222.500 51H17.500C20 42 23.500 33 27.500 24Z", "#4a4a4f"), shape("M17.500 159H222.500C220 168 216.500 177 212.500 186H27.500C23.500 177 20 168 17.500 159Z", "#4a4a4f"), circle(120, 105, 13, "#5f3a1b"), circle(120, 105, 7, "#e6c79a"), rect(30, 208, 180, 8, "#8a5628", 4)]; },

  // ------------------------------------------------------------------- work
  "school-bell": () => [ring(150, 26, 20, 8, GOLD2), shape("M150 40C98 42 84 90 82 138C80 180 66 196 44 214C40 220 42 228 50 228H250C258 228 260 220 256 214C234 196 220 180 218 138C216 90 202 42 150 40Z", GOLD), shape("M178 46C208 60 216 98 218 138C220 180 234 196 256 214C260 220 258 228 250 228H206C212 214 200 196 198 150C196 104 196 70 178 46Z", GOLD2), shape("M122 228H178A28 24 0 0 1 122 228Z", "#8a6726"), pen(bez([112, 96], [108, 120], [108, 140], [102, 164]), swell(12), "#f7e2ac", 6), shift(bow(0, 0, 1.05, RED, RED2), 150, 48)],

  // ----------------------------------------------------------------- travel
  "ship-wheel": () => { const c = "#8a5a34"; return [join(around(shape("M-6 0H6L7 -112C12 -116 12 -124 8 -130C8 -142 6 -150 0 -150C-6 -150 -8 -142 -8 -130C-12 -124 -12 -116 -7 -112Z", c), 8)), ring(0, 0, 104, 22, "#a8713c"), ring(0, 0, 96, 4, GOLD), circle(0, 0, 34, "#a8713c"), ring(0, 0, 26, 4, GOLD), circle(0, 0, 9, GOLD), around(circle(0, -93, 4.6, "#f7e2ac"), 8)]; },
  "stork": () => {
    const W = "#eef0f2", K = "#2b2f36", R = "#e2562f";
    return [pen(bez([150, 178], [150, 220], [146, 250], [148, 296]), 6, R, 4), pen(bez([168, 174], [176, 206], [150, 214], [150, 236]), 6, R, 6), pen(bez([148, 296], [158, 297], [166, 298], [174, 298]), 5, R, 2), shape("M84 66C108 78 118 104 124 118C150 92 206 104 246 152C214 158 206 176 176 184C140 192 108 180 100 150C94 126 92 100 70 86Z", W), shape("M138 122C172 112 220 124 274 182C240 184 214 184 190 176C166 170 144 150 138 122Z", K), circle(72, 70, 20, W), polygon([[58, 62], [-16, 92], [62, 80]], R), circle(68, 65, 3.6, K), shift(scale([[0, 0], [14, 0], [-7, 12], [7, 12], [21, 12], [0, 24], [14, 24], [7, 36]].map(([x, y]) => circle(x, y, 7.6, "#6b3fa0")), 1), -18, 112), pen(bez([-10, 90], [-10, 98], [-11, 104], [-11, 112]), 3, GREEN, 3), leaf(-11, 104, 20, 28, 17, GREEN), leaf(-11, 104, 165, 24, 15, GREEN)];
  },
  "heart-tricolor": () => { const [h] = heart(0, 0, 300, "#f6c800"); return [h, { ...cutX(h, -50, true), color: "#0b4ea2" }, { ...cutX(h, 50, false), color: "#cc1a2b" }]; },
  "flag-romania": () => [rect(0, 0, 100, 200, "#002b7f"), rect(100, 0, 100, 200, "#fcd116"), rect(200, 0, 100, 200, "#ce1126")],
  "flag-eu": () => [rect(0, 0, 300, 200, "#003399"), ...Array.from({ length: 12 }, (_, i) => star(150 + 66.667 * Math.sin((i * Math.PI) / 6), 100 - 66.667 * Math.cos((i * Math.PI) / 6), 11.111, "#ffcc00", 5, 0.382))],
};
