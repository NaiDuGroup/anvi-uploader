import { qrPayload } from "./qr";
import { isTemplateWords, settleExtras, switchTemplateKeepTyped, typedTexts, withKept } from "./personalise";
import { studioId, type SmartTextKey, type StudioDoc, type StudioImageLayer, type StudioLayer, type StudioQrLayer, type StudioSurface, type StudioTextLayer } from "./document";
import { inkForProduct } from "./productInk";
import { typedText } from "./typedText";
import { plainSlotText } from "./thermosText";

/**
 * «Вдоль» ↔ «Поперёк» without losing anything. The first turn draws the twin
 * template with the customer's texts, photos, logo and codes, and puts the
 * design they leave aside (`doc.turned`) with which layer became which. The
 * next turn brings that very design back — template, places, colours, the
 * fields the other way round had no room for — and only writes into it what
 * was changed meanwhile. Pure; the caller re-measures the texts.
 */

type Turned = NonNullable<StudioDoc["turned"]>;

const isTall = (s: StudioSurface): boolean => s.heightMm > s.widthMm;
const photoOf = (l: StudioImageLayer): string | null => l.src?.localId ?? l.src?.key ?? null;
const qrOf = (l: StudioQrLayer): string => `${l.qr.type}:${qrPayload(l.qr.type, l.qr.data)}`;

/** A template's own words («La mulți ani!») the customer left as they were. */
const isGreeting = (l: StudioLayer): boolean => l.kind === "text" && !l.bind && !l.name && isTemplateWords(l);

/** What a layer says, to find it again on the other side right after a turn; null for nothing of the customer's. */
function content(l: StudioLayer, tall: boolean): string | null {
  if (l.kind === "text") return l.placeholder || !l.text.trim() || isGreeting(l) ? null : `t:${plainSlotText(l, tall).trim().toLocaleLowerCase()}`;
  if (l.kind === "image") return photoOf(l) ? `p:${photoOf(l)}` : null;
  if (l.kind === "art") return `a:${l.artId}`;
  return l.kind === "qr" ? `q:${qrOf(l)}` : null;
}

/** Which layer of `here` came from which of `there`. */
function pairUp(here: StudioSurface, there: StudioSurface): Turned["pairs"] {
  const left = there.layers.map((l) => ({ id: l.id, kind: l.kind, what: content(l, isTall(there)) }));
  const greetings = there.layers.filter(isGreeting).map((l) => l.id);
  return here.layers.flatMap((l) => {
    if (isGreeting(l)) return greetings.length ? [{ here: l.id, there: greetings.shift()! }] : [];
    const what = content(l, isTall(here));
    const i = what == null ? -1 : left.findIndex((o) => o.kind === l.kind && o.what === what);
    return i < 0 ? [] : [{ here: l.id, there: left.splice(i, 1)[0]!.id }];
  });
}

/** The customer wrote these very words here already. */
const written = (l: StudioTextLayer, text: string, tall: boolean): boolean => !l.placeholder && l.by !== "template" && plainSlotText(l, tall).trim() === text.trim();

/** `to` with what its counterpart `from` holds now; itself when that is nothing new. */
function rewrite(to: StudioLayer, from: StudioLayer, fromTall: boolean, toTall: boolean): StudioLayer {
  if (to.kind === "text" && from.kind === "text") {
    if (isGreeting(from)) return to;
    const text: string = plainSlotText(from, fromTall);
    // Wiped out meanwhile: wiped out here too, not back again.
    if (!text.trim()) return typedText(to, "");
    return from.placeholder || written(to, text, toTall) ? to : typedText(to, text);
  }
  if (to.kind === "image" && from.kind === "image") {
    if (!from.src) return to;
    return photoOf(from) === photoOf(to) ? { ...to, src: from.src } : { ...to, src: from.src, crop: { zoom: 1, ox: 0, oy: 0 } };
  }
  if (to.kind === "art" && from.kind === "art") return { ...to, colors: from.colors, flipX: from.flipX };
  return to.kind === "qr" && from.kind === "qr" ? { ...to, qr: from.qr } : to;
}

/** The design put aside, with the customer's changes since. */
function bringBack(doc: StudioDoc, t: Turned, bodyHex: string | null): StudioDoc {
  const cur: StudioSurface = doc.surfaces[0]!;
  const tall: boolean = isTall(cur);
  const backTall: boolean = isTall(t.surface);
  const typed = { ...(doc.kept ?? {}), ...typedTexts(doc) };
  const fromOf = new Map(t.pairs.map((p) => [p.there, cur.layers.find((l) => l.id === p.here)]));
  const logo = cur.layers.find((l): l is StudioImageLayer => l.kind === "image" && l.bind === "logo" && !!l.src);
  const layers: StudioLayer[] = t.surface.layers.map((l) => {
    if (l.kind === "text" && l.bind) {
      const v: string | undefined = (typed as Partial<Record<SmartTextKey, string>>)[l.bind as SmartTextKey];
      if (v) return written(l, v, backTall) ? l : typedText(l, v);
      const wiped: boolean = !l.placeholder && cur.layers.some((x) => x.kind === "text" && x.bind === l.bind && !x.hidden && x.placeholder);
      return wiped ? typedText(l, "") : l;
    }
    const from = fromOf.get(l.id);
    if (from) return rewrite(l, from, tall, backTall);
    return l.kind === "image" && l.bind === "logo" && logo ? rewrite(l, logo, tall, backTall) : l;
  });
  // Added on the side being left: comes along, in a free place.
  const known = new Set(t.pairs.map((p) => p.here));
  const there = new Set(layers.flatMap((l) => content(l, backTall) ?? []));
  const added: StudioLayer[] = cur.layers.filter((l) => {
    const what = content(l, tall);
    return !l.hidden && !known.has(l.id) && what != null && (l.kind === "art" || !there.has(what)) && !(l.kind === "text" && (l.bind || l.name)) && !(l.kind === "image" && l.bind);
  });
  const back: StudioDoc = { ...doc, templateId: t.templateId, surfaces: [{ ...t.surface, layers }] };
  const full: StudioDoc = added.length ? settleExtras({ ...back, surfaces: [{ ...t.surface, layers: [...layers, ...added.map((l) => ({ ...l, id: studioId() }))] }] }, back) : back;
  return withKept(inkForProduct(full, bodyHex), typed);
}

const isLogo = (l: StudioLayer): l is StudioImageLayer => l.kind === "image" && l.bind === "logo";
const hasLogoPlace = (doc: StudioDoc): boolean => doc.surfaces.some((s) => s.layers.some(isLogo));

/** A design that never had a logo gets no empty place for one by turning: it would have to be filled or deleted. */
function withoutEmptyLogo(doc: StudioDoc): StudioDoc {
  return { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, layers: s.layers.filter((l) => !isLogo(l) || !!l.src) })) };
}

/**
 * The other way round. `twin`: the fresh counterpart template, used when there
 * is no design put aside (the first turn, or another template picked since).
 */
export function turnThermosDoc(doc: StudioDoc, twin: StudioDoc | null, bodyHex: string | null): StudioDoc {
  const t: Turned | undefined = canBringBack(doc) ? doc.turned : undefined;
  if (!t && !twin) return doc;
  const next: StudioDoc = t ? bringBack(doc, t, bodyHex) : switchTemplateKeepTyped(doc, hasLogoPlace(doc) ? twin! : withoutEmptyLogo(twin!));
  const aside: StudioSurface = doc.surfaces[0]!;
  return { ...next, turned: { templateId: doc.templateId, surface: aside, pairs: pairUp(next.surfaces[0]!, aside) } };
}

/** A design put aside lies the other way round (a document resized or edited by older code may hold a stale one). */
export function canBringBack(doc: StudioDoc): boolean {
  return doc.kind === "thermos" && !!doc.turned && doc.turned.surface.id !== doc.surfaces[0]?.id;
}
