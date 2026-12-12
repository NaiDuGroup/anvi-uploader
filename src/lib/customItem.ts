import { z } from "zod";

/**
 * «Другое изделие (цену назначит студия)»: an order line for an item the
 * catalog has no type for (pillow, puzzle…). The dealer / staff give a free
 * name, the quantity, a comment and optionally files; there is no layout and
 * no stock write-off. The line has no price until the studio sets one (staff
 * «ручная цена» per piece, `OrderLine.manualUnitPriceMdl`).
 *
 * Client-safe (no server imports).
 */
export const CUSTOM_ITEM_PRODUCT_TYPE = "custom_item" as const;

export const CUSTOM_ITEM_NAME_MAX = 120;
export const CUSTOM_ITEM_COMMENT_MAX = 500;

export function isCustomItemProductType(pt: unknown): pt is typeof CUSTOM_ITEM_PRODUCT_TYPE {
  return pt === CUSTOM_ITEM_PRODUCT_TYPE;
}

/** `customItem` of a wizard / dealer order line. */
export const customItemLineInputSchema = z.object({
  name: z.string().trim().min(1, "custom_item_name_required").max(CUSTOM_ITEM_NAME_MAX),
  comment: z.string().trim().max(CUSTOM_ITEM_COMMENT_MAX).optional(),
});
export type CustomItemLineInput = z.infer<typeof customItemLineInputSchema>;

/** `OrderLine.customItemData`. */
export interface CustomItemLineData {
  name: string;
  comment?: string;
  quantity: number;
}

export function buildCustomItemLineData(input: CustomItemLineInput, quantity: number): CustomItemLineData {
  const comment = input.comment?.trim();
  return {
    name: input.name.trim(),
    ...(comment ? { comment } : {}),
    quantity: Math.max(1, Math.floor(quantity)),
  };
}

export function parseCustomItemLineData(raw: unknown): CustomItemLineData | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== "string" || !o.name.trim()) return null;
  const quantity = typeof o.quantity === "number" && Number.isFinite(o.quantity) && o.quantity >= 1 ? Math.floor(o.quantity) : 1;
  const comment = typeof o.comment === "string" && o.comment.trim() ? o.comment.trim() : undefined;
  return { name: o.name.trim(), ...(comment ? { comment } : {}), quantity };
}

/** «Подушка · 5 шт.» style one-line summary (name and pieces). */
export function customItemSummary(data: CustomItemLineData, piecesLabel: (n: number) => string): string {
  return `${data.name} · ${piecesLabel(data.quantity)}`;
}

/**
 * «Это не бумага?»: a «Другое изделие» name from the row's file — the file name
 * without its extension (a link: its last path part), editable afterwards.
 */
export function customItemNameFromFile(fileName: string | null | undefined): string {
  if (!fileName) return "";
  let base = fileName.trim();
  if (/^https?:\/\//i.test(base)) {
    try {
      base = decodeURIComponent(new URL(base).pathname.split("/").filter(Boolean).pop() ?? "");
    } catch {
      base = "";
    }
  }
  base = base.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_]+/g, " ").trim();
  return base.slice(0, CUSTOM_ITEM_NAME_MAX);
}

/**
 * Name + comment of a wizard row that becomes «Другое изделие» (the hint button,
 * «Тип для выбранных»): an empty name comes from the row's file, a typed name
 * and the comment are never replaced, no file → still empty.
 */
export function prefillCustomItem(
  current: { name: string; comment: string } | null | undefined,
  fileName: string | null | undefined,
): { name: string; comment: string } {
  return {
    name: current?.name.trim() ? current.name : customItemNameFromFile(fileName),
    comment: current?.comment ?? "",
  };
}
