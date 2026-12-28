import { circle, ellipse, figures, fill, flat, heart, line, place, rect, roundRect, seeded, wrapArt, type ArtPath, type ArtPlace, type StudioArt } from "./types";

/**
 * The next ten drawings of the mug templates (owner, 2026-12-28), our own; the same field as `mugArt.ts`: 2100 × 960
 * units = 21 × 9.6 cm, the middles of the two sides at x = 560 and 1540, the front at 1050.
 */
const W = 2100;
const H = 960;
const SIDES = [560, 1540] as const;
const FRONT = 1050;

type Point = readonly [number, number];
const polygon = (p: readonly Point[]): string => (p.length < 3 ? "" : `${p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("")}Z`);

/** What of a (convex) shape lies inside a box: a drawing has no clipping of its own. */
function inBox(points: readonly Point[], [x0, y0, x1, y1]: readonly [number, number, number, number]): Point[] {
  const edges: readonly [axis: 0 | 1, at: number, keepAbove: boolean][] = [[0, x0, true], [0, x1, false], [1, y0, true], [1, y1, false]];
  return edges.reduce<Point[]>((shape, [axis, at, above]) => {
    const inside = (p: Point): boolean => (above ? p[axis] >= at : p[axis] <= at);
    return shape.flatMap((p, i) => {
      const q: Point = shape[(i + shape.length - 1) % shape.length]!;
      const t: number = (at - q[axis]) / (p[axis] - q[axis]);
      const cut: Point = [q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])];
      return inside(p) ? (inside(q) ? [p] : [cut, p]) : inside(q) ? [cut] : [];
    });
  }, [...points]);
}

/** Every second one of `count` × 2 rays from a point, cut at the edges of a box. */
function rays(x: number, y: number, r: number, count: number, box: readonly [number, number, number, number], mirror = false): string {
  const step: number = Math.PI / count;
  const at = (a: number): Point => [x + (mirror ? -1 : 1) * Math.cos(a) * r, y + Math.sin(a) * r];
  return Array.from({ length: count }, (_, i) => polygon(inBox([[x, y], at(2 * i * step), at((2 * i + 1) * step)], box))).join("");
}

const petals = (n: number, d: string, make: (d: string, at: ArtPlace[]) => ArtPath, from = 0): ArtPath[] => Array.from({ length: n }, (_, i) => make(d, [[0, 0, 1, from + (360 / n) * i]]));

const LEAF = "M0 0C-34 -20 -40 -66 0 -104C40 -66 34 -20 0 0Z";
const leaf = (color: string): ArtPath[] => [fill(LEAF, color), line("M0 -8V-78", "#ffffff", 5, { opacity: 0.33 })];
const blossom = (): ArtPath[] => [...petals(5, ellipse(0, -25, 19, 23), (d, at) => ({ d, fill: "#ffffff", stroke: "#e7d3b5", sw: 3, at })), fill(circle(0, 0, 14), "#f4b83f")];

// ─── Strawberries on a gingham cloth ──────────────────────────────────────

const berry = (): ArtPath[] => [
  fill("M0 92C-62 58 -84 2 -70 -34C-56 -66 -20 -62 0 -48C20 -62 56 -66 70 -34C84 2 62 58 0 92Z", "#d62839"),
  fill("M-58 -30C-50 -52 -24 -52 -8 -42C-34 -40 -46 -20 -50 6C-60 -6 -62 -20 -58 -30Z", "#ee5a66"),
  fill([[-34, -8], [0, -18], [34, -8], [-18, 20], [18, 20], [-34, 40], [34, 40], [0, 52]].map(([x, y]) => ellipse(x!, y!, 5, 8)).join(""), "#ffe3a3"),
  fill("M0 -44C-20 -30 -46 -30 -60 -46C-42 -50 -30 -58 -22 -68C-14 -62 -6 -62 0 -74C6 -62 14 -62 22 -68C30 -58 42 -50 60 -46C46 -30 20 -30 0 -44Z", "#3f7d3a"),
  line("M0 -66q2 -26 20 -38", "#3f7d3a", 9),
];

function strawberries(): ArtPath[] {
  const cloth: Record<string, string> = { "#fff6ec": "", "#ee9a9b": "", "#d62839": "" };
  for (const y of [0, 840]) {
    for (let j = 0; j < 3; j++) for (let i = 0; i < 53; i++) cloth[i % 2 && j % 2 ? "#d62839" : i % 2 || j % 2 ? "#ee9a9b" : "#fff6ec"] += rect(i * 40, y + j * 40, 40, 40);
  }
  return [
    fill(rect(0, 0, W, H), "#fbf1df"),
    ...Object.entries(cloth).map(([c, d]) => fill(d, c)),
    fill(rect(0, 128, W, 8) + rect(0, 824, W, 8), "#d62839"),
    ...[70, FRONT, 2030].flatMap((x) =>
      figures(
        [
          ...place(leaf("#5b9a4c"), [-10, -10, 1.3, -58]),
          ...place(leaf("#3f7d3a"), [10, -10, 1.3, 52]),
          ...place(berry(), [0, 20, 1.55, x === FRONT ? -6 : 8]),
          ...place(blossom(), [-85, 170, 1.1]),
          ...place(blossom(), [92, -140, 1]),
        ],
        [x, 480],
      ),
    ),
    ...SIDES.flatMap((x) =>
      figures(
        [
          ...place(berry(), [-250, -218, 0.72, -18]),
          ...place(berry(), [248, -212, 0.72, 16]),
          ...place(blossom(), [0, -242, 1.05]),
          ...place(leaf("#5b9a4c"), [-105, -244, 0.55, -80]),
          ...place(leaf("#5b9a4c"), [105, -244, 0.55, 80]),
          ...place(blossom(), [-235, 262, 0.8]),
          ...place(berry(), [262, 284, 0.52, 14]),
        ],
        [x, 480],
      ),
    ),
  ];
}

// ─── Line flowers on a dark glaze ─────────────────────────────────────────

const CHALK = "#f3e4cf";

function chalkFlowers(): ArtPath[] {
  const c = CHALK;
  const r = seeded(912);
  const dots = (n: number, y0: number, y1: number, size: number): string => Array.from({ length: n }, () => circle(r() * W, y0 + r() * (y1 - y0), 1 + r() * size)).join("");
  const head = (size: number, n: number, sw: number): ArtPath[] => [
    ...petals(n, `M0 -26C${-size * 0.24} ${-size * 0.5} ${-size * 0.24} ${-size * 0.95} 0 ${-size}C${size * 0.24} ${-size * 0.95} ${size * 0.24} ${-size * 0.5} 0 -26Z`, (d, at) => ({ d, stroke: c, sw, at })),
    line(circle(0, 0, 24), c, sw),
    fill(circle(-8, -5, 3) + circle(8, -4, 3) + circle(0, 8, 3), c),
  ];
  const blade = "M0 0C-10 -46 -60 -66 -104 -60C-86 -18 -44 6 0 0ZM0 0L-74 -42";
  const mirrored = "M0 0C10 -46 60 -66 104 -60C86 -18 44 6 0 0ZM0 0L74 -42";
  const daisy: ArtPath[] = [line("M0 118C8 230 -14 330 0 470M-2 330C-40 290 -84 250 -92 196", c, 6), ...head(118, 12, 6), ...place(head(62, 9, 5), [-96, 168]), line(mirrored, c, 6, { at: [[-2, 300]] }), line(blade, c, 6, { at: [[-4, 410]] })];
  const bell = "M-20 0C-22 -34 22 -34 20 0C28 8 22 14 14 8C8 16 -8 16 -14 8C-22 14 -28 8 -20 0Z";
  const lily: ArtPath[] = [
    line("M0 560C10 380 -6 160 70 0", c, 6),
    ...([[62, 24, 56], [42, 96, 66], [22, 176, 74], [8, 262, 80]] as const).flatMap(([x, y, d], i) => [line(`M${x} ${y}q${d * 0.6} -22 ${d} 26`, c, 5), line(bell, c, 5, { at: [[x + d, y + 58, 1 + i * 0.14]] })]),
    line("M0 560C-120 440 -150 270 -96 130C-30 260 -10 420 0 560ZM0 560C-50 430 -86 300 -94 170", c, 6),
  ];
  return [
    fill(rect(0, 0, W, H), "#54405f"),
    fill(dots(300, 0, 770, 2.6), "#2d2036", { opacity: 0.45 }),
    fill("M0 806C200 780 380 820 620 800S1060 786 1300 806S1800 784 2100 806V960H0Z", "#cbb69b"),
    fill(dots(220, 825, 955, 3), "#8a7258", { opacity: 0.6 }),
    ...SIDES.flatMap((x) => figures(place(daisy, [-205, -230]), [x, 480])),
    ...[1000, 20, 1980].flatMap((x) => figures(place(lily, [0, -195, 0.8]), [x, 480])),
  ];
}

// ─── Before and after coffee ──────────────────────────────────────────────

function faces(): ArtPath[] {
  const k = "#1d1d2b";
  const sleepy = (x: number): ArtPath[] =>
    place(
      [
        { d: circle(0, 0, 112), fill: "#ffffff", stroke: k, sw: 12 },
        fill(circle(4, 34, 44), k),
        fill(circle(18, 22, 12), "#ffffff"),
        { d: "M-112 0A112 112 0 0 1 112 0Q0 34 -112 0Z", fill: "#5f7d9c", stroke: k, sw: 12 },
        line("M-84 134q84 42 168 0", "#4d6a88", 12),
      ],
      [x, -80],
    );
  const awake = (x: number): ArtPath[] => place([{ d: circle(0, 0, 112), fill: "#ffffff", stroke: k, sw: 12 }, fill(circle(0, 0, 62), k), fill(circle(24, -26, 21) + circle(-22, 22, 10), "#ffffff")], [x, -80]);
  return [
    fill(rect(0, 0, W, H), "#7f9bb8"),
    fill("M1050 0C1000 160 1100 320 1050 480S1000 800 1050 960H2100V0Z", "#ffc93c"),
    ...figures(
      [
        ...sleepy(-130),
        ...sleepy(130),
        line("M-230 -244L-40 -198M230 -244L40 -198", k, 32),
        line("M-120 160Q0 100 120 160", k, 18),
        { d: "M-40 131h44v34q-22 14 -44 0z", fill: "#ffffff", stroke: k, sw: 8 },
      ],
      [560, 480],
    ),
    ...figures(
      [
        ...awake(-130),
        ...awake(130),
        line("M-230 -240Q-140 -300 -50 -244M50 -244Q140 -300 230 -240", k, 30),
        { d: "M-170 90H170C166 220 86 256 0 256S-166 220 -170 90Z", fill: k, stroke: k, sw: 14 },
        fill("M-156 98H156V132H-148Z", "#ffffff"),
        fill("M-92 232C-70 180 70 180 92 232Q0 272 -92 232Z", "#ff5d73"),
        fill(circle(-250, 80, 44) + circle(250, 80, 44), "#ff8a5c"),
      ],
      [1540, 480],
    ),
  ];
}

// ─── Smiling daisies ──────────────────────────────────────────────────────

function daisies(): ArtPath[] {
  const k = "#4a2c12";
  const smile = (c: string, middle: string): ArtPath[] => [...petals(9, ellipse(0, -66, 27, 42), (d, at) => fill(d, c, { at })), fill(circle(0, 0, 44), middle), fill(circle(-14, -7, 5.5) + circle(14, -7, 5.5), k), line("M-18 8Q0 28 18 8", k, 6)];
  const spots: readonly ArtPlace[] = [
    [60, 120, 1.1, 8], [330, 120, 0.95, -10], [800, 130, 1, 14], [1060, 250, 1.35, -8], [1300, 125, 0.95, 10], [1780, 120, 1, -12], [2040, 130, 1, 6], [90, 470, 1.25, -12], [2020, 480, 1.25, 12],
    [1050, 560, 0.95, 18], [100, 840, 1.05, 10], [340, 850, 0.9, -8], [790, 850, 1, 12], [1050, 830, 1.15, -10], [1310, 850, 0.95, 8], [1770, 850, 1, -14], [2010, 840, 1.05, 4],
  ];
  return [fill(rect(0, 0, W, H), "#7cc6d9"), ...spots.flatMap((at, i) => figures(smile(["#ffffff", "#ffd1dc", "#ffffff", "#ffe9a8"][i % 4]!, i % 4 === 3 ? "#ff8a5c" : "#ffc93c"), at))];
}

// ─── The long dachshund ───────────────────────────────────────────────────

function dachshund(): ArtPath[] {
  const coat = "#9a4f24";
  const dark = "#6f3415";
  const k = "#2b160c";
  let grass = "";
  for (let i = 0; i < 41; i++) grass += `M${i * 52 + 10} 830q6 -30 16 -36M${i * 52 + 18} 830q2 -24 -4 -34`;
  const leg = (x: number, color: string): ArtPath => fill(`M${x - 34} 700V800Q${x - 34} 826 ${x - 8} 826H${x + 44}Q${x + 48} 790 ${x + 34} 784V700Z`, color);
  // The tail and the head keep their shape on every mug; only the back between the two sides gets longer or shorter.
  const back: ArtPath[] = [fill("M555 556H1440V744H555Z", coat), fill("M555 712L1440 695.5V744H1060Q800 744 555 727Z", "#c77b43")];
  const tail: ArtPath[] = [
    line("M262 600C200 580 176 520 206 462", coat, 34),
    leg(330, dark),
    leg(440, coat),
    fill("M330 556H560V744H340C220 744 220 556 330 556Z", coat),
    fill("M360 716L560 712V727.4Q450 723 360 716Z", "#c77b43"),
  ];
  const head: ArtPath[] = [
    leg(1390, dark),
    leg(1500, coat),
    fill("M1355 556H1400C1480 556 1500 470 1560 430L1680 560C1650 700 1560 744 1440 744H1355Z", coat),
    fill("M1355 696.5C1480 690 1560 690 1646 640C1610 700 1540 742 1440 744H1355Z", "#c77b43"),
    fill("M1500 420C1510 330 1610 300 1690 344C1730 372 1800 384 1862 400C1900 412 1896 462 1858 472C1790 486 1720 500 1670 560C1600 590 1500 540 1500 420Z", coat),
    fill("M1536 366C1470 380 1436 470 1462 574C1476 616 1540 606 1560 556C1580 500 1590 420 1536 366Z", dark),
    fill(ellipse(1874, 412, 28, 23) + circle(1690, 404, 19), k),
    fill(circle(1697, 397, 6), "#ffffff"),
    line("M1846 474Q1790 500 1742 474", k, 8),
    fill("M1536 604Q1600 640 1664 566L1684 594Q1610 676 1524 634Z", "#e63946"),
    fill(circle(1608, 650, 24), "#ffc93c"),
    ...place(
      [
        fill(ellipse(0, 0, 36, 28), "#7b5cd6", { at: [[-34, -20, 1, 24]] }),
        fill(ellipse(0, 0, 36, 28), "#7b5cd6", { at: [[34, -20, 1, -24]] }),
        fill(ellipse(-22, 20, 24, 20) + ellipse(22, 20, 24, 20), "#7b5cd6"),
        line("M0 -26V34", k, 10),
      ],
      [1800, 210, 1.1, 12],
    ),
  ];
  return [
    fill(rect(0, 0, W, H), "#ffdf9e"),
    fill(rect(0, 812, W, 148), "#5fae7b"),
    line(grass, "#3f8a5c", 7),
    ...figures(place(tail, [-560, -480]), [560, 480]),
    ...back,
    ...figures(place(head, [-1540, -480]), [1540, 480]),
    ...figures([fill("M-58 -20C-84 -46 -48 -70 -34 -40H34C48 -70 84 -46 58 -20C84 6 48 30 34 0H-34C-48 30 -84 6 -58 -20Z", "#ffdf9e")], [FRONT, 656]),
  ];
}

// ─── Lemons and tiles ─────────────────────────────────────────────────────

const lemon = (): ArtPath[] => [
  fill("M-92 0C-84 -58 -30 -76 14 -66C52 -58 74 -38 92 -26C110 -20 112 6 94 12C76 34 50 62 6 66C-46 70 -86 46 -92 0Z", "#ffcf33"),
  fill("M-72 12C-58 50 -6 62 40 46C10 78 -66 66 -72 12Z", "#f2a900"),
  line("M-54 -28Q-30 -50 0 -50", "#fff3b8", 10),
];

function lemons(): ArtPath[] {
  const blue = "#1d4ed8";
  const q = 150;
  const tiles: ArtPath[] = [];
  for (const y of [0, 810]) {
    for (let i = 0; i < 14; i++) {
      const x: number = i * q;
      const odd: boolean = i % 2 === 1;
      tiles.push({ d: rect(x, y, q, q), fill: odd ? "#ffffff" : "#dbe7ff", stroke: blue, sw: 5 });
      if (!odd) {
        const [r, b]: [number, number] = [x + q, y + q];
        tiles.push(fill(`M${x} ${y}h46a46 46 0 0 1 -46 46ZM${r} ${y}v46a46 46 0 0 1 -46 -46ZM${r} ${b}h-46a46 46 0 0 1 46 -46ZM${x} ${b}v-46a46 46 0 0 1 46 46Z`, blue));
      }
      tiles.push(
        ...figures(
          odd
            ? [...petals(4, "M0 0C-34 -20 -28 -52 0 -66C28 -52 34 -20 0 0Z", (d, at) => fill(d, blue, { at })), ...petals(4, circle(0, -62, 10), (d, at) => fill(d, "#ffcf33", { at }), 45)]
            : [fill("M0 -62L18 -18L62 0L18 18L0 62L-18 18L-62 0L-18 -18Z", blue), fill(circle(0, 0, 15), "#ffcf33")],
          [x + q / 2, y + q / 2],
        ),
      );
    }
  }
  return [
    fill(rect(0, 0, W, H), "#fffaf0"),
    ...tiles,
    ...[40, FRONT, 2060].flatMap((x) =>
      figures(
        [
          ...place(leaf("#2f7d4f"), [-20, -70, 1.35, -70]),
          ...place(leaf("#4c9c63"), [20, -80, 1.35, 50]),
          ...place(leaf("#2f7d4f"), [0, 110, 1.25, 130]),
          ...place(leaf("#4c9c63"), [0, 120, 1.1, -140]),
          ...place(lemon(), [-20, -55, 1.05, -24]),
          ...place(lemon(), [32, 105, 0.92, 20]),
          ...place(blossom(), [-100, 80, 0.95]),
        ],
        [x, 480],
      ),
    ),
    ...SIDES.flatMap((x) => figures([...place(leaf("#4c9c63"), [0, 0, 0.6, -90]), ...place(leaf("#2f7d4f"), [0, 0, 0.6, 90]), ...place(lemon(), [0, 0, 0.42])], [x, 268])),
  ];
}

// ─── Tarot card ───────────────────────────────────────────────────────────

function tarot(): ArtPath[] {
  const gold = "#e8b84a";
  const night = "#171a3d";
  const r = seeded(77);
  let small = "";
  let big = "";
  for (let i = 0; i < 150; i++) {
    const [x, y]: [number, number] = [r() * W, r() * H];
    const s: number = r();
    if (i % 9) small += circle(x, y, 1.5 + s * 3);
    // (Not on a moon.)
    else if ([60, FRONT, 2040].every((m) => Math.abs(x - m) > 80)) big += `M${(x).toFixed(1)} ${(y - 17).toFixed(1)}l4 13l13 4l-13 4l-4 13l-4 -13l-13 -4l13 -4Z`;
  }
  const card: ArtPath[] = [
    fill(roundRect(-270, -424, 540, 848, 34), "#fbf0d9"),
    line(roundRect(-246, -400, 492, 800, 20), night, 6),
    fill(rect(-222, -308, 444, 494), "#2f3a8f"),
    ...Array.from({ length: 24 }, (_, i) => fill(i % 2 ? "M-7 -138L0 -176L7 -138Z" : "M-11 -138L0 -192L11 -138Z", gold, { at: [[0, -112, 1, i * 15]] })),
    { d: circle(0, -112, 126), fill: "#ffd66b", stroke: gold, sw: 8 },
    fill("M-222 186V120C-160 80 -110 120 -60 100S60 80 110 110S190 90 222 120V186Z", "#fbf0d9"),
    line("M92 -40h34a42 42 0 0 1 0 84h-46", night, 20),
    { d: "M-104 -78H104V20C104 100 56 130 0 130S-104 100 -104 20Z", fill: "#ffffff", stroke: night, sw: 10 },
    { d: ellipse(0, -78, 104, 24), fill: "#6b3a1e", stroke: night, sw: 10 },
    line("M-40 4Q-24 22 -8 4M8 4Q24 22 40 4M-20 52Q0 72 20 52", night, 8),
    line("M-34 -124q-22 -28 0 -54t0 -52M34 -124q-22 -28 0 -54t0 -52", "#ffffff", 11),
    fill(rect(-222, 186, 444, 6), night),
  ];
  // The moon from new to old, down the front and at the handle.
  const moons: string[] = [
    "M0 176A34 34 0 1 0 0 244A51 51 0 0 1 0 176Z",
    "M0 310A34 34 0 1 0 0 378Z",
    circle(0, 480, 48),
    "M0 582A34 34 0 1 1 0 650Z",
    "M0 716A34 34 0 1 1 0 784A51 51 0 0 0 0 716Z",
  ];
  return [
    fill(rect(0, 0, W, H), night),
    fill(small, "#ffffff", { opacity: 0.8 }),
    fill(big, gold),
    ...SIDES.flatMap((x) => figures(card, [x, 480])),
    ...[60, FRONT, 2040].flatMap((x) => figures(place(moons.map((d) => fill(d, gold)), [0, -480]), [x, 480])),
  ];
}

// ─── Newspaper ────────────────────────────────────────────────────────────

/** Birthday cake in the colours of an old print, 540 × 282 round its middle. */
function cake(): ArtPath[] {
  const top = "M-150 20H150V52Q125 84 100 52Q75 84 50 52Q25 84 0 52Q-25 84 -50 52Q-75 84 -100 52Q-125 84 -150 52Z";
  return [
    fill(rect(-270, -141, 540, 282), "#cfc6b4"),
    fill(rays(0, 20, 420, 18, [-270, -141, 270, 141]), "#ddd5c5"),
    fill(ellipse(0, 118, 190, 18), "#8b8373"),
    fill(roundRect(-150, 10, 300, 108, 14), "#2a2723"),
    fill(top, "#ffffff"),
    fill(roundRect(-104, -52, 208, 66, 12), "#c8372d"),
    fill([-66, -22, 22, 66].map((q) => rect(q - 6, -98, 12, 48)).join(""), "#ffffff"),
    fill([-66, -22, 22, 66].map((q) => `M${q} -134C${q + 18} -112 ${q + 10} -100 ${q} -100S${q - 18} -112 ${q} -134Z`).join(""), "#c8372d"),
  ];
}

function newspaper(): ArtPath[] {
  const k = "#1f1c18";
  const dots: ArtPath[] = [];
  for (let j = 0; j < 9; j++) for (let i = 0; i < 20; i++) dots.push(...figures([fill(circle(0, 0, 13), "#d9594d")], [i * 112 + (j % 2) * 56, j * 120]));
  let words = "";
  for (const c of [0, 1, 2]) for (let i = 0; i < 6; i++) words += rect(-270 + c * 188, 268 + i * 26, i === 5 ? 100 : 164, 9);
  const paper: ArtPath[] = [
    fill(rect(-318, -442, 660, 900), "#8e2019"),
    fill(rect(-330, -454, 660, 900), "#f5efe2"),
    fill(rect(-290, -340, 580, 4) + rect(-290, -286, 580, 4), k),
    // Under the photo spot: a customer without a photo prints the cake.
    ...place(cake(), [0, 101]),
    line(rect(-270, -40, 540, 282), k, 5),
    fill(words, "#b9b0a0"),
  ];
  return [fill(rect(0, 0, W, H), "#c8372d"), ...dots, ...SIDES.flatMap((x) => figures(paper, [x, 480]))];
}

// ─── Receipt ──────────────────────────────────────────────────────────────

function receipt(): ArtPath[] {
  const k = "#26262b";
  let stripes = "";
  for (let i = 0; i < 25; i++) stripes += rect(i * 84, 0, 42, H);
  let edge = "M-285 -440";
  for (let i = 0; i < 19; i++) edge += "l15 -22l15 22";
  edge += "V440";
  for (let i = 0; i < 19; i++) edge += "l-15 22l-15 -22";
  edge += "Z";
  // Bars for the look only: a heart breaks every line across them, so no reader finds a code.
  let bars = "";
  for (let i = 0, x = -215; x < 205; i++) {
    const w: number = [5, 9, 4, 13, 6, 10][(i * 7 + (i % 4)) % 6]!;
    bars += rect(x, 198, w, 118);
    x += w + [6, 9, 5, 11][(i * 5) % 4]!;
  }
  const slip: ArtPath[] = [
    fill(edge, "#d2502f", { at: [[14, 14]] }),
    fill(edge, "#fffdf7"),
    line("M-245 -240H245M-245 -12H245M-245 88H245", k, 4, { dash: [14, 10] }),
    fill(bars, k),
    ...place([heart(0, 0, 190, "#fffdf7"), heart(0, 0, 128, "#c8372d")], [0, 262]),
  ];
  return [
    fill(rect(0, 0, W, H), "#ff7a59"),
    fill(stripes, "#ff8b6d"),
    ...SIDES.flatMap((x) => figures(slip, [x, 480])),
    ...figures([{ d: circle(0, 0, 92), fill: "#ffd84d", stroke: k, sw: 10 }, fill(circle(-30, -20, 11) + circle(30, -20, 11), k), line("M-44 20Q0 70 44 20", k, 11)], [FRONT, 480, 1, -8]),
  ];
}

// ─── Award rosette ────────────────────────────────────────────────────────

const STAR5 = "M0 -34L9 -11L34 -10L14 5L21 29L0 15L-21 29L-14 5L-34 -10L-9 -11Z";

function rosette(): ArtPath[] {
  const blue = "#1b3fa8";
  const scallops: string = Array.from({ length: 28 }, (_, i) => circle(Math.cos((i * Math.PI) / 14) * 338, Math.sin((i * Math.PI) / 14) * 338, 42)).join("");
  const badge: ArtPath[] = [
    fill("M-190 210L-250 500L-150 450L-90 520L-30 270Z", "#c8372d"),
    fill("M190 210L250 500L150 450L90 520L30 270Z", "#e4572e"),
    fill(scallops, "#e4572e"),
    fill(circle(0, 0, 342), "#e4572e"),
    fill(circle(0, 0, 312), "#ffc93c"),
    fill(circle(0, 0, 288), "#fff6e0"),
    fill(STAR5, "#c8372d", { at: [[0, -232, 1.1]] }),
    fill(rect(-150, 86, 300, 5), blue),
    line("M-50 -30h84v44a30 30 0 0 1 -30 30h-24a30 30 0 0 1 -30 -30zM34 -16h14a20 20 0 0 1 0 40h-16", blue, 12, { at: [[0, 222, 0.62]] }),
  ];
  return [
    fill(rect(0, 0, W, H), blue),
    // The rays of the two sides mirror each other, so they meet along the front (and at the handle) in one pattern…
    fill(rays(560, 430, 1300, 18, [0, 0, FRONT, H]) + rays(1540, 430, 1300, 18, [FRONT, 0, W, H], true), "#2a55cf"),
    // …with stars down the join.
    ...[130, 280, 430, 580, 730].flatMap((y, i) => figures([fill(STAR5, "#ffc93c", { at: [[0, 0, i === 2 ? 1.7 : i % 2 ? 1.05 : 0.7]] })], [FRONT, y])),
    ...SIDES.flatMap((x) => figures(badge, [x, 430])),
  ];
}

const onSide = (x: number, half: number): boolean => SIDES.some((c) => Math.abs(x - c) < half);

export const MUG_ART_MORE: Readonly<Record<string, StudioArt>> = {
  "berries-wrap": wrapArt(strawberries, flat("#fbf1df")),
  "chalk-wrap": wrapArt(chalkFlowers, (_x, y) => (y < 800 ? "#54405f" : "#cbb69b")),
  // Opens on the face after the coffee: from the front only half of each is seen.
  "faces-wrap": wrapArt(faces, (x) => (x < FRONT ? "#7f9bb8" : "#ffc93c"), 1540 / W),
  "daisies-wrap": wrapArt(daisies, flat("#7cc6d9")),
  // Opens on the head.
  "dachshund-wrap": wrapArt(dachshund, (_x, y) => (y < 812 ? "#ffdf9e" : "#5fae7b"), 1500 / W),
  "lemons-wrap": wrapArt(lemons, flat("#fffaf0")),
  "tarot-wrap": wrapArt(tarot, (x) => (onSide(x, 270) ? "#fbf0d9" : "#171a3d")),
  "news-wrap": wrapArt(newspaper, (x) => (onSide(x, 330) ? "#f5efe2" : "#c8372d")),
  "news-cake": { w: 540, h: 282, paths: () => place(cake(), [270, 141]) },
  "receipt-wrap": wrapArt(receipt, (x) => (onSide(x, 285) ? "#fffdf7" : "#ff7a59")),
  "rosette-wrap": wrapArt(rosette, (x) => (onSide(x, 288) ? "#fff6e0" : "#1b3fa8")),
};
