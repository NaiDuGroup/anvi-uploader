import type { ShopProduct } from "@/lib/storefront/types";
import type { StudioKind } from "./document";

/**
 * Products printed with white ink under the colour, from a transparent file:
 * the printer lays white under every dot that is not clear. A soft shadow is
 * half-clear black there, so it comes out as a white halo round the letters
 * (order #12322, a blue notebook): these products have no text shadow at all —
 * not offered, and one already in a design is not drawn, on screen as in print.
 * The same with the opacity of a layer: not offered, and text, photos, QR and
 * drawings are drawn solid (a template's see-through band over a photo stays).
 *
 * Notebook and pen: UV (a spiral notebook UV-DTF, the same file); thermos: UV;
 * apparel: DTF, white under everything from half opacity up (`dtfFilmJob.ts`).
 * A mug only when it is a UV one (`uvItem`: BUKS, RADEK, AKEBIA); other mugs,
 * cushions, puzzles and mouse pads are sublimation, cards and flyers paper.
 *
 * `StudioSurfaceSpec.whiteInk` carries the rule. Pure.
 */
const WHITE_INK_KINDS: ReadonlySet<StudioKind> = new Set<StudioKind>(["notebook", "pen", "thermos", "apparel"]);

export function printsWhiteInk(kind: StudioKind, product?: Pick<ShopProduct, "simpleKind"> | null): boolean {
  return WHITE_INK_KINDS.has(kind) || (kind === "mug" && product?.simpleKind === "uvItem");
}
