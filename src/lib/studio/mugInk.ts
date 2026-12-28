import type { ShopProduct } from "@/lib/storefront/types";
import { INK_DARK, isHardToRead, isNearWhite } from "./contrast";
import { PHOTO_EDGE_SHAPE, layerBounds, rectsIntersect, type StudioKind, type StudioLayer, type StudioSurface } from "./document";

/**
 * Sublimation has no white ink (owner, 2026-12-14): what is white in the
 * design stays the mug's own colour, every other colour lies over it. On a
 * white body nothing changes; on a gold, glitter or marble one white letters
 * disappear. UV mugs (a `uvItem` product: BUKS, RADEK, AKEBIA) do print white.
 * A heat-changing mug is white under its coating: its body counts as white
 * (`magicMug.ts`). Pure.
 *
 * `StudioSurfaceSpec.whiteAs` carries the rule: the colour white comes out in.
 */
export function whiteOnMug(kind: StudioKind, product: Pick<ShopProduct, "simpleKind"> | null, bodyHex: string | null | undefined): string | undefined {
  if (kind !== "mug" || product?.simpleKind === "uvItem" || !bodyHex || isNearWhite(bodyHex)) return undefined;
  return bodyHex;
}

/** A printed colour on this body (`#rrggbb`): light goes through the ink. */
export function inkOver(hex: string, bodyHex: string): string {
  const n = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(hex) || !/^#[0-9a-f]{6}$/i.test(bodyHex)) return hex;
  const b = n(bodyHex);
  return `#${n(hex).map((v, i) => Math.round((v * b[i]!) / 255).toString(16).padStart(2, "0")).join("")}`;
}

/** The surface in the colours it is printed in on this body: for the contrast checks. */
export function surfaceOver(surface: StudioSurface, bodyHex: string): StudioSurface {
  const c = <T extends string | null | undefined>(hex: T): T => (hex ? (inkOver(hex, bodyHex) as T) : hex);
  return {
    ...surface,
    background: c(surface.background),
    layers: surface.layers.map((l): StudioLayer => {
      if (l.kind === "text") return { ...l, color: c(l.color), ...(l.stroke ? { stroke: { ...l.stroke, color: c(l.stroke.color) } } : {}) };
      if (l.kind === "shape") return { ...l, fill: c(l.fill), ...(l.stroke ? { stroke: c(l.stroke) } : {}) };
      if (l.kind === "qr") return { ...l, color: c(l.color), background: c(l.background) };
      if (l.kind === "art") return { ...l, colors: l.colors.map((x) => c(x)) };
      return l;
    }),
  };
}

/**
 * A template on such a mug: nothing on the body is left in white or in a
 * colour lost on it. White panels go (the body is there anyway), white figures
 * and texts take the dark ink; texts over the template's own dark panels stay:
 * they come out in the body colour.
 */
export function inkForSublimation(surface: StudioSurface, bodyHex: string): StudioSurface {
  if (surface.background) return surface;
  const centreIn = (a: StudioLayer, b: StudioLayer): boolean => {
    const r = layerBounds(b);
    const c = layerBounds(a);
    const [x, y] = [c.x + c.w / 2, c.y + c.h / 2];
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  };
  const lost = (hex: string): boolean => isNearWhite(hex) || isHardToRead(hex, bodyHex, 1.6);
  const shapes: StudioLayer[] = surface.layers.map((l, i) => {
    if (l.kind === "qr") return { ...l, background: null, ...(isHardToRead(l.color, bodyHex) ? { color: INK_DARK } : {}) };
    if (l.kind !== "shape" || l.name === PHOTO_EDGE_SHAPE || (l.opacity ?? 1) < 0.6) return l;
    const stroke = l.stroke && lost(l.stroke) ? { stroke: INK_DARK } : {};
    if (!l.fill || !isNearWhite(l.fill)) return { ...l, ...stroke, ...(l.fill && isHardToRead(l.fill, bodyHex, 1.25) ? { fill: INK_DARK } : {}) };
    const panel: boolean = surface.layers.slice(i + 1).some((x) => centreIn(x, l));
    return { ...l, ...stroke, fill: panel ? null : INK_DARK };
  });
  const inked = new Set<StudioLayer>();
  const layers: StudioLayer[] = shapes.map((l, i) => {
    if (l.kind !== "text") return l;
    const onFigure: boolean = shapes.slice(0, i).some((x) => (x.kind === "shape" && x.fill != null && (x.opacity ?? 1) >= 0.4 && centreIn(l, x)) || (x.kind === "image" && centreIn(l, x)));
    if (onFigure || !(isNearWhite(l.color) || isHardToRead(l.color, bodyHex))) return l;
    const t: StudioLayer = { ...l, color: INK_DARK };
    inked.add(t);
    return t;
  });
  // A dark figure partly behind a text that turned dark (a coffee bean): pale, so the letters read over it.
  return {
    ...surface,
    layers: layers.map((l) =>
      l.kind === "shape" && l.fill && l.name !== PHOTO_EDGE_SHAPE && isHardToRead(INK_DARK, l.fill) && [...inked].some((t) => rectsIntersect(layerBounds(t), layerBounds(l))) ? { ...l, opacity: 0.25 } : l,
    ),
  };
}

/** Colours to offer for this surface: without the white ones where they are not printed. */
export function printableColors(colors: readonly string[], spec: { whiteAs?: string }): readonly string[] {
  return spec.whiteAs ? colors.filter((c) => !isNearWhite(c)) : colors;
}
