import { beforeAll, describe, expect, it } from "vitest";
import { Path2D as NapiPath2D, createCanvas, type Canvas } from "@napi-rs/canvas";
import { buildNotebookTemplates, type NotebookTemplate } from "@/lib/notebook/templates";
import { renderNotebookLayout, renderNotebookThumbnail } from "@/lib/notebook/canvasRenderer";
import { buildMugTemplates, type MugTemplate } from "@/lib/mug/templates";
import { renderMugLayout, renderThumbnail as renderMugThumbnail } from "@/lib/mug/canvasRenderer";
import { buildPenTemplates, type PenTemplate } from "@/lib/pen/templates";
import { renderPenLayout, renderThumbnail as renderPenThumbnail } from "@/lib/pen/canvasRenderer";
import { drawLayerLocal, type StudioRenderAssets } from "@/lib/studio/render";
import type { StudioImageLayer } from "@/lib/studio/document";
import { allPhotoSlotsEmpty, centerTextSlot } from "./canvasPrimitives";

/**
 * Order #11437: a client picked a photo template and uploaded no photo; the
 * print file got a grey «Photo 1» box. An empty slot must stay blank in the
 * preview / 3D texture / print file; only template-picker thumbnails show the
 * placeholder. With no photo at all the caption is centred.
 */

beforeAll(() => {
  (globalThis as { Path2D?: unknown }).Path2D ??= NapiPath2D;
});

const BG = "#ff00ff";
const BG_RGB = [255, 0, 255] as const;
const PLACEHOLDER_RGB = [229, 231, 235] as const; // #e5e7eb
const RED_RGB = [255, 0, 0] as const;

interface FillTextCall {
  text: string;
  x: number;
  y: number;
  align: string;
  baseline: string;
}

/** A node canvas whose `fillText` calls are recorded. */
function spyCanvas(): { canvas: HTMLCanvasElement; raw: Canvas; calls: FillTextCall[] } {
  const raw = createCanvas(10, 10);
  const ctx = raw.getContext("2d");
  const calls: FillTextCall[] = [];
  const orig = ctx.fillText.bind(ctx);
  (ctx as unknown as { fillText: (t: string, x: number, y: number, m?: number) => void }).fillText = (t, x, y, m) => {
    calls.push({ text: t, x, y, align: ctx.textAlign, baseline: ctx.textBaseline });
    if (m === undefined) orig(t, x, y);
    else orig(t, x, y, m);
  };
  return { canvas: raw as unknown as HTMLCanvasElement, raw, calls };
}

function redPhoto(w = 64, h = 48): HTMLImageElement {
  const c = createCanvas(w, h);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, w, h);
  return c as unknown as HTMLImageElement;
}

function pixel(raw: Canvas, x: number, y: number): number[] {
  const d = raw.getContext("2d").getImageData(Math.round(x), Math.round(y), 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}

function countRgb(raw: Canvas, rgb: readonly number[]): number {
  const d = raw.getContext("2d").getImageData(0, 0, raw.width, raw.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 255 && d[i] === rgb[0] && d[i + 1] === rgb[1] && d[i + 2] === rgb[2]) n++;
  }
  return n;
}

/** Opaque pixels that are not the background colour. */
function countNonBackground(raw: Canvas): number {
  const d = raw.getContext("2d").getImageData(0, 0, raw.width, raw.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue; // rounded notebook corners
    if (d[i] !== BG_RGB[0] || d[i + 1] !== BG_RGB[1] || d[i + 2] !== BG_RGB[2]) n++;
  }
  return n;
}

const photoLabels = (calls: FillTextCall[]) => calls.filter((c) => /^Photo \d+$/.test(c.text));
const slotCentre = (s: { x: number; y: number; width: number; height: number }) => ({
  x: s.x + s.width / 2,
  // A quarter down so a thumbnail's centred «Photo N» label isn't sampled.
  y: s.y + s.height / 4,
});

// Smaller-than-print canvases keep the suite fast; geometry scales with them.
const NOTEBOOK = buildNotebookTemplates(620, 874);
const MUG = buildMugTemplates(1240, 500);
const PEN = buildPenTemplates();

const nb = (id: string): NotebookTemplate => NOTEBOOK.find((t) => t.id === id)!;
const mug = (id: string): MugTemplate => MUG.find((t) => t.id === id)!;
const pen = (id: string): PenTemplate => PEN.find((t) => t.id === id)!;

const common = { fontFamily: "sans-serif", textColor: "#000000", backgroundColor: BG };

describe("allPhotoSlotsEmpty / centerTextSlot", () => {
  it("is true only when there are slots and none is filled", () => {
    expect(allPhotoSlotsEmpty(0, [])).toBe(false);
    expect(allPhotoSlotsEmpty(2, [])).toBe(true);
    expect(allPhotoSlotsEmpty(2, [undefined, undefined])).toBe(true);
    expect(allPhotoSlotsEmpty(2, [undefined, {}])).toBe(false);
    expect(allPhotoSlotsEmpty(1, [{}])).toBe(false);
  });

  it("moves only the requested axis and keeps the size", () => {
    const s = { x: 10, y: 20, width: 100, height: 40, align: "left" as CanvasTextAlign, baseline: "top" as CanvasTextBaseline };
    expect(centerTextSlot(s, 400, 300, { horizontal: false, vertical: true })).toEqual({ ...s, y: 150, baseline: "middle" });
    expect(centerTextSlot(s, 400, 300, { horizontal: true, vertical: false })).toEqual({ ...s, x: 200, align: "center" });
  });
});

describe("notebook renderer: empty photo slots", () => {
  const withSlots = NOTEBOOK.filter((t) => t.photoSlots.length > 0);

  it.each(withSlots.map((t) => [t.id, t] as const))("%s: no photo + no text → only background (hearts aside), no «Photo N»", (_id, template) => {
    const { canvas, raw, calls } = spyCanvas();
    renderNotebookLayout(canvas, { template, photos: [], text: "", ...common });
    expect(photoLabels(calls)).toEqual([]);
    expect(countRgb(raw, PLACEHOLDER_RGB)).toBe(0);
    // Heart accents are template decoration, not part of a photo slot.
    const heartAccents = template.decorations?.some((d) => d.kind === "heart") ?? false;
    if (!heartAccents) expect(countNonBackground(raw)).toBe(0);
  });

  it.each(withSlots.map((t) => [t.id, t] as const))("%s: thumbnail still shows the placeholder", (_id, template) => {
    const { canvas, raw, calls } = spyCanvas();
    renderNotebookThumbnail(canvas, template);
    expect(photoLabels(calls).map((c) => c.text)).toEqual(template.photoSlots.map((_, i) => `Photo ${i + 1}`));
    expect(countRgb(raw, PLACEHOLDER_RGB)).toBeGreaterThan(0);
  });

  it("no photo: caption block is centred vertically (single line)", () => {
    const template = nb("classic");
    const { canvas, calls } = spyCanvas();
    renderNotebookLayout(canvas, { template, photos: [], text: "Hi", ...common });
    expect(calls).toHaveLength(1);
    expect(calls[0].y).toBeCloseTo(template.canvasHeight / 2, 5);
    expect(calls[0].x).toBe(template.textSlot.x);
    expect(calls[0].align).toBe("center");
    expect(calls[0].y).not.toBeCloseTo(template.textSlot.y, 0);
  });

  it("no photo: a multi-line caption is centred as a block", () => {
    const template = nb("photo_text_photo");
    const { canvas, calls } = spyCanvas();
    const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    renderNotebookLayout(canvas, { template, photos: [], text: words, ...common });
    expect(calls.length).toBeGreaterThan(1);
    const mid = (calls[0].y + calls[calls.length - 1].y) / 2;
    expect(mid).toBeCloseTo(template.canvasHeight / 2, 5);
  });

  it("partial photos: only the filled slot is drawn, the layout is unchanged", () => {
    const template = nb("classic");
    const { canvas, raw, calls } = spyCanvas();
    renderNotebookLayout(canvas, { template, photos: [redPhoto()], text: "Hi", ...common });
    const [a, b] = template.photoSlots;
    expect(pixel(raw, slotCentre(a).x, slotCentre(a).y).slice(0, 3)).toEqual([...RED_RGB]);
    expect(pixel(raw, slotCentre(b).x, slotCentre(b).y).slice(0, 3)).toEqual([...BG_RGB]);
    expect(photoLabels(calls)).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0].y).toBeCloseTo(template.textSlot.y, 5);
    expect(countRgb(raw, PLACEHOLDER_RGB)).toBe(0);
  });

  it("all photos: same output whether or not placeholders are allowed", () => {
    for (const template of withSlots) {
      const photos = template.photoSlots.map(() => redPhoto());
      const a = spyCanvas();
      const b = spyCanvas();
      renderNotebookLayout(a.canvas, { template, photos, text: "Hi", ...common });
      renderNotebookLayout(b.canvas, { template, photos, text: "Hi", ...common, showPhotoPlaceholders: true });
      expect(a.raw.toBuffer("image/png").equals(b.raw.toBuffer("image/png")), template.id).toBe(true);
      expect(photoLabels(a.calls)).toEqual([]);
      if (!template.noText) expect(a.calls[a.calls.length - 1].y, template.id).toBeCloseTo(template.textSlot.y, 0);
      for (const s of template.photoSlots) {
        if (s.rotation || s.mask) continue;
        expect(pixel(a.raw, slotCentre(s).x, slotCentre(s).y).slice(0, 3), template.id).toEqual([...RED_RGB]);
      }
    }
  });

  it("panorama without photo drops the dark caption band", () => {
    const { canvas, raw } = spyCanvas();
    renderNotebookLayout(canvas, { template: nb("panorama"), photos: [], text: "", ...common });
    expect(countNonBackground(raw)).toBe(0);
    const withPhoto = spyCanvas();
    renderNotebookLayout(withPhoto.canvas, { template: nb("panorama"), photos: [redPhoto()], text: "", ...common });
    const band = nb("panorama").decorations![0] as { y: number; height: number };
    // red under a 45 % black band
    expect(pixel(withPhoto.raw, 310, band.y + band.height / 2)[0]).toBeLessThan(200);
  });

  it("heart_love keeps its heart accents without a photo", () => {
    const { canvas, raw } = spyCanvas();
    renderNotebookLayout(canvas, { template: nb("heart_love"), photos: [], text: "", ...common });
    expect(countNonBackground(raw)).toBeGreaterThan(0);
    expect(countRgb(raw, PLACEHOLDER_RGB)).toBe(0);
  });
});

describe("mug renderer: empty photo slots", () => {
  const withSlots = MUG.filter((t) => t.photoSlots.length > 0);

  it.each(withSlots.map((t) => [t.id, t] as const))("%s: no photo + no text → only background (no box, frame, shadow)", (_id, template) => {
    const { canvas, raw, calls } = spyCanvas();
    renderMugLayout(canvas, { template, photos: [], text: "", ...common });
    expect(photoLabels(calls)).toEqual([]);
    const heartAccents = template.decorations?.some((d) => d.kind === "heart") ?? false;
    if (heartAccents) expect(countRgb(raw, PLACEHOLDER_RGB)).toBe(0);
    else expect(countNonBackground(raw)).toBe(0);
  });

  it.each(withSlots.map((t) => [t.id, t] as const))("%s: thumbnail still shows the placeholder", (_id, template) => {
    const { canvas, raw, calls } = spyCanvas();
    renderMugThumbnail(canvas, template);
    expect(photoLabels(calls)).toHaveLength(template.photoSlots.length);
    expect(countRgb(raw, PLACEHOLDER_RGB)).toBeGreaterThan(0);
  });

  it("no photo: caption moves to the middle of the wrap (both axes)", () => {
    for (const id of ["photo_text", "text_photo", "classic"]) {
      const template = mug(id);
      const { canvas, calls } = spyCanvas();
      renderMugLayout(canvas, { template, photos: [], text: "Hi", ...common });
      expect(calls, id).toHaveLength(1);
      expect(calls[0].x, id).toBeCloseTo(template.canvasWidth / 2, 5);
      expect(calls[0].y, id).toBeCloseTo(template.canvasHeight / 2, 5);
      expect(calls[0].align, id).toBe("center");
    }
  });

  it("partial photos: only filled slots drawn, caption stays where the template put it", () => {
    const template = mug("three_photos");
    const { canvas, raw, calls } = spyCanvas();
    renderMugLayout(canvas, { template, photos: [redPhoto(), undefined as unknown as HTMLImageElement, redPhoto()], text: "Hi", ...common });
    const [a, b, c] = template.photoSlots;
    expect(pixel(raw, slotCentre(a).x, slotCentre(a).y).slice(0, 3)).toEqual([...RED_RGB]);
    expect(pixel(raw, slotCentre(b).x, slotCentre(b).y).slice(0, 3)).toEqual([...BG_RGB]);
    expect(pixel(raw, slotCentre(c).x, slotCentre(c).y).slice(0, 3)).toEqual([...RED_RGB]);
    expect(photoLabels(calls)).toEqual([]);
    expect(calls[0].x).toBeCloseTo(template.textSlot.x, 5);
    expect(calls[0].y).toBeCloseTo(template.textSlot.y, 5);
  });

  it("polaroid: an empty slot gets no white frame, a filled one does", () => {
    const template = mug("polaroid_trio");
    const empty = spyCanvas();
    renderMugLayout(empty.canvas, { template, photos: [], text: "", ...common });
    expect(countRgb(empty.raw, [255, 255, 255])).toBe(0);
    const one = spyCanvas();
    renderMugLayout(one.canvas, { template, photos: [redPhoto()], text: "", ...common });
    expect(countRgb(one.raw, [255, 255, 255])).toBeGreaterThan(0);
  });

  it("all photos: same output whether or not placeholders are allowed", () => {
    for (const template of withSlots) {
      const photos = template.photoSlots.map(() => redPhoto());
      const a = spyCanvas();
      const b = spyCanvas();
      renderMugLayout(a.canvas, { template, photos, text: "Hi", ...common });
      renderMugLayout(b.canvas, { template, photos, text: "Hi", ...common, showPhotoPlaceholders: true });
      expect(a.raw.toBuffer("image/png").equals(b.raw.toBuffer("image/png")), template.id).toBe(true);
      expect(photoLabels(a.calls)).toEqual([]);
    }
  });
});

describe("pen renderer: empty logo / photo slots", () => {
  const withSlots = PEN.filter((t) => t.photoSlots.length > 0);

  it.each(withSlots.map((t) => [t.id, t] as const))("%s: no logo + no text → only background", (_id, template) => {
    const { canvas, raw, calls } = spyCanvas();
    renderPenLayout(canvas, { template, photos: [], text: "", ...common });
    expect(photoLabels(calls)).toEqual([]);
    expect(countNonBackground(raw)).toBe(0);
  });

  it.each(withSlots.map((t) => [t.id, t] as const))("%s: thumbnail still shows the placeholder", (_id, template) => {
    const { canvas, calls } = spyCanvas();
    renderPenThumbnail(canvas, template);
    expect(photoLabels(calls)).toHaveLength(template.photoSlots.length);
  });

  it("logo_text / text_logo without a logo: caption centred on the strip", () => {
    for (const id of ["logo_text", "text_logo"]) {
      const template = pen(id);
      const { canvas, raw, calls } = spyCanvas();
      renderPenLayout(canvas, { template, photos: [], text: "ANVI", ...common });
      expect(photoLabels(calls), id).toEqual([]);
      expect(calls, id).toHaveLength(1);
      expect(calls[0].x, id).toBeCloseTo(template.canvasWidth / 2, 5);
      expect(calls[0].y, id).toBeCloseTo(template.canvasHeight / 2, 5);
      const slot = template.photoSlots[0];
      // The empty logo square stays background.
      expect(pixel(raw, slot.x + 1, slot.y + 1).slice(0, 3), id).toEqual([...BG_RGB]);
    }
  });

  it("with a logo the grouped logo + caption layout is unchanged", () => {
    const template = pen("logo_text");
    const { canvas, raw, calls } = spyCanvas();
    renderPenLayout(canvas, { template, photos: [redPhoto(20, 20)], text: "ANVI", ...common });
    expect(photoLabels(calls)).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(countRgb(raw, RED_RGB)).toBeGreaterThan(0);
  });
});

describe("studio renderer: empty photo layer", () => {
  const assetsWith = (img: unknown): StudioRenderAssets => ({ image: () => img as CanvasImageSource, font: (f) => f });
  const layer = (o: Partial<StudioImageLayer> = {}): StudioImageLayer => ({
    id: "p", kind: "image", x: 0, y: 0, w: 20, h: 20, rotation: 0,
    src: null, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 },
    frame: { color: "#00ff00", widthMm: 2 },
    ...o,
  });

  function paint(l: StudioImageLayer, placeholders: boolean, assets: StudioRenderAssets): Canvas {
    const c = createCanvas(100, 100);
    const ctx = c.getContext("2d");
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, 100, 100);
    drawLayerLocal(ctx as unknown as CanvasRenderingContext2D, l, assets, { pxPerMm: 5, placeholders });
    return c;
  }

  it("print / 3D (placeholders off): an empty framed photo draws nothing at all", () => {
    expect(countNonBackground(paint(layer(), false, assetsWith(null)))).toBe(0);
  });

  it("editor (placeholders on): the empty slot is outlined", () => {
    expect(countNonBackground(paint(layer(), true, assetsWith(null)))).toBeGreaterThan(0);
  });

  it("a placed photo still gets its frame", () => {
    const c = paint(layer({ src: { naturalW: 64, naturalH: 48 } }), false, assetsWith(redPhoto()));
    expect(countRgb(c, [0, 255, 0])).toBeGreaterThan(0);
    expect(countRgb(c, RED_RGB)).toBeGreaterThan(0);
  });
});
