import { circle, ellipse, figures, place, rect, roundRect, seeded, type ArtPath, type ArtPlace, type StudioArt } from "./types";

/**
 * Drawings of the mug templates (`mugArtTemplates.ts`), our own. The `*-wrap` ones go round the whole mug: 2100 × 960
 * units = 21 × 9.6 cm, the middles of the two sides at x = 560 and 1540, the front at 1050, the handle at both ends.
 */
const W = 2100;
const H = 960;
const SIDES = [560, 1540] as const;
const FRONT = 1050;

const flat = (color: string) => (): string => color;
const wrap = (paths: () => readonly ArtPath[], under: (x: number, y: number) => string | null): StudioArt => ({ w: W, h: H, paths, under });
const fill = (d: string, color: string, more: Partial<ArtPath> = {}): ArtPath => ({ d, fill: color, ...more });
const line = (d: string, stroke: string, sw: number, more: Partial<ArtPath> = {}): ArtPath => ({ d, stroke, sw, ...more });
const HEART = "M0 38C-62 -4 -46 -48 -20 -46C-8 -45 -2 -36 0 -28C2 -36 8 -45 20 -46C46 -48 62 -4 0 38Z";
const heart = (x: number, y: number, s: number, color: string, rot = 0): ArtPath => fill(HEART, color, { at: [[x, y, s / 100, rot]], keep: true });

// ─── Retro waves ──────────────────────────────────────────────────────────

function retro(): ArtPath[] {
  const colors = ["#e4572e", "#f3a712", "#2a9d8f", "#264653"];
  const wave = (y: number, dir: 1 | -1): string => {
    let p = "";
    for (let x = -40; x <= 2140; x += 20) p += `${p ? "L" : "M"}${x} ${(y - dir * 95 * Math.cos(((x - 560) / 980) * 2 * Math.PI)).toFixed(1)}`;
    return p;
  };
  return [fill(rect(0, 0, W, H), "#fdf3dc"), ...colors.map((c, i) => line(wave(125 + i * 43, 1), c, 45)), ...[...colors].reverse().map((c, i) => line(wave(706 + i * 43, -1), c, 45))];
}

// ─── Club ─────────────────────────────────────────────────────────────────

const club = (): ArtPath[] => [
  fill(rect(0, 0, W, H), "#14402f"),
  ...[50, 898].map((y) => fill(rect(0, y, W, 12), "#f7ecd3")),
  ...[78, 870].map((y) => fill(rect(0, y, W, 12), "#f4b83f")),
  ...SIDES.map((x) => fill(rect(x - 300, 718, 600, 5), "#f4b83f")),
];

const cup = (): ArtPath[] =>
  ["M-50 -20h82v42a30 30 0 0 1 -30 30h-22a30 30 0 0 1 -30 -30zM32 -8h14a18 18 0 0 1 0 36h-14", "M-30 -42q-10 -14 0 -28M-8 -42q-10 -14 0 -28M14 -42q-10 -14 0 -28"].map((d) => line(d, "#f4b83f", 9, { at: [[60, 80]] }));

// ─── A plate with a coiled pie (învârtită) ────────────────────────────────

function pie(): ArtPath[] {
  // One long roll of dough from the middle outwards: drawn from above, then laid flat.
  const coil = (from = 0, to = 1): string => {
    let p = "";
    for (let i = 0; i <= 240; i++) {
      const t: number = from + ((to - from) * i) / 240;
      const a: number = t * 2.9 * 2 * Math.PI + 0.9;
      const r: number = 16 + 214 * t;
      p += `${p ? "L" : "M"}${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
    }
    return p;
  };
  const flat = 0.56;
  const on = (dy: number): ArtPlace[] => [[0, dy, 1, 0, flat]];
  const steam = "q-26 -36 0 -72t0 -72";
  const seeds = seeded(11);
  let sesame = "";
  for (let i = 0; i < 44; i++) {
    const a: number = seeds() * Math.PI * 2;
    const r: number = 235 * Math.sqrt(seeds());
    sesame += ellipse(r * Math.cos(a), r * Math.sin(a), 6, 5);
  }
  const base: string = circle(0, 0, 252);
  return place(
    [
      fill(ellipse(0, 72, 360, 190), "#1f4e8c"),
      { d: ellipse(0, 50, 360, 190), fill: "#f5f1e6", stroke: "#1f4e8c", sw: 8 },
      line(ellipse(0, 50, 316, 164), "#1f4e8c", 6, { dash: [6, 17] }),
      fill(ellipse(0, 58, 282, 146), "#d9cfb8"),
      // The side of the pie, then its top.
      { d: base, fill: "#b8691d", stroke: "#8a4f13", sw: 10, at: on(40) },
      { d: base, fill: "#b8691d", stroke: "#8a4f13", sw: 10, at: on(20) },
      { d: base, fill: "#8a4f13", at: on(0) },
      line(coil(), "#8a4f13", 76, { at: on(0) }),
      line(coil(), "#e09433", 60, { at: on(0) }),
      line(coil(), "#efb352", 34, { at: on(-5) }),
      line(coil(0.1, 0.97), "#ffe3a3", 9, { dash: [34, 48], at: on(-12) }),
      fill(sesame, "#fff3cf", { at: on(-3) }),
      line(`M-90 -175${steam}M0 -195${steam}M90 -175${steam}`, "#c0392b", 11),
    ],
    [400, 440],
  );
}

// ─── Football pitch ───────────────────────────────────────────────────────

function pitch(): ArtPath[] {
  let stripes = "";
  for (let i = 0; i < 14; i += 2) stripes += rect(i * 150, 0, 150, H);
  return [
    fill(rect(0, 0, W, H), "#0d7a3f"),
    fill(stripes, "#0f8a48"),
    line(`M1050 -10V970M-10 170H250V790H-10M2110 170H1850V790H2110`, "#ffffff", 10, { opacity: 0.85 }),
    ...figures([line(circle(0, 0, 200), "#ffffff", 10, { opacity: 0.85 }), fill(circle(0, 0, 14), "#ffffff")], [FRONT, 480]),
  ];
}

// ─── Bows and stripes ─────────────────────────────────────────────────────

const bow = (): ArtPath[] =>
  place(
    [
      fill("M-6 10C-50 60 -66 110 -84 168L-46 150L-30 184C-18 120 -4 70 4 20ZM6 10C50 60 66 110 84 168L46 150L30 184C18 120 4 70 -4 20Z", "#a50f2a"),
      fill("M0 0C-50 -70 -130 -74 -138 -20C-144 40 -60 50 0 10C60 50 144 40 138 -20C130 -74 50 -70 0 0Z", "#d81e3f"),
      line("M-14 2C-50 -26 -90 -34 -112 -18M14 2C50 -26 90 -34 112 -18", "#a50f2a", 7),
      fill(roundRect(-22, -22, 44, 50, 17), "#a50f2a"),
    ],
    [150, 74],
  );

function bows(): ArtPath[] {
  let stripes = "";
  for (let i = 0; i < W; i += 70) stripes += rect(i, 0, 35, H);
  return [
    fill(rect(0, 0, W, H), "#fff6f4"),
    fill(stripes, "#f9c9d0"),
    ...SIDES.flatMap((x) => [
      { d: ellipse(x, 510, 365, 265), fill: "#fffaf7", stroke: "#b3122e", sw: 8 },
      line(ellipse(x, 510, 340, 241), "#b3122e", 3, { dash: [2, 15] }),
    ]),
  ];
}

// ─── Cats ─────────────────────────────────────────────────────────────────

function cat(x: number, y: number, k: number, coat: string, mood: number): ArtPath[] {
  const dark = "#1f1a2e";
  const night: boolean = coat === dark;
  const eye: string = night ? "#ffe066" : dark;
  const whisker: string = night ? "#cdb7f6" : dark;
  const eyes: ArtPath[] =
    mood === 0
      ? [fill(ellipse(-34, 2, 12, 17) + ellipse(34, 2, 12, 17), eye)]
      : mood === 1
        ? [line("M-50 4q16 -16 32 0M18 4q16 -16 32 0", eye, 8)]
        : [line("M-54 -8h38M16 -8h38", eye, 8), fill(circle(-34, 4, 9) + circle(34, 4, 9), eye)];
  return figures(
    [
      fill("M-82 78C-108 10 -94 -40 -86 -104C-62 -98 -44 -82 -32 -70Q0 -78 32 -70C44 -82 62 -98 86 -104C94 -40 108 10 82 78Q0 118 -82 78Z", coat),
      ...eyes,
      fill("M-10 32h20l-10 11z", "#ff5d73"),
      line("M0 43q-4 18 -22 12M0 43q4 18 22 12", whisker, 6),
      line("M-62 34l-46 -8M-62 46l-44 8M62 34l46 -8M62 46l44 8", whisker, 4),
    ],
    [x, y, k],
  );
}

function cats(): ArtPath[] {
  const coats = ["#1f1a2e", "#ff8a3d", "#ffffff", "#7d7a8c", "#f4c55b"];
  const out: ArtPath[] = [fill(rect(0, 0, W, H), "#cdb7f6")];
  let i = 0;
  for (let r = 0; r < 4; r++) {
    for (let q = -1; q < 10; q++) {
      const x: number = q * 250 + (r % 2) * 125 + 30;
      const y: number = 130 + r * 236;
      if (r > 0 && r < 3 && SIDES.some((c) => Math.abs(x - c) < 440)) continue;
      out.push(...cat(x, y, 0.86, coats[(i * 3 + r) % 5]!, i % 3));
      i++;
    }
  }
  return out;
}

// ─── Folk cross-stitch ────────────────────────────────────────────────────

const STITCH_RED = "#b5121b";
const STITCH_BLACK = "#151515";
const DIAMOND = ["....r....", "...rkr...", "..rk.kr..", ".rk.r.kr.", "rk.rrr.kr", ".rk.r.kr.", "..rk.kr..", "...rkr...", "....r...."];

function stitches(): ArtPath[] {
  const p = 15;
  const crosses: Record<string, string[]> = { [STITCH_RED]: [], [STITCH_BLACK]: [] };
  const put = (i: number, j: number, color: string): void => {
    crosses[color]!.push(`M${i * p + 2.5} ${j * p + 2.5}l10 10M${i * p + 12.5} ${j * p + 2.5}l-10 10`);
  };
  const motif = (x: number, y: number): void => DIAMOND.forEach((row, j) => [...row].forEach((c, i) => c !== "." && put(x + i, y + j, c === "r" ? STITCH_RED : STITCH_BLACK)));
  for (let i = 0; i < 140; i++) {
    for (const y of [2, 20, 43, 61]) {
      put(i, y, STITCH_RED);
      if (i % 2) put(i, y + (y === 2 || y === 43 ? 1 : -1), STITCH_BLACK);
    }
  }
  for (let i = 0; i < 14; i++) {
    for (const y of [7, 48]) {
      motif(i * 10, y);
      for (const d of [-2, -1, 0, 1, 2]) put(i * 10 + 9, y + 4 + d, STITCH_BLACK);
    }
  }
  motif(65.5, 27.5);
  return [fill(rect(0, 0, W, H), "#faf5ea"), ...Object.entries(crosses).map(([c, d]) => line(d.join(""), c, 4.6))];
}

// ─── Patience scale ───────────────────────────────────────────────────────

export const PATIENCE_BANDS = [
  ["#ff5a36", "#fff3e4"],
  ["#ff9f1c", "#3a1300"],
  ["#ffd23f", "#3a2600"],
  ["#7bd389", "#07331a"],
  ["#2fb6c4", "#03282d"],
] as const;

const patience = (): ArtPath[] =>
  PATIENCE_BANDS.flatMap(([band, ink], i) => [fill(rect(0, (i * H) / 5, W, i === 4 ? H / 5 : H / 5 + 2), band), ...figures([fill(circle(0, 0, 13), ink)], [FRONT, ((i + 0.5) * H) / 5])]);

// ─── Cut-out flowers ──────────────────────────────────────────────────────

function flower(x: number, y: number, r: number, petals: number, color: string, middle: string, rot = 0): ArtPath[] {
  const petal: string = ellipse(0, -r * 0.6, r * 0.36, r * 0.5);
  return figures([...Array.from({ length: petals }, (_, i) => fill(petal, color, { at: [[0, 0, 1, rot + (360 / petals) * i]] })), fill(circle(0, 0, r * 0.3), middle)], [x, y]);
}
const leaf = (x: number, y: number, k: number, color: string, rot: number): ArtPath =>
  fill("M0 0C-70 -30 -80 -90 -50 -120C-30 -110 -20 -90 -18 -70C-36 -130 -20 -190 0 -230C20 -190 36 -130 18 -70C20 -90 30 -110 50 -120C80 -90 70 -30 0 0Z", color, { at: [[x, y, k, rot]], keep: true });

const flowers = (): ArtPath[] => [
  fill(rect(0, 0, W, H), "#f7e3d4"),
  fill("M-20 -20H520C600 180 420 260 300 240C140 215 120 380 -20 350Z", "#f2673a"),
  fill("M820 980C780 760 930 690 1060 730C1190 770 1330 700 1400 980Z", "#2447c9"),
  fill("M1620 -20C1600 170 1760 250 1880 210C1990 180 2040 260 2120 250V-20Z", "#f4b9c9"),
  fill("M880 -20C860 120 960 190 1070 160C1180 130 1240 100 1230 -20Z", "#f6b52e"),
  leaf(170, 850, 1.25, "#1f6b4a", -14),
  leaf(960, 960, 1.1, "#f7e3d4", -8),
  leaf(1160, 965, 0.95, "#f6b52e", 14),
  leaf(1960, 880, 1.3, "#1f6b4a", 12),
  leaf(1050, 560, 1, "#1f6b4a", 0),
  ...flower(330, 190, 150, 8, "#f4b9c9", "#2447c9", 10),
  ...flower(860, 300, 120, 6, "#d8315b", "#f6b52e"),
  ...flower(1270, 300, 120, 6, "#d8315b", "#f6b52e", 20),
  ...flower(1780, 170, 140, 8, "#2447c9", "#f7e3d4"),
  ...flower(340, 800, 95, 6, "#f6b52e", "#d8315b"),
  ...flower(1790, 810, 105, 8, "#f2673a", "#f7e3d4"),
];

// ─── Magazine cover ───────────────────────────────────────────────────────

const STAR = "M0 -34L9 -11L34 -10L14 5L21 29L0 15L-21 29L-14 5L-34 -10L-9 -11Z";
const magazine = (): ArtPath[] => [
  fill(rect(0, 0, W, H), "#ffd9dd"),
  // (Half a millimetre inside the photo spot: no coloured hair round the photo.)
  ...SIDES.flatMap((x) => figures([fill(rect(-295, -419, 590, 838), "#ff4f79")], [x, 480])),
  // The sun of the cover, cut by its edges.
  ...SIDES.flatMap((x) => figures([fill("M-295 -67.9A330 330 0 0 1 295 -67.9V227.9A330 330 0 0 1 -295 227.9Z", "#ffd23f")], [x, 480])),
  fill(STAR, "#ff4f79", { at: [[FRONT, 445, 1.15]], keep: true }),
];

/** Over the photo of the cover: colour behind the title and the lines at the foot. */
const magazineShade = (): ArtPath[] => [
  fill(rect(0, 0, 600, 860), "", { fill: { from: [0, 0], to: [0, 330], stops: [[0, "#ff4f79"], [0.55, "#ff4f79d0"], [1, "#ff4f7900"]] } }),
  fill(rect(0, 560, 600, 300), "", { fill: { from: [0, 600], to: [0, 860], stops: [[0, "#2b0a1800"], [1, "#2b0a18a0"]] } }),
];

const coolCat = (): ArtPath[] =>
  place(
    [
      fill("M-190 330C-220 120 -120 60 0 60S220 120 190 330Z", "#2b2b33"),
      fill("M-60 70L0 120L60 70L80 150L0 135L-80 150Z", "#e63946"),
      fill("M-150 20C-190 -90 -170 -170 -158 -270C-116 -256 -86 -230 -66 -208Q0 -222 66 -208C86 -230 116 -256 158 -270C170 -170 190 -90 150 20Q0 110 -150 20Z", "#f08a3c"),
      fill("M-20 -214h40l-8 70h-24zM-90 -196l30 4 -4 52zM90 -196l-30 4 4 52z", "#c96318"),
      fill(roundRect(-138, -112, 122, 78, 30) + roundRect(16, -112, 122, 78, 30), "#111111"),
      line("M-20 -88h40", "#111111", 14),
      line("M-116 -92l34 0M40 -92l34 0", "#ffffff", 9, { opacity: 0.8 }),
      fill("M-16 -14h32l-16 18z", "#40202a"),
      line("M0 4q-6 26 -34 16M0 4q6 26 34 16", "#40202a", 8),
    ],
    [300, 590, 1.02],
  );

// ─── Song in a player ─────────────────────────────────────────────────────

function song(): ArtPath[] {
  const out: ArtPath[] = [{ d: rect(0, 0, W, H), fill: { from: [313, -388], to: [1787, 1348], stops: [[0, "#2a1a5e"], [0.55, "#7b2d8b"], [1, "#ff6b6b"]] } }];
  for (const x of SIDES) {
    // Where the photo goes: a cover without one.
    out.push(...figures([fill(roundRect(-210, -210, 420, 420, 72), "#ffffff", { opacity: 0.16 })], [x, 305]), heart(x, 310, 170, "#ffffff"));
    out.push(fill(roundRect(x - 250, 705, 500, 10, 5), "#ffffff", { opacity: 0.33 }), fill(roundRect(x - 250, 705, 330, 10, 5), "#ffffff"), ...figures([fill(circle(0, 0, 17), "#ffffff")], [x + 80, 710]));
    out.push(...figures([fill(`${circle(0, 0, 56)}M-150 -25l-44 25l44 25zM-203 -25h9v50h-9zM150 -25l44 25l-44 25zM194 -25h9v50h-9z`, "#ffffff"), fill("M-15 -28v56l46 -28z", "#7b2d8b")], [x, 820]), heart(x + 292, 592, 52, "#ff4f79"));
  }
  let wave = "";
  for (let i = 0; i < 13; i++) {
    const h: number = 60 + Math.abs(Math.sin(i * 1.3)) * 230;
    wave += roundRect(935 + i * 18, 480 - h / 2, 9, h, 4);
  }
  out.push(fill(wave, "#ffffff", { opacity: 0.53 }));
  return out;
}

const sunset = (): ArtPath[] => {
  const all: ArtPath[] = [
    { d: roundRect(0, 0, 430, 430, 77), fill: { from: [0, 0], to: [0, 430], stops: [[0, "#ff7e5f"], [1, "#feb47b"]] } },
    fill(circle(245, 240, 95), "#fff2c2"),
    fill("M0 310q110 -90 215 -10t215 -30v83a77 77 0 0 1 -77 77h-276a77 77 0 0 1 -77 -77z", "#6a2c70"),
    fill("M0 360q130 -60 240 0t190 -10v3a77 77 0 0 1 -77 77h-276a77 77 0 0 1 -77 -77z", "#38184c"),
    fill(`${circle(187, 278, 20)}M163 370q0 -72 24 -72t24 72z${circle(233, 286, 18)}M209 370q0 -66 24 -66t26 66z`, "#1c0d2b"),
  ];
  return all;
};

// ─── Confetti for the cartoon letters ─────────────────────────────────────

export const BUDDY_COLORS = ["#ff595e", "#ffca3a", "#8ac926", "#1982c4", "#a66cff", "#ff924c"] as const;

function confetti(): ArtPath[] {
  const r = seeded(77);
  const out: ArtPath[] = [fill(rect(0, 0, W, H), "#e6f6ff")];
  for (let i = 0; i < 64; i++) {
    const x: number = Math.round((i * 331 + r() * 90) % W);
    // Along the edges: the letters have the rest.
    const y: number = Math.round(i % 4 < 2 ? 22 + r() * 80 : 862 + r() * 72);
    const c: string = BUDDY_COLORS[i % 6]!;
    out.push(...figures([i % 2 ? fill(circle(0, 0, 8 + r() * 10), c, { opacity: 0.55 }) : line("M-28 0q14 -20 28 0t28 0", c, 8, { opacity: 0.55 })], [x, y]));
  }
  return out;
}

// ─── Hearts on a check ────────────────────────────────────────────────────

const inBigHeart = (x: number, y: number): boolean =>
  SIDES.some((c) => {
    // The box of the heart, its lower corners cut off: enough for a text in its middle.
    const [u, v] = [Math.abs(x - c), y];
    return v > 170 && v < 850 && u < Math.min(370, (860 - v) * 1.05);
  });

function love(): ArtPath[] {
  const q = 120;
  let pink = "";
  const small: ArtPath[] = [];
  for (let j = 0; j < 8; j++) {
    for (let i = 0; i < 18; i++) {
      if ((i + j) % 2) pink += rect(i * q - 30, j * q, q, q);
      else if ((i * 3 + j) % 4 === 0 && !SIDES.some((c) => Math.abs(i * q + 30 - c) < (j < 5 ? 430 : 300))) small.push(heart(i * q + 30, j * q + 64, 78, "#e4002b", ((i % 3) - 1) * 10));
    }
  }
  return [fill(rect(0, 0, W, H), "#fff0f0"), fill(pink, "#ffb3c7"), ...small, ...SIDES.map((x) => heart(x, 520, 880, "#e4002b"))];
}

// ─── Speckled pottery ─────────────────────────────────────────────────────

function speckle(): ArtPath[] {
  const r = seeded(4177);
  // Spots of one colour and strength in one path.
  const spots: Record<string, string> = {};
  for (let i = 0; i < 520; i++) {
    const key = `${r() > 0.3 ? "#7a5a3c" : "#b08a62"}|${(0.4 + Math.floor(r() * 4) * 0.13).toFixed(2)}`;
    spots[key] = (spots[key] ?? "") + circle(r() * W, r() * H, 1 + r() * 4.5);
  }
  return [
    fill(rect(0, 0, W, H), "#efe6d8"),
    ...Object.entries(spots).map(([k, d]) => fill(d, k.split("|")[0]!, { opacity: Number(k.split("|")[1]) })),
    fill("M0 0H2100V46Q1900 74 1700 48T1300 60T900 44T500 62T0 48Z", "#7a3f1d"),
  ];
}

export const MUG_ART: Readonly<Record<string, StudioArt>> = {
  "retro-wrap": wrap(retro, flat("#fdf3dc")),
  "club-wrap": wrap(club, flat("#14402f")),
  "club-cup": { w: 120, h: 150, paths: cup },
  "grandma-pie": { w: 800, h: 700, paths: pie },
  "pitch-wrap": wrap(pitch, flat("#0d7a3f")),
  "bows-wrap": wrap(bows, flat("#fffaf7")),
  bow: { w: 300, h: 262, paths: bow },
  "cats-wrap": wrap(cats, flat("#cdb7f6")),
  "stitch-wrap": wrap(stitches, flat("#faf5ea")),
  "patience-wrap": wrap(patience, (_x, y) => PATIENCE_BANDS[Math.max(0, Math.min(4, Math.floor((y / H) * 5)))]![0]),
  "flowers-wrap": wrap(flowers, flat("#f7e3d4")),
  "magazine-wrap": wrap(magazine, (x, y) => (y > 50 && y < 910 && SIDES.some((c) => Math.abs(x - c) < 300) ? "#ff4f79" : "#ffd9dd")),
  "magazine-shade": { w: 600, h: 860, paths: magazineShade },
  "magazine-cat": { w: 600, h: 860, paths: coolCat },
  "song-wrap": wrap(song, (x) => (x < 900 ? "#5a2580" : "#a04486")),
  "song-sunset": { w: 430, h: 430, paths: sunset },
  "confetti-wrap": wrap(confetti, flat("#e6f6ff")),
  "love-wrap": wrap(love, (x, y) => (inBigHeart(x, y) ? "#e4002b" : "#fff0f0")),
  "speckle-wrap": wrap(speckle, (_x, y) => (y < 50 ? "#7a3f1d" : "#efe6d8")),
};
