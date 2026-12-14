import { buildMugTemplates } from "@/lib/mug/templates";
import { buildNotebookTemplates } from "@/lib/notebook/templates";
import { cmToPx } from "@/lib/printDimensions";
import type { StudioKind } from "./document";
import type { StudioLocalized } from "./i18n";
import { parseCssColor } from "./legacy";
import { STUDIO_DEFAULT_PRINT } from "./surfaces";
import type { StudioTemplate, TplLayer } from "./templates";

/**
 * The photo layouts of the old `/mug` and `/notebook` pages («Фото + Текст»,
 * «Три фотографии», «Полароид»…) as Studio templates. The geometry is the old
 * builders' own (`buildMugTemplates`, `buildNotebookTemplates`), asked for at
 * the product's print size, so a layout is the one people know. The caption
 * has its room (`TplText.room`): it breaks into lines and takes the largest
 * size that fits, as the old editors did. No background: the body shows.
 *
 * Offered in the constructor of print.anvi.md only; they are not in
 * `STUDIO_TEMPLATES`, so anvi.md's gallery stays as it is.
 */

type LayoutKind = Extract<StudioKind, "mug" | "notebook">;

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });
/** Old template id → name, in the order they are offered. */
const NAMES: Record<string, StudioLocalized> = {
  photo_text: L("Foto + text", "Фото + текст", "Photo + text"),
  text_photo: L("Text + foto", "Текст + фото", "Text + photo"),
  classic: L("Două fotografii", "Две фотографии", "Two photos"),
  photo_text_photo: L("Foto + text + foto", "Фото + текст + фото", "Photo + text + photo"),
  three_photos: L("Trei fotografii", "Три фотографии", "Three photos"),
  panorama: L("Panoramă cu text", "Панорама с текстом", "Panorama with text"),
  panorama_no_text: L("Panoramă", "Панорама", "Panorama"),
  polaroid_trio: L("Polaroid", "Полароид", "Polaroid"),
  collage: L("Colaj", "Коллаж", "Collage"),
  grid_quad: L("Grilă 2×2", "Сетка 2×2", "2×2 grid"),
  split_horizontal: L("Două fotografii și bandă", "Два фото и лента", "Two photos and a band"),
  big_quote: L("Citat mare", "Большая цитата", "Big quote"),
  heart_love: L("Cu dragoste", "С любовью", "With love"),
};
const SAMPLE: StudioLocalized = L("Textul tău", "Ваш текст", "Your text");
const QUOTE: StudioLocalized = L("Cea mai bună mamă din lume", "Лучшая мама на свете", "The best mum in the world");

const NAVY = "#14213d";
const WHITE = "#ffffff";
/** Thin edge of a polaroid: its white frame would not be seen on a white mug. */
const POLAROID_EDGE = "#d5d0c6";
const DPI = 300;

const ID_PREFIX = "foto-";
export const isPhotoLayoutId = (id: string | null | undefined): boolean => id?.startsWith(ID_PREFIX) === true;

/** An old layout at this print size, as template layers. */
function layers(kind: LayoutKind, id: string, widthMm: number, heightMm: number): TplLayer[] {
  const W: number = cmToPx(widthMm / 10, DPI);
  const H: number = cmToPx(heightMm / 10, DPI);
  const old = (kind === "mug" ? buildMugTemplates(W, H) : buildNotebookTemplates(W, H)).find((t) => t.id === id)!;
  const mm = (px: number): number => (px / DPI) * 25.4;
  const box = (x: number, y: number, w: number, h: number) => [x / W, y / H, w / W, h / H] as const;
  const out: TplLayer[] = [];
  for (const s of old.photoSlots) {
    const rot: number = s.rotation ? (s.rotation * 180) / Math.PI : 0;
    // The old border was drawn half outside the slot, a Studio frame is inside its box.
    const b: number = s.borderWidth ?? 0;
    const edge: number = b ? Math.round(W / 800) : 0;
    const grown = (d: number) => box(s.x - d, s.y - d, s.width + 2 * d, s.height + 2 * d);
    if (b) out.push({ k: "shape", shape: "rect", box: grown(b / 2 + edge), fill: POLAROID_EDGE, rot, photoEdge: true });
    out.push({ k: "photo", box: grown(b / 2), mask: s.mask ?? "rect", rot, ...(b ? { frame: { color: s.borderColor ?? WHITE, mm: mm(b) } } : {}) });
  }
  let dark = false;
  for (const d of old.decorations ?? []) {
    const c = parseCssColor(d.color)!;
    const opacity = c.alpha < 1 ? { opacity: c.alpha } : {};
    if (d.kind === "darkBand") {
      dark = true;
      out.push({ k: "shape", shape: "rect", box: box(d.x, d.y, d.width, d.height), fill: c.hex, ...opacity });
    } else out.push({ k: "shape", shape: "heart", box: box(d.x, d.y, d.size, d.size), fill: c.hex, ...opacity });
  }
  if (!old.noText) {
    const t = old.textSlot;
    const quote: boolean = id === "big_quote" || id === "heart_love";
    out.push({
      k: "text",
      cx: t.x / W,
      cy: t.y / H,
      w: t.width / W,
      room: [t.width / W, t.height / H],
      size: quote ? 0.2 : 0.13,
      font: quote ? "Lobster" : "Montserrat",
      bold: !quote,
      color: dark ? WHITE : NAVY,
      text: quote ? QUOTE : SAMPLE,
      ph: true,
    });
  }
  return out;
}

function template(id: string): StudioTemplate {
  const at = (kind: LayoutKind): TplLayer[] | undefined => {
    const p = STUDIO_DEFAULT_PRINT[kind];
    const has: boolean = (kind === "mug" ? buildMugTemplates() : buildNotebookTemplates()).some((t) => t.id === id);
    return has ? layers(kind, id, p.widthCm * 10, p.heightCm * 10) : undefined;
  };
  const landscape = at("mug");
  const portrait = at("notebook");
  return {
    id: `${ID_PREFIX}${id.replace(/_/g, "-")}`,
    occasion: "love",
    name: NAMES[id]!,
    background: null,
    onBody: true,
    ...((landscape ?? portrait)!.some((l) => l.k === "shape" && l.shape === "rect" && l.opacity != null) ? { keepInk: true } : {}),
    layouts: { ...(landscape ? { landscape } : {}), ...(portrait ? { portrait } : {}) },
    // Another print size (a square mini notebook): the old builder lays it out again.
    layoutFor: (kind, w, h) => (kind === "mug" || kind === "notebook" ? layers(kind, id, w, h) : null),
  };
}

export const PHOTO_LAYOUTS: readonly StudioTemplate[] = Object.keys(NAMES).map(template);

export function photoLayoutsFor(kind: StudioKind): StudioTemplate[] {
  return PHOTO_LAYOUTS.filter((t) => (kind === "mug" ? t.layouts.landscape : kind === "notebook" ? t.layouts.portrait : undefined) != null);
}
