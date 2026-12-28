import { bez, circle, drop, heart, join, leaf, line, mirrorX, pen, polygon, rect, ring, scale, shape, shift, spline, star, swell, taper, turn, warp } from "./draw.mjs";
import { ellipse, roundRect } from "./flatten.mjs";

const GOLD = "#b58a3c";
const GOLD2 = "#d3ac5c";
const GREEN = "#4f7a52";
const DARK = "#2f5b3c";
const SAGE = "#8aa582";
const RED = "#c8323c";
const RED2 = "#8f1d2a";
const rad = (a) => (a * Math.PI) / 180;

/** Along a circle: angle in degrees (0 = top, clockwise) -> point and tangent. */
const on = (r, a, cx = 150, cy = 150) => [cx + r * Math.sin(rad(a)), cy - r * Math.cos(rad(a))];

/** Two-colour leaf: the lower half is darker. */
const leaf2 = (x, y, deg, len, wide, light, dark) => {
  const h = wide / 2;
  const half = (s) => `M0 0C${len * 0.18} ${s * h * 1.25} ${len * 0.65} ${s * h * 1.2} ${len} 0Z`;
  return [leaf(x, y, deg, len, wide, light), shift(turn(shape(half(1), dark), deg), x, y)];
};

export function bow(x, y, s, light, dark, tails = true) {
  const side = [
    tails ? shape("M-3 4C-12 22 -26 40 -44 56L-30 58L-24 70C-10 50 0 28 4 8Z", light) : [],
    shape("M0 0C-16 -26 -52 -40 -64 -26C-76 -10 -60 18 -42 20C-24 21 -10 10 0 0Z", light),
    shape("M-10 -2C-24 -16 -44 -24 -52 -16C-59 -8 -50 8 -40 9C-28 9 -18 4 -10 -2Z", dark),
  ];
  return shift(scale([mirrorX(side), shape(roundRect(-10, -11, 20, 23, 7), light), shape("M-10 5C-4 9 4 9 10 5C10 10 7 12 3 12H-3C-7 12 -10 10 -10 5Z", dark)], s), x, y);
}

/** Ribbon with folded ends, w x h; the middle is empty for a text. */
const banner = (light, mid, dark, h = 46) => [
  mirrorX([polygon([[-150, 14], [-92, 14], [-92, 14 + h], [-150, 14 + h], [-134, 14 + h / 2]], mid), polygon([[-108, h], [-92, h], [-92, h + 14]], dark)]),
  rect(-108, 0, 216, h, light),
];

const laurelSide = (color, color2, n = 11, from = 188, to = 340) => {
  const out = [pen((t) => on(118, from + (to - from) * t), taper(3, 1), color, 14)];
  for (let i = 0; i < n; i++) {
    const a = from + 8 + ((to - from - 10) * i) / (n - 1);
    const k = 1 - 0.32 * (i / (n - 1));
    const [x, y] = on(118, a);
    out.push(leaf(x, y, a - 32, 36 * k, 14 * k, color), leaf(x, y, a + 30, 34 * k, 13 * k, color2));
  }
  out.push(leaf(...on(118, to), to + 2, 24, 9, color));
  return out;
};

const flower = (x, y, r, petal, centre, n = 5, deg = 0) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push(turn(shape(`M0 0C${-r * 0.62} ${-r * 0.35} ${-r * 0.58} ${-r * 1.02} 0 ${-r}C${r * 0.58} ${-r * 1.02} ${r * 0.62} ${-r * 0.35} 0 0Z`, petal), deg + (360 / n) * i));
  return shift([join(out), circle(0, 0, r * 0.26, centre)], x, y);
};

export const RIBBONS = {
  "wreath-laurel": () => mirrorX(laurelSide(GOLD, GOLD2), 150),
  "wreath-leaves": () => {
    const out = [ring(150, 150, 119, 2.4, DARK)];
    for (let i = 0; i < 20; i++) {
      const a = i * 18;
      out.push(leaf(...on(118, a), a - 38, 36, 15, i % 2 ? SAGE : GREEN), leaf(...on(118, a + 9), a + 44, 33, 14, i % 2 ? GREEN : DARK));
    }
    return out;
  },
  "wreath-thin": () => {
    const out = [pen((t) => on(124, 14 + 332 * t), swell(2.6, 1), DARK, 30)];
    for (let i = 0; i < 15; i++) { const a = 26 + i * 21.4; out.push(leaf(...on(124, a), i % 2 ? a - 34 : a + 30, 25, 9, i % 3 ? SAGE : GREEN)); }
    out.push(leaf(...on(124, 14), 190, 22, 8, GREEN), leaf(...on(124, 346), -10, 22, 8, GREEN));
    return out;
  },
  "wreath-flowers": () => {
    const out = [ring(150, 150, 120, 2.2, GREEN)];
    for (let i = 0; i < 16; i++) { const a = 45 + i * 18; out.push(leaf(...on(119, a), i % 2 ? a - 36 : a + 32, 30, 12, i % 2 ? SAGE : GREEN)); }
    for (const [a, r, d] of [[0, 34, -40], [24, 32, 60], [-26, 32, 200], [46, 26, 100], [-48, 26, 170]]) out.push(leaf(...on(122, a), a + d, r + 14, 17, GREEN));
    out.push(flower(...on(121, -34), 25, "#f0a9b4", "#e9b949", 5, 10), flower(...on(121, 34), 25, "#f0a9b4", "#e9b949", 5, 40), flower(...on(122, 0), 33, "#d9536f", "#f4d06f", 6), circle(...on(134, 19), 5, RED), circle(...on(134, -19), 5, RED), circle(...on(106, 18), 4.4, RED), circle(...on(106, -18), 4.4, RED));
    return out;
  },
  "wreath-christmas": () => {
    const layer = (r, n, len, color, off, tilt) => join(Array.from({ length: n }, (_, i) => { const a = (360 / n) * i + off; return leaf(...on(r, a), a + tilt, len, 12, color); }));
    const out = [ring(150, 150, 124, 24, DARK), layer(118, 24, 35, DARK, 0, -58), layer(108, 24, 32, DARK, 6, 62), layer(114, 24, 28, "#4c8a57", 7, -32), layer(110, 24, 25, "#4c8a57", 2, 30)];
    for (let i = 0; i < 10; i++) if (i !== 5) out.push(circle(...on(i % 2 ? 122 : 106, i * 36 + 4), 6.4, i % 3 ? "#d5323b" : "#e9b949"));
    return [out, bow(150, 262, 0.95, "#d5323b", RED2)];
  },
  "wreath-wheat": () => {
    const side = [pen((t) => on(112, 184 + 128 * t), taper(3.2, 1.6), GOLD, 12)];
    for (let i = 0; i < 9; i++) {
      const a = 228 + i * 11;
      const [x, y] = on(112, a);
      side.push(drop(x, y, a - 26, 25, 11, GOLD2), drop(x, y, a + 26, 25, 11, GOLD), i > 5 ? line(...on(120, a + 9), ...on(134, a + 26), 1.2, GOLD) : [], i > 5 ? line(...on(106, a + 9), ...on(96, a + 26), 1.2, GOLD) : []);
    }
    side.push(drop(...on(112, 318), 320, 26, 11, GOLD2));
    return [mirrorX(side, 150), bow(150, 262, 0.62, RED, RED2)];
  },
  "wreath-half": () => {
    const side = [pen(bez([150, 80], [90, 80], [34, 60], [8, 6]), taper(3, 1), GREEN, 12)];
    const f = bez([150, 80], [90, 80], [34, 60], [8, 6]);
    for (let i = 0; i < 8; i++) { const t = 0.08 + i * 0.115; const [x, y] = f(t); const a = 184 + i * 7; side.push(leaf(x, y, a + 34, 36 - i * 2, 14, SAGE), leaf(x, y, a - 34, 34 - i * 2, 13, GREEN)); }
    side.push(leaf(...f(1), 245, 22, 9, SAGE));
    return [mirrorX(side, 150), heart(150, 82, 24, RED)];
  },
  "wreath-olive": () => {
    const side = [pen((t) => on(120, 176 - 150 * t), taper(2.8, 1), "#6b7443", 14)];
    for (let i = 0; i < 9; i++) { const a = 166 - i * 16; side.push(leaf(...on(120, a), i % 2 ? a - 212 : a - 146, 35, 10.5, i % 2 ? "#8c9a58" : "#6b7443")); if (i % 3 === 1) side.push(shift(turn(shape(ellipse(0, 0, 8, 5.6), "#4a4f2a"), a), ...on(i % 2 ? 106 : 134, a - 7))); }
    side.push(leaf(...on(120, 26), 200, 28, 9, "#8c9a58"));
    return mirrorX(side, 150);
  },
  "wreath-hearts": () => Array.from({ length: 22 }, (_, i) => heart(...on(126, i * (360 / 22)), i % 2 ? 19 : 29, ["#d72f46", "#ef8fa0", "#d72f46", "#f4b9c2"][i % 4], i * (360 / 22))),

  "ribbon-red": () => banner("#d5323b", "#b3242f", "#7d1720"),
  "ribbon-gold": () => [banner("#d9b25f", "#c0953f", "#8a6726"), rect(-108, 4, 216, 1.4, "#f3dfae"), rect(-108, 40.6, 216, 1.4, "#f3dfae")],
  "ribbon-arch": () => {
    const f = (x, y) => { const a = x / 210; const r = 210 - y; return [r * Math.sin(a), 210 - r * Math.cos(a)]; };
    return warp(banner("#2f7f86", "#24666c", "#163f44", 48), f, 5);
  },
  "ribbon-smile": () => {
    const f = (x, y) => { const a = x / 260; const r = 220 + y; return [r * Math.sin(a), r * Math.cos(a)]; };
    return warp(banner("#d9536f", "#b93e59", "#7f2437", 46), f, 5);
  },
  "ribbon-wave": () => {
    const w = (x, y) => [x, y + 11 * Math.sin((x / 150) * Math.PI)];
    return warp([polygon([[-150, 10], [-96, 10], [-96, 54], [-150, 54], [-136, 32]], "#25508a"), polygon([[150, -10], [96, -10], [96, 34], [150, 34], [136, 12]], "#25508a"), polygon([[-112, 44], [-96, 44], [-96, 54]], "#142f55"), polygon([[112, 0], [96, 0], [96, -10]], "#142f55"), rect(-112, 0, 224, 44, "#3a6fb5")], w, 6);
  },
  "ribbon-scroll": () => [
    shape("M20 14H262C276 14 282 24 282 34C282 44 276 50 266 50H258V126H20Z", "#f3e3bd"),
    shape("M262 14C274 14 282 23 282 34C282 44 276 50 266 50H242V34C242 23 250 14 262 14Z", "#d8bd84"), circle(262, 34, 8, "#b3935a"),
    shape("M38 110H258V126C258 138 250 146 238 146H38C26 146 18 138 18 128C18 118 26 110 38 110Z", "#ecd6a6"),
    shape("M38 146C26 146 18 137 18 126C18 116 24 110 34 110H58V126C58 137 50 146 38 146Z", "#d8bd84"), circle(38, 126, 8, "#b3935a"),
  ],
  "ribbon-tag": () => [shape("M0 0H250L280 24L250 48H0L18 24Z", "#e0713c"), rect(20, 5, 226, 1.6, "#f7cdb4"), rect(20, 41.4, 226, 1.6, "#f7cdb4")],
  "ribbon-bookmark": () => [polygon([[0, 0], [110, 0], [110, 200], [55, 165], [0, 200]], "#b3242f"), polygon([[8, 0], [10, 0], [10, 178], [55, 149.5], [100, 178], [100, 0], [102, 0], [102, 181.6], [55, 152], [8, 181.6]], "#eeb6ba"), rect(0, 0, 110, 12, "#7d1720")],
  "bow-red": () => bow(0, 0, 2, "#d5323b", RED2),
  "bow-gold": () => bow(0, 0, 2, "#dcb765", "#a97f33"),
  "label-vintage": () => [shape("M24 0H226A24 24 0 0 0 250 24V38C262 42 268 52 268 62C268 72 262 82 250 86V100A24 24 0 0 0 226 124H24A24 24 0 0 0 0 100V86C-12 82 -18 72 -18 62C-18 52 -12 42 0 38V24A24 24 0 0 0 24 0Z", "#3b3a4a"), shape("M31 7H219A31 31 0 0 0 243 31V43C254 46 260 54 260 62C260 70 254 78 243 81V93A31 31 0 0 0 219 117H31A31 31 0 0 0 7 93V81C-4 78 -10 70 -10 62C-10 54 -4 46 7 43V31A31 31 0 0 0 31 7ZM32.6 9A33 33 0 0 1 9 32.6V44.6C-2.6 47.4 -8 55 -8 62C-8 69 -2.6 76.6 9 79.4V91.4A33 33 0 0 1 32.6 115H217.4A33 33 0 0 1 241 91.4V79.4C252.6 76.6 258 69 258 62C258 55 252.6 47.4 241 44.6V32.6A33 33 0 0 1 217.4 9Z", "#e2c88f", true)],
  "gift-tag": () => [pen(spline([46, 60], [22, 34], [-6, 40], [-14, 14], [10, 0], [30, 20], [48, 58]), 2.6, "#8a6a4a", 18), shape(`M66 20H250A12 12 0 0 1 262 32V108A12 12 0 0 1 250 120H66L30 86A20 20 0 0 1 30 54Z${ellipse(50, 70, 8)}`, "#d9b48a", true), shape("M69 28H248A6 6 0 0 1 254 34V106A6 6 0 0 1 248 112H69L66 109H248A3 3 0 0 0 251 106V34A3 3 0 0 0 248 31H66Z", "#8a6a4a")],
  "leaf-branch-pair": () => {
    const f = bez([0, 0], [30, -40], [44, -90], [34, -150]);
    const side = [pen(f, taper(3, 1), DARK, 12)];
    for (let i = 0; i < 6; i++) { const t = 0.16 + i * 0.13; const a = -66 - i * 5; side.push(leaf2(...f(t), a - 48, 42 - i * 2.4, 17 - i, SAGE, GREEN), leaf2(...f(t + 0.04), a + 44, 40 - i * 2.4, 16 - i, SAGE, GREEN)); }
    side.push(leaf2(...f(1), -100, 26, 10, SAGE, GREEN));
    return mirrorX(shift(side, 8, 0));
  },
  "award-rosette": () => [mirrorX(polygon([[-8, 90], [-52, 78], [-84, 206], [-58, 196], [-40, 218]], "#25508a")), star(0, 40, 82, "#3a6fb5", 22, 0.88), circle(0, 40, 58, "#f6f1e2"), ring(0, 40, 54, 2.4, "#c0953f"), star(0, 41, 34, "#d9b25f", 5, 0.42)],
};
