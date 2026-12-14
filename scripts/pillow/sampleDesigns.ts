/**
 * Sample designs for the product pictures, drawn in code: no photos, no
 * pictures of anyone else's, nobody's face. Square, `size` pixels a side.
 */
export const SAMPLE_IDS = ["lake", "wreath", "cat", "collage", "names", "tree"] as const;
export type SampleId = (typeof SAMPLE_IDS)[number];

type Ctx = CanvasRenderingContext2D;

function rng(seed: number): () => number {
  let a: number = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t: number = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sky(c: Ctx, stops: [number, string][], h = 1): void {
  const g = c.createLinearGradient(0, 0, 0, h);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(0, 0, 1, 1);
}

function glow(c: Ctx, x: number, y: number, r: number, color: string, alpha: number): void {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, `${color}00`);
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
  c.restore();
}

function ridge(c: Ctx, seed: number, base: number, height: number, rough: number, color: string, to = 1): void {
  const random = rng(seed);
  const waves = Array.from({ length: 7 }, (_, i) => ({ f: (i + 1) * (1.3 + random()), p: random() * 6.28, a: (1 / (i + 1)) ** rough }));
  const top = (x: number): number => base - height * (0.5 + waves.reduce((s, w) => s + Math.sin(x * w.f * 2.2 + w.p) * w.a, 0) / 3.2);
  c.beginPath();
  c.moveTo(0, to);
  for (let i = 0; i <= 300; i++) c.lineTo(i / 300, top(i / 300));
  c.lineTo(1, to);
  c.fillStyle = color;
  c.fill();
}

function pine(c: Ctx, x: number, foot: number, h: number, color: string): void {
  c.fillStyle = color;
  c.fillRect(x - h * 0.02, foot - h * 0.12, h * 0.04, h * 0.14);
  const tiers = 7;
  c.beginPath();
  c.moveTo(x, foot - h);
  for (let i = 1; i <= tiers; i++) {
    const y: number = foot - h + (h * 0.92 * i) / tiers;
    const w: number = (h * 0.2 * i) / tiers + h * 0.02;
    c.lineTo(x + w, y);
    c.lineTo(x + w * 0.52, y - h * 0.012);
  }
  for (let i = tiers; i >= 1; i--) {
    const y: number = foot - h + (h * 0.92 * i) / tiers;
    const w: number = (h * 0.2 * i) / tiers + h * 0.02;
    c.lineTo(x - w * 0.52, y - h * 0.012);
    c.lineTo(x - w, y);
  }
  c.closePath();
  c.fill();
}

function lake(c: Ctx): void {
  sky(c, [[0, "#25335f"], [0.3, "#7a5a94"], [0.47, "#e58b7e"], [0.6, "#ffd39a"]]);
  glow(c, 0.64, 0.53, 0.42, "#fff0bd", 0.95);
  c.fillStyle = "#fff7dd";
  c.beginPath();
  c.arc(0.64, 0.5, 0.052, 0, 7);
  c.fill();
  ridge(c, 4, 0.56, 0.16, 1, "#a8708a", 0.62);
  ridge(c, 12, 0.6, 0.13, 0.9, "#6d5680", 0.64);
  ridge(c, 21, 0.63, 0.07, 0.8, "#453f68", 0.65);
  // Water: the sky again, upside down, broken by ripples.
  c.save();
  c.beginPath();
  c.rect(0, 0.64, 1, 0.36);
  c.clip();
  const w = c.createLinearGradient(0, 0.64, 0, 1);
  w.addColorStop(0, "#f0b392");
  w.addColorStop(0.35, "#a86f92");
  w.addColorStop(1, "#27325c");
  c.fillStyle = w;
  c.fillRect(0, 0.64, 1, 0.36);
  const random = rng(8);
  for (let i = 0; i < 460; i++) {
    const y: number = 0.645 + random() ** 1.5 * 0.35;
    const k: number = (y - 0.64) / 0.36;
    const near: number = Math.exp(-(((random() - 0.5) * 2) ** 2) * 2);
    const x: number = 0.64 + (random() - 0.5) * (0.12 + k * 0.42) * near * 2;
    c.fillStyle = i % 3 ? "rgba(255,232,185,0.34)" : "rgba(40,44,86,0.2)";
    c.beginPath();
    c.ellipse(i % 3 ? x : random(), y, 0.006 + k * 0.045 * random(), 0.0012 + k * 0.0026, 0, 0, 7);
    c.fill();
  }
  c.restore();
  ridge(c, 33, 1.0, 0.1, 0.8, "#17203f");
  for (const [x, h] of [[0.05, 0.56], [0.15, 0.42], [0.23, 0.3], [0.94, 0.5], [0.85, 0.33], [0.01, 0.4], [0.99, 0.36]] as const) pine(c, x, 0.985, h, "#141c38");
  c.strokeStyle = "#2b2f55";
  c.lineWidth = 0.004;
  for (const [x, y, s] of [[0.36, 0.25, 0.022], [0.42, 0.22, 0.016], [0.31, 0.21, 0.014]] as const) {
    c.beginPath();
    c.moveTo(x - s, y - s * 0.5);
    c.quadraticCurveTo(x - s * 0.4, y - s * 0.7, x, y);
    c.quadraticCurveTo(x + s * 0.4, y - s * 0.7, x + s, y - s * 0.5);
    c.stroke();
  }
}

function beach(c: Ctx): void {
  sky(c, [[0, "#4aa3d8"], [0.55, "#bfe6f2"]]);
  glow(c, 0.2, 0.16, 0.3, "#ffffff", 0.9);
  const sea = c.createLinearGradient(0, 0.5, 0, 0.75);
  sea.addColorStop(0, "#1f7fa8");
  sea.addColorStop(1, "#5fc5c9");
  c.fillStyle = sea;
  c.fillRect(0, 0.5, 1, 0.5);
  c.fillStyle = "#f2dcb1";
  c.beginPath();
  c.moveTo(0, 0.74);
  c.bezierCurveTo(0.3, 0.68, 0.55, 0.84, 1, 0.72);
  c.lineTo(1, 1);
  c.lineTo(0, 1);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.9)";
  c.lineWidth = 0.014;
  c.beginPath();
  c.moveTo(0, 0.735);
  c.bezierCurveTo(0.3, 0.675, 0.55, 0.835, 1, 0.715);
  c.stroke();
  // A sail.
  c.fillStyle = "#ffffff";
  c.beginPath();
  c.moveTo(0.64, 0.3);
  c.lineTo(0.64, 0.52);
  c.lineTo(0.76, 0.52);
  c.fill();
  c.fillStyle = "#e2574c";
  c.beginPath();
  c.moveTo(0.625, 0.34);
  c.lineTo(0.625, 0.52);
  c.lineTo(0.54, 0.52);
  c.fill();
  c.fillStyle = "#2c3e5c";
  c.beginPath();
  c.moveTo(0.52, 0.535);
  c.lineTo(0.78, 0.535);
  c.lineTo(0.74, 0.57);
  c.lineTo(0.56, 0.57);
  c.fill();
  // An umbrella.
  c.strokeStyle = "#8b6b47";
  c.lineWidth = 0.012;
  c.beginPath();
  c.moveTo(0.22, 0.93);
  c.lineTo(0.27, 0.62);
  c.stroke();
  for (let i = 0; i < 6; i++) {
    c.fillStyle = i % 2 ? "#ffffff" : "#f0a33a";
    c.beginPath();
    c.moveTo(0.275, 0.6);
    c.arc(0.27, 0.68, 0.17, Math.PI + (i * Math.PI) / 6, Math.PI + ((i + 1) * Math.PI) / 6);
    c.fill();
  }
}

function meadow(c: Ctx): void {
  sky(c, [[0, "#bfe3ef"], [0.6, "#fdf3d6"]]);
  ridge(c, 3, 0.62, 0.16, 1, "#9cc7a0");
  ridge(c, 7, 0.74, 0.12, 1, "#6fa877");
  c.fillStyle = "#4f8b5c";
  c.fillRect(0, 0.76, 1, 0.24);
  const random = rng(6);
  for (let i = 0; i < 90; i++) {
    const y: number = 0.74 + random() * 0.25;
    const s: number = 0.008 + (y - 0.72) * 0.06;
    const x: number = random();
    c.fillStyle = ["#f4d35e", "#ee6c73", "#ffffff", "#f7a8b8"][i % 4]!;
    for (let k = 0; k < 5; k++) {
      c.beginPath();
      c.arc(x + Math.cos(k * 1.256) * s, y + Math.sin(k * 1.256) * s, s * 0.7, 0, 7);
      c.fill();
    }
    c.fillStyle = "#e9a23b";
    c.beginPath();
    c.arc(x, y, s * 0.55, 0, 7);
    c.fill();
  }
}

function cityNight(c: Ctx): void {
  sky(c, [[0, "#131a3a"], [0.8, "#4a3a72"]]);
  const random = rng(14);
  for (let i = 0; i < 70; i++) {
    c.fillStyle = `rgba(255,255,255,${0.3 + random() * 0.6})`;
    c.beginPath();
    c.arc(random(), random() * 0.5, 0.0025 + random() * 0.003, 0, 7);
    c.fill();
  }
  c.fillStyle = "#fbeec2";
  c.beginPath();
  c.arc(0.76, 0.2, 0.07, 0, 7);
  c.fill();
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 9; i++) {
      const w: number = 0.09 + random() * 0.06;
      const h: number = (row ? 0.22 : 0.36) + random() * 0.22;
      const x: number = i * 0.115 - 0.03 + random() * 0.03;
      c.fillStyle = row ? "#1b2148" : "#2c2f63";
      c.fillRect(x, 1 - h, w, h);
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < Math.floor(h / 0.05) - 1; b++)
          if (random() > 0.5) {
            c.fillStyle = random() > 0.3 ? "#ffd76a" : "#ffefc0";
            c.fillRect(x + 0.014 + (a * (w - 0.02)) / 4, 1 - h + 0.03 + b * 0.05, 0.012, 0.02);
          }
    }
}

function inBox(c: Ctx, x: number, y: number, w: number, h: number, radius: number, draw: (c: Ctx) => void): void {
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, radius);
  c.clip();
  const s: number = Math.max(w, h);
  c.translate(x + (w - s) / 2, y + (h - s) / 2);
  c.scale(s, s);
  draw(c);
  c.restore();
}

function text(c: Ctx, value: string, x: number, y: number, size: number, font: string, color: string, weight = 400, spacing = 0): void {
  c.save();
  // Canvas fonts need whole pixels: drawn large, scaled down.
  c.translate(x, y);
  c.scale(size / 200, size / 200);
  c.font = `${weight} 200px "${font}"`;
  (c as Ctx & { letterSpacing: string }).letterSpacing = `${spacing * 200}px`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.fillText(value, 0, 0);
  c.restore();
}

function leaf(c: Ctx, x: number, y: number, angle: number, size: number, color: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(size * 0.3, -size * 0.26, size * 0.8, -size * 0.2, size, 0);
  c.bezierCurveTo(size * 0.8, size * 0.2, size * 0.3, size * 0.26, 0, 0);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.28)";
  c.lineWidth = size * 0.025;
  c.beginPath();
  c.moveTo(size * 0.08, 0);
  c.lineTo(size * 0.9, 0);
  c.stroke();
  c.restore();
}

/** Dark inks on nothing: what linen takes best. */
function wreath(c: Ctx): void {
  const random = rng(19);
  const R = 0.375;
  const greens = ["#3f5a3c", "#55724a", "#6d8858", "#2f4a3a"];
  for (const dir of [1, -1]) {
    c.strokeStyle = "#5a4a35";
    c.lineWidth = 0.0055;
    c.beginPath();
    for (let i = 0; i <= 60; i++) {
      const a: number = Math.PI / 2 + dir * (0.16 + (i / 60) * 2.72);
      c.lineTo(0.5 + Math.cos(a) * R, 0.5 + Math.sin(a) * R);
    }
    c.stroke();
    for (let i = 0; i < 27; i++) {
      const a: number = Math.PI / 2 + dir * (0.22 + (i / 27) * 2.68);
      const x: number = 0.5 + Math.cos(a) * R;
      const y: number = 0.5 + Math.sin(a) * R;
      const along: number = a + (dir * Math.PI) / 2;
      const size: number = 0.098 - i * 0.0014 + random() * 0.012;
      leaf(c, x, y, along - dir * (0.62 + random() * 0.2), size, greens[Math.floor(random() * 4)]!);
      leaf(c, x, y, along + dir * (0.62 + random() * 0.2), size * 0.92, greens[Math.floor(random() * 4)]!);
      if (i % 4 === 2) {
        c.fillStyle = "#8f3b34";
        c.beginPath();
        c.arc(x + Math.cos(a) * 0.034 * (i % 8 === 2 ? 1 : -1), y + Math.sin(a) * 0.034 * (i % 8 === 2 ? 1 : -1), 0.012, 0, 7);
        c.fill();
      }
    }
  }
  text(c, "A & M", 0.5, 0.485, 0.19, "Playfair Display", "#2b3a2c", 500, 0.02);
  text(c, "2026", 0.5, 0.625, 0.052, "Montserrat", "#7a4b34", 600, 0.28);
}

function cat(c: Ctx): void {
  const g = c.createLinearGradient(0, 0, 0.6, 1);
  g.addColorStop(0, "#3a1c71");
  g.addColorStop(0.5, "#c2408f");
  g.addColorStop(1, "#ffb35c");
  c.fillStyle = g;
  c.fillRect(0, 0, 1, 1);
  const random = rng(31);
  for (let i = 0; i < 46; i++) {
    const s: number = 0.008 + random() * 0.02;
    const x: number = random();
    const y: number = random();
    if (Math.abs(x - 0.5) < 0.2 && y > 0.8) continue;
    c.fillStyle = ["#ffffff", "#ffe27a", "#ffc1e3"][i % 3]!;
    c.globalAlpha = 0.55 + random() * 0.45;
    c.beginPath();
    for (let k = 0; k < 8; k++) c.lineTo(x + Math.cos((k * Math.PI) / 4) * (k % 2 ? s * 0.35 : s), y + Math.sin((k * Math.PI) / 4) * (k % 2 ? s * 0.35 : s));
    c.fill();
  }
  c.globalAlpha = 1;
  const ink = "#2a1846";
  const ear = (d: number): void => {
    c.fillStyle = "#fff4e6";
    c.beginPath();
    c.moveTo(0.5 + d * 0.3, 0.46);
    c.quadraticCurveTo(0.5 + d * 0.33, 0.24, 0.5 + d * 0.275, 0.185);
    c.quadraticCurveTo(0.5 + d * 0.17, 0.22, 0.5 + d * 0.08, 0.33);
    c.fill();
    c.fillStyle = "#ff9fb8";
    c.beginPath();
    c.moveTo(0.5 + d * 0.255, 0.38);
    c.quadraticCurveTo(0.5 + d * 0.285, 0.27, 0.5 + d * 0.258, 0.235);
    c.quadraticCurveTo(0.5 + d * 0.19, 0.265, 0.5 + d * 0.14, 0.33);
    c.fill();
  };
  ear(1);
  ear(-1);
  c.fillStyle = "#fff4e6";
  c.beginPath();
  c.ellipse(0.5, 0.56, 0.335, 0.285, 0, 0, 7);
  c.fill();
  c.fillStyle = "#f5a65b";
  for (const [x, y, rx, ry, turn] of [[0.5, 0.325, 0.042, 0.075, 0], [0.4, 0.35, 0.028, 0.055, 0.3], [0.6, 0.35, 0.028, 0.055, -0.3]] as const) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, turn, 0, 7);
    c.fill();
  }
  c.strokeStyle = ink;
  c.lineCap = "round";
  c.lineWidth = 0.014;
  for (const d of [1, -1]) {
    c.beginPath();
    c.arc(0.5 + d * 0.15, 0.53, 0.052, 0.15 * Math.PI, 0.85 * Math.PI);
    c.stroke();
    for (const a of [-0.45, 0, 0.45]) {
      c.beginPath();
      c.moveTo(0.5 + d * 0.195, 0.565);
      c.lineTo(0.5 + d * (0.195 + 0.028 * Math.sin(0.8 + a)), 0.565 + 0.026 * Math.cos(0.8 - a) + a * 0.01);
    }
    c.fillStyle = "rgba(255,120,150,0.55)";
    c.beginPath();
    c.ellipse(0.5 + d * 0.215, 0.635, 0.05, 0.032, 0, 0, 7);
    c.fill();
    c.lineWidth = 0.007;
    for (const a of [-0.028, 0, 0.03]) {
      c.beginPath();
      c.moveTo(0.5 + d * 0.29, 0.62 + a);
      c.lineTo(0.5 + d * 0.42, 0.6 + a * 2.1);
      c.stroke();
    }
    c.lineWidth = 0.014;
  }
  c.fillStyle = "#e8517f";
  c.beginPath();
  c.moveTo(0.47, 0.605);
  c.quadraticCurveTo(0.5, 0.59, 0.53, 0.605);
  c.quadraticCurveTo(0.52, 0.635, 0.5, 0.642);
  c.quadraticCurveTo(0.48, 0.635, 0.47, 0.605);
  c.fill();
  c.lineWidth = 0.011;
  c.beginPath();
  c.moveTo(0.5, 0.642);
  c.quadraticCurveTo(0.497, 0.685, 0.452, 0.682);
  c.moveTo(0.5, 0.642);
  c.quadraticCurveTo(0.503, 0.685, 0.548, 0.682);
  c.stroke();
  text(c, "Mia", 0.5, 0.915, 0.15, "Lobster", "#ffffff");
}

function collage(c: Ctx): void {
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 1, 1);
  const g = 0.022;
  inBox(c, g, g, 0.56, 0.56, 0.02, beach);
  inBox(c, 0.56 + g * 2, g, 1 - 0.56 - g * 3, 0.56, 0.02, meadow);
  inBox(c, g, 0.56 + g * 2, 1 - 0.56 - g * 3, 1 - 0.56 - g * 3, 0.02, cityNight);
  inBox(c, 1 - 0.56 - g, 0.56 + g * 2, 0.56, 1 - 0.56 - g * 3, 0.02, lake);
}

function names(c: Ctx): void {
  c.fillStyle = "#fbf6ee";
  c.fillRect(0, 0, 1, 1);
  inBox(c, 0.09, 0.07, 0.82, 0.62, 0.03, beach);
  text(c, "Ana & Max", 0.5, 0.795, 0.135, "Great Vibes", "#24405c");
  text(c, "14 · 06 · 2026", 0.5, 0.905, 0.042, "Montserrat", "#b0723f", 600, 0.2);
}

function tree(c: Ctx): void {
  const g = c.createRadialGradient(0.5, 0.45, 0.05, 0.5, 0.5, 0.75);
  g.addColorStop(0, "#23583f");
  g.addColorStop(1, "#0d2a20");
  c.fillStyle = g;
  c.fillRect(0, 0, 1, 1);
  const random = rng(77);
  for (let i = 0; i < 120; i++) {
    c.fillStyle = `rgba(255,255,255,${0.25 + random() * 0.6})`;
    c.beginPath();
    c.arc(random(), random(), 0.002 + random() * 0.005, 0, 7);
    c.fill();
  }
  c.strokeStyle = "#f2cf74";
  c.lineWidth = 0.011;
  c.lineCap = "round";
  c.beginPath();
  for (let i = 0; i <= 600; i++) {
    const t: number = i / 600;
    const w: number = 0.28 * t ** 0.9;
    c.lineTo(0.5 + Math.sin(t * Math.PI * 11) * w, 0.17 + t * 0.52 + Math.cos(t * Math.PI * 22) * 0.008);
  }
  c.stroke();
  for (let i = 0; i < 26; i++) {
    const t: number = (i + 1) / 27;
    const x: number = 0.5 + Math.sin(t * Math.PI * 11) * 0.28 * t ** 0.9;
    const y: number = 0.17 + t * 0.52;
    glow(c, x, y, 0.035, "#ffe9a8", 0.8);
    c.fillStyle = ["#d9443f", "#f2cf74", "#ffffff"][i % 3]!;
    c.beginPath();
    c.arc(x, y, 0.0135, 0, 7);
    c.fill();
  }
  c.fillStyle = "#f7d774";
  c.beginPath();
  for (let k = 0; k < 10; k++) c.lineTo(0.5 + Math.sin((k * Math.PI) / 5) * (k % 2 ? 0.02 : 0.05), 0.135 - Math.cos((k * Math.PI) / 5) * (k % 2 ? 0.02 : 0.05));
  c.fill();
  text(c, "2027", 0.5, 0.835, 0.17, "Playfair Display", "#f7e3ad", 600, 0.06);
}

const DRAW: Record<SampleId, (c: Ctx) => void> = { lake, wreath, cat, collage, names, tree };

export function drawSample(id: SampleId, size: number): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const c = out.getContext("2d")!;
  c.scale(size, size);
  DRAW[id](c);
  return out;
}
