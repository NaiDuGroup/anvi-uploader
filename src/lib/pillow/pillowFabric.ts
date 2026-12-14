/**
 * The cushion covers we print (stock cards `PILLOW-…`): what each is made of,
 * as the shop, the Studio and the 3D need to know it. Pure and client-safe.
 */

export const PILLOW_FABRICS = ["satin", "linen", "sequin"] as const;
export type PillowFabric = (typeof PILLOW_FABRICS)[number];

/** Stock item (= variant) SKU of each cover. Other items of the category are not sold online. */
export const PILLOW_FABRIC_SKUS: Readonly<Record<PillowFabric, string>> = {
  satin: "PILLOW-SATIN-40",
  linen: "PILLOW-LINEN-43",
  sequin: "PILLOW-SEQUIN-40",
};

export function pillowFabricOfSku(sku: string): PillowFabric | null {
  return PILLOW_FABRICS.find((f) => PILLOW_FABRIC_SKUS[f] === sku) ?? null;
}

export function isPillowFabric(v: unknown): v is PillowFabric {
  return (PILLOW_FABRICS as readonly unknown[]).includes(v);
}

/** Side of the square cover, cm. */
export const PILLOW_COVER_CM: Readonly<Record<PillowFabric, number>> = { satin: 40, linen: 43, sequin: 40 };

/**
 * Colour of the bare fabric. Sublimation has no white ink: white in a design
 * is this colour on the cushion, and every other colour is dyed over it.
 */
export const PILLOW_FABRIC_HEX: Readonly<Record<PillowFabric, string>> = { satin: "#ffffff", linen: "#dccdb2", sequin: "#f6f6f8" };

/** Share of the flat cover the print takes (29 of 40 cm). */
export function pillowPrintShare(fabric: PillowFabric, printCm: number): number {
  return Math.min(1, Math.max(0.05, printCm / PILLOW_COVER_CM[fabric]));
}

/** What a side looks like: sequins are sewn on the front only, the back of that cover is plain white cloth. */
export function pillowSideFabric(fabric: PillowFabric, side: "front" | "back"): PillowFabric {
  return fabric === "sequin" && side === "back" ? "satin" : fabric;
}

/** The shop's own pictures of a cushion (`scripts/pillow/renderPillowPhotos.ts`). */
export function pillowPhotos(fabric: PillowFabric): string[] {
  return [1, 2, 3].map((n) => `/pillows/${fabric}-${n}.webp`);
}

/**
 * The stock cards carry a render of the bare cushion, for the staff only: the
 * shop has its own pictures above. Storage keys keep the uploaded file name, so
 * files named `pillow-blank-…` stay out of the shop gallery; a real photo with
 * any other name leads it.
 */
export const PILLOW_BLANK_PHOTO_MARK = "pillow-blank-";
