import { copyLayers, surfaceOf, type StudioDoc, type StudioSurface } from "./document";
import { CARD_BACK_ID, CARD_FRONT_ID, surfaceBase, type StudioSurfaceSpec } from "./surfaces";
import { switchTemplateKeepTyped } from "./personalise";

/**
 * The two sides of a cushion in a Studio document: the front always, the back
 * once the customer adds it (it costs extra). Pure.
 */

export const PILLOW_FRONT_ID = CARD_FRONT_ID;
export const PILLOW_BACK_ID = CARD_BACK_ID;

export function pillowHasBack(doc: Pick<StudioDoc, "surfaces">): boolean {
  return doc.surfaces.some((s) => s.id === PILLOW_BACK_ID);
}

/** Printed sides the order line is priced for. */
export function pillowSides(doc: Pick<StudioDoc, "surfaces">): 1 | 2 {
  return pillowHasBack(doc) ? 2 : 1;
}

/** `copy`: the front's design again (its own layers, free to change); `blank`: nothing yet. */
export function addPillowBack(doc: StudioDoc, specs: readonly StudioSurfaceSpec[], start: "copy" | "blank"): StudioDoc {
  const spec: StudioSurfaceSpec | undefined = specs.find((s) => s.id === PILLOW_BACK_ID);
  if (!spec || pillowHasBack(doc)) return doc;
  const front: StudioSurface = doc.surfaces[0]!;
  const back: StudioSurface =
    start === "copy"
      ? { ...surfaceBase(spec), background: front.background, layers: copyLayers(front.layers) }
      : { ...surfaceBase(spec), layers: [] };
  return { ...doc, surfaces: [...doc.surfaces, back] };
}

export function removePillowBack(doc: StudioDoc): StudioDoc {
  return pillowHasBack(doc) ? { ...doc, surfaces: doc.surfaces.filter((s) => s.id !== PILLOW_BACK_ID) } : doc;
}

/** One side alone, as the only surface: the form, the checks and the pictures of a side work on it. */
export function pillowSideDoc(doc: StudioDoc, surfaceId: string): StudioDoc {
  return { ...doc, surfaces: [surfaceOf(doc, surfaceId)] };
}

/** A template (`fresh`, a new front) put on one side, keeping what was typed and the photos there; the other side stays. */
export function applyTemplateToSide(doc: StudioDoc, fresh: StudioDoc, surfaceId: string): StudioDoc {
  const side: StudioDoc = switchTemplateKeepTyped(pillowSideDoc(doc, surfaceId), { ...fresh, surfaces: [fresh.surfaces[0]!] });
  const next: StudioSurface = side.surfaces[0]!;
  const { kept: _kept, keptPhotos: _keptPhotos, ...rest } = doc;
  void _kept;
  void _keptPhotos;
  return {
    ...rest,
    ...(side.kept ? { kept: side.kept } : {}),
    ...(side.keptPhotos ? { keptPhotos: side.keptPhotos } : {}),
    templateId: surfaceId === PILLOW_FRONT_ID ? fresh.templateId : doc.templateId,
    surfaces: doc.surfaces.map((s) => (s.id === surfaceId ? { ...next, id: s.id } : s)),
  };
}
