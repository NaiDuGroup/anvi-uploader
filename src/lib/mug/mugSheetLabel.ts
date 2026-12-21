"use strict";

/**
 * Label tab («хвостик») on every mug transfer of the workshop A4 sheets
 * (owner, 2026-12-20). After printing, pressing and cutting a pile of pooled
 * transfers nobody knew which transfer goes on which mug blank and on whose
 * pickup shelf the finished mug goes. Each cut box now carries a small tab
 * OUTSIDE the cut box (so it never touches the mug) that says whom it is for
 * and which mug:
 *
 *   ┌──────────────────────────────┐
 *   │ [фото] DEALER NAME           │  big line: dealer company, or «#11741 Иван»
 *   │        Кружка 330 мл  2 из 3 │  mug name + copy of the line
 *   │        #11741.2              │  order.line
 *   ├ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─┤  dashed: cut the tab off here before pressing
 *   │                              │
 *   │          cut box             │
 *
 * The tab is drawn with the same thin outline as the cut box, so the box and
 * its tab are cut out as one piece; the dashed line on their common edge says
 * where to cut the tab off.
 *
 * Placement: above the box (the seam end) when the sheet has room there —
 * the standard 21 x 9.6 sheet and mixed sheets; else a thin vertical tab on
 * the side strip (the 17 x 7 sheet, four boxes stacked with 1.5 mm left top
 * and bottom). The number of boxes and the print geometry never change.
 *
 * Mirroring: our sheets are never mirrored by us, but the Epson driver flips
 * the WHOLE page horizontally at print time (owner confirmed 2026-12-20). The
 * tab content is therefore drawn flipped around the tab's own centre, so it
 * reads correctly on the paper. Positions need no change: the boxes flip
 * together with their tabs.
 */

import type { MugSheetPlacement } from "./composeMugSheetPng";

// ─── Constants ──────────────────────────────────────────────────────────────

/**
 * Draw the tab content mirrored (flipped left↔right around the tab centre).
 * true because the Epson sublimation driver mirrors the whole page when it
 * prints: our pre-mirrored text comes out readable on the paper. Set to false
 * if the driver's mirror is ever switched off.
 */
export const MUG_LABEL_PREMIRROR = true;

/** Height of a tab above (or below) the box. */
export const MUG_LABEL_TOP_TAB_MM = 12;
/** Where 12 mm does not fit, a lower tab down to this height (the words shrink with it). */
export const MUG_LABEL_TOP_TAB_MIN_MM = 7;
/** Keep a tab at least this far from the paper edge (top tabs). */
export const MUG_LABEL_EDGE_MIN_MM = 3;
/**
 * Side tabs (17 x 7 sheet): distance kept to the paper edge. Its strip is only
 * 5 mm; 1.5 mm is what the same sheet already leaves above and below its boxes.
 */
export const MUG_LABEL_SIDE_EDGE_CLEARANCE_MM = 1.5;
/**
 * Last resort on a side strip too narrow for the normal clearance (print
 * sizes 17.5–18 cm wide, none in the catalog today): go this close to the
 * paper edge rather than leave the transfer without a tab.
 */
export const MUG_LABEL_SIDE_EDGE_CLEARANCE_MIN_MM = 0.5;
/** …and accept a side tab this thin then. */
export const MUG_LABEL_MIN_TAB_LAST_RESORT_MM = 1.5;
/** A side tab never gets wider than this. */
export const MUG_LABEL_SIDE_TAB_MAX_MM = 8;
/** Narrower than this a tab is not drawn at all. */
export const MUG_LABEL_MIN_TAB_MM = 2;
/** Mug photo on a top tab: a square this big, if the tab has room for it. */
export const MUG_LABEL_PHOTO_MM = 10;
/** A photo that has not arrived by then is left out (the tab is drawn without it). */
export const MUG_LABEL_PHOTO_TIMEOUT_MS = 8000;

/** System sans fonts with Cyrillic (Windows / macOS / Linux), loaded with the OS: no font loading race. */
export const MUG_LABEL_FONT_FAMILY = 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", "DejaVu Sans", sans-serif';

/** Dashed «cut here» line between box and tab: 2 mm dash, 1.5 mm gap. */
export const MUG_LABEL_DASH_MM: readonly [number, number] = [2, 1.5];
/** Same hairline as the cut box outline. */
const OUTLINE_PX = 1;
const DASH_LINE_PX = 2;
const INK = "#000000";
const PAPER = "#ffffff";

// ─── Label text ─────────────────────────────────────────────────────────────

/** What a tab says (plus the photo, which the caller loads). */
export interface MugLabelText {
  /** Big line: dealer company, or «#11741 Иван» for a retail order. */
  title: string;
  /** Short mug name («Кружка белая 330 мл»). */
  mugName: string;
  /** «2 из 3»: this print among all prints of its order line. */
  copy: string;
  /** «#11741.2»: order number . line number. */
  ref: string;
}

/** Content drawn on one tab. */
export interface MugSheetTabContent extends MugLabelText {
  /** Mug blank photo, already decoded; absent / null = no photo. */
  photo?: ImageBitmap | HTMLImageElement | null;
}

/** Facts of a print the tab is built from (all from the board line). */
export interface MugLabelSource {
  orderNumber: number;
  /** 1-based line of the order. */
  lineIndex: number;
  clientName: string | null;
  isDealerOrder: boolean;
  /** Dealer company / name (`StudioCustomer`); only set for dealer orders. */
  dealerName?: string | null;
  /** Mug name from the snapshot (ru). */
  mugName: string;
  /** 1-based print of the line (files × copies, board order). */
  copyIndex: number;
  copyTotal: number;
}

const squash = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();

/** The words on a tab. Pure. */
export function mugLabelText(src: MugLabelSource): MugLabelText {
  const client = squash(src.clientName);
  const dealer = squash(src.dealerName);
  const title = src.isDealerOrder
    ? (dealer || client || "Дилер").toLocaleUpperCase("ru")
    : squash(`#${src.orderNumber} ${client}`);
  const total = Math.max(1, src.copyTotal);
  const index = Math.min(Math.max(1, src.copyIndex), total);
  return {
    title,
    mugName: squash(src.mugName) || "Кружка",
    copy: `${index} из ${total}`,
    ref: `#${src.orderNumber}.${src.lineIndex}`,
  };
}

/**
 * `text` as is when it fits `maxWidth`, else cut with «…» to the longest start
 * that fits (empty when not even «…» fits). `measure` is the canvas
 * `measureText(...).width` in the font the text is drawn with. Pure.
 */
export function fitTextToWidth(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text;
  const ellipsis = "…";
  if (measure(ellipsis) > maxWidth) return "";
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(text.slice(0, mid).trimEnd() + ellipsis) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? ellipsis : text.slice(0, lo).trimEnd() + ellipsis;
}

/** «… 330 мл» at the end of a mug name: the size says most, so it is kept when the name is cut. */
const VOLUME_TAIL = /^(.*\S)(\s+\d+(?:[.,]\d+)?\s*(?:мл|ml|л|l|oz))$/i;

/**
 * Like {@link fitTextToWidth} for a mug name, but a trailing volume
 * («180 мл») stays: «Маленькая белая… 180 мл». Pure.
 */
export function fitMugNameToWidth(name: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(name) <= maxWidth) return name;
  const m = VOLUME_TAIL.exec(name);
  if (m) {
    const tail = m[2]!;
    const head = fitTextToWidth(m[1]!, maxWidth - measure(tail), measure);
    if (head && head !== "…") return head + tail;
  }
  return fitTextToWidth(name, maxWidth, measure);
}

/**
 * One line for a thin side tab: «TITLE · mug · 2 из 3 · #11741.2». Whom it is
 * for matters most, then the copy and the order line; so the mug name is
 * shortened first, then dropped, and only then the title is shortened.
 * Returns the title part and the rest separately (drawn in two weights). Pure.
 */
export function mugSideTabLine(
  label: MugLabelText,
  maxWidth: number,
  measureTitle: (s: string) => number,
  measureRest: (s: string) => number,
): { title: string; rest: string } {
  const sep = " · ";
  const tail = `${sep}${label.copy}${sep}${label.ref}`;
  const titleW = measureTitle(label.title);
  const full = `${sep}${label.mugName}${tail}`;
  if (titleW + measureRest(full) <= maxWidth) return { title: label.title, rest: full };
  const roomMug = maxWidth - titleW - measureRest(sep) - measureRest(tail);
  if (roomMug >= measureRest("Кружка…")) {
    return { title: label.title, rest: `${sep}${fitMugNameToWidth(label.mugName, roomMug, measureRest)}${tail}` };
  }
  const roomTitle = Math.max(0, maxWidth - measureRest(tail));
  return { title: fitTextToWidth(label.title, roomTitle, measureTitle), rest: tail };
}

// ─── Geometry ───────────────────────────────────────────────────────────────

/** Where a box's tab goes, in sheet pixels. */
export interface MugLabelTab {
  /**
   * "top" / "bottom": above / below the box, text across; "left" / "right":
   * side strip, text along the box.
   */
  side: "top" | "bottom" | "left" | "right";
  x: number;
  y: number;
  width: number;
  height: number;
}

export const mmToPx = (mm: number, dpi: number): number => Math.round((mm / 25.4) * dpi);

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a0: number, a1: number, b0: number, b1: number): boolean => a0 < b1 && b0 < a1;

type Dir = "top" | "bottom" | "left" | "right";

/**
 * Free room next to `box` in one direction: up to the nearest obstacle (a cut
 * box or a tab already placed) less the gap, or up to the paper edge less
 * `edgeClear`.
 */
function roomTowards(box: Rect, dir: Dir, obstacles: readonly Rect[], sheetW: number, sheetH: number, gap: number, edgeClear: number): number {
  const across = (o: Rect) =>
    dir === "top" || dir === "bottom"
      ? overlaps(o.x, o.x + o.width, box.x, box.x + box.width)
      : overlaps(o.y, o.y + o.height, box.y, box.y + box.height);
  const hits = obstacles.filter((o) => o !== box && across(o));
  switch (dir) {
    case "top": {
      const at = hits.filter((o) => o.y + o.height <= box.y).map((o) => o.y + o.height);
      return at.length ? box.y - Math.max(...at) - gap : box.y - edgeClear;
    }
    case "bottom": {
      const end = box.y + box.height;
      const at = hits.filter((o) => o.y >= end).map((o) => o.y);
      return at.length ? Math.min(...at) - end - gap : sheetH - end - edgeClear;
    }
    case "left": {
      const at = hits.filter((o) => o.x + o.width <= box.x).map((o) => o.x + o.width);
      return at.length ? box.x - Math.max(...at) - gap : box.x - edgeClear;
    }
    case "right": {
      const end = box.x + box.width;
      const at = hits.filter((o) => o.x >= end).map((o) => o.x);
      return at.length ? Math.min(...at) - end - gap : sheetW - end - edgeClear;
    }
  }
}

function tabOn(box: Rect, side: Dir, size: number): MugLabelTab {
  switch (side) {
    case "top":
      return { side, x: box.x, y: box.y - size, width: box.width, height: size };
    case "bottom":
      return { side, x: box.x, y: box.y + box.height, width: box.width, height: size };
    case "left":
      return { side, x: box.x - size, y: box.y, width: size, height: box.height };
    case "right":
      return { side, x: box.x + box.width, y: box.y, width: size, height: box.height };
  }
}

/**
 * The tab of every box on the sheet (one per slot, same order). Tried in this
 * order, each against the cut boxes and the tabs already placed:
 *
 *   1. a full 12 mm tab above the box (the seam end of a turned box), then below;
 *   2. a thin tab on the side strip, 2–8 mm (the 17 x 7 sheet: 3.5 mm);
 *   3. a lower tab above / below, down to 7 mm (the words shrink with it);
 *   4. a side tab down to 1.5 mm, 0.5 mm from the paper edge (last resort).
 *
 * null only where none fits (no catalog size today, see the tests): the batch
 * then says how many transfers went without a tab (`mugUnlabeledCount`).
 * Pure: depends on the placement only, so the sheet and the PDF overlay use
 * the very same rectangles.
 */
export function mugLabelTabs(placement: Pick<MugSheetPlacement, "dpi" | "sheetWidthPx" | "sheetHeightPx" | "gapPx" | "slots">): (MugLabelTab | null)[] {
  const { dpi, sheetWidthPx: W, sheetHeightPx: H, gapPx } = placement;
  const boxes: Rect[] = placement.slots.map((s) => ({ x: s.cutXPx, y: s.cutYPx, width: s.cutWidthPx, height: s.cutHeightPx }));
  const topH = mmToPx(MUG_LABEL_TOP_TAB_MM, dpi);
  const topMin = mmToPx(MUG_LABEL_TOP_TAB_MIN_MM, dpi);
  const edgeMin = mmToPx(MUG_LABEL_EDGE_MIN_MM, dpi);
  const sideClear = mmToPx(MUG_LABEL_SIDE_EDGE_CLEARANCE_MM, dpi);
  const sideMax = mmToPx(MUG_LABEL_SIDE_TAB_MAX_MM, dpi);
  const minTab = mmToPx(MUG_LABEL_MIN_TAB_MM, dpi);
  const sideClearLast = mmToPx(MUG_LABEL_SIDE_EDGE_CLEARANCE_MIN_MM, dpi);
  const minTabLast = mmToPx(MUG_LABEL_MIN_TAB_LAST_RESORT_MM, dpi);

  const placed: MugLabelTab[] = [];
  return boxes.map((box) => {
    const obstacles = [...boxes, ...placed];
    const room = (dir: Dir, clear = sideClear) =>
      roomTowards(box, dir, obstacles, W, H, gapPx, dir === "left" || dir === "right" ? clear : edgeMin);
    const pick = (): MugLabelTab | null => {
      for (const dir of ["top", "bottom"] as const) if (room(dir) >= topH) return tabOn(box, dir, topH);
      const left = room("left");
      const right = room("right");
      const side = left >= right ? "left" : "right";
      const width = Math.min(sideMax, Math.max(left, right));
      if (width >= minTab) return tabOn(box, side, width);
      const up = room("top");
      const down = room("bottom");
      const best = up >= down ? "top" : "bottom";
      if (Math.max(up, down) >= topMin) return tabOn(box, best, Math.max(up, down));
      const lastLeft = room("left", sideClearLast);
      const lastRight = room("right", sideClearLast);
      const lastWidth = Math.min(sideMax, Math.max(lastLeft, lastRight));
      if (lastWidth >= minTabLast) return tabOn(box, lastLeft >= lastRight ? "left" : "right", lastWidth);
      return null;
    };
    const tab = pick();
    if (tab) placed.push(tab);
    return tab;
  });
}

/** Prints that should carry a tab but got none (no room on their sheet). */
export function mugUnlabeledCount(tabs: readonly (MugLabelTab | null)[], labels: readonly unknown[]): number {
  return labels.reduce<number>((n, label, i) => n + (label != null && !tabs[i] ? 1 : 0), 0);
}

/** Box and tab together: what the cutter cuts out as one piece. */
export function mugBoxWithTabRect(box: Rect, tab: MugLabelTab): Rect {
  const x = Math.min(box.x, tab.x);
  const y = Math.min(box.y, tab.y);
  return {
    x,
    y,
    width: Math.max(box.x + box.width, tab.x + tab.width) - x,
    height: Math.max(box.y + box.height, tab.y + tab.height) - y,
  };
}

// ─── Drawing ────────────────────────────────────────────────────────────────

/**
 * Outline around box + tab (one piece for the cutter) and the dashed line on
 * their common edge («cut the tab off here before pressing»). Replaces the
 * plain box outline of a box that has a tab.
 */
export function drawMugBoxWithTabOutline(ctx: CanvasRenderingContext2D, box: Rect, tab: MugLabelTab, dpi: number): void {
  const all = mugBoxWithTabRect(box, tab);
  const half = OUTLINE_PX / 2;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = OUTLINE_PX;
  ctx.setLineDash([]);
  ctx.strokeRect(all.x + half, all.y + half, all.width - OUTLINE_PX, all.height - OUTLINE_PX);

  // Dashed line on the box side of the common edge (inside the box's trim allowance).
  ctx.lineWidth = DASH_LINE_PX;
  ctx.setLineDash(MUG_LABEL_DASH_MM.map((mm) => mmToPx(mm, dpi)));
  ctx.beginPath();
  const d = DASH_LINE_PX / 2;
  if (tab.side === "top") {
    ctx.moveTo(box.x, box.y + d);
    ctx.lineTo(box.x + box.width, box.y + d);
  } else if (tab.side === "bottom") {
    ctx.moveTo(box.x, box.y + box.height - d);
    ctx.lineTo(box.x + box.width, box.y + box.height - d);
  } else {
    const x = tab.side === "left" ? box.x + d : box.x + box.width - d;
    ctx.moveTo(x, box.y);
    ctx.lineTo(x, box.y + box.height);
  }
  ctx.stroke();
  ctx.restore();
}

const font = (weight: "bold" | "normal", px: number): string => `${weight} ${Math.max(1, Math.round(px))}px ${MUG_LABEL_FONT_FAMILY}`;

/**
 * Draw the tab's words (and photo) in sheet coordinates. `origin` shifts the
 * drawing, for a canvas that holds only this tab (`origin` = the tab's corner).
 * Mirrored per {@link MUG_LABEL_PREMIRROR}.
 */
export function drawMugLabelTabContent(
  ctx: CanvasRenderingContext2D,
  tab: MugLabelTab,
  content: MugSheetTabContent,
  dpi: number,
  origin: { x: number; y: number } = { x: 0, y: 0 },
): void {
  const mm = (v: number) => (v / 25.4) * dpi;
  ctx.save();
  ctx.translate(-origin.x, -origin.y);
  ctx.beginPath();
  ctx.rect(tab.x, tab.y, tab.width, tab.height);
  ctx.clip();
  if (MUG_LABEL_PREMIRROR) {
    // Flip left↔right around the tab's own centre: x → 2·x0 + w − x.
    ctx.translate(2 * tab.x + tab.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.fillStyle = INK;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  if (tab.side === "top" || tab.side === "bottom") {
    // Local frame = the tab rectangle, text across.
    ctx.translate(tab.x, tab.y);
    const w = tab.width;
    const h = tab.height;
    const k = h / mm(MUG_LABEL_TOP_TAB_MM); // scale if the tab is ever another height
    const pad = mm(1) * k;
    let textX = pad + mm(0.8);
    const photo = content.photo;
    const photoSide = Math.min(mm(MUG_LABEL_PHOTO_MM) * k, h - 2 * pad);
    if (photo && photo.width > 0 && photo.height > 0 && w > photoSide * 4) {
      const s = Math.min(photoSide / photo.width, photoSide / photo.height);
      const dw = photo.width * s;
      const dh = photo.height * s;
      ctx.fillStyle = PAPER;
      ctx.fillRect(pad, (h - photoSide) / 2, photoSide, photoSide);
      ctx.drawImage(photo, pad + (photoSide - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.fillStyle = INK;
      textX = pad + photoSide + mm(1.5) * k;
    }
    const maxW = w - textX - mm(1.5) * k;

    const titlePx = mm(3.8) * k;
    ctx.font = font("bold", titlePx);
    ctx.fillText(fitTextToWidth(content.title, maxW, (s) => ctx.measureText(s).width), textX, mm(4.4) * k);

    const rowPx = mm(2.7) * k;
    ctx.font = font("bold", rowPx);
    const copy = `  ${content.copy}`;
    const copyW = ctx.measureText(copy).width;
    ctx.font = font("normal", rowPx);
    const mugName = fitMugNameToWidth(content.mugName, Math.max(0, maxW - copyW), (s) => ctx.measureText(s).width);
    const baseline2 = mm(7.9) * k;
    ctx.fillText(mugName, textX, baseline2);
    const mugW = ctx.measureText(mugName).width;
    ctx.font = font("bold", rowPx);
    ctx.fillText(copy, textX + mugW, baseline2);

    ctx.font = font("normal", mm(2.2) * k);
    ctx.fillText(fitTextToWidth(content.ref, maxW, (s) => ctx.measureText(s).width), textX, mm(10.6) * k);
  } else {
    // Local frame: x runs up the tab (bottom → top), y across it (to the right
    // on the sheet). On the paper, after the driver's flip, the line reads
    // bottom to top with the letter tops facing left: towards the box for the
    // 17 x 7 sheet, whose tabs are drawn left of the boxes and land right of them.
    const length = tab.height;
    const thick = tab.width;
    ctx.translate(tab.x, tab.y + tab.height);
    ctx.rotate(-Math.PI / 2);
    const px = thick * 0.62;
    const padAlong = mm(2);
    const maxW = length - 2 * padAlong;
    ctx.font = font("bold", px);
    const measureTitle = (s: string) => ctx.measureText(s).width;
    const titleCtxFont = ctx.font;
    const restFont = font("normal", px);
    const measureRest = (s: string) => {
      ctx.font = restFont;
      const v = ctx.measureText(s).width;
      ctx.font = titleCtxFont;
      return v;
    };
    const line = mugSideTabLine(content, maxW, measureTitle, measureRest);
    const baseline = thick / 2 + px * 0.36;
    ctx.font = titleCtxFont;
    ctx.fillText(line.title, padAlong, baseline);
    const titleW = ctx.measureText(line.title).width;
    ctx.font = restFont;
    ctx.fillText(line.title ? line.rest : line.rest.replace(/^ · /, ""), padAlong + titleW, baseline);
  }
  ctx.restore();
}

/** A picture laid over the sheet in the PDF, in sheet pixels. */
export interface MugSheetOverlay {
  png: Uint8Array;
  xPx: number;
  yPx: number;
  widthPx: number;
  heightPx: number;
}

/** Tab content PNGs stay this far inside the tab, clear of its outline. */
export const MUG_LABEL_OVERLAY_INSET_PX = 2;

/**
 * The tab content alone as an opaque PNG (white paper, words, photo), a hair
 * smaller than the tab so the outline drawn on the sheet stays visible: laid
 * over the sheet in the PDF, so copies of one design still share one big
 * sheet image there. The words never come near the tab edge (≥ 1 mm padding).
 */
export async function renderMugLabelTabPng(tab: MugLabelTab, content: MugSheetTabContent, dpi: number): Promise<MugSheetOverlay> {
  const inset = MUG_LABEL_OVERLAY_INSET_PX;
  const xPx = tab.x + inset;
  const yPx = tab.y + inset;
  const widthPx = Math.max(1, tab.width - 2 * inset);
  const heightPx = Math.max(1, tab.height - 2 * inset);
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("2D canvas context is unavailable");
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  drawMugLabelTabContent(ctx, tab, content, dpi, { x: xPx, y: yPx });
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas.toBlob returned null"))), "image/png"),
  );
  return { png: new Uint8Array(await blob.arrayBuffer()), xPx, yPx, widthPx, heightPx };
}

/**
 * Decode a mug photo for a tab: same-origin proxy URL or a CDN URL. Any
 * failure (no URL, 404, CORS, not a picture, no answer in 8 s) gives null — a tab without a
 * photo, never a failed batch. Read through `fetch` + `createImageBitmap`, so
 * a cross-origin picture can never taint the sheet canvas.
 */
export async function loadMugLabelPhoto(
  url: string | null | undefined,
  timeoutMs: number = MUG_LABEL_PHOTO_TIMEOUT_MS,
): Promise<ImageBitmap | null> {
  if (!url || typeof createImageBitmap !== "function") return null;
  try {
    // A hanging proxy must not stall the batch: give up and draw no photo.
    const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
    const res = await fetch(url, { credentials: "same-origin", signal });
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}
