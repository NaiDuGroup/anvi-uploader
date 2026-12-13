import {
  THERMOS,
  THERMOS_BLACK_HEX,
  THERMOS_BODY_BOTTOM_CM,
  THERMOS_BODY_TOP_CM,
  THERMOS_DOT_HEX,
  THERMOS_LED_HEX,
  THERMOS_PRINT_CENTER_CM,
  THERMOS_RADIUS_CM,
  thermosDisplay,
  type ThermosLook,
} from "@/lib/thermos/thermosShape";
import type { ThermosLayout } from "@/lib/thermos/thermosPrint";
import { wrapUAt } from "./productMockup";

/**
 * The drawn thermos (template thumbnails, «Personalizează», the cart image,
 * the approval preview): canvas 2D, no WebGL. On the left the whole thermos
 * standing, the print in its true place and size; on the right a close-up to
 * read it from: lying lid to the left for a design along it, standing for an
 * upright one.
 */

/** Ellipse height / width: seen a little from above, like the 3D view. */
const STANDING_TILT = 0.17;
/** The lying one is seen almost from the side: its text stays a straight line. */
const LYING_TILT = 0.05;
/** Width / height of the picture. */
export const THERMOS_PICTURE_ASPECT = 1.25;
/** The print area as it stands on the thermos (mm). */
const AREA = { widthMm: 25, heightMm: 170 };
/** Height above the table of the lid end of the print (cm). */
const PRINT_TOP_CM: number = THERMOS_PRINT_CENTER_CM + AREA.heightMm / 20;

type Box = { x: number; y: number; w: number; h: number };

export interface ThermosPictureLayout {
  /** The whole thermos: pixels per cm, its axis and the table line. */
  whole: { k: number; cx: number; y0: number };
  /** Close-up panel, its scale and the stretch of the thermos in it (cm above the table). */
  close: Box & { k: number; fromCm: number; toCm: number };
}

/** Where things go in a `w × h` picture; `range`: the stretch the content takes, from the lid end of the print (mm). Pure. */
export function thermosPictureLayout(layout: ThermosLayout, range: { from: number; to: number } | null, w: number, h: number): ThermosPictureLayout {
  const padY: number = h * 0.05;
  // Height on screen: the cylinder plus the front of the foot and the back of the lid.
  const tallCm: number = THERMOS.heightCm + THERMOS_RADIUS_CM * STANDING_TILT * 2;
  const k: number = Math.min((h - padY * 2) / tallCm, (w * 0.28) / THERMOS.diameterCm);
  const wholeH: number = tallCm * k;
  const whole = { k, cx: w * 0.16, y0: (h + wholeH) / 2 - THERMOS_RADIUS_CM * STANDING_TILT * k };
  const x: number = w * 0.32;
  const pw: number = w * 0.65;
  const r = range ?? { from: 0, to: AREA.heightMm };
  const midCm: number = PRINT_TOP_CM - (r.from + r.to) / 20;
  const contentCm: number = (r.to - r.from) / 10;
  if (layout === "along") {
    const shownCm: number = Math.min(19, Math.max(11, contentCm + 2.4));
    const ck: number = pw / shownCm;
    const ph: number = Math.min(h - padY * 2, THERMOS.diameterCm * ck + h * 0.16);
    // Not past the lid or the foot.
    const mid: number = Math.min(THERMOS.heightCm - shownCm / 2, Math.max(shownCm / 2, midCm));
    return { whole, close: { x, y: (h - ph) / 2, w: pw, h: ph, k: ck, fromCm: mid - shownCm / 2, toCm: mid + shownCm / 2 } };
  }
  const ph: number = h - padY * 2;
  const ck: number = Math.min((pw * 1.12) / THERMOS.diameterCm, ph / (contentCm + 1.6));
  const shownCm: number = ph / ck;
  return { whole, close: { x, y: padY, w: pw, h: ph, k: ck, fromCm: midCm - shownCm / 2, toCm: midCm + shownCm / 2 } };
}

type Design = CanvasImageSource & { width: number; height: number };

/** The design as it stands on the thermos (25 × 170): an upright one as it is, the strip along it turned 90° clockwise. */
function standing(design: Design, layout: ThermosLayout): Design {
  if (layout === "across" || design.width <= 0 || design.height <= 0) return design;
  const c = document.createElement("canvas");
  c.width = design.height;
  c.height = design.width;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(design, 0, 0);
  }
  return c;
}

/** The thermos at a scale: axis x `cx`, table at `y0`. Drawn whole; the caller clips a close-up. */
function drawBody(
  ctx: CanvasRenderingContext2D,
  at: { k: number; cx: number; y0: number },
  /** The design as it stands on it (`standing`). */
  design: Design,
  look: ThermosLook,
  /** Lying: hardly tilted, lit from what is up then. */
  lying = false,
): void {
  const TILT: number = lying ? LYING_TILT : STANDING_TILT;
  const { k, cx, y0 } = at;
  const r: number = THERMOS_RADIUS_CM * k;
  const ry: number = r * TILT;
  const Y = (cm: number): number => y0 - cm * k;
  /** A slice of the cylinder between two heights. */
  const slice = (fromCm: number, toCm: number, rad: number): void => {
    const e: number = rad * TILT;
    ctx.beginPath();
    ctx.moveTo(cx - rad, Y(toCm));
    ctx.lineTo(cx - rad, Y(fromCm));
    ctx.ellipse(cx, Y(fromCm), rad, e, 0, Math.PI, 0, true);
    ctx.lineTo(cx + rad, Y(toCm));
    ctx.ellipse(cx, Y(toCm), rad, e, 0, 0, Math.PI, false);
    ctx.closePath();
  };
  const black: string = THERMOS_BLACK_HEX;
  const inner: number = r * 0.97;
  ctx.fillStyle = black;
  slice(0, THERMOS_BODY_BOTTOM_CM + 0.2, inner);
  ctx.fill();
  slice(THERMOS_BODY_BOTTOM_CM, THERMOS_BODY_TOP_CM, r);
  ctx.fillStyle = look.bodyHex;
  ctx.fill();

  // The print on the front, bent with the wall: one column of the design per pixel.
  const bandTop: number = Y(PRINT_TOP_CM);
  const bandH: number = (AREA.heightMm / 10) * k;
  const pxPerMm: number = design.width / AREA.widthMm;
  if (design.width > 0 && design.height > 0) {
    for (let x = Math.floor(cx - r); x < Math.ceil(cx + r); x++) {
      const u0: number | null = wrapUAt((x - cx) / r, AREA.widthMm, THERMOS_RADIUS_CM * 10);
      const u1: number | null = wrapUAt((x + 1 - cx) / r, AREA.widthMm, THERMOS_RADIUS_CM * 10);
      if (u0 == null || u1 == null) continue;
      const s: number = Math.max(-1, Math.min(1, (x + 0.5 - cx) / r));
      const sw: number = Math.max(0.5, (u1 - u0) * pxPerMm);
      ctx.drawImage(design, Math.min(design.width - sw, u0 * pxPerMm), 0, sw, design.height, x, bandTop + ry * Math.sqrt(1 - s * s), 1.02, bandH);
    }
  }

  ctx.fillStyle = black;
  slice(THERMOS_BODY_TOP_CM, THERMOS_BODY_TOP_CM + THERMOS.ringCm + 0.1, inner);
  ctx.fill();
  slice(THERMOS.heightCm - THERMOS.lidCm, THERMOS.heightCm, r);
  ctx.fillStyle = look.bodyHex;
  ctx.fill();

  // Satin light across the whole cylinder: soft turns at the sides, one broad highlight.
  ctx.save();
  slice(0, THERMOS.heightCm, r);
  ctx.clip();
  const g = lying ? ctx.createLinearGradient(cx + r, 0, cx - r, 0) : ctx.createLinearGradient(cx - r, 0, cx + r, 0);
  const hi: number = look.metallic ? 0.34 : 0.22;
  g.addColorStop(0, "rgba(0,0,0,0.34)");
  g.addColorStop(0.12, "rgba(0,0,0,0.12)");
  g.addColorStop(0.3, `rgba(255,255,255,${hi})`);
  g.addColorStop(0.46, "rgba(255,255,255,0)");
  g.addColorStop(0.74, "rgba(0,0,0,0.04)");
  g.addColorStop(0.9, "rgba(0,0,0,0.17)");
  g.addColorStop(1, "rgba(0,0,0,0.36)");
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, Y(THERMOS.heightCm) - ry, 2 * r, THERMOS.heightCm * k + ry * 2);
  ctx.restore();

  // Top: the rim in the body colour, the black display with the temperature.
  const topY: number = Y(THERMOS.heightCm);
  ctx.beginPath();
  ctx.ellipse(cx, topY, r, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = look.bodyHex;
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fill();
  ctx.lineWidth = Math.max(0.5, k * 0.03);
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.stroke();
  const rd: number = (THERMOS_RADIUS_CM - THERMOS.discInsetCm) * k;
  ctx.beginPath();
  ctx.ellipse(cx, topY, rd, rd * TILT, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#0b0b0d";
  ctx.fill();
  const shown = thermosDisplay();
  ctx.save();
  ctx.translate(cx, topY);
  // The flat lid seen at the same angle as the ellipses.
  ctx.scale(k, k * TILT);
  ctx.strokeStyle = THERMOS_LED_HEX;
  for (const s of shown.strokes) {
    ctx.lineWidth = s.widthCm * 1.6;
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0);
    ctx.lineTo(s.x1, s.y1);
    ctx.stroke();
  }
  ctx.fillStyle = THERMOS_DOT_HEX;
  ctx.beginPath();
  ctx.arc(shown.dot.x, shown.dot.y, shown.dot.r * 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, b: Box, r: number): void {
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, r);
}

/** The picture of a design on a thermos (`design`: the surface as the editor draws it; `range`: where its content is). */
export function drawThermosMockup(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  design: Design,
  layout: ThermosLayout,
  range: { from: number; to: number } | null,
  look: ThermosLook,
  background: string | null = "#f3f1ee",
): void {
  const l: ThermosPictureLayout = thermosPictureLayout(layout, range, w, h);
  const print: Design = standing(design, layout);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }
  /** Soft shadow under it. */
  const shadow = (cx: number, cy: number, rx: number, ry: number): void => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const sh = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    sh.addColorStop(0, "rgba(20,20,30,0.34)");
    sh.addColorStop(1, "rgba(20,20,30,0)");
    ctx.fillStyle = sh;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  };
  const r: number = THERMOS_RADIUS_CM * l.whole.k;
  shadow(l.whole.cx + r * 0.15, l.whole.y0 + r * STANDING_TILT * 0.5, r * 1.5, r * 0.36);
  drawBody(ctx, l.whole, print, look);

  const c = l.close;
  const radius: number = w * 0.025;
  ctx.save();
  roundRect(ctx, c, radius);
  ctx.fillStyle = "#e6e4df";
  ctx.fill();
  ctx.clip();
  if (layout === "along") {
    const cy: number = c.y + c.h / 2;
    const rc: number = THERMOS_RADIUS_CM * c.k;
    shadow(c.x + c.w / 2, cy + rc, c.w * 0.75, Math.max(2, rc * 0.28));
    // Laid on its side, lid to the left.
    ctx.translate(c.x + c.toCm * c.k, cy);
    ctx.rotate(-Math.PI / 2);
    drawBody(ctx, { k: c.k, cx: 0, y0: 0 }, print, look, true);
  } else {
    // The front of the wall is lower than the axis (seen from above).
    const dip: number = THERMOS_RADIUS_CM * STANDING_TILT * c.k;
    drawBody(ctx, { k: c.k, cx: c.x + c.w / 2, y0: c.y + c.h + c.fromCm * c.k - dip }, print, look);
  }
  ctx.restore();
  ctx.lineWidth = Math.max(1, w * 0.002);
  ctx.strokeStyle = "rgba(20,33,61,0.18)";
  roundRect(ctx, c, radius);
  ctx.stroke();
  ctx.restore();
}
