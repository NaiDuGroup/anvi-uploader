/**
 * The one rule for «is this a heat-changing (chameleon) mug?», shared by the
 * product look (`mugLook`), the colour designs are made on (`StudioApp`), the
 * 3D view bar and its Rece / Fierbinte switch. Such a mug is dark when cold;
 * under the coating the body is white, and the print shows with a hot drink.
 * Its 3D finish is plain «matte» / «glossy», so the names, the slug or the SKU
 * are what mark it. Pure.
 */
export const MAGIC_MUG_RE =
  /magic|magică|magica|магик|маджик|хамелеон|chameleon|cameleon|camelion|термо-?маг|термочувств|termosensib|heat[- ]?(?:reveal|sensitive|changing)|colou?r[- ]?changing/i;

/** Heat-changing mugs whose card name does not say so (owner, 2026-12-14): only «fully black», «black inside». */
const MAGIC_MUG_SKUS: ReadonlySet<string> = new Set(["CTMM-320", "CNC-320", "CMNMI-320"]);

/** True when any of the texts (names, slug, SKU, finish name) marks a magic mug. */
export function isMagicMugText(...texts: readonly (string | null | undefined)[]): boolean {
  return texts.some((t) => typeof t === "string" && (MAGIC_MUG_RE.test(t) || MAGIC_MUG_SKUS.has(t.trim().toUpperCase())));
}
