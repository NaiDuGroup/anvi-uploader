/**
 * The thermos as it stands on our shelf: sizes for the 3D model
 * (`thermosGeometry.ts`) and the drawn pictures (`thermosMockup.ts`).
 * Measured on the owner's photos and the 500 ml box; all in cm, y = 0 at the
 * table. Pure, no three.js (the pages import it without the 3D code).
 */
export const THERMOS = {
  diameterCm: 6.5,
  /** Table to the top of the lid. */
  heightCm: 22.5,
  /** The lid, in the body colour. */
  lidCm: 2.8,
  /** Thin black gap ring under the lid. */
  ringCm: 0.28,
  /** Thin black foot. */
  baseCm: 0.3,
  /** Black glossy display disc: distance of its edge from the lid's edge. */
  discInsetCm: 0.42,
} as const;

export const THERMOS_RADIUS_CM = THERMOS.diameterCm / 2;
/** The painted body: from the foot up to the black ring. */
export const THERMOS_BODY_BOTTOM_CM = THERMOS.baseCm;
export const THERMOS_BODY_TOP_CM = THERMOS.heightCm - THERMOS.lidCm - THERMOS.ringCm;

/**
 * Height of the middle of the printed band above the table. NOT measured yet
 * (2026-12-12): the middle of the body. Change this one number when the owner
 * measures where the workshop really prints — the 3D and the pictures follow.
 */
export const THERMOS_PRINT_CENTER_CM = (THERMOS_BODY_BOTTOM_CM + THERMOS_BODY_TOP_CM) / 2;

/** Temperature on the display in the pictures (as on the product photo). */
export const THERMOS_DISPLAY_TEMP = "19";
export const THERMOS_BLACK_HEX = "#131315";
export const THERMOS_LED_HEX = "#f4f8ff";
export const THERMOS_DOT_HEX = "#2fd37a";

/** How a thermos colour looks. */
export interface ThermosLook {
  bodyHex: string;
  /** Metallic paint (gold). */
  metallic: boolean;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The look from a Studio item (`bodyColorHex`, `metallic`); `fallbackHex` = the picked colour. */
export function thermosLook(item: Readonly<Record<string, unknown>> | null | undefined, fallbackHex?: string | null): ThermosLook {
  const own: unknown = item?.bodyColorHex;
  const hex: string = typeof own === "string" && HEX.test(own) ? own : fallbackHex && HEX.test(fallbackHex) ? fallbackHex : "#ffffff";
  return { bodyHex: hex.toLowerCase(), metallic: item?.metallic === true };
}

export type ThermosSegment = { x0: number; y0: number; x1: number; y1: number };

/** Lit segments per digit: top, top-left, top-right, middle, bottom-left, bottom-right, bottom. */
const DIGITS: Readonly<Record<string, string>> = {
  "0": "1110111",
  "1": "0010010",
  "2": "1011101",
  "3": "1011011",
  "4": "0111010",
  "5": "1101011",
  "6": "1101111",
  "7": "1010010",
  "8": "1111111",
  "9": "1111011",
  C: "1100101",
};

/**
 * Seven-segment strokes of a character in a box `w × h` (y down, origin at the
 * top left), with small gaps between the strokes like a real LED display.
 */
export function thermosDigitSegments(ch: string, w: number, h: number, gap: number): ThermosSegment[] {
  const on: string = DIGITS[ch] ?? "0000000";
  const m: number = h / 2;
  const all: ThermosSegment[] = [
    { x0: gap, y0: 0, x1: w - gap, y1: 0 },
    { x0: 0, y0: gap, x1: 0, y1: m - gap },
    { x0: w, y0: gap, x1: w, y1: m - gap },
    { x0: gap, y0: m, x1: w - gap, y1: m },
    { x0: 0, y0: m + gap, x1: 0, y1: h - gap },
    { x0: w, y0: m + gap, x1: w, y1: h - gap },
    { x0: gap, y0: h, x1: w - gap, y1: h },
  ];
  return all.filter((_, i) => on[i] === "1");
}

/**
 * The whole display («19 °C» and the green dot) as strokes and discs around
 * the middle of the lid, in cm: x to the right, y towards the viewer. One
 * source for the 3D lid and the drawn one.
 */
export function thermosDisplay(temp: string = THERMOS_DISPLAY_TEMP): {
  strokes: (ThermosSegment & { widthCm: number })[];
  rings: { x: number; y: number; r: number; widthCm: number }[];
  dot: { x: number; y: number; r: number };
} {
  const w = 0.5;
  const h = 1.05;
  const step = 0.85;
  const n: number = temp.length;
  const left: number = -(n * step - (step - w)) / 2 - 0.3;
  const strokes: (ThermosSegment & { widthCm: number })[] = [];
  [...temp].forEach((ch, i) => {
    for (const s of thermosDigitSegments(ch, w, h, 0.06)) {
      const ox: number = left + i * step;
      strokes.push({ x0: ox + s.x0, y0: s.y0 - h / 2, x1: ox + s.x1, y1: s.y1 - h / 2, widthCm: 0.11 });
    }
  });
  const unitX: number = left + n * step + 0.02;
  for (const s of thermosDigitSegments("C", 0.2, 0.4, 0.02)) {
    strokes.push({ x0: unitX + 0.2 + s.x0, y0: s.y0 - h / 2 + 0.06, x1: unitX + 0.2 + s.x1, y1: s.y1 - h / 2 + 0.06, widthCm: 0.055 });
  }
  return {
    strokes,
    rings: [{ x: unitX, y: -h / 2 + 0.1, r: 0.07, widthCm: 0.045 }],
    dot: { x: unitX + 0.12, y: h / 2 - 0.05, r: 0.09 },
  };
}
