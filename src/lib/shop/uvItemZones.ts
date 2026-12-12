import type { PublicUvLineInput } from "@/lib/publicQuote/publicQuoteSchema";
import { shopUvItemProductForSku } from "@/lib/storefront/catalogConfig";
import { parseUvPrintNorms } from "@/lib/uv/uvPrintNorms";
import { stockItemPrintArea, stockItemPrintSizeEditable } from "@/lib/uv/stockItems";

/**
 * Why a storefront UV item line is refused: a main print size its product does
 * not sell, or a print side it does not offer (a `uvItem` prints one side: the
 * shop's «main» front zone — a bottle's back is not sold).
 */
export type ShopUvItemZoneCode = "uv_zone_size_mismatch" | "uv_zone_side_unavailable" | "uv_print_norms_mismatch";

export interface ShopUvItemRow {
  sku: string;
  attributes: unknown;
}

const near = (a: number | undefined, b: number): boolean => a != null && Math.abs(a - b) < 0.001;

/** The line prints the way the item card says (as `simpleQuoteLine` builds it). */
function asOnCard(line: Parameters<typeof shopUvItemZoneError>[0], attributes: unknown): boolean {
  const n = parseUvPrintNorms(attributes);
  const transfer: boolean = n.transfer === true;
  if ((line.technique === "transfer") !== transfer) return false;
  // UV-DTF: the engine fixes white and varnish itself.
  return transfer || line.zones.every((z) => z.whiteLayers === n.whiteLayers && z.varnish === n.varnish && z.primer === n.primer);
}

/**
 * Storefront check of a UV stock line (`uvItem` products). The size the order
 * and the workshop show is, by the item card:
 *
 * - print area, fixed: the engine takes the card's size, the sent one is
 *   ignored — nothing to check;
 * - print area the order may change (`printSizeEditable`, thermoses): the
 *   engine takes the SENT size at the same item price. Changing it is for staff
 *   and dealers; from the shop it must be the card's own, whatever the item;
 * - no print area: the product's fallback zone (`fallbackPrintAreaCm`).
 *
 * How it is printed (white layers, varnish, primer, direct or UV-DTF) is the
 * card's too: the customer does not choose it and the item price includes it,
 * so a line asking for anything else is refused (`uv_print_norms_mismatch`).
 *
 * Any zone beyond the one front zone the product offers is refused
 * (`uv_zone_side_unavailable`), whatever the card. Other SKUs pass (the public
 * quote prices any UV item). Pure.
 */
export function shopUvItemZoneError(
  line: Pick<PublicUvLineInput, "source" | "zones"> & { technique?: PublicUvLineInput["technique"] },
  item: ShopUvItemRow | null,
): ShopUvItemZoneCode | null {
  if (line.source !== "stock" || !item) return null;
  const config = shopUvItemProductForSku(item.sku);
  if (config?.mode === "simple" && (line.zones.length > 1 || line.zones.some((z) => z.placement !== "front"))) {
    return "uv_zone_side_unavailable";
  }
  if (config && !asOnCard(line, item.attributes)) return "uv_print_norms_mismatch";
  const card = stockItemPrintArea(item.attributes);
  const editable: boolean = card != null && stockItemPrintSizeEditable(item.attributes);
  if (card && !editable) return null;
  if (!editable && config?.mode !== "simple") return null;
  const want = card ?? config?.fallbackPrintAreaCm;
  const main = line.zones[0];
  if (!want || !main) return "uv_zone_size_mismatch";
  return near(main.widthCm, want.widthCm) && near(main.heightCm, want.heightCm) ? null : "uv_zone_size_mismatch";
}
