import { PALETTE_MIN_DISTANCE, colorDistance } from "@/lib/editor/editorPalette";
import { contrastRatio, relativeLuminance } from "./contrast";
import type { StudioImageLayer } from "./document";
import { inkOver } from "./mugInk";
import { orientedSize, photoEditKey } from "./photoEdit";
import { drawLayerLocal, type StudioRenderAssets } from "./render";

/**
 * Can a cut-out logo be seen on the colour under it? A dark logo on the black
 * thermos (or a white one on the white mug) prints and disappears. Works on a
 * small copy of the picture, with the customer's adjustments.
 */

/** Pixels at least this opaque are printed as ink one sees. */
const VISIBLE_ALPHA = 128;
/** Share of clear pixels from which a picture is a cut-out, not a photo with soft corners. */
const CUT_OUT_SHARE = 0.05;
/** Below this WCAG ratio a logo pixel does not stand out from the body. */
const LOST_RATIO = 1.6;
/**
 * A dark ink on a dark body (navy on red or black, dark green on red) reads as
 * one dark patch well above that, whatever the hues. Only dark on dark: with
 * the same ratio a mid-tone (blue on red) or a gold on white still shows.
 */
const LOST_DARK_RATIO = 2.5;
const DARK_INK_LUMINANCE = 0.1;
const DARK_BODY_LUMINANCE = 0.18;
const SIDE_PX = 64;

export interface LogoPixels {
  /** Visible colours with how many pixels have them (quantised, so a flat logo is a handful). */
  colors: { hex: string; n: number }[];
  visible: number;
}

/** The visible colours of a cut-out picture; null for an opaque one (its own background carries it). Pure. */
export function logoPixels(rgba: ArrayLike<number>): LogoPixels | null {
  const total: number = rgba.length / 4;
  const count = new Map<string, number>();
  let visible = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < VISIBLE_ALPHA) continue;
    visible++;
    const q = (v: number): string => Math.min(255, Math.round(v / 17) * 17).toString(16).padStart(2, "0");
    const hex = `#${q(rgba[i]!)}${q(rgba[i + 1]!)}${q(rgba[i + 2]!)}`;
    count.set(hex, (count.get(hex) ?? 0) + 1);
  }
  if (visible === 0 || total === 0 || 1 - visible / total < CUT_OUT_SHARE) return null;
  return { colors: [...count].map(([hex, n]) => ({ hex, n })), visible };
}

function isLost(hex: string, under: string): boolean {
  const ratio: number | null = contrastRatio(hex, under);
  if (ratio == null) return false;
  // Same lightness in another hue (red on green) still shows: both must be close.
  if (ratio < LOST_RATIO && colorDistance(hex, under) < PALETTE_MIN_DISTANCE * 2) return true;
  return ratio < LOST_DARK_RATIO && relativeLuminance(hex)! < DARK_INK_LUMINANCE && relativeLuminance(under)! < DARK_BODY_LUMINANCE;
}

/** Share of the visible pixels that cannot be told from `under`. Pure. */
export function logoLostShare(p: LogoPixels, under: string): number {
  let lost = 0;
  for (const c of p.colors) if (isLost(c.hex, under)) lost += c.n;
  return lost / p.visible;
}

const cache = new WeakMap<object, Map<string, LogoPixels | null>>();

/** `imageLostShare` of the quality check, from the editor's pictures (browser only). */
export function studioLogoSampler(assets: StudioRenderAssets, /** Sublimation on this body: the picture's white is the body. */ whiteAs?: string): ((layer: StudioImageLayer, under: string) => number | null) | null {
  if (typeof document === "undefined") return null;
  return (layer, under) => {
    const raw = layer.src ? assets.image(layer) : null;
    if (!layer.src || !raw) return null;
    const key: string = layer.src.edit ? photoEditKey(layer.src.edit) : "";
    let byEdit = cache.get(raw as object);
    if (!byEdit) cache.set(raw as object, (byEdit = new Map()));
    let pixels: LogoPixels | null | undefined = byEdit.get(key);
    if (pixels === undefined) {
      try {
        const n = orientedSize(layer.src);
        const k: number = SIDE_PX / Math.max(n.w, n.h);
        const w: number = Math.max(1, Math.round(n.w * k));
        const h: number = Math.max(1, Math.round(n.h * k));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        // The whole picture alone: its box, mask and frame say nothing about its transparency.
        drawLayerLocal(ctx, { ...layer, x: 0, y: 0, w, h, rotation: 0, mask: "rect", frame: undefined, opacity: undefined, crop: { zoom: 1, ox: 0, oy: 0 } }, assets, { pxPerMm: 1 });
        pixels = logoPixels(ctx.getImageData(0, 0, w, h).data);
      } catch {
        pixels = null;
      }
      byEdit.set(key, pixels);
    }
    if (!pixels) return null;
    return logoLostShare(whiteAs ? { ...pixels, colors: pixels.colors.map((c) => ({ ...c, hex: inkOver(c.hex, whiteAs) })) } : pixels, under);
  };
}
