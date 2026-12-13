import { parsePublicQuoteLine, type PublicUvLineInput } from "@/lib/publicQuote/publicQuoteSchema";
import { shopUvItemProductForSku, type ShopProductConfig } from "@/lib/storefront/catalogConfig";
import { UV_DTF_WHITE_LAYERS } from "@/lib/uv/uvConstants";
import { parseUvPrintNorms } from "@/lib/uv/uvPrintNorms";
import { stockItemPrintArea, stockItemPrintSizeEditable } from "@/lib/uv/stockItems";

/**
 * Why a storefront UV item line is refused: a main print size its product does
 * not sell, or a print side it does not offer (a `uvItem` prints one side: the
 * shop's «main» front zone — a bottle's back is not sold).
 */
export type ShopUvItemZoneCode = "uv_zone_size_mismatch" | "uv_zone_side_unavailable";

export interface ShopUvItemRow {
  sku: string;
  attributes: unknown;
}

const near = (a: number | undefined, b: number): boolean => a != null && Math.abs(a - b) < 0.001;

/**
 * A raw cart quote with the item card's current print norms (white layers,
 * varnish, primer, direct or UV-DTF), as `simpleQuoteLine` builds it. The
 * customer never chooses them and the item price includes them, so the card
 * always wins: a cart (or an order being repeated) older than a change of the
 * card is printed the new way instead of refused, and crafted values do
 * nothing. Lines of other kinds and items outside the shop's catalog are
 * returned as they are. `products`: the merged catalog (items published from
 * their stock card too). Pure.
 */
export function withCardPrintNorms(
  raw: unknown,
  items: ReadonlyMap<string, ShopUvItemRow>,
  products?: readonly ShopProductConfig[],
): unknown {
  const p = parsePublicQuoteLine(raw);
  if (!p.ok || p.line.kind !== "uv" || p.line.source !== "stock" || !p.line.variantId) return raw;
  const item = items.get(p.line.variantId);
  if (!item || !shopUvItemProductForSku(item.sku, products)) return raw;
  const n = parseUvPrintNorms(item.attributes);
  const line: PublicUvLineInput = {
    ...p.line,
    zones: p.line.zones.map((z) => ({
      ...z,
      whiteLayers: n.transfer ? UV_DTF_WHITE_LAYERS : n.whiteLayers,
      varnish: n.varnish,
      primer: n.primer,
    })),
  };
  // Direct printing is the line without a technique, as the shop sends it.
  delete line.technique;
  return n.transfer ? { ...line, technique: "transfer" } : line;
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
 * How it is printed is the card's too, set by `withCardPrintNorms`.
 *
 * Any zone beyond the one front zone the product offers is refused
 * (`uv_zone_side_unavailable`), whatever the card. Other SKUs pass (the public
 * quote prices any UV item). Pure.
 */
export function shopUvItemZoneError(
  line: Pick<PublicUvLineInput, "source" | "zones">,
  item: ShopUvItemRow | null,
  products?: readonly ShopProductConfig[],
): ShopUvItemZoneCode | null {
  if (line.source !== "stock" || !item) return null;
  const config = shopUvItemProductForSku(item.sku, products);
  if (config?.mode === "simple" && (line.zones.length > 1 || line.zones.some((z) => z.placement !== "front"))) {
    return "uv_zone_side_unavailable";
  }
  const card = stockItemPrintArea(item.attributes);
  const editable: boolean = card != null && stockItemPrintSizeEditable(item.attributes);
  if (card && !editable) return null;
  if (!editable && config?.mode !== "simple") return null;
  const want = card ?? config?.fallbackPrintAreaCm;
  const main = line.zones[0];
  if (!want || !main) return "uv_zone_size_mismatch";
  return near(main.widthCm, want.widthCm) && near(main.heightCm, want.heightCm) ? null : "uv_zone_size_mismatch";
}
