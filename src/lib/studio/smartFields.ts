import { INITIAL_MARK, plainSlotText } from "./thermosText";
import { z } from "zod";
import { qrPayload } from "./qr";
import { freePlace, placeFree } from "./layerFactory";
import { flowText, parseFlowName } from "./flow";
import { textRole, type StudioTextRole } from "./textRole";
import { formatPhoneForPrint } from "./phone";
import {
  SMART_FIELD_KEYS,
  layerBounds,
  studioId,
  type Rect,
  type SmartTextKey,
  type StudioDoc,
  type StudioImageLayer,
  type StudioImageSrc,
  type StudioLayer,
  type StudioQrLayer,
  type StudioSurface,
  type StudioTextLayer,
} from "./document";
import { hasDotSegment } from "@/lib/uploads/keyPath";
import { withoutSecondTwins } from "./twins";

/**
 * «Datele mele» / «Мои данные»: the customer's details, typed once, filled
 * into every template and product. Template texts are bound by key
 * (`bind: "name"`), so switching template keeps the text. Pure.
 *
 * Logo: an upload key (`uploads/…`) lives only 180 days, so the account keeps
 * the logo only when its key is durable (`shop-orders/…`, a file of a placed
 * order); otherwise the account stores no logo and the picture stays in this
 * browser (`localId`, IndexedDB) — see `accountStudioFields`.
 */

export const STUDIO_TEXT_FIELD_KEYS = ["name", "title", "company", "phone", "email", "site", "address"] as const satisfies readonly SmartTextKey[];
export const STUDIO_COLOR_FIELD_KEYS = ["brandColor1", "brandColor2", "brandColor3"] as const;
export type StudioColorFieldKey = (typeof STUDIO_COLOR_FIELD_KEYS)[number];

export type StudioFields = Partial<Record<SmartTextKey, string>> &
  Partial<Record<StudioColorFieldKey, string>> & { logo?: StudioImageSrc | null };

export const STUDIO_FIELD_MAX = 200;
/** Flyer texts that may be longer (a paragraph, a list of lines). */
export const STUDIO_LONG_FIELD_MAX = 400;
/** Flyer message fields («Datele tale» of a flyer; not shown for business cards). */
export const STUDIO_FLYER_FIELD_KEYS = ["headline", "subheadline", "body", "bullets", "offer", "date"] as const satisfies readonly SmartTextKey[];
const LOGO_KEY = /^(uploads|shop-orders)\/[^\\]+$/;

const text = z.string().trim().max(STUDIO_FIELD_MAX).optional();
const longText = z.string().trim().max(STUDIO_LONG_FIELD_MAX).optional();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).optional();

export const studioFieldsSchema = z
  .object({
    name: text,
    title: text,
    company: text,
    phone: text,
    email: text,
    site: text,
    address: text,
    headline: text,
    subheadline: text,
    body: longText,
    bullets: longText,
    offer: text,
    date: text,
    brandColor1: color,
    brandColor2: color,
    brandColor3: color,
    logo: z
      .object({
        key: z
          .string()
          .max(500)
          .regex(LOGO_KEY)
          .refine((k) => !hasDotSegment(k))
          .optional(),
        localId: z.string().max(80).optional(),
        naturalW: z.number().finite().min(1).max(100_000),
        naturalH: z.number().finite().min(1).max(100_000),
        mime: z.string().max(40).optional(),
      })
      .nullable()
      .optional(),
  })
  .strict();

/** Stored / received fields; empty object when malformed. */
export function parseStudioFields(v: unknown): StudioFields {
  const r = studioFieldsSchema.safeParse(v);
  return r.success ? cleanFields(r.data) : {};
}

/** Drop empty values. */
export function cleanFields(f: StudioFields): StudioFields {
  const out: StudioFields = {};
  for (const k of SMART_FIELD_KEYS) {
    if (k === "logo") continue;
    const v = f[k];
    if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
  }
  if (f.logo) out.logo = f.logo;
  return out;
}

/** What the account may keep: the logo only with a durable key (uploads expire after 180 days). */
export function accountStudioFields(f: StudioFields): StudioFields {
  const out: StudioFields = cleanFields(f);
  if (out.logo && !out.logo.key?.startsWith("shop-orders/")) delete out.logo;
  return out;
}

/** Fields of `b` win where set; the rest from `a`. */
export function mergeStudioFields(a: StudioFields, b: StudioFields): StudioFields {
  return cleanFields({ ...cleanFields(a), ...cleanFields(b) });
}

function mapLayers(doc: StudioDoc, fn: (l: StudioLayer) => StudioLayer): StudioDoc {
  return { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, layers: s.layers.map(fn) })) };
}

/**
 * Fill a document with the customer's fields: bound texts take the value
 * (an empty field keeps the template sample as a placeholder), the logo slot
 * takes the logo, brand-coloured shapes take the colour. Text box sizes are
 * not re-measured here (pure); the editor measures them after.
 */
export function applyStudioFields(doc: StudioDoc, fields: StudioFields): StudioDoc {
  const f: StudioFields = printedFields(cleanFields(fields), doc.kind);
  return mapLayers(doc, (l) => {
    if (l.kind === "text" && l.bind && l.bind !== "logo" && !l.bind.startsWith("brandColor")) {
      const v: string | undefined = f[l.bind as SmartTextKey];
      const colored: StudioTextLayer = l.bindColor && f[l.bindColor] ? { ...l, color: f[l.bindColor]! } : l;
      if (v) return { ...colored, text: flowText(v, parseFlowName(l.name)?.list).slice(0, 400), placeholder: false, by: "visitor" };
      return colored;
    }
    if (l.kind === "text" && l.bindColor && f[l.bindColor]) return { ...l, color: f[l.bindColor]! };
    if (l.kind === "image" && l.bind === "logo" && f.logo) return { ...l, src: f.logo };
    // An outline-only shape (a ring, a dashed coupon border) takes the colour on its outline.
    if (l.kind === "shape" && l.bindColor && f[l.bindColor]) return l.fill == null && l.stroke ? { ...l, stroke: f[l.bindColor]! } : { ...l, fill: f[l.bindColor]! };
    if (l.kind === "qr" && l.bind === "vcard") return { ...l, qr: { type: "vcard", data: vcardData(f) } };
    return l;
  });
}

/**
 * The fields as a business card / flyer prints them: a Moldovan phone in the
 * international style («069123456» → «+373 69 123 456», `phone.ts`). Other
 * products, and every other field, as typed.
 */
export function printedFields(fields: StudioFields, kind: string): StudioFields {
  if ((kind !== "card" && kind !== "flyer") || !fields.phone) return fields;
  const phone: string = formatPhoneForPrint(fields.phone);
  return phone === fields.phone ? fields : { ...fields, phone };
}

/** vCard fields of a contact QR from «Datele mele» (empty fields left out). */
export function vcardData(f: StudioFields): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["name", "company", "title", "phone", "email", "site", "address"] as const) {
    const v: string | undefined = f[k]?.trim();
    if (v) out[k] = v.slice(0, 300);
  }
  return out;
}

/** The fields as the document shows them now (editing a bound text on the canvas updates «Datele mele»). */
export function fieldsFromDoc(doc: StudioDoc): StudioFields {
  const out: StudioFields = {};
  for (const s of doc.surfaces) {
    for (const l of s.layers) {
      // Flyer flows are wrapped / list-formatted: the short edit keeps their source in the fields.
      if (l.kind === "text" && l.bind && !l.placeholder && l.text.trim() && !parseFlowName(l.name)) {
        const k = l.bind as SmartTextKey;
        // (An upright thermos name is broken into lines by the Studio: the field is what was typed.)
        if (!out[k]) out[k] = (doc.kind === "thermos" ? plainSlotText(l, s.heightMm > s.widthMm) : l.text).trim();
      } else if (l.kind === "image" && l.bind === "logo" && l.src && !out.logo) {
        out.logo = l.src;
      } else if (l.kind === "shape" && l.bindColor && l.fill && !out[l.bindColor]) {
        out[l.bindColor] = l.fill;
      }
    }
  }
  return out;
}

const isFreeText = (l: StudioLayer): l is StudioTextLayer => l.kind === "text" && !l.bind;
const isPhotoSlot = (l: StudioLayer): l is StudioImageLayer => l.kind === "image" && l.bind !== "logo";
const isQr = (l: StudioLayer): l is StudioQrLayer => l.kind === "qr";
/** A QR code the customer filled in (something to encode). */
const hasQrData = (l: StudioQrLayer): boolean => qrPayload(l.qr.type, l.qr.data) !== "";

/**
 * Switch template, keeping what the customer made: bound values move by key,
 * free texts the customer typed go into the new template's text spot meant
 * for them (`matchTextSlots`: name → name, age → number, words → words), photos into its photo slots in order, filled-in QR codes (type and
 * data) into its QR spots in order (the spot keeps the template's place and
 * colours); whatever does not fit is added on top as it was. The document
 * keeps its id (autosave, cart line).
 */
export function carryOverTemplate(oldDoc: StudioDoc, newDoc: StudioDoc): StudioDoc {
  let doc: StudioDoc = applyStudioFields(newDoc, fieldsFromDoc(oldDoc));
  const oldSurface: StudioSurface = oldDoc.surfaces[0]!;
  // A pair of the same words / photo on both sides of the mug counts as one.
  const oldLayers: StudioLayer[] = withoutSecondTwins(oldSurface.layers);
  const texts: StudioTextLayer[] = oldLayers.filter(isFreeText).filter((l) => !l.placeholder && !l.hidden && l.text.trim());
  const photos: StudioImageLayer[] = oldLayers.filter(isPhotoSlot).filter((l) => l.src && !l.hidden);
  const qrs: StudioQrLayer[] = oldSurface.layers.filter(isQr).filter((l) => !l.hidden && hasQrData(l));
  const textInto: Map<string, StudioTextLayer> = matchTextSlots(texts, doc.surfaces[0]?.layers ?? []);
  const placedTexts = new Set<StudioTextLayer>(textInto.values());
  const nameFrom: StudioTextLayer | undefined = textInto.get(NAME_SLOT);
  let pi = 0;
  let qi = 0;
  /** What went to the first of a pair goes to the other side too. */
  const twinText = new Map<string, StudioTextLayer>();
  const twinPhoto = new Map<string, StudioImageLayer>();
  doc = {
    ...doc,
    surfaces: doc.surfaces.map((s, si) => {
      if (si !== 0) return s;
      const layers: StudioLayer[] = s.layers.map((l) => {
        const from: StudioTextLayer | undefined = l.kind === "text" ? (l.bind === "name" ? nameFrom : !l.bind ? (textInto.get(l.id) ?? (l.twin ? twinText.get(l.twin) : undefined)) : undefined) : undefined;
        if (from && l.kind === "text") {
          if (l.twin) twinText.set(l.twin, from);
          return { ...l, text: from.text, placeholder: false, by: "visitor" };
        }
        if (isPhotoSlot(l) && !l.src && l.twin && twinPhoto.has(l.twin)) return { ...l, src: twinPhoto.get(l.twin)!.src, crop: { zoom: 1, ox: 0, oy: 0 } };
        if (isPhotoSlot(l) && !l.src && pi < photos.length) {
          const from: StudioImageLayer = photos[pi++]!;
          if (l.twin) twinPhoto.set(l.twin, from);
          return { ...l, src: from.src, crop: { zoom: 1, ox: 0, oy: 0 } };
        }
        if (isQr(l) && qi < qrs.length) {
          const from: StudioQrLayer = qrs[qi++]!;
          return { ...l, qr: { type: from.qr.type, data: { ...from.qr.data } } };
        }
        return l;
      });
      const extra: StudioLayer[] = [
        ...photos.slice(pi).map((l) => ({ ...l, id: studioId(), twin: undefined })),
        ...qrs.slice(qi).map((l) => ({ ...l, id: studioId() })),
        ...texts.filter((l) => !placedTexts.has(l)).map((l) => ({ ...l, id: studioId(), twin: undefined })),
        // Graphics from the library are always the customer's own: no template has them.
        ...oldSurface.layers.filter((l) => l.kind === "art" && !l.hidden).map((l) => ({ ...l, id: studioId() })),
      ];
      // What is kept on top moves off the new template's content where there is room (else stays: the check flags it).
      const placed: StudioLayer[] = [...layers];
      for (const l of extra) {
        const others: Rect[] = placed.filter((o) => !o.hidden && !isBackdrop(o, s)).map((o) => layerBounds(o));
        // Beside the photos, however large; over one only when there is nowhere else.
        const photosToo: Rect[] = placed.filter((o) => !o.hidden && (o.kind === "image" || !isBackdrop(o, s))).map((o) => layerBounds(o));
        const clear = l.rotation || l.kind !== "text" ? null : freePlace(l, photosToo, s);
        placed.push(l.rotation ? l : (clear ?? placeFree(l, others, s)));
      }
      return { ...s, layers: placed };
    }),
  };
  return { ...doc, id: oldDoc.id };
}

/** Key of the new template's bound name slot in `matchTextSlots`. */
const NAME_SLOT = "\u0000name";

/**
 * Where each free text the customer typed goes in the new template, by what
 * it is (`textRole`), not by order: an age into the template's number spot,
 * a date into its date spot, a name into its name spot (when «Datele mele»
 * did not fill it), any other words into a free text spot that holds words.
 * A name or words never land in a number / date spot (the big «30» of
 * «Fotografie și vârstă»); what finds no spot is kept on top.
 */
function matchTextSlots(texts: readonly StudioTextLayer[], newLayers: readonly StudioLayer[]): Map<string, StudioTextLayer> {
  const free: { id: string; role: StudioTextRole }[] = withoutSecondTwins(newLayers).filter(isFreeText).filter((l) => l.name !== INITIAL_MARK).map((l) => ({ id: l.id, role: textRole(l.text) }));
  const nameOpen: boolean = newLayers.some((l) => l.kind === "text" && l.bind === "name" && l.placeholder);
  const out = new Map<string, StudioTextLayer>();
  const take = (ok: (r: StudioTextRole) => boolean): string | null => {
    const slot = free.find((f) => !out.has(f.id) && ok(f.role));
    return slot ? slot.id : null;
  };
  const wordsSlot = (r: StudioTextRole) => r === "words" || r === "name";
  const numbers: StudioTextLayer[] = [];
  for (const t of texts) {
    const role: StudioTextRole = textRole(t.text);
    let id: string | null = null;
    if (role === "number") {
      id = take((r) => r === "number");
      if (!id) numbers.push(t);
    }
    else if (role === "date") id = take((r) => r === "date") ?? take(wordsSlot);
    else if (role === "name") id = nameOpen && !out.has(NAME_SLOT) ? NAME_SLOT : take(wordsSlot);
    else id = take(wordsSlot);
    if (id) out.set(id, t);
  }
  // A number as the caption («30»): a sample still to be written takes it; a greeting is not replaced by it.
  for (const t of numbers) {
    const slot = newLayers.find((l) => isFreeText(l) && l.name !== INITIAL_MARK && !out.has(l.id) && (l.placeholder || l.room != null) && textRole(l.text) !== "date");
    if (slot) out.set(slot.id, t);
  }
  return out;
}

/** A band / backdrop of the template (most of the width or height): content may sit on it. */
function isBackdrop(l: StudioLayer, s: Pick<StudioSurface, "widthMm" | "heightMm">): boolean {
  return (l.kind === "shape" || l.kind === "image") && (l.w >= s.widthMm * 0.8 || l.h >= s.heightMm * 0.8);
}

/** localStorage key of a guest's fields. */
export const STUDIO_FIELDS_STORAGE_KEY = "anvi_studio_fields";
