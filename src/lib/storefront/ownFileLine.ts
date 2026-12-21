/**
 * Mugs, notebooks, pens, thermoses and mouse pads: an own file that is not the print's
 * exact size is fitted in the Studio («Ajustează în editor» opens it there,
 * `src/lib/studio/ownFile.ts`), so the order line is a Studio line (print PNG
 * at the zone size + layout JSON). Cushions and puzzles keep their own upload.
 * Pure.
 */
export const OWN_FILE_STUDIO_KINDS = ["mug", "notebook", "pen", "thermos", "mousepad"] as const;
export type OwnFileStudioKind = (typeof OWN_FILE_STUDIO_KINDS)[number];

export function isOwnFileStudioKind(kind: string | null | undefined): kind is OwnFileStudioKind {
  return (OWN_FILE_STUDIO_KINDS as readonly string[]).includes(kind ?? "");
}
