import { z } from "zod";
import { orientedSize, photoEditSchema } from "./photoEdit";

/**
 * ANVI Studio design document: one JSON for every product, in millimetres
 * relative to the print area of each surface (mug wrap, notebook cover, pen
 * barrel). Layers are drawn bottom → top. Pure and client/server safe: the
 * editor, autosave, the print export and the checkout share it.
 *
 * Geometry of a layer: `x`, `y` are the top-left corner of its unrotated box,
 * `w` × `h` its size; `rotation` (degrees, clockwise) turns it around the
 * box centre. Text size is in typographic points (1 pt = 0.3528 mm), so it
 * prints at the same physical size on any product.
 */

export const STUDIO_DOC_VERSION = 1 as const;
/**
 * `card`: business cards (cărți de vizită), front + optional back, staff / tester only (`flag.ts`).
 * `flyer`: flyers (A6 / A5 / DL / A4), front + optional back, own gate (`isStudioFlyerEnabled`).
 * `apparel`: DTF T-shirts / polos / caps, one transparent surface per print zone, own gate (`isStudioApparelEnabled`).
 * `pillow`: cushions (sublimation), the square front + optional back.
 * `puzzle`: photo puzzles (sublimation), one exact print file (blank + bleed), lying or upright.
 * `mousepad`: mouse pads, the same kind of print file as a puzzle, without pieces or shapes (`isFlatFileKind`).
 */
export const STUDIO_KINDS = ["mug", "notebook", "pen", "card", "flyer", "apparel", "thermos", "pillow", "puzzle", "mousepad"] as const;
export type StudioKind = (typeof STUDIO_KINDS)[number];

/** Products printed as one flat file of exact size, the blank plus its bleed, lying or upright: puzzles and mouse pads. */
export function isFlatFileKind(kind: string | null | undefined): kind is "puzzle" | "mousepad" {
  return kind === "puzzle" || kind === "mousepad";
}

export const MM_PER_PT = 25.4 / 72;
export const MM_PER_INCH = 25.4;

export const SMART_FIELD_KEYS = [
  "name",
  "title",
  "company",
  "phone",
  "email",
  "site",
  "address",
  // Flyers: the message of the flyer (typed once on «Datele tale», drawn by every flyer template).
  "headline",
  "subheadline",
  "body",
  "bullets",
  "offer",
  "date",
  "logo",
  "brandColor1",
  "brandColor2",
  "brandColor3",
] as const;
export type SmartFieldKey = (typeof SMART_FIELD_KEYS)[number];
/** Text-bearing smart fields (logo and colours are bound differently). */
export type SmartTextKey = Exclude<SmartFieldKey, "logo" | "brandColor1" | "brandColor2" | "brandColor3">;

export const STUDIO_LIMITS = {
  layers: 60,
  text: 400,
  surfaceMm: 2000,
  /** Serialized document (autosave / checkout), bytes. */
  docBytes: 600_000,
} as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const mm = num(-STUDIO_LIMITS.surfaceMm, STUDIO_LIMITS.surfaceMm);
const sizeMm = num(0.1, STUDIO_LIMITS.surfaceMm);

/**
 * Automatic ink (`productInk.ts`): the Studio chose this colour, not the customer.
 * `shown` is the one put there for the current product colour, `base` the one the
 * layer was designed in. A colour picked by hand drops the mark.
 */
const autoInk = z.object({ base: hex, shown: hex }).optional();

const layerBase = {
  id: z.string().min(1).max(40),
  x: mm,
  y: mm,
  w: sizeMm,
  h: sizeMm,
  rotation: num(-3600, 3600).default(0),
  opacity: num(0, 1).optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  name: z.string().max(80).optional(),
  /** Layers of one surface with the same key are picked and moved as one (`group.ts`). */
  group: z.string().min(1).max(40).optional(),
};

/** Drawn effects of a text (`textFx.ts`). */
export const studioTextFxSchema = z.discriminatedUnion("k", [
  /** A solid side down and to the right. */
  z.object({ k: z.literal("extrude"), color: hex, mm: num(0.001, 10) }),
  /** Cross-stitch: the letters on a grid of small crosses. */
  z.object({ k: z.literal("stitch") }),
  /** Cartoon letters with eyes and legs, in turn in these colours. */
  z.object({ k: z.literal("buddies"), colors: z.array(hex).min(1).max(8), ink: hex }),
  /** Lines that begin with «1.»: the number in this colour, the words beside it in a column. */
  z.object({ k: z.literal("list"), color: hex }),
  /** A receipt: «words = amount», the words at the left edge of the place, the amount at its right one, the sign not drawn. */
  z.object({ k: z.literal("columns") }),
]);
export type StudioTextFx = z.infer<typeof studioTextFxSchema>;

export const studioTextLayerSchema = z.object({
  ...layerBase,
  kind: z.literal("text"),
  text: z.string().max(STUDIO_LIMITS.text),
  fontFamily: z.string().min(1).max(60),
  bold: z.boolean().default(true),
  italic: z.boolean().optional(),
  sizePt: num(2, 600),
  color: hex,
  align: z.enum(["left", "center", "right"]).default("center"),
  lineHeight: num(0.6, 3).default(1.2),
  letterSpacingEm: num(-0.2, 1).optional(),
  /** Arc bend in degrees of the circle the baseline follows: 0 straight, + arches up (∩), − down (∪). */
  arcDeg: num(-330, 330).optional(),
  stroke: z.object({ color: hex, widthMm: num(0.001, 5) }).optional(),
  shadow: z.object({ color: hex, blurMm: num(0, 10), dxMm: num(-20, 20), dyMm: num(-20, 20) }).optional(),
  /** Smart field this text shows («Datele mele»). */
  bind: z.enum(SMART_FIELD_KEYS).optional(),
  /** Template sample text the customer has not replaced yet (quality: empty placeholder). */
  placeholder: z.boolean().optional(),
  /** Who wrote these words (`typedText.ts`). Absent in documents saved before the mark: judged by the words then. */
  by: z.enum(["template", "visitor"]).optional(),
  /** Brand colour this text takes («Datele mele», business-card templates). */
  bindColor: z.enum(["brandColor1", "brandColor2", "brandColor3"]).optional(),
  autoInk,
  /** Automatic size (`thermosText.ts`): the template's size and the one fitted to the room. A size set by hand differs from `shown`. */
  autoSize: z.object({ base: num(2, 600), shown: num(2, 600), /** Line height of the template (accents may need more). */ lh: num(0.6, 3).optional() }).optional(),
  /** The place a caption has (shares of the area): it breaks into lines and takes the largest size that fits (`fitCaption`). */
  room: z
    .object({
      w: num(0.01, 1),
      h: num(0.01, 1),
      /** Its middle beside the photos (shares); without any photo the caption stands in the middle of the area. */
      cx: num(0, 1),
      cy: num(0, 1),
      /** The ink over a photo, and the one straight on the product. */
      inks: z.object({ photo: hex, bare: hex }).optional(),
    })
    .optional(),
  /** A sample its template makes no sense without («Самой лучшей …»). */
  needed: z.boolean().optional(),
  /** The template's unfinished words («С днём рождения,»): id of the text they make no sense without. */
  half: z.string().max(80).optional(),
  /** Upright thermos texts and captions with a `room`: what the customer typed, when the Studio broke it into lines or wrote it in capitals (`plainSlotText`). */
  typed: z.string().max(STUDIO_LIMITS.text).optional(),
  /** Same words on the other side of the mug: texts with one key change together (`twins.ts`). */
  twin: z.string().min(1).max(40).optional(),
  /** Widest box it may have (mm): a longer text takes a smaller size, a shorter one its own size again (`fitToPlace`). */
  fitMm: sizeMm.optional(),
  /** Drawn in capitals, kept as typed. */
  caps: z.boolean().optional(),
  fx: studioTextFxSchema.optional(),
  /** A small text of its template: the short form leaves it to the full editor until the customer wrote it. */
  extra: z.boolean().optional(),
});

export const studioImageSrcSchema = z.object({
  /** Upload key (`uploads/…`) once uploaded; absent while only local. */
  key: z.string().max(500).optional(),
  /** Local blob id (IndexedDB) of the original. */
  localId: z.string().max(80).optional(),
  naturalW: num(1, 100_000),
  naturalH: num(1, 100_000),
  mime: z.string().max(40).optional(),
  /** Customer's adjustments (turn, mirror, colours, filter, auto-enhance): applied when drawn, the file stays as uploaded. */
  edit: photoEditSchema.optional(),
});

export const studioImageLayerSchema = z.object({
  ...layerBase,
  kind: z.literal("image"),
  /** null = empty photo placeholder («Adaugă fotografia»). */
  src: studioImageSrcSchema.nullable(),
  mask: z.enum(["rect", "rounded", "circle", "heart"]).default("rect"),
  /** Zoom over «cover» (≥ 1) and centre offset as a share of the overflow (−1…1). */
  crop: z.object({ zoom: num(1, 10), ox: num(-1, 1), oy: num(-1, 1) }).default({ zoom: 1, ox: 0, oy: 0 }),
  /** `contain`: the whole picture inside the box (logo spots); absent = `cover`, the box filled (photos, older designs). */
  fit: z.literal("contain").optional(),
  /** Thermos, a logo next to its text: the spot it stands in. The box takes the logo's own shape there, up against the text (`thermosText.ts`). */
  slot: z.object({ x: mm, y: mm, w: sizeMm, h: sizeMm }).optional(),
  frame: z.object({ color: hex, widthMm: num(0.1, 20) }).optional(),
  bind: z.literal("logo").optional(),
  /** Same photo on the other side of the mug (`twins.ts`). */
  twin: z.string().min(1).max(40).optional(),
  /** Drawing (`art/`) the gallery shows in the empty spot; never in the editor or the print. */
  sampleArt: z.string().max(60).optional(),
});

/** Shapes; the `icon*` ones are the small contact pictograms of business-card templates. */
/** Name of a template hint shape (the «photo here» glyph): drawn on screen, left out of the print file like a sample text. */
export const STUDIO_SAMPLE_SHAPE = "sample";
/** Name of the card under a photo (polaroid), drawn right below it. */
export const PHOTO_EDGE_SHAPE = "photo-edge";
/** Name of the see-through band that keeps a caption readable over a photo. */
export const PHOTO_BAND_SHAPE = "photo-band";

export const STUDIO_SHAPES = [
  "rect",
  "rounded",
  "ellipse",
  "line",
  "triangle",
  "star",
  "heart",
  "snowflake",
  "balloon",
  "tree",
  "iconPhone",
  "iconMail",
  "iconWeb",
  "iconPin",
  /** A drawing of the library (`art/`), its colours its own: named by `art`. */
  "art",
] as const;

export const studioShapeLayerSchema = z.object({
  ...layerBase,
  kind: z.literal("shape"),
  shape: z.enum(STUDIO_SHAPES),
  art: z.string().max(60).optional(),
  fill: hex.nullable(),
  stroke: hex.nullable().optional(),
  strokeMm: num(0, 20).optional(),
  /** Dashed outline: dash length (mm), gaps as long (a cut-out coupon). */
  dashMm: num(0.2, 50).optional(),
  /** Brand colour this shape takes («Datele mele»). */
  bindColor: z.enum(["brandColor1", "brandColor2", "brandColor3"]).optional(),
  autoInk,
});

export const QR_TYPES = ["url", "tel", "wifi", "vcard"] as const;
export type StudioQrType = (typeof QR_TYPES)[number];

export const studioQrLayerSchema = z.object({
  ...layerBase,
  kind: z.literal("qr"),
  qr: z.object({
    type: z.enum(QR_TYPES),
    /** Type-specific fields (url / phone / ssid+password+security / vCard fields). */
    data: z.record(z.string().max(40), z.string().max(300)),
  }),
  color: hex,
  background: hex.nullable(),
  /** vCard filled from «Datele mele» (business-card back): the data follows the customer's fields. */
  bind: z.literal("vcard").optional(),
});

/** A library graphic (`graphics/`): the drawing itself travels with the design (`graphicDraw.ts`). */
export const studioArtLayerSchema = z.object({
  ...layerBase,
  kind: z.literal("art"),
  /** Library id, for reference only. */
  artId: z.string().min(1).max(60),
  /** Filled outlines in the drawing's own units; `c` = index of the colour, `e` = even-odd fill. */
  art: z.object({
    w: num(0.01, 10_000),
    h: num(0.01, 10_000),
    /** Colours as drawn, to go back to. */
    colors: z.array(hex).min(1).max(8),
    paths: z.array(z.object({ d: z.string().max(8_000).regex(/^[MLHVCSQTAZ\d\s,.+-]*$/i), c: num(0, 7).int(), e: z.literal(1).optional() })).min(1).max(60),
  }),
  /** Colours now, one for each of `art.colors`. */
  colors: z.array(hex).min(1).max(8),
  flipX: z.boolean().optional(),
});

export const studioLayerSchema = z.discriminatedUnion("kind", [
  studioTextLayerSchema,
  studioImageLayerSchema,
  studioShapeLayerSchema,
  studioQrLayerSchema,
  studioArtLayerSchema,
]);

export const studioSurfaceSchema = z.object({
  id: z.string().min(1).max(30),
  /** Print area (trim size), mm. */
  widthMm: sizeMm,
  heightMm: sizeMm,
  bleedMm: num(0, 20).default(0),
  safeMm: num(0, 50).default(3),
  background: hex.nullable().default(null),
  layers: z.array(studioLayerSchema).max(STUDIO_LIMITS.layers),
});

export const studioDocSchema = z.object({
  v: z.literal(STUDIO_DOC_VERSION),
  id: z.string().min(1).max(60),
  kind: z.enum(STUDIO_KINDS),
  templateId: z.string().max(80).nullable().default(null),
  surfaces: z.array(studioSurfaceSchema).min(1).max(4),
  updatedAt: z.number().int().nonnegative().default(0),
  /**
   * Thermos, after «Вдоль» ↔ «Поперёк»: the design as it was the other way
   * round, and which layer there each of the customer's own here came from —
   * turning back brings everything back (`turnThermos.ts`).
   */
  turned: z
    .object({
      templateId: z.string().max(80).nullable(),
      surface: studioSurfaceSchema,
      pairs: z.array(z.object({ here: z.string().max(40), there: z.string().max(40) })).max(STUDIO_LIMITS.layers),
    })
    .optional(),
  /** Values of fields the customer typed that this template has no place for, by field. */
  kept: z.partialRecord(z.enum(["name", "title", "company", "phone", "email", "site", "address"]), z.string().max(STUDIO_LIMITS.text)).optional(),
  /** The customer's photos this template has no photo spot for: the next template with spots takes them (`switchTemplateKeepTyped`). Never printed. */
  keptPhotos: z.array(studioImageSrcSchema).max(12).optional(),
});

export type StudioTextLayer = z.infer<typeof studioTextLayerSchema>;
export type StudioImageSrc = z.infer<typeof studioImageSrcSchema>;
export type StudioImageLayer = z.infer<typeof studioImageLayerSchema>;
export type StudioShapeLayer = z.infer<typeof studioShapeLayerSchema>;
export type StudioQrLayer = z.infer<typeof studioQrLayerSchema>;
export type StudioArtLayer = z.infer<typeof studioArtLayerSchema>;
export type StudioLayer = z.infer<typeof studioLayerSchema>;
export type StudioLayerKind = StudioLayer["kind"];
export type StudioSurface = z.infer<typeof studioSurfaceSchema>;
export type StudioDoc = z.infer<typeof studioDocSchema>;

export function isStudioKind(v: unknown): v is StudioKind {
  return (STUDIO_KINDS as readonly unknown[]).includes(v);
}

/** A stored document (autosave, cart, checkout); null when malformed or too big. */
export function parseStudioDoc(v: unknown): StudioDoc | null {
  const r = studioDocSchema.safeParse(v);
  if (!r.success) return null;
  if (JSON.stringify(r.data).length > STUDIO_LIMITS.docBytes) return null;
  return r.data;
}

let idSeq = 0;
/** Short random id for layers / documents. */
export function studioId(prefix = "l"): string {
  idSeq = (idSeq + 1) % 1_000_000;
  const rnd: string =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}${rnd}${idSeq.toString(36)}`;
}

/** Empty document for a product's surfaces. */
export function emptyStudioDoc(kind: StudioKind, surfaces: readonly Omit<StudioSurface, "layers">[]): StudioDoc {
  return {
    v: STUDIO_DOC_VERSION,
    id: studioId("d"),
    kind,
    templateId: null,
    surfaces: surfaces.map((s) => ({ ...s, layers: [] })),
    updatedAt: 0,
  };
}

// ─── Geometry helpers ─────────────────────────────────────────────────────

export function ptToMm(pt: number): number {
  return pt * MM_PER_PT;
}
export function mmToPt(mm: number): number {
  return mm / MM_PER_PT;
}
export function mmToPx(mmv: number, dpi: number): number {
  return (mmv / MM_PER_INCH) * dpi;
}
export function pxToMm(px: number, dpi: number): number {
  return (px * MM_PER_INCH) / dpi;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Axis-aligned bounds of a (rotated) layer box, mm. */
export function layerBounds(l: Pick<StudioLayer, "x" | "y" | "w" | "h" | "rotation">): Rect {
  const rot: number = ((l.rotation ?? 0) * Math.PI) / 180;
  if (Math.abs(Math.sin(rot)) < 1e-9) return { x: l.x, y: l.y, w: l.w, h: l.h };
  const cx: number = l.x + l.w / 2;
  const cy: number = l.y + l.h / 2;
  const c: number = Math.abs(Math.cos(rot));
  const s: number = Math.abs(Math.sin(rot));
  const bw: number = l.w * c + l.h * s;
  const bh: number = l.w * s + l.h * c;
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Where an image is drawn inside its box (mm, box-local): «cover» scaled by
 * `zoom`, moved by the crop offset, always covering the box; a `contain` one
 * starts whole, centred in the box, and zooms in from there.
 */
export function imageDrawRect(layer: Pick<StudioImageLayer, "w" | "h" | "crop" | "fit">, naturalW: number, naturalH: number): Rect {
  const contain: boolean = layer.fit === "contain";
  const base: number = (contain ? Math.min : Math.max)(layer.w / naturalW, layer.h / naturalH);
  const s: number = base * Math.max(1, layer.crop.zoom);
  const dw: number = naturalW * s;
  const dh: number = naturalH * s;
  // A side that does not reach the edge stays centred: there is nothing to pan.
  const overX: number = Math.max(0, (dw - layer.w) / 2);
  const overY: number = Math.max(0, (dh - layer.h) / 2);
  return {
    x: (layer.w - dw) / 2 + layer.crop.ox * overX,
    y: (layer.h - dh) / 2 + layer.crop.oy * overY,
    w: dw,
    h: dh,
  };
}

/** Effective print resolution of an image layer (pixels per inch of the drawn photo). */
export function imageEffectiveDpi(layer: Pick<StudioImageLayer, "w" | "h" | "crop" | "src" | "fit">): number | null {
  if (!layer.src) return null;
  const n = orientedSize(layer.src);
  const r: Rect = imageDrawRect(layer, n.w, n.h);
  return n.w / (r.w / MM_PER_INCH);
}

/** Crop offsets that keep the image covering the box after a drag of (dxMm, dyMm). */
export function panCrop(
  layer: Pick<StudioImageLayer, "w" | "h" | "crop" | "fit">,
  naturalW: number,
  naturalH: number,
  dxMm: number,
  dyMm: number,
): StudioImageLayer["crop"] {
  const r: Rect = imageDrawRect(layer, naturalW, naturalH);
  const overX: number = (r.w - layer.w) / 2;
  const overY: number = (r.h - layer.h) / 2;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    zoom: layer.crop.zoom,
    ox: overX > 1e-6 ? clamp(layer.crop.ox + dxMm / overX) : 0,
    oy: overY > 1e-6 ? clamp(layer.crop.oy + dyMm / overY) : 0,
  };
}

// ─── Document edits (pure, return new documents) ─────────────────────────

export function surfaceOf(doc: StudioDoc, surfaceId?: string | null): StudioSurface {
  return doc.surfaces.find((s) => s.id === surfaceId) ?? doc.surfaces[0]!;
}

export function mapSurface(doc: StudioDoc, surfaceId: string, fn: (s: StudioSurface) => StudioSurface): StudioDoc {
  return { ...doc, surfaces: doc.surfaces.map((s) => (s.id === surfaceId ? fn(s) : s)) };
}

export function updateLayer(doc: StudioDoc, layerId: string, patch: Partial<StudioLayer>): StudioDoc {
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => ({
      ...s,
      layers: s.layers.map((l) => (l.id === layerId ? ({ ...l, ...patch, kind: l.kind, id: l.id } as StudioLayer) : l)),
    })),
  };
}

export function addLayer(doc: StudioDoc, surfaceId: string, layer: StudioLayer): StudioDoc {
  return mapSurface(doc, surfaceId, (s) =>
    s.layers.length >= STUDIO_LIMITS.layers ? s : { ...s, layers: [...s.layers, layer] },
  );
}

export function removeLayer(doc: StudioDoc, layerId: string): StudioDoc {
  return { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, layers: s.layers.flatMap((l) => (l.id === layerId ? instead(l) : [l])) })) };
}

/** Photo spots whose place is bare without a photo: taken away, the template's own drawing stands there (and goes when removed in its turn). */
const DRAWN_INSTEAD: ReadonlySet<string> = new Set(["magazine-cat"]);

/** What stays where a layer is taken away: nothing, or the drawing of a cover without its star. */
export function instead(l: StudioLayer): StudioLayer[] {
  return l.kind === "image" && l.sampleArt && DRAWN_INSTEAD.has(l.sampleArt) ? [sampleDrawing(l, l.sampleArt)] : [];
}

/** The template's own drawing in the place of a photo. */
export function sampleDrawing(l: StudioImageLayer, art: string): StudioShapeLayer {
  return { id: l.id, kind: "shape", shape: "art", art, x: l.x, y: l.y, w: l.w, h: l.h, rotation: l.rotation, fill: null };
}

/** Move a layer up (+1, towards the front) or down (−1); `"top"` / `"bottom"` jump to the end. */
export function reorderLayer(doc: StudioDoc, layerId: string, to: 1 | -1 | "top" | "bottom"): StudioDoc {
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      const i: number = s.layers.findIndex((l) => l.id === layerId);
      if (i < 0) return s;
      const layers = [...s.layers];
      const [l] = layers.splice(i, 1);
      const j: number =
        to === "top" ? layers.length : to === "bottom" ? 0 : Math.max(0, Math.min(layers.length, i + to));
      layers.splice(j, 0, l!);
      return { ...s, layers };
    }),
  };
}

export function duplicateLayer(doc: StudioDoc, layerId: string, offsetMm = 3): StudioDoc {
  for (const s of doc.surfaces) {
    const i: number = s.layers.findIndex((l) => l.id === layerId);
    if (i < 0) continue;
    // One more than a design may have, and the saved draft could not be opened.
    if (s.layers.length >= STUDIO_LIMITS.layers) return doc;
    const src = s.layers[i]!;
    // A copy is on its own: it no longer follows the other side of the mug, nor moves with a group.
    const copy = { ...src, id: studioId(), x: src.x + offsetMm, y: src.y + offsetMm, locked: false, group: undefined, ...("twin" in src ? { twin: undefined } : {}) } as StudioLayer;
    return mapSurface(doc, s.id, (sf) => {
      const layers = [...sf.layers];
      layers.splice(i + 1, 0, copy);
      return { ...sf, layers };
    });
  }
  return doc;
}

export function findLayer(doc: StudioDoc, layerId: string | null | undefined): StudioLayer | null {
  if (!layerId) return null;
  for (const s of doc.surfaces) for (const l of s.layers) if (l.id === layerId) return l;
  return null;
}

/** Every text in the document (fonts to load, legacy caption). */
export function docTexts(doc: StudioDoc): StudioTextLayer[] {
  return doc.surfaces.flatMap((s) => s.layers.filter((l): l is StudioTextLayer => l.kind === "text" && !l.hidden));
}

export function docImages(doc: StudioDoc): StudioImageLayer[] {
  return doc.surfaces.flatMap((s) => s.layers.filter((l): l is StudioImageLayer => l.kind === "image"));
}

/** Change the print area (another size of the same product): layers scale with it. */
export function fitDocToSurfaces(doc: StudioDoc, surfaces: readonly Omit<StudioSurface, "layers">[]): StudioDoc {
  return {
    ...doc,
    surfaces: surfaces.map((target, i) => {
      const src: StudioSurface | undefined = doc.surfaces.find((s) => s.id === target.id) ?? doc.surfaces[i];
      if (!src) return { ...target, layers: [] };
      return {
        ...target,
        background: src.background,
        layers: src.layers.map((l) => scaleLayer(l, src, target)),
      };
    }),
  };
}

/** Copies of layers with ids of their own; what points at a copied layer points at its copy. */
export function copyLayers(layers: readonly StudioLayer[]): StudioLayer[] {
  const ids = new Map<string, string>(layers.map((l) => [l.id, studioId()]));
  const groups = new Map<string, string>(layers.flatMap((l) => (l.group ? [[l.group, studioId()] as const] : [])));
  return layers.map((l) => ({ ...l, id: ids.get(l.id)!, ...(l.group ? { group: groups.get(l.group) } : {}), ...(l.kind === "text" && l.half ? { half: ids.get(l.half) ?? l.half } : {}) }) as StudioLayer);
}

/** A drawing over the whole print area: the design's ground, not an element on it. */
export function isWrapArt(l: StudioLayer, s: Pick<StudioSurface, "widthMm" | "heightMm">): l is StudioShapeLayer {
  return l.kind === "shape" && l.shape === "art" && l.w >= s.widthMm * 0.9 && l.h >= s.heightMm * 0.9;
}

/** The place and effect of a text drawn `k` times larger. */
export function scaledPlace(l: StudioTextLayer, k: number): Partial<StudioTextLayer> {
  return {
    ...(l.fitMm != null ? { fitMm: l.fitMm * k, ...(l.autoSize ? { autoSize: { ...l.autoSize, base: Math.max(2, l.autoSize.base * k), shown: Math.max(2, l.autoSize.shown * k) } } : {}) } : {}),
    ...(l.fx?.k === "extrude" ? { fx: { ...l.fx, mm: Math.max(0.1, l.fx.mm * k) } } : {}),
  };
}

/**
 * A layer moved onto another surface size: positions follow the area
 * proportionally, sizes scale uniformly (by the smaller ratio) so text and
 * photos keep their shape, centred where they were.
 */
export function scaleLayer(l: StudioLayer, from: Pick<StudioSurface, "widthMm" | "heightMm">, to: Pick<StudioSurface, "widthMm" | "heightMm">): StudioLayer {
  const sx: number = to.widthMm / from.widthMm;
  const sy: number = to.heightMm / from.heightMm;
  if (Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9) return l;
  // A drawing round the whole mug covers the new wrap too.
  if (isWrapArt(l, from)) return { ...l, x: l.x * sx, y: l.y * sy, w: l.w * sx, h: l.h * sy };
  const k: number = Math.min(sx, sy);
  const cx: number = (l.x + l.w / 2) * sx;
  const cy: number = (l.y + l.h / 2) * sy;
  const w: number = l.w * k;
  const h: number = l.h * k;
  const base = { ...l, x: cx - w / 2, y: cy - h / 2, w, h };
  if (l.kind === "text") {
    return {
      ...base,
      kind: "text",
      sizePt: Math.max(2, l.sizePt * k),
      ...(l.stroke ? { stroke: { ...l.stroke, widthMm: Math.max(0.05, l.stroke.widthMm * k) } } : {}),
      ...scaledPlace(l, k),
    } as StudioTextLayer;
  }
  return base as StudioLayer;
}
