import { parseOrderLineSetData } from "@/lib/giftSet/giftSet";
import { lineArtworkRule, type LineArtworkRule } from "@/lib/files/lineArtwork";
import { parseUvLineData } from "./parseUvLineData";
import type { UvLineData } from "./types";

/** Customer-safe view of a UV line: what is printed on what, without costs or margins. */
export type UvPublicSummary = {
  source: UvLineData["source"];
  item: Pick<NonNullable<UvLineData["item"]>, "name" | "names" | "variantLabel" | "colorHex"> | null;
  /** Catalog code of the stock item; production views only. */
  sku?: string | null;
  /** Storage key of the stock item's photo (`fillStockLinePhotoKeys`); absent when unknown or no stock item. */
  photoKey?: string | null;
  clientItemDescription: string | null;
  /** «Набор» C: the item is the set's («Термос из набора · чёрный»), not the client's. */
  giftSetItem?: boolean;
  /** Staff notes on the client's item; production views only. */
  clientItemNotes?: string | null;
  /** Real size of the client's item (the zones are the print size inside it); the unit comes from the UI language. */
  clientItemSize?: { widthCm: number; heightCm: number } | null;
  /** Photo of the client's item (the customer's own upload, so shown in the cabinet too). */
  clientItemPhoto?: { fileUrl: string; fileName: string } | null;
  /** Our thermos: the size a replaced file must have. */
  artworkRule?: LineArtworkRule;
  /** UV-DTF: printed through a film. */
  transfer?: true;
  quantity: number;
  zones: {
    placement: UvLineData["zones"][number]["placement"];
    placementLabel: string | null;
    /** Print size; rendered as «14.5×21 см / cm» with the UI language's unit. */
    widthCm: number;
    heightCm: number;
    /** White underbase layers; production views only. */
    whiteLayers?: number;
    /** Varnish is a finish the customer chose, so it is always shown. */
    varnish: boolean;
    /** Hand priming; production views only. */
    primer?: boolean;
  }[];
};

/**
 * Customer-safe by default; `production: true` (staff views) adds the white underbase / primer
 * settings and the staff notes on a client item.
 */
export function toUvPublicSummary(
  raw: unknown,
  opts: { production?: boolean; setData?: unknown; photoKey?: string | null } = {},
): UvPublicSummary | null {
  const data: UvLineData | null = parseUvLineData(raw);
  if (!data) return null;
  const artworkRule = lineArtworkRule({ productType: "uv_print", uvLineData: data, setData: opts.setData });
  const production: boolean = opts.production === true;
  const set = opts.setData != null ? parseOrderLineSetData(opts.setData) : null;
  return {
    source: data.source,
    ...(data.technique === "transfer" || data.source === "stickers" ? { transfer: true as const } : {}),
    item: data.item
      ? {
          name: data.item.name,
          names: data.item.names,
          variantLabel: data.item.variantLabel,
          colorHex: data.item.colorHex ?? null,
        }
      : null,
    ...(production && data.item ? { sku: data.item.sku ?? null } : {}),
    ...(data.item && opts.photoKey ? { photoKey: opts.photoKey } : {}),
    clientItemDescription: data.clientItem?.description ?? null,
    ...(set?.kind === "ready" && set.zoneId && data.source === "client" ? { giftSetItem: true } : {}),
    ...(production ? { clientItemNotes: data.clientItem?.notes ?? null } : {}),
    ...(data.clientItem?.itemWidthCm != null && data.clientItem.itemHeightCm != null
      ? {
          clientItemSize: { widthCm: data.clientItem.itemWidthCm, heightCm: data.clientItem.itemHeightCm },
        }
      : {}),
    ...(data.clientItem?.photo
      ? { clientItemPhoto: { fileUrl: data.clientItem.photo.fileUrl, fileName: data.clientItem.photo.fileName } }
      : {}),
    ...(artworkRule ? { artworkRule } : {}),
    quantity: data.quantity,
    zones: data.zones.map((z) => ({
      placement: z.placement,
      placementLabel: z.placementLabel,
      widthCm: z.widthCm,
      heightCm: z.heightCm,
      ...(production ? { whiteLayers: z.whiteLayers } : {}),
      varnish: z.varnish,
      ...(production ? { primer: z.primer === true } : {}),
    })),
  };
}
