import type { UvLineInput } from "@/lib/uv/uvLineInput";
import type { UvLineData } from "@/lib/uv/types";

/** The edit of a saved line with the main print size it already has (`savedMainZone`), while it is the same item. */
export function withSavedMainZone(input: UvLineInput | undefined, saved: UvLineData | null): UvLineInput | undefined {
  const z = saved?.source === "stock" ? saved.zones[0] : undefined;
  if (!input || !z || input.source !== "stock" || input.variantId !== saved?.item?.variantId) return input;
  return { ...input, savedMainZone: { widthCm: z.widthCm, heightCm: z.heightCm } };
}

/** Rebuild the operator's input from a stored snapshot (re-pricing on edit, editor prefill). */
export function uvInputFromLineData(data: UvLineData | null): UvLineInput | undefined {
  if (!data) return undefined;
  return {
    source: data.source,
    technique: data.technique ?? "direct",
    variantId: data.item?.variantId,
    clientItem: data.clientItem
      ? {
          description: data.clientItem.description,
          notes: data.clientItem.notes ?? undefined,
          ...(data.clientItem.itemWidthCm != null && data.clientItem.itemHeightCm != null
            ? { itemWidthCm: data.clientItem.itemWidthCm, itemHeightCm: data.clientItem.itemHeightCm }
            : {}),
          ...(data.clientItem.photo ? { photo: data.clientItem.photo } : {}),
        }
      : undefined,
    quantity: data.quantity,
    zones: data.zones.map((z) => ({
      id: z.id,
      placement: z.placement,
      placementLabel: z.placementLabel ?? undefined,
      widthCm: z.widthCm,
      heightCm: z.heightCm,
      whiteLayers: z.whiteLayers,
      varnish: z.varnish,
      primer: z.primer === true,
    })),
  };
}
