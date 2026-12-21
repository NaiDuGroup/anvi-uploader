import { z } from "zod";
import {
  SHOP_DESIGN_MAX_PHOTOS,
  SHOP_DESIGN_TEXT_MAX,
  SHOP_EDITOR_KINDS,
  SHOP_STUDIO_PREVIEW_MAX,
  STUDIO_APPROVAL_CHECKS,
  designVariantMismatch,
  type ShopEditorKind,
  type ShopStudioFile,
} from "@/lib/storefront/design";
import type { ShopQuoteLine } from "@/lib/storefront/types";
import type { AdminOrderLineInput, FileInput } from "@/lib/validations";
import { hasDotSegment } from "@/lib/uploads/keyPath";
import { isOwnFileStudioKind, type OwnFileStudioKind } from "@/lib/storefront/ownFileLine";

/**
 * Checkout side of a storefront design line (made in the shop-mode editor):
 * the order line gets the studio editor's layout JSON and its print file the
 * editor's `paperType` (`mug_layout` / `notebook_layout` / `pen_layout`), so
 * the admin sees exactly what an order from print.anvi.md/mug looks like.
 * Pure (unit-tested without the database).
 */

const photoKey = z
  .string()
  .trim()
  .min(1)
  .max(500)
  // An order-scope upload (`uploads/<13-digit ms>-…`), as `POST /api/upload-url` issues it.
  .regex(/^uploads\/\d{13}-[^\\]+$/, { message: "invalid_file_key" })
  .refine((k) => !hasDotSegment(k), { message: "invalid_file_key" });

/** Same fields as `mugLayoutDataSchema` (notebook / pen are identical), with storefront limits. */
export const shopDesignLayoutSchema = z.object({
  templateId: z.string().trim().min(1).max(100),
  text: z.string().max(SHOP_DESIGN_TEXT_MAX),
  fontFamily: z.string().trim().min(1).max(100),
  textColor: z.string().trim().min(1).max(40),
  backgroundColor: z.string().trim().min(1).max(40),
  photoUrls: z.array(photoKey).max(SHOP_DESIGN_MAX_PHOTOS),
  photoSettings: z
    .array(
      z.object({
        fitMode: z.enum(["cover", "contain"]),
        alignment: z.enum(["left", "center", "right"]),
        verticalAlignment: z.enum(["top", "center", "bottom"]).optional().default("center"),
        naturalWidth: z.number().positive().max(100_000).optional(),
        naturalHeight: z.number().positive().max(100_000).optional(),
      }),
    )
    .max(SHOP_DESIGN_MAX_PHOTOS),
});

/** ANVI Studio approval («Verifică designul») of a design line. */
export const shopLineStudioSchema = z.object({
  v: z.literal(1),
  docId: z.string().trim().min(1).max(60),
  approvedAt: z.string().datetime(),
  checks: z.array(z.enum(STUDIO_APPROVAL_CHECKS)).max(6),
  preview: z
    .string()
    .max(SHOP_STUDIO_PREVIEW_MAX)
    .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
  templateId: z.string().max(80).optional(),
  variantId: z.string().trim().min(1).max(64).optional(),
});

export const shopLineDesignSchema = z.object({
  editor: z.enum(SHOP_EDITOR_KINDS),
  layout: shopDesignLayoutSchema,
  studio: shopLineStudioSchema.optional(),
});

/** `templateId` of a layout made in ANVI Studio (`studio` / `studio:<template>`, see `src/lib/studio/legacy.ts`). */
function isStudioTemplateId(id: string): boolean {
  return id === "studio" || id.startsWith("studio:");
}

/**
 * A Studio design line must carry the customer's approval («Am verificat
 * designul»): without it the checkout refuses the line (`studio_not_approved`).
 * Lines of the old editor need none. An approval made for another variant than
 * the line orders is refused too (`studio_other_variant`); approvals without a
 * variant (carts older than 2026-12) are taken as they are.
 */
export type ShopDesignProblem = "studio_not_approved" | "studio_other_variant";

export function shopDesignApprovalProblem(design: ShopCheckoutDesign | undefined, quote?: ShopQuoteLine): ShopDesignProblem | null {
  if (!design) return null;
  // Drawn and approved for another colour / size than ordered: the workshop would print it on the wrong one.
  if (quote && designVariantMismatch(design.studio, quote)) return "studio_other_variant";
  if (!isStudioTemplateId(design.layout.templateId)) return null;
  return design.studio?.approvedAt ? null : "studio_not_approved";
}

/**
 * A reused Studio print file («Repetă comanda», no design on the line) is good
 * for the variant it was made for only (`studio_file_other_variant`).
 */
export function studioFileProblem(file: ShopStudioFile | undefined, quote: ShopQuoteLine): "studio_file_other_variant" | null {
  return designVariantMismatch(file, quote) ? "studio_file_other_variant" : null;
}

export type ShopCheckoutDesign = z.infer<typeof shopLineDesignSchema>;

/** `paperType` of the studio editor's print file. */
export function designFilePaperType(kind: ShopEditorKind): string {
  return `${kind}_layout`;
}

/**
 * The admin order line of a design line: layout JSON on the line and the
 * editor's paper type on its files. Lines of another kind (a mug design on a
 * notebook line — never sent by the shop) are left as they are. Business
 * cards (`card`) are a `business_card` sheet line: their files keep the
 * front / back paper types the imposition reads. Flyers (`flyer`) are a
 * `flyer` sheet line (the same name as the editor): returned unchanged too.
 */
export function applyShopDesign(input: AdminOrderLineInput, design: ShopCheckoutDesign | undefined): AdminOrderLineInput {
  if (!design || input.productType !== design.editor) return input;
  // Flyers (`flyer`): a print-shop sheet line whose `productType` is also "flyer" — its files keep
  // the front / back face paper types (`shopLineFiles`) the imposition reads; no layout JSON.
  if (design.editor === "flyer") return input;
  const files: FileInput[] = input.files.map((f) => ({ ...f, paperType: designFilePaperType(design.editor) }));
  const layout = design.layout;
  switch (design.editor) {
    case "mug":
      return { ...input, files, mugLayoutData: layout };
    case "notebook":
      return { ...input, files, notebookLayoutData: layout };
    case "pen":
      return { ...input, files, penLayoutData: layout };
  }
}

/**
 * The kind a design of this line must be: mug / notebook / pen lines by their quote kind, UV stock lines by
 * their product's Studio kind (UV mugs, pens, thermoses), a sublimation line of a mouse pad (`mousepad`); null
 * for the rest. Pure.
 */
export function studioOnlyEditor(quoteKind: string, productStudioKind?: string | null): OwnFileStudioKind | null {
  if (quoteKind === "mug" || quoteKind === "notebook" || quoteKind === "pen") return quoteKind;
  if (quoteKind === "sublimation") return productStudioKind === "mousepad" ? "mousepad" : null;
  return quoteKind === "uv" && productStudioKind !== "mousepad" && isOwnFileStudioKind(productStudioKind) ? productStudioKind : null;
}

/**
 * A design sent with a mug / notebook / pen / thermos / mouse pad line skips the exact-size check of its file (the
 * editor drew it on the zone), so it must be a real one (`own_file_needs_design` otherwise): of this very
 * product kind; one made in ANVI Studio approved by the customer; a UV item (UV mug / pen, thermos) has no
 * older editor, so its design is a Studio one. A file without a design is measured like any other. Pure.
 */
export function ownFileProblem(args: {
  editor: OwnFileStudioKind | null;
  /** The line's quote kind (`mug` / `notebook` / `pen` may carry a design of the old editor). */
  quoteKind: string;
  design?: ShopCheckoutDesign;
}): "own_file_needs_design" | null {
  const { editor, design } = args;
  if (!editor || !design) return null;
  if (design.editor !== editor) return "own_file_needs_design";
  const studio: boolean = isStudioTemplateId(design.layout.templateId);
  const oldEditor: boolean = args.quoteKind === editor && editor !== "thermos";
  if (!studio && !oldEditor) return "own_file_needs_design";
  if (studio && !design.studio?.approvedAt) return "own_file_needs_design";
  return null;
}
