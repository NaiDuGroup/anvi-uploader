import { PHOTO_EDGE_SHAPE, instead, layerBounds } from "./document";
import type { SmartTextKey, StudioDoc, StudioImageLayer, StudioImageSrc, StudioKind, StudioLayer, StudioTextLayer } from "./document";
import { applyStudioFields, carryOverTemplate, fieldsFromDoc, STUDIO_TEXT_FIELD_KEYS } from "./smartFields";
import { looksLikeDate, textRole } from "./textRole";
import { placeFree } from "./layerFactory";
import { STUDIO_TEMPLATES, instantiateStudioTemplate, notebookTemplateTier, studioTemplateById, templateLayout, type StudioTemplate } from "./templates";
import { isSheetKind, type StudioSurfaceSpec } from "./surfaces";
import { puzzleIntoSafe, puzzleToSize } from "./pillowFormat";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";
import type { ShopLang } from "@/lib/storefront/i18n";
import { typedText } from "./typedText";
import { twinIds, twinOf, withoutSecondTwins } from "./twins";
import { INITIAL_MARK, plainSlotText } from "./thermosText";

/**
 * «Fotografia ta mai întâi» and the short «Personalizează» form. Pure.
 *
 * - The customer's photos fill a template's photo slots in order (every
 *   thumbnail shows them); a template with only a logo spot takes the first
 *   photo there when the customer has no logo.
 * - The form lists only the template's slots: photos, then texts top-down
 *   (bound «Datele mele» fields by their key, dates, other texts).
 * - Switching template keeps what the customer typed, but a theme text they
 *   never touched (the old template's own sample, e.g. «La mulți ani!») is
 *   replaced by the new template's text.
 */

export interface StudioStarter {
  photos: StudioImageSrc[];
  name: string;
  /** The name the design had when the field last took it over (`nameInDoc`). */
  inDoc?: string;
}

export type StudioSlot =
  | {
      kind: "photo";
      layerId: string;
      index: number;
      logo: boolean;
      filled: boolean;
    }
  | {
      kind: "text";
      layerId: string;
      field: SmartTextKey | "date" | "text";
      index: number;
      multiline: boolean;
      text: string;
      placeholder: boolean;
    };

const isPhoto = (l: StudioLayer): l is StudioImageLayer => l.kind === "image" && !l.hidden;

export { looksLikeDate } from "./textRole";

/** A small text of the template the short form does not ask for. */
export const isLeftToEditor = (l: StudioLayer): boolean => l.kind === "text" && !l.hidden && l.extra === true && l.by !== "visitor";

/** The slots of the first surface, photos first, texts top-down; one entry per bound field. */
export function personaliseSlots(doc: StudioDoc): StudioSlot[] {
  // The two sides of a mug with the same words / photo are asked for once.
  const layers: StudioLayer[] = withoutSecondTwins(doc.surfaces[0]?.layers ?? []);
  const out: StudioSlot[] = [];
  let pi = 0;
  for (const l of layers) {
    if (!isPhoto(l)) continue;
    out.push({
      kind: "photo",
      layerId: l.id,
      index: ++pi,
      logo: l.bind === "logo",
      filled: l.src != null,
    });
  }
  const all: StudioTextLayer[] = layers
    .filter((l): l is StudioTextLayer => l.kind === "text" && !l.hidden && l.name !== INITIAL_MARK)
    .sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
  // A design of many small texts (a receipt, a newspaper): the name first, the small ones in the full editor.
  const many: boolean = all.some((l) => l.extra);
  const texts: StudioTextLayer[] = many ? [...all.filter((l) => l.bind === "name"), ...all.filter((l) => l.bind !== "name" && !isLeftToEditor(l))] : all;
  const seen = new Set<string>();
  let ti = 0;
  for (const l of texts) {
    const bound: SmartTextKey | null = l.bind && l.bind !== "logo" && !l.bind.startsWith("brandColor") ? (l.bind as SmartTextKey) : null;
    if (bound) {
      if (seen.has(bound)) continue;
      seen.add(bound);
    }
    const field: SmartTextKey | "date" | "text" = bound ?? (looksLikeDate(l.text) ? "date" : "text");
    out.push({
      kind: "text",
      layerId: l.id,
      field,
      index: field === "text" ? ++ti : 0,
      multiline: l.text.includes("\n"),
      text: l.text,
      placeholder: !!l.placeholder,
    });
  }
  return out;
}

/** The photo slots of a template on a product (logo spots apart). */
export function templatePhotoSlots(tpl: StudioTemplate, kind: StudioKind): { photos: number; logos: number } {
  const layout = templateLayout(tpl, kind) ?? [];
  let photos = 0;
  let logos = 0;
  const pairs = new Set<string>();
  for (const l of layout) {
    if (l.k !== "photo") continue;
    if (l.twin) {
      if (pairs.has(l.twin)) continue;
      pairs.add(l.twin);
    }
    if (l.logo) logos++;
    else photos++;
  }
  return { photos, logos };
}

/** A place for a name: its own field, or the one caption of a photo layout. */
export function hasNamePlace(tpl: StudioTemplate, kind: StudioKind): boolean {
  return (templateLayout(tpl, kind) ?? []).some((l) => l.k === "text" && (l.bind === "name" || (tpl.onBody === true && l.ph === true)));
}

/**
 * With the customer's photos: templates with photo spots first; with a name too: those with a place for it before the others. Else the order stays.
 * On a notebook the cover designs stay first and the full-cover photo layouts last whatever the photos (`notebookTemplateTier`).
 */
export function orderTemplatesForPhotos(list: readonly StudioTemplate[], kind: StudioKind, photos: number, named = false): StudioTemplate[] {
  if (kind === "notebook") {
    const tiered = list.map((t, i) => ({ t, i, tier: notebookTemplateTier(t, kind) }));
    const byTier = tiered.sort((a, b) => a.tier - b.tier || a.i - b.i).map((x) => x.t);
    if (photos <= 0 && !named) return byTier;
    return [0, 1, 2].flatMap((tier) => orderWithin(byTier.filter((t) => notebookTemplateTier(t, kind) === tier), kind, photos, named));
  }
  return orderWithin(list, kind, photos, named);
}

function orderWithin(list: readonly StudioTemplate[], kind: StudioKind, photos: number, named: boolean): StudioTemplate[] {
  if (photos <= 0 && !named) return [...list];
  const nameless = (t: StudioTemplate): number => (named && !hasNamePlace(t, kind) ? 1 : 0);
  const score = (t: StudioTemplate): number => {
    if (photos <= 0) return nameless(t);
    const s = templatePhotoSlots(t, kind);
    // Enough spots for every photo first, then any photo spot, then logo spots, then the rest.
    return (s.photos >= photos ? 0 : s.photos > 0 ? 1 : s.logos > 0 ? 2 : 3) * 2 + nameless(t);
  };
  return list
    .map((t, i) => ({ t, i, s: score(t) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.t);
}

/**
 * The customer's photos into the empty photo slots in order (crop reset).
 * Without a plain photo slot the first logo spot takes a photo when the
 * customer has no logo (it becomes a photo slot: not saved as the logo, but
 * still shown whole — it is often a logo all the same).
 */
export function fillStarterPhotos(doc: StudioDoc, photos: readonly StudioImageSrc[], opts: { hasLogo?: boolean } = {}): StudioDoc {
  if (photos.length === 0) return doc;
  const s0 = doc.surfaces[0];
  if (!s0) return doc;
  const plain: boolean = s0.layers.some((l) => isPhoto(l) && l.bind !== "logo");
  let i = 0;
  /** What the first spot of a pair got: the other side shows the same. */
  const paired = new Map<string, StudioImageSrc>();
  const layers: StudioLayer[] = s0.layers.map((l) => {
    if (isPhoto(l) && !l.src && l.twin && paired.has(l.twin)) return { ...l, src: paired.get(l.twin)!, crop: { zoom: 1, ox: 0, oy: 0 } };
    if (!isPhoto(l) || l.src || i >= photos.length) return l;
    if (l.twin) paired.set(l.twin, photos[i]!);
    if (l.bind === "logo") {
      if (plain || opts.hasLogo) return l;
      const { bind: _bind, name: _name, ...rest } = l;
      void _bind;
      void _name;
      return { ...rest, src: photos[i++]!, crop: { zoom: 1, ox: 0, oy: 0 } };
    }
    return { ...l, src: photos[i++]!, crop: { zoom: 1, ox: 0, oy: 0 } };
  });
  return { ...doc, surfaces: [{ ...s0, layers }, ...doc.surfaces.slice(1)] };
}

/**
 * A template filled with the customer's photos and measured again: a caption
 * was centred while the layout had no photo (`placeCaption`), and with one it
 * stands beside it. What a click on the template makes; thumbnails show it.
 */
export function starterWithPhotos(doc: StudioDoc, photos: readonly StudioImageSrc[], opts: { hasLogo?: boolean }, refit: (doc: StudioDoc) => StudioDoc): StudioDoc {
  const filled: StudioDoc = fillStarterPhotos(doc, photos, opts);
  return filled === doc ? doc : refit(filled);
}

/** One slot's text: a bound field changes every text with that key; the text is the customer's now. */
export function setSlotText(doc: StudioDoc, layerId: string, text: string): StudioDoc {
  const target: StudioLayer | undefined = doc.surfaces.flatMap((s) => s.layers).find((l) => l.id === layerId);
  if (!target || target.kind !== "text") return doc;
  const bind = target.bind;
  const { twin } = target;
  const v: string = text.slice(0, 400);
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => ({
      ...s,
      layers: s.layers.map((l) => (l.kind === "text" && (l.id === layerId || (bind && l.bind === bind) || (twin && l.twin === twin)) ? typedText(l, v) : l)),
    })),
  };
}

/** One photo slot's photo or crop. */
export function setSlotPhoto(doc: StudioDoc, layerId: string, patch: Partial<Pick<StudioImageLayer, "src" | "crop" | "fit">>): StudioDoc {
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      const ids: Set<string> = twinIds(s.layers, layerId);
      return { ...s, layers: s.layers.map((l) => (l.kind === "image" && ids.has(l.id) ? { ...l, ...patch } : l)) };
    }),
  };
}

/** «Без этого фото»: the spot stays empty in print, with the card it would lie on. */
export function removePhotoSpot(doc: StudioDoc, layerId: string): StudioDoc {
  const pair: string[] = doc.surfaces.flatMap((s) => (s.layers.some((l) => l.id === layerId) ? [...twinIds(s.layers, layerId)] : []));
  return pair.reduce(removeOneSpot, doc);
}

function removeOneSpot(doc: StudioDoc, layerId: string): StudioDoc {
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      const at: number = s.layers.findIndex((l) => l.id === layerId);
      if (at < 0) return s;
      const edge: boolean = s.layers[at - 1]?.kind === "shape" && s.layers[at - 1]!.name === PHOTO_EDGE_SHAPE;
      return { ...s, layers: s.layers.flatMap((l, i) => (i === at ? instead(l) : edge && i === at - 1 ? [] : [l])) };
    }),
  };
}

let defaults: Set<string> | null = null;
/** Samples of templates as they were worded before: drafts of that time still hold them. */
const OLD_SAMPLES: readonly string[] = ["Caietul lui / al ei"];
const norm = (t: string): string => t.replace(/\s+/g, " ").trim().toLowerCase();

/** Every sample text of every template, in every language (normalised). */
function templateDefaultTexts(): Set<string> {
  if (defaults) return defaults;
  const out = new Set<string>(OLD_SAMPLES.map(norm));
  for (const tpl of STUDIO_TEMPLATES) {
    for (const layout of [...Object.values(tpl.layouts), tpl.stripThin ?? []]) {
      for (const l of layout ?? []) {
        if (l.k !== "text") continue;
        for (const v of Object.values(l.text)) out.add(norm(v));
      }
    }
  }
  defaults = out;
  return out;
}

/** The text is a template's own sample (the customer did not type it). */
export function isTemplateDefaultText(text: string): boolean {
  return templateDefaultTexts().has(norm(text));
}

/** The template's own words, as the customer left them. Documents saved before the mark (`by`): told by the words. */
export function isTemplateWords(l: StudioTextLayer, tall = false): boolean {
  return l.by != null ? l.by === "template" : isTemplateDefaultText(plainSlotText(l, tall));
}

/** The name a design shows (or keeps), as the customer left it: "" when not written or wiped out, null when it has no place for one. */
export function nameInDoc(doc: StudioDoc): string | null {
  const s = doc.surfaces[0];
  if (!s) return null;
  const at = s.layers.find((l): l is StudioTextLayer => l.kind === "text" && !l.hidden && l.bind === "name");
  if (at) return at.placeholder ? "" : plainSlotText(at, s.heightMm > s.widthMm).trim();
  if (doc.kept?.name) return doc.kept.name;
  // The one caption of a photo layout took the name: wiped out there, it is gone.
  return s.layers.some((l) => l.kind === "text" && !l.hidden && l.room != null && l.by === "visitor" && l.text.trim() === "") ? "" : null;
}

/** The name field of «Дизайн» and the design it stands beside. */
export interface NameBeside {
  /** The design's name last seen (`nameInDoc`). */
  seen: string | null;
  /** The name the field takes over from the design; null: nothing to take. */
  take: string | null;
  /** The name the design has: what a change here replaces (`renameInDoc`). */
  before: string;
}

/**
 * The design's name came later than the step: «Оформление» writes it at low
 * priority, so on a slow phone «Назад» right after the last letter opened this
 * step with the name of before. The field follows, unless the customer has
 * already typed here. Null: nothing new. Pure.
 */
export function followDocName(at: NameBeside, live: string | null, typed: string): NameBeside | null {
  if (live === at.seen) return null;
  const here: string = typed.trim();
  return { seen: live, take: here === at.before ? live : at.take, before: live ?? here };
}

/** The name changed (or wiped out) outside the form: its own field, and the caption that took it. */
export function renameInDoc(doc: StudioDoc, was: string, now: string): StudioDoc {
  const { name: _name, ...kept } = doc.kept ?? {};
  void _name;
  const tall = (s: StudioDoc["surfaces"][number]): boolean => s.heightMm > s.widthMm;
  return {
    ...doc,
    ...(doc.kept ? { kept: { ...kept, ...(now && doc.kept.name ? { name: now } : {}) } } : {}),
    surfaces: doc.surfaces.map((s) => ({
      ...s,
      layers: s.layers.map((l) => {
        if (l.kind !== "text") return l;
        if (l.bind === "name") return now || !l.placeholder ? typedText(l, now) : l;
        return was && !l.bind && l.by === "visitor" && plainSlotText(l, tall(s)).trim() === was ? typedText(l, now) : l;
      }),
    })),
  };
}

/**
 * Switch template keeping what the customer made (see `carryOverTemplate`),
 * except the old template's untouched theme texts: those are not carried, so
 * the new template shows its own (no «La mulți ani!» on a Christmas mug).
 */
/**
 * Puzzle of another format. A design made from a template whose layout changes with it (the heart has its own,
 * the rectangles the square one) is made from that template again on the new file, keeping the customer's photos
 * and words (`switchTemplateKeepTyped`): on the heart a square layout would lose its bottom line to the cut; with
 * the same layout it is shared out and pulled inside the new safe line (`puzzleIntoSafe`). A design of no template
 * is shared out over the new file as it is (`puzzleToSize`).
 */
export function puzzleToFormat(
  doc: StudioDoc,
  specs: readonly StudioSurfaceSpec[],
  from: PuzzleShape | null | undefined,
  lang: ShopLang,
): StudioDoc {
  const tpl: StudioTemplate | null = doc.kind === "puzzle" ? studioTemplateById(doc.templateId) : null;
  const to: PuzzleShape | null | undefined = specs[0]?.shape;
  if (!tpl) return puzzleToSize(doc, specs);
  // The same layout: shared out, then inside the new file's safe line (the magnetic card has a wider one).
  if (templateLayout(tpl, "puzzle", to) == null || templateLayout(tpl, "puzzle", to) === templateLayout(tpl, "puzzle", from)) return puzzleIntoSafe(puzzleToSize(doc, specs), specs);
  return switchTemplateKeepTyped(puzzleToSize(doc, specs), instantiateStudioTemplate(tpl, "puzzle", specs, lang));
}

export function switchTemplateKeepTyped(oldDoc: StudioDoc, newDoc: StudioDoc): StudioDoc {
  const tall: boolean = oldDoc.kind === "thermos" && (oldDoc.surfaces[0]?.heightMm ?? 0) > (oldDoc.surfaces[0]?.widthMm ?? 0);
  const marked: StudioDoc = {
    ...oldDoc,
    surfaces: oldDoc.surfaces.map((s) => ({
      ...s,
      layers: s.layers.map((l) => {
        if (l.kind !== "text") return l;
        // The monogram follows the name of the new template, the automatic line breaks stay behind.
        if (l.name === INITIAL_MARK) return { ...l, placeholder: true };
        if (tall && l.bind) return { ...l, text: plainSlotText(l, true), name: undefined, typed: undefined };
        if (l.room) return { ...l, text: plainSlotText(l, false), typed: undefined, ...(isTemplateWords(l) ? { placeholder: true } : {}) };
        return !l.bind && !l.placeholder && isTemplateWords(l) ? { ...l, placeholder: true } : l;
      }),
    })),
  };
  // Cards and flyers have «Datele mele» for that.
  if (isSheetKind(oldDoc.kind)) return carryOverTemplate(marked, newDoc);
  // Values an earlier template had no place for come along, and what this one has none for is kept.
  const typed = { ...(oldDoc.kept ?? {}), ...typedTexts(marked) };
  const fresh: StudioDoc = applyStudioFields(newDoc, typed);
  // A template without a photo spot does not get the photos laid over its own layout: they wait (`keptPhotos`).
  const photoSpot: boolean = (newDoc.surfaces[0]?.layers ?? []).some((l) => isPhoto(l) && l.bind !== "logo");
  const own: StudioImageSrc[] = photoSpot ? [] : (marked.surfaces[0]?.layers ?? []).flatMap((l) => (isPhoto(l) && l.bind !== "logo" && l.src ? [l.src] : []));
  const from: StudioDoc = photoSpot ? marked : withoutPhotos(marked);
  // The bound name goes into the new template's own name spot; a free copy of it would print it twice.
  const named: StudioDoc = fresh.surfaces[0]?.layers.some((l) => l.kind === "text" && !l.hidden && l.bind === "name") ? withoutFreeCopies(from, typed.name ?? boundName(fresh)) : from;
  const next: StudioDoc = withKeptPhotos(nameIntoSample(carryOverTemplate(named, fresh), newDoc, typed.name), [...own, ...(oldDoc.keptPhotos ?? [])]);
  const settled: StudioDoc = oldDoc.kind === "thermos" && oldDoc.surfaces[0]?.id !== newDoc.surfaces[0]?.id ? settleExtras(next, newDoc) : next;
  return withKept(settled, typed);
}

/** The first surface without the customer's photos (logo spots stay). */
function withoutPhotos(doc: StudioDoc): StudioDoc {
  const s0 = doc.surfaces[0];
  if (!s0) return doc;
  return { ...doc, surfaces: [{ ...s0, layers: s0.layers.filter((l) => !(isPhoto(l) && l.bind !== "logo" && l.src)) }, ...doc.surfaces.slice(1)] };
}

/** The name a document's bound name spot shows ("" when none). */
function boundName(doc: StudioDoc): string {
  const l = doc.surfaces[0]?.layers.find((x): x is StudioTextLayer => x.kind === "text" && !x.hidden && x.bind === "name" && !x.placeholder);
  return l ? l.text.trim() : "";
}

/** Free texts the customer typed that only repeat the name. */
function withoutFreeCopies(doc: StudioDoc, name: string | undefined): StudioDoc {
  const n: string = name?.trim() ?? "";
  if (!n) return doc;
  const tall = (s: StudioDoc["surfaces"][number]): boolean => s.heightMm > s.widthMm;
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => ({
      ...s,
      layers: s.layers.map((l) => (l.kind === "text" && !l.bind && !l.placeholder && l.by === "visitor" && plainSlotText(l, tall(s)).trim() === n ? { ...l, placeholder: true } : l)),
    })),
  };
}

/**
 * A typed name the new template has no name field for goes into its own name sample nobody wrote over («Анна и
 * Макс», not the initials «А & М»): back on a template where it was typed into such a spot, it is there again, as the
 * kept note promises.
 */
function nameIntoSample(doc: StudioDoc, tpl: StudioDoc, name: string | undefined): StudioDoc {
  const n: string = name?.trim() ?? "";
  const s = doc.surfaces[0];
  if (!n || !s) return doc;
  const texts: StudioTextLayer[] = s.layers.filter((l): l is StudioTextLayer => l.kind === "text" && !l.hidden);
  if (texts.some((l) => l.bind === "name" || (!l.placeholder && l.by !== "template" && plainSlotText(l, s.heightMm > s.widthMm).trim() === n))) return doc;
  const ids = new Set<string>(tpl.surfaces[0]?.layers.map((l) => l.id) ?? []);
  const sample = texts.find((l) => ids.has(l.id) && !l.bind && l.placeholder === true && l.name !== INITIAL_MARK && textRole(l.text) === "name" && /\p{L}{2}/u.test(l.text));
  if (!sample) return doc;
  return { ...doc, surfaces: [{ ...s, layers: s.layers.map((l) => (l.kind === "text" && (l.id === sample.id || (sample.twin && twinOf(l) === sample.twin)) ? typedText(l, n) : l)) }, ...doc.surfaces.slice(1)] };
}

const photoKey = (p: StudioImageSrc): string => p.localId ?? p.key ?? "";

/** Photos waiting for a spot fill the empty ones in order; those still without one stay kept. */
function withKeptPhotos(doc: StudioDoc, waiting: readonly StudioImageSrc[]): StudioDoc {
  const shown = (d: StudioDoc): Set<string> => new Set(d.surfaces.flatMap((s) => s.layers.flatMap((l) => (l.kind === "image" && l.src ? [photoKey(l.src)] : []))));
  const before: Set<string> = shown(doc);
  const seen = new Set<string>();
  const left: StudioImageSrc[] = waiting.filter((p) => {
    const k: string = photoKey(p);
    if (!k || before.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const filled: StudioDoc = fillStarterPhotos(doc, left);
  const now: Set<string> = shown(filled);
  const still: StudioImageSrc[] = left.filter((p) => !now.has(photoKey(p))).slice(0, 12);
  const { keptPhotos: _keptPhotos, ...rest } = filled;
  void _keptPhotos;
  return still.length ? { ...rest, keptPhotos: still } : rest;
}

/** The bound texts the customer typed, by field. */
export function typedTexts(doc: StudioDoc): NonNullable<StudioDoc["kept"]> {
  const f = fieldsFromDoc(doc);
  const out: NonNullable<StudioDoc["kept"]> = {};
  for (const k of STUDIO_TEXT_FIELD_KEYS) if (f[k]) out[k] = f[k];
  return out;
}

/** The document with the typed values it shows nowhere (`kept`); without the mark when it shows them all. */
export function withKept(doc: StudioDoc, typed: NonNullable<StudioDoc["kept"]>): StudioDoc {
  const shown = new Set<string>(doc.surfaces.flatMap((s) => s.layers.flatMap((l) => (l.kind === "text" && l.bind && !l.hidden ? [l.bind] : []))));
  const left = Object.entries(typed).filter(([k, v]) => !!v && !shown.has(k));
  const { kept: _kept, ...rest } = doc;
  void _kept;
  return left.length ? { ...rest, kept: Object.fromEntries(left) } : rest;
}

/** Along ↔ upright: what the new template has no place for keeps its size if it fits, and a free spot on the turned area. */
export function settleExtras(next: StudioDoc, tpl: StudioDoc): StudioDoc {
  const own = new Set(tpl.surfaces[0]!.layers.map((l) => l.id));
  const s = next.surfaces[0]!;
  const placed: StudioLayer[] = s.layers.filter((l) => own.has(l.id));
  for (const l of s.layers) {
    if (own.has(l.id)) continue;
    const k: number = Math.min(1, (s.widthMm * 0.86) / l.w, (s.heightMm * 0.86) / l.h);
    const w: number = l.w * k;
    const h: number = l.h * k;
    const centred = { ...l, rotation: 0, x: (s.widthMm - w) / 2, y: (s.heightMm - h) / 2, w, h, ...(l.kind === "text" ? { sizePt: Math.max(2, l.sizePt * k) } : {}) } as StudioLayer;
    placed.push(placeFree(centred, placed.filter((o) => !o.hidden).map((o) => layerBounds(o)), s));
  }
  return { ...next, surfaces: [{ ...s, layers: placed }, ...next.surfaces.slice(1)] };
}
