import { z } from "zod";
import { ISSUE_REASON_CODES } from "@/lib/issueReasonCode";
import { GIFT_SET_MAX_QUANTITY } from "@/lib/giftSet/giftSet";
import { ORDER_STAFF_NOTES_MAX } from "@/lib/orderNotesLimit";
import { CUSTOM_ITEM_PRODUCT_TYPE, customItemLineInputSchema } from "@/lib/customItem";
import { isStockItemProductType, STOCK_ITEM_MAX_QUANTITY, STOCK_ITEM_PRODUCT_TYPE, stockItemLineInputSchema } from "@/lib/stockItem/stockItem";
import { DEALER_CANCEL_REASON_MAX, DEALER_CANCEL_REASON_MIN } from "@/lib/dealerOrderModify";
import { LF_ROLL_PACK_MAX_QUANTITY } from "@/lib/largeFormat/largeFormatRollConstants";
import { lfFinishingInputSchema } from "@/lib/largeFormat/lfFinishing";
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import {
  isLfContourCutFamily,
  LF_CONTOUR_CUT_MAX_QUANTITY,
  lfContourCutInputSchema,
  lfContourCutPieceIssue,
} from "@/lib/largeFormat/lfContourCut";
import { LF_KIT_IDS } from "@/lib/largeFormat/lfKits";
import {
  BUSINESS_CARD_MAX_QUANTITY,
  BUSINESS_CARD_SIDES,
} from "@/lib/businessCard/businessCardConstants";
import {
  SHEET_PRODUCT_PRESET_IDS,
  isSheetProductPresetFor,
  isSheetProductType,
  sheetProductConfig,
  type SheetProductPresetId,
} from "@/lib/sheetProduct/sheetProductConfig";
import { FLYER_MAX_QUANTITY } from "@/lib/flyer/flyerConstants";
import {
  STICKER_CUT_MODES,
  STICKER_RESOLVED_CUT_MODES,
  STICKER_MAX_SIDE_MM,
  STICKER_MIN_SIDE_MM,
  STICKER_QUANTITY_MODES,
  STICKER_SHAPES,
  STICKER_SHEET_FORMATS,
} from "@/lib/stickerSheet/stickerSheet";
import { STICKER_POOLED_MAX_FILES } from "@/lib/stickerSheet/stickerSheetFiles";
import {
  POSTCARD_LAMINATIONS,
  POSTCARD_MAX_CREASE_LINES,
  POSTCARD_PURPOSES,
  POSTCARD_SHEET_FORMATS,
  PRICE_EXCEPTION_MAX_MDL,
} from "@/lib/postcard/postcard";
import { POSTCARD_BINDINGS, POSTCARD_BINDING_EDGES, POSTCARD_PACK_MAX_CARDS, type PostcardPackData } from "@/lib/postcard/postcardPack";
import {
  POSTCARD_PACK_MAX_COPIES,
  POSTCARD_PACK_MAX_GROUP_LENGTH,
  postcardPackIssue,
  type PostcardPackFileRef,
} from "@/lib/postcard/postcardPackFiles";
import {
  GUEST_MAX_COPIES,
  GUEST_PRODUCT_MAX_QUANTITY,
  isValidOrderPhone,
} from "@/lib/guestOrderLimits";
import { dtfLineInputSchema } from "@/lib/dtf/dtfLineInput";
import { uvLineInputSchema } from "@/lib/uv/uvLineInput";
import { studioInfoSchema } from "@/lib/studioInfo/studioInfo";
import { sublimationLineInputSchema } from "@/lib/sublimation/sublimationLineInput";
import {
  BUSINESS_EXPENSE_PERIODS,
  BUSINESS_EXPENSE_TYPES,
  productionCostsConfigSchema,
} from "@/lib/accounting/types";
import { LF_CANVAS_EDGES } from "@/lib/largeFormat/canvasEdge";
import { isMagnetSize, photoPaperType, SHOP_PHOTO_FINISHES, SHOP_PRINT_SIDES, shopPhotoSize } from "@/lib/storefront/printPrices";
import { hasDotSegment } from "@/lib/uploads/keyPath";

/**
 * Shared shape for MDL money values that map to `Decimal(12, 2)` DB
 * columns (`Order.price`, `StockVariant.sellPrice/dealerPrice/purchaseCost`).
 * Accepts non-negative `number`s with at most 2
 * fractional digits — `1`, `1.5`, `1.50`, `100.99` are valid; `1.234`,
 * negatives, and values beyond the column width are rejected.
 *
 * The 2dp check uses `Math.round(n * 100) === n * 100`, which mirrors
 * `round2` semantics and tolerates the float representation issues that
 * `parseFloat("1.5")` would otherwise hide.
 */
export const mdlPriceSchema = z
  .number()
  .nonnegative("price_non_negative")
  .max(99_999_999.99, "price_too_large")
  .refine((n) => Math.round(n * 100) === n * 100, {
    message: "price_max_2_decimals",
  });

export const FILE_NAME_MAX_LENGTH = 255;
export const FILE_URL_MAX_LENGTH = 2048;

/**
 * Display file name from the client (guest input): drop control characters
 * and `<>"` (HTML / header-quoting breakers) and cap at 255 characters,
 * keeping a short extension. Truncates instead of rejecting so a walk-in
 * order with a very long camera/export name still goes through.
 */
export function sanitizeDisplayFileName(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001f\u007f<>"]/g, "").trim();
  if (cleaned.length <= FILE_NAME_MAX_LENGTH) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  const ext = dot > 0 && cleaned.length - dot <= 12 ? cleaned.slice(dot) : "";
  return cleaned.slice(0, FILE_NAME_MAX_LENGTH - ext.length) + ext;
}

/**
 * «Наклейки на листе» · «Пакет файлов»: one design's own size (mm, as ordered; a
 * circle: its diameter both ways). null / absent = the line's size. Ignored on
 * other lines; stored only on a line of mixed sizes (`stickerFileSizeColumns`).
 */
export const stickerFileSizeSchema = z.object({
  widthMm: z.number().min(STICKER_MIN_SIDE_MM).max(STICKER_MAX_SIDE_MM),
  heightMm: z.number().min(STICKER_MIN_SIDE_MM).max(STICKER_MAX_SIDE_MM),
});

export const fileSchema = z.object({
  fileName: z
    .string()
    .max(4 * FILE_NAME_MAX_LENGTH, "file_name_too_long")
    .transform(sanitizeDisplayFileName)
    .pipe(z.string().min(1, "File name is required").max(FILE_NAME_MAX_LENGTH)),
  fileUrl: z
    .string()
    .min(1, "File URL or key is required")
    .max(FILE_URL_MAX_LENGTH, "file_url_too_long"),
  // Upper bound = the admin copies input (`MAX_ADMIN_COPIES`); guests get a
  // tighter cap in `guestOrderFieldIssues`. Not `.int()` here: staff paths
  // share this schema and were never checked for fractional values.
  copies: z.number().min(1, "At least 1 copy required").max(1_000_000),
  color: z.enum(["bw", "color"]),
  paperType: z.string().max(100).optional(),
  pageCount: z.number().int().min(1).max(100_000).optional(),
  /** Sticker «Пакет файлов»: this design's own size; null / absent = the line's. */
  stickerSize: stickerFileSizeSchema.nullable().optional(),
});

/**
 * «Фото / Документ» of a file on the walk-in page (`lib/walkIn/printPrice.ts`).
 * The server prices the file from it; absent = a page opened before the choice
 * existed: the order is accepted without a price, as it was.
 */
const walkInPrintChoiceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("photo"),
      size: z.string().refine((v) => shopPhotoSize(v) !== null, "photo_size_invalid").nullable(),
      finish: z.enum(SHOP_PHOTO_FINISHES),
      magnet: z.literal(true).optional(),
      card: z.enum(["portrait", "landscape"]).optional(),
      whole: z.literal(true).optional(),
    })
    .refine((v) => !v.magnet || (v.size !== null && isMagnetSize(v.size)), { message: "magnet_size_invalid", path: ["size"] }),
  z.object({ kind: z.literal("doc"), sides: z.enum(SHOP_PRINT_SIDES) }),
]);

/**
 * «Фотомагнит» (staff and dealer wizard, `paper_print` files only): the photo is
 * glued on a magnetic sheet. null = printed on paper; absent on an edit = as
 * stored. The size decides `paperType` and the colour, whatever the client sent.
 */
export const photoMagnetSchema = z.object({
  size: z.string().refine(isMagnetSize, "magnet_size_invalid"),
  finish: z.enum(SHOP_PHOTO_FINISHES),
  /** Polaroid: the card and the photo kept whole; dropped for other sizes when stored. */
  card: z.enum(["portrait", "landscape"]).optional(),
  whole: z.literal(true).optional(),
});

function withMagnetPaper<F extends { photoMagnet?: { size: string } | null; paperType?: string; color?: "bw" | "color" }>(file: F): F {
  return file.photoMagnet ? { ...file, paperType: photoPaperType(file.photoMagnet.size), color: "color" as const } : file;
}

/** «Фото» on paper in the staff wizard: glossy or matte; null = no photo; absent on an edit = as stored. */
const photoFinishSchema = z.enum(SHOP_PHOTO_FINISHES).nullable().optional();

/** «Повторить заказ»: what the record of the repeated line said of the file (`walkIn/repeatPrint.ts`). */
const repeatedPrintFields = {
  photoLook: photoMagnetSchema.pick({ card: true, whole: true }).optional(),
  docSides: z.enum(["one", "two"]).optional(),
};

/** A new file in the staff / dealer order wizard; the public upload takes {@link fileSchema}. */
export const wizardFileSchema = fileSchema.extend({ photoMagnet: photoMagnetSchema.nullable().optional(), photoFinish: photoFinishSchema, ...repeatedPrintFields }).transform(withMagnetPaper);

/**
 * Product types a guest upload / retail cabinet order may have: every
 * {@link PRODUCT_TYPES} but the staff / dealer-wizard «Другое изделие».
 */
export const PUBLIC_PRODUCT_TYPES = [
  "paper_print",
  "mug",
  "notebook",
  "pen",
  "large_format_print",
  "business_card",
  "flyer",
  "sticker_sheet",
  "postcard",
  "dtf_apparel",
  "uv_print",
  "sublimation_print",
] as const;

export const PRODUCT_TYPES = [
  ...PUBLIC_PRODUCT_TYPES,
  // «Другое изделие (цену назначит студия)»: staff / dealer wizard only (`src/lib/customItem.ts`).
  CUSTOM_ITEM_PRODUCT_TYPE,
  // «Товар со склада»: staff wizard only, dealers and clients just see it (`src/lib/stockItem/stockItem.ts`).
  STOCK_ITEM_PRODUCT_TYPE,
] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

/**
 * «Набор»: the box of an assembled gift set (A / B) — a stock line with no
 * print and no file, written off once per set (`src/lib/giftSet/giftSet.ts`).
 * Staff / dealer wizard lines only: never a guest or cabinet product.
 */
export const SET_BOX_PRODUCT_TYPE = "set_box" as const;
/** Product types an admin / dealer-wizard order line may have: {@link PRODUCT_TYPES} + the set box. */
export const ORDER_LINE_PRODUCT_TYPES = [...PRODUCT_TYPES, SET_BOX_PRODUCT_TYPE] as const;
export type OrderLineProductType = (typeof ORDER_LINE_PRODUCT_TYPES)[number];

/**
 * Shared `quantity` cap across product types. Large format keeps its tighter
 * pack limit via `refineLargeFormatLineAtPath`.
 */
const SHARED_QUANTITY_MAX = Math.max(
  LF_ROLL_PACK_MAX_QUANTITY,
  BUSINESS_CARD_MAX_QUANTITY,
  FLYER_MAX_QUANTITY,
);

/** Random id of one submission of an order form: a repeated request answers with the order already made (`orderReplay.ts`). Version 4 only: the public link is derived from it. */
export const submitIdSchema = z.uuidv4();

/** Mug / notebook / pen layout bounds: far above what the editors produce. */
const LAYOUT_SHORT_STRING_MAX = 200;
const LAYOUT_TEXT_MAX = 5000;
const LAYOUT_PHOTOS_MAX = 50;

export const mugLayoutDataSchema = z.object({
  templateId: z.string().max(LAYOUT_SHORT_STRING_MAX),
  text: z.string().max(LAYOUT_TEXT_MAX),
  fontFamily: z.string().max(LAYOUT_SHORT_STRING_MAX),
  textColor: z.string().max(LAYOUT_SHORT_STRING_MAX),
  backgroundColor: z.string().max(LAYOUT_SHORT_STRING_MAX),
  photoUrls: z.array(z.string().max(FILE_URL_MAX_LENGTH)).max(LAYOUT_PHOTOS_MAX),
  photoSettings: z.array(z.object({
    fitMode: z.enum(["cover", "contain"]),
    alignment: z.enum(["left", "center", "right"]),
    verticalAlignment: z.enum(["top", "center", "bottom"]).optional().default("center"),
    naturalWidth: z.number().optional(),
    naturalHeight: z.number().optional(),
  })).max(LAYOUT_PHOTOS_MAX),
  /** @deprecated Legacy; use Order.mugProductSnapshot for mug colour. */
  mugHandleColorHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "mugHandleColorHex must be #RRGGBB")
    .optional(),
});

export type MugLayoutData = z.infer<typeof mugLayoutDataSchema>;

export const notebookLayoutDataSchema = z.object({
  templateId: z.string().max(LAYOUT_SHORT_STRING_MAX),
  text: z.string().max(LAYOUT_TEXT_MAX),
  fontFamily: z.string().max(LAYOUT_SHORT_STRING_MAX),
  textColor: z.string().max(LAYOUT_SHORT_STRING_MAX),
  backgroundColor: z.string().max(LAYOUT_SHORT_STRING_MAX),
  photoUrls: z.array(z.string().max(FILE_URL_MAX_LENGTH)).max(LAYOUT_PHOTOS_MAX),
  photoSettings: z.array(z.object({
    fitMode: z.enum(["cover", "contain"]),
    alignment: z.enum(["left", "center", "right"]),
    verticalAlignment: z.enum(["top", "center", "bottom"]).optional().default("center"),
    naturalWidth: z.number().optional(),
    naturalHeight: z.number().optional(),
  })).max(LAYOUT_PHOTOS_MAX),
});

export type NotebookLayoutData = z.infer<typeof notebookLayoutDataSchema>;

export const penLayoutDataSchema = z.object({
  templateId: z.string().max(LAYOUT_SHORT_STRING_MAX),
  text: z.string().max(LAYOUT_TEXT_MAX),
  // Only the two-line templates use it, so older layouts omit the field.
  fontFamily: z.string().max(LAYOUT_SHORT_STRING_MAX),
  textColor: z.string().max(LAYOUT_SHORT_STRING_MAX),
  backgroundColor: z.string().max(LAYOUT_SHORT_STRING_MAX),
  photoUrls: z.array(z.string().max(FILE_URL_MAX_LENGTH)).max(LAYOUT_PHOTOS_MAX),
  photoSettings: z.array(z.object({
    fitMode: z.enum(["cover", "contain"]),
    alignment: z.enum(["left", "center", "right"]),
    verticalAlignment: z.enum(["top", "center", "bottom"]).optional().default("center"),
    naturalWidth: z.number().optional(),
    naturalHeight: z.number().optional(),
  })).max(LAYOUT_PHOTOS_MAX),
});

export type PenLayoutData = z.infer<typeof penLayoutDataSchema>;

function refineProductSelection(
  data: {
    productType: ProductType;
    mugProductId?: string;
    mugOther?: boolean;
    notebookProductId?: string;
    notebookOther?: boolean;
    penProductId?: string;
    penOther?: boolean;
  },
  ctx: z.RefinementCtx,
) {
  refineProductSelectionAtPath(data, ctx, []);
}

/** Path prefix for nested admin order lines, e.g. `["lines", 0]`. */
function refineProductSelectionAtPath(
  data: {
    productType: OrderLineProductType;
    mugProductId?: string;
    mugOther?: boolean;
    notebookProductId?: string;
    notebookOther?: boolean;
    penProductId?: string;
    penOther?: boolean;
  },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (data.productType === "mug") {
    if (data.mugOther === true) {
      if (data.mugProductId) {
        ctx.addIssue({
          code: "custom",
          message: "mug_other_exclusive",
          path: [...pathPrefix, "mugProductId"],
        });
      }
      return;
    }
    if (!data.mugProductId) {
      ctx.addIssue({
        code: "custom",
        message: "mug_product_required",
        path: [...pathPrefix, "mugProductId"],
      });
    }
    return;
  }
  if (data.productType === "notebook") {
    if (data.notebookOther === true) {
      if (data.notebookProductId) {
        ctx.addIssue({
          code: "custom",
          message: "notebook_other_exclusive",
          path: [...pathPrefix, "notebookProductId"],
        });
      }
      return;
    }
    if (!data.notebookProductId) {
      ctx.addIssue({
        code: "custom",
        message: "notebook_product_required",
        path: [...pathPrefix, "notebookProductId"],
      });
    }
    return;
  }
  if (data.productType === "pen") {
    if (data.penOther === true) {
      if (data.penProductId) {
        ctx.addIssue({
          code: "custom",
          message: "pen_other_exclusive",
          path: [...pathPrefix, "penProductId"],
        });
      }
      return;
    }
    if (!data.penProductId) {
      ctx.addIssue({
        code: "custom",
        message: "pen_product_required",
        path: [...pathPrefix, "penProductId"],
      });
    }
  }
}

function refineLargeFormatLineAtPath(
  data: {
    productType: OrderLineProductType;
    largeFormatMaterialId?: string;
    materialFamilyKey?: string;
    printWidthCm?: number;
    printHeightCm?: number;
    quantity?: number;
    customerType?: "retail" | "dealer";
    /** «Резка по контуру»: cut lines are priced by frames, not packed on the roll. */
    contourCut?: unknown;
  },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (data.productType !== "large_format_print") {
    return;
  }
  // Either a concrete material ID or a family key must be provided.
  if (!data.largeFormatMaterialId && !data.materialFamilyKey) {
    ctx.addIssue({
      code: "custom",
      message: "lf_material_or_family_required",
      path: [...pathPrefix, "largeFormatMaterialId"],
    });
  }
  // Both cannot be provided at the same time.
  if (data.largeFormatMaterialId && data.materialFamilyKey) {
    ctx.addIssue({
      code: "custom",
      message: "lf_material_and_family_conflict",
      path: [...pathPrefix, "materialFamilyKey"],
    });
  }
  if (data.printWidthCm == null || !Number.isFinite(data.printWidthCm)) {
    ctx.addIssue({
      code: "custom",
      message: "lf_width_required",
      path: [...pathPrefix, "printWidthCm"],
    });
  } else if (data.printWidthCm <= 0) {
    ctx.addIssue({
      code: "custom",
      message: "lf_width_positive",
      path: [...pathPrefix, "printWidthCm"],
    });
  }
  if (data.printHeightCm == null || !Number.isFinite(data.printHeightCm)) {
    ctx.addIssue({
      code: "custom",
      message: "lf_height_required",
      path: [...pathPrefix, "printHeightCm"],
    });
  } else if (data.printHeightCm <= 0) {
    ctx.addIssue({
      code: "custom",
      message: "lf_height_positive",
      path: [...pathPrefix, "printHeightCm"],
    });
  }
  if (data.quantity == null || !Number.isFinite(data.quantity)) {
    ctx.addIssue({
      code: "custom",
      message: "lf_quantity_required",
      path: [...pathPrefix, "quantity"],
    });
  } else if (!Number.isInteger(data.quantity) || data.quantity < 1) {
    ctx.addIssue({
      code: "custom",
      message: "lf_quantity_min",
      path: [...pathPrefix, "quantity"],
    });
  }
  if (!data.customerType) {
    ctx.addIssue({
      code: "custom",
      message: "lf_customer_type_required",
      path: [...pathPrefix, "customerType"],
    });
  }
  if (
    data.quantity != null &&
    Number.isFinite(data.quantity) &&
    Number.isInteger(data.quantity) &&
    // Cut lines skip the roll-pack cap (priced by frames), up to LF_CONTOUR_CUT_MAX_QUANTITY.
    data.quantity > (data.contourCut != null ? LF_CONTOUR_CUT_MAX_QUANTITY : LF_ROLL_PACK_MAX_QUANTITY)
  ) {
    ctx.addIssue({
      code: "custom",
      message: "lf_quantity_pack_cap",
      path: [...pathPrefix, "quantity"],
    });
  }
}

/** «Наклейки на листе»: shape, size (mm; a circle = diameter), cut, sheet format, how the run was typed. */
export const stickerLineInputSchema = z.object({
  shape: z.enum(STICKER_SHAPES),
  widthMm: z.number().min(STICKER_MIN_SIDE_MM).max(STICKER_MAX_SIDE_MM),
  heightMm: z.number().min(STICKER_MIN_SIDE_MM).max(STICKER_MAX_SIDE_MM),
  cut: z.boolean(),
  // "A4" = the pre-rename A4+ (old drafts / stored lines).
  format: z.preprocess((v) => (v === "A4" ? "A4+" : v), z.enum(STICKER_SHEET_FORMATS)),
  quantityMode: z.enum(STICKER_QUANTITY_MODES).default("pieces"),
  /** «Резка» of a «по контуру» sticker; absent = «auto». */
  cutMode: z.enum(STICKER_CUT_MODES).optional(),
  /** What «auto» resolved to from the artwork(s) in the wizard. */
  cutModeResolved: z.enum(STICKER_RESOLVED_CUT_MODES).optional(),
  /** «Пакет файлов»: several designs, each file with its own copies; quantity = Σ copies. */
  pooled: z.boolean().optional(),
});
export type StickerLineInput = z.infer<typeof stickerLineInputSchema>;

/** «Открытки и карточки» · «Пакет файлов» (staff only): the designs, their backs, copies and sets, in print order. */
export const postcardPackSchema = z.object({
  separateSets: z.boolean(),
  cards: z
    .array(
      z.object({
        front: z.string().min(1).max(FILE_URL_MAX_LENGTH),
        back: z.string().min(1).max(FILE_URL_MAX_LENGTH).nullable(),
        copies: z.number().int().min(1, "postcard_pack_card_copies").max(POSTCARD_PACK_MAX_COPIES, "postcard_pack_card_copies"),
        group: z.string().max(POSTCARD_PACK_MAX_GROUP_LENGTH),
      }),
    )
    .min(1, "postcard_pack_cards")
    .max(POSTCARD_PACK_MAX_CARDS, "postcard_pack_cards"),
  /** «Собрать в календарь / блок»; absent = loose cards. */
  assembly: z.object({ binding: z.enum(POSTCARD_BINDINGS), edge: z.enum(POSTCARD_BINDING_EDGES) }).optional(),
  /** «Точный размер, не ужимать» / «Головой вверх, как книга»: on or absent. */
  exactSize: z.literal(true).optional(),
  headUpBacks: z.literal(true).optional(),
});

/** «Открытки и карточки»: purpose, sheet, whole-sheet mode and finishing (size / paper / sides as flyers). */
export const postcardLineInputSchema = z.object({
  purpose: z.enum(POSTCARD_PURPOSES).default("postcard"),
  format: z.enum(POSTCARD_SHEET_FORMATS).default("A4+"),
  wholeSheet: z.boolean().default(false),
  lamination: z.enum(POSTCARD_LAMINATIONS).default("none"),
  creaseLines: z.number().int().min(0).max(POSTCARD_MAX_CREASE_LINES).default(0),
  roundedCorners: z.boolean().default(false),
  figuredCut: z.boolean().default(false),
  /** «Пакет файлов»: many designs on one line; absent = one design. */
  pack: postcardPackSchema.optional(),
});
export type PostcardLineInput = z.infer<typeof postcardLineInputSchema>;

/** Business cards and flyers: paper, run size, finished size and faces. */
function refineSheetProductLineAtPath(
  data: {
    productType: OrderLineProductType;
    sticker?: unknown;
    postcard?: { wholeSheet?: boolean; pack?: PostcardPackData } | null;
    sheetPaperId?: string;
    quantity?: number;
    cardSides?: "one" | "two";
    cardPresetId?: SheetProductPresetId;
    cardTrimWidthCm?: number;
    cardTrimHeightCm?: number;
    files?: readonly unknown[];
  },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (!isSheetProductType(data.productType)) {
    return;
  }
  const config = sheetProductConfig(data.productType);
  if (!data.sheetPaperId) {
    ctx.addIssue({
      code: "custom",
      message: "bc_paper_required",
      path: [...pathPrefix, "sheetPaperId"],
    });
  }
  if (data.quantity == null || !Number.isFinite(data.quantity)) {
    ctx.addIssue({
      code: "custom",
      message: "bc_quantity_required",
      path: [...pathPrefix, "quantity"],
    });
  } else if (!Number.isInteger(data.quantity) || data.quantity < 1) {
    ctx.addIssue({
      code: "custom",
      message: "bc_quantity_min",
      path: [...pathPrefix, "quantity"],
    });
  } else if (data.quantity > config.maxQuantity) {
    ctx.addIssue({
      code: "custom",
      message: "bc_quantity_max",
      path: [...pathPrefix, "quantity"],
    });
  }
  if (data.productType === "sticker_sheet") {
    // Size, shape and format come in the `sticker` block (mm), one artwork per line.
    if (data.sticker == null) {
      ctx.addIssue({ code: "custom", message: "sticker_details_required", path: [...pathPrefix, "sticker"] });
    }
    const pooled = (data.sticker as { pooled?: boolean } | null | undefined)?.pooled === true;
    if (pooled && data.files != null) {
      // «Пакет файлов»: every file states its copies; the run is their sum.
      if (data.files.length < 1 || data.files.length > STICKER_POOLED_MAX_FILES) {
        ctx.addIssue({ code: "custom", message: "sticker_pooled_files", path: [...pathPrefix, "files"] });
      }
      let sum = 0;
      data.files.forEach((f, j) => {
        const copies = (f as { copies?: unknown }).copies;
        if (typeof copies === "number" && Number.isInteger(copies) && copies >= 1) sum += copies;
        else ctx.addIssue({ code: "custom", message: "sticker_pooled_copies", path: [...pathPrefix, "files", j, "copies"] });
      });
      if (data.quantity != null && data.quantity !== sum) {
        ctx.addIssue({ code: "custom", message: "sticker_pooled_quantity", path: [...pathPrefix, "quantity"] });
      }
    } else if (data.files != null && data.files.length !== 1) {
      ctx.addIssue({ code: "custom", message: "bc_one_file_required", path: [...pathPrefix, "files"] });
    }
    return;
  }
  if (data.productType === "postcard") {
    if (data.postcard == null) {
      ctx.addIssue({ code: "custom", message: "postcard_details_required", path: [...pathPrefix, "postcard"] });
      return;
    }
    if (data.postcard.pack) {
      // Files named by id (an edit) have no URL here: the resolver checks them on the merged files.
      const files = (data.files ?? []) as readonly Partial<PostcardPackFileRef>[];
      const issue = postcardPackIssue(data.postcard.pack, {
        quantity: data.quantity,
        cardSides: data.cardSides,
        wholeSheet: data.postcard.wholeSheet,
        files: files.every((f) => typeof f.fileUrl === "string") ? (files as readonly PostcardPackFileRef[]) : null,
      });
      if (issue) ctx.addIssue({ code: "custom", message: issue, path: [...pathPrefix, "postcard", "pack"] });
    }
    // «Лист целиком»: the piece is the sheet itself, no finished size to check.
    if (data.postcard.wholeSheet) return;
  }
  if (
    data.cardPresetId != null &&
    !isSheetProductPresetFor(data.productType, data.cardPresetId)
  ) {
    ctx.addIssue({
      code: "custom",
      message: "bc_preset_unknown",
      path: [...pathPrefix, "cardPresetId"],
    });
  }
  // A free-form size must come with both trim dimensions; the named standards
  // carry their own, so anything supplied alongside them is ignored.
  const isCustomSize = data.cardPresetId === "custom";
  for (const side of ["cardTrimWidthCm", "cardTrimHeightCm"] as const) {
    const value = data[side];
    if (value == null) {
      if (isCustomSize) {
        ctx.addIssue({
          code: "custom",
          message: "bc_card_size_required",
          path: [...pathPrefix, side],
        });
      }
      continue;
    }
    if (
      !Number.isFinite(value) ||
      value < config.minSideCm ||
      value > config.maxSideCm
    ) {
      ctx.addIssue({
        code: "custom",
        message: "bc_card_size_range",
        path: [...pathPrefix, side],
      });
    }
  }
  // «Пакет файлов»: as many files as its cards name (checked above).
  if (data.productType === "postcard" && data.postcard?.pack) return;
  // A double-sided run needs both artworks; a single-sided one exactly one.
  const expectedFiles = data.cardSides === "two" ? 2 : 1;
  if (data.files != null && data.files.length !== expectedFiles) {
    ctx.addIssue({
      code: "custom",
      message: data.cardSides === "two" ? "bc_two_files_required" : "bc_one_file_required",
      path: [...pathPrefix, "files"],
    });
  }
}

/** «Пакет файлов» of cards is made by the staff only (owner, 2026-12-21). */
function refuseDealerPostcardPack(
  data: { postcard?: { pack?: unknown } | null },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (data.postcard?.pack != null) {
    ctx.addIssue({ code: "custom", message: "postcard_pack_staff_only", path: [...pathPrefix, "postcard", "pack"] });
  }
}

/**
 * «Товар со склада» is sold by the staff only. A dealer's edit may name such a
 * line of his order (`orderLineId`): it is then saved as stored, whatever else
 * is sent (`dealerEditStructureLines`).
 */
function refuseDealerStockItem(
  data: { productType: string; orderLineId?: string },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (isStockItemProductType(data.productType) && !data.orderLineId) {
    ctx.addIssue({ code: "custom", message: "stock_item_staff_only", path: [...pathPrefix, "productType"] });
  }
}

/** DTF lines need their garment/zone block; the cabinet cannot order them yet. */
function refineDtfLineAtPath(
  data: { productType: OrderLineProductType; dtf?: unknown },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
  allowed: boolean,
) {
  if (data.productType !== "dtf_apparel") return;
  if (!allowed) {
    ctx.addIssue({ code: "custom", message: "dtf_admin_only", path: [...pathPrefix, "productType"] });
    return;
  }
  if (data.dtf == null) {
    ctx.addIssue({ code: "custom", message: "dtf_details_required", path: [...pathPrefix, "dtf"] });
  }
}

/** UV lines need their item/zone block; the cabinet cannot order them yet. */
function refineUvLineAtPath(
  data: { productType: OrderLineProductType; uv?: unknown },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
  allowed: boolean,
) {
  if (data.productType !== "uv_print") return;
  if (!allowed) {
    ctx.addIssue({ code: "custom", message: "uv_admin_only", path: [...pathPrefix, "productType"] });
    return;
  }
  if (data.uv == null) {
    ctx.addIssue({ code: "custom", message: "uv_details_required", path: [...pathPrefix, "uv"] });
  }
}

/** Sublimation lines need their blank / quantity block; the cabinet cannot order them yet. */
function refineSublimationLineAtPath(
  data: { productType: OrderLineProductType; sublimation?: unknown },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
  allowed: boolean,
) {
  if (data.productType !== "sublimation_print") return;
  if (!allowed) {
    ctx.addIssue({ code: "custom", message: "subl_admin_only", path: [...pathPrefix, "productType"] });
    return;
  }
  if (data.sublimation == null) {
    ctx.addIssue({ code: "custom", message: "subl_details_required", path: [...pathPrefix, "sublimation"] });
  }
}

/**
 * One order position submitted from the customer cabinet. Mirrors
 * `adminOrderLineSchema` minus `customerType`: the retail/dealer tier is
 * always derived server-side from the logged-in customer's dealer flag so
 * pricing cannot be tampered with.
 */
export const cabinetOrderLineSchema = z.object({
  productType: z.enum(PUBLIC_PRODUCT_TYPES),
  mugLayoutData: mugLayoutDataSchema.optional(),
  mugProductId: z.string().uuid().optional(),
  mugOther: z.boolean().optional(),
  notebookLayoutData: notebookLayoutDataSchema.optional(),
  notebookProductId: z.string().uuid().optional(),
  notebookOther: z.boolean().optional(),
  penLayoutData: penLayoutDataSchema.optional(),
  penProductId: z.string().uuid().optional(),
  penOther: z.boolean().optional(),
  largeFormatMaterialId: z.string().uuid().optional(),
  materialFamilyKey: z.string().min(1).max(200).optional(),
  printWidthCm: z.number().optional(),
  printHeightCm: z.number().optional(),
  quantity: z.number().int().min(1).max(SHARED_QUANTITY_MAX).optional(),
  lfSizePresetId: z.string().uuid().nullable().optional(),
  /** Banner finishing (eyelets, hem, pockets), priced on the server; outdoor banner only (`assertLfFinishingOnBanner`). */
  lfFinishing: lfFinishingInputSchema.nullable().optional(),
  /** «Край холста»: canvas only (ignored for other materials); absent = mirror. */
  canvasEdge: z.enum(LF_CANVAS_EDGES).optional(),
  sheetPaperId: z.string().uuid().optional(),
  cardSides: z.enum(BUSINESS_CARD_SIDES).optional(),
  cardPresetId: z.enum(SHEET_PRODUCT_PRESET_IDS).optional(),
  cardTrimWidthCm: z.number().optional(),
  cardTrimHeightCm: z.number().optional(),
  files: z.array(fileSchema).min(1, "At least one file is required"),
});

export type CabinetOrderLineInput = z.infer<typeof cabinetOrderLineSchema>;

/** `consent` of `POST /api/orders` (see `src/lib/orderConsent.ts`). */
export const orderConsentSchema = z.object({
  files: z.literal(true),
  data: z.literal(true),
  version: z.string().trim().min(1).max(32),
});

export const createOrderSchema = z
  .object({
    submitId: submitIdSchema.optional(),
    // Phone is optional at the schema level. The route-level handler is
    // responsible for either sourcing it from a logged-in customer session
    // (cabinet flow) or rejecting the request when anonymous and missing.
    // Loose here (a cabinet session's stored phone is sent pre-filled and then
    // replaced by the session one); guests get `isValidOrderPhone` in the route.
    phone: z.string().trim().min(8, "Phone number must be at least 8 characters").max(200).optional(),
    notes: z.string().max(500).optional(),
    productType: z.enum(PUBLIC_PRODUCT_TYPES).default("paper_print"),
    mugLayoutData: mugLayoutDataSchema.optional(),
    mugProductId: z.string().uuid().optional(),
    mugOther: z.boolean().optional(),
    notebookLayoutData: notebookLayoutDataSchema.optional(),
    notebookProductId: z.string().uuid().optional(),
    notebookOther: z.boolean().optional(),
    penLayoutData: penLayoutDataSchema.optional(),
    penProductId: z.string().uuid().optional(),
    penOther: z.boolean().optional(),
    // Large-format fields (cabinet flow). `customerType` is intentionally NOT
    // accepted from the client — the route derives the tier from the logged-in
    // customer's dealer flag so pricing cannot be tampered with.
    largeFormatMaterialId: z.string().uuid().optional(),
    materialFamilyKey: z.string().min(1).max(200).optional(),
    printWidthCm: z.number().optional(),
    printHeightCm: z.number().optional(),
    // Roll-pack cap (500) is checked in refineLargeFormatLineAtPath; only cut lines go beyond it.
    quantity: z.number().int().min(1).max(LF_CONTOUR_CUT_MAX_QUANTITY).optional(),
    lfSizePresetId: z.string().uuid().nullable().optional(),
    /** Legacy single-position body. Exclusive with `lines`. */
    files: z.array(fileSchema.extend({ print: walkInPrintChoiceSchema.optional() })).optional(),
    /**
     * Multi-position cabinet orders: one entry per product block. Requires a
     * logged-in customer session (enforced in the route). Exclusive with the
     * flat single-position fields above.
     */
    lines: z.array(cabinetOrderLineSchema).min(1).max(50).optional(),
    /**
     * Guest upload forms: both required checkboxes ticked («files checked»,
     * «personal data consent») + the version of their texts. Optional so staff,
     * cabinet and old cached clients keep working; stored on guest orders only.
     */
    consent: orderConsentSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const hasLines = (data.lines?.length ?? 0) > 0;
    const hasFlat = (data.files?.length ?? 0) > 0;

    if (!hasLines && !hasFlat) {
      ctx.addIssue({
        code: "custom",
        message: "At least one file is required",
        path: ["files"],
      });
      return;
    }
    if (hasLines && hasFlat) {
      ctx.addIssue({
        code: "custom",
        message: "order_lines_and_flat_conflict",
        path: ["lines"],
      });
      return;
    }

    if (hasLines) {
      data.lines!.forEach((line, i) => {
        refineProductSelectionAtPath(line, ctx, ["lines", i]);
        refineSheetProductLineAtPath(line, ctx, ["lines", i]);
        refineDtfLineAtPath(line, ctx, ["lines", i], false);
        refineUvLineAtPath(line, ctx, ["lines", i], false);
        refineSublimationLineAtPath(line, ctx, ["lines", i], false);
        if (line.productType !== "large_format_print") return;
        refineLargeFormatLineAtPath(
          // Tier is server-derived; satisfy the shared refine with a stub.
          { 
            ...line,
            customerType: "retail",
            materialFamilyKey: line.materialFamilyKey,
          },
          ctx,
          ["lines", i],
        );
      });
      return;
    }

    refineProductSelection(data, ctx);
    refineDtfLineAtPath(data, ctx, [], false);
    refineUvLineAtPath(data, ctx, [], false);
    refineSublimationLineAtPath(data, ctx, [], false);
    // Sheet products carry per-line fields (paper, sides, run size) that the
    // legacy flat body cannot express — they always arrive as `lines`.
    if (isSheetProductType(data.productType)) {
      ctx.addIssue({
        code: "custom",
        message: "bc_requires_multiline_body",
        path: ["lines"],
      });
      return;
    }
    if (data.productType !== "large_format_print") return;
    // Large format requires a customer session — enforced in the route handler
    // (anonymous public callers are rejected there). Here we only validate the
    // line inputs. `customerType` is omitted on purpose (server-derived).
    refineLargeFormatLineAtPath(
      {
        productType: data.productType,
        largeFormatMaterialId: data.largeFormatMaterialId,
        materialFamilyKey: data.materialFamilyKey,
        printWidthCm: data.printWidthCm,
        printHeightCm: data.printHeightCm,
        quantity: data.quantity,
        // Satisfy the shared refine without forcing the client to send a tier.
        customerType: "retail",
      },
      ctx,
      [],
    );
  });

/**
 * Files of a wizard line: at least one, except the box of a «Набор» (no
 * print, no file), which must belong to a set as its box.
 */
function refineLineFilesAtPath(
  data: { productType: string; files: readonly unknown[]; set?: { role: string } | undefined },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (data.productType === SET_BOX_PRODUCT_TYPE) {
    if (data.files.length > 0) {
      ctx.addIssue({ code: "custom", message: "set_box_no_files", path: [...pathPrefix, "files"] });
    }
    if (data.set?.role !== "box") {
      ctx.addIssue({ code: "custom", message: "set_box_requires_set", path: [...pathPrefix, "set"] });
    }
    return;
  }
  if (data.set?.role === "box") {
    ctx.addIssue({ code: "custom", message: "set_box_role_requires_box_line", path: [...pathPrefix, "set"] });
  }
  // «Другое изделие»: files are optional; the name and the quantity are not.
  if (data.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
    const d = data as { customItem?: unknown; quantity?: unknown; set?: unknown };
    if (d.customItem == null) {
      ctx.addIssue({ code: "custom", message: "custom_item_name_required", path: [...pathPrefix, "customItem"] });
    }
    if (typeof d.quantity !== "number") {
      ctx.addIssue({ code: "custom", message: "custom_item_quantity_required", path: [...pathPrefix, "quantity"] });
    }
    if (d.set != null) {
      ctx.addIssue({ code: "custom", message: "custom_item_not_in_set", path: [...pathPrefix, "set"] });
    }
    return;
  }
  // «Товар со склада»: nothing is printed, so no files; a saved line may leave the goods and pieces as stored.
  if (isStockItemProductType(data.productType)) {
    const d = data as { stockItem?: unknown; quantity?: number; set?: unknown; orderLineId?: string };
    if (data.files.length > 0) {
      ctx.addIssue({ code: "custom", message: "stock_item_no_files", path: [...pathPrefix, "files"] });
    }
    if (d.stockItem == null && !d.orderLineId) {
      ctx.addIssue({ code: "custom", message: "stock_item_variant_required", path: [...pathPrefix, "stockItem"] });
    }
    if (d.quantity == null ? !d.orderLineId : !Number.isInteger(d.quantity) || d.quantity < 1 || d.quantity > STOCK_ITEM_MAX_QUANTITY) {
      ctx.addIssue({ code: "custom", message: "stock_item_quantity_required", path: [...pathPrefix, "quantity"] });
    }
    if (d.set != null) {
      ctx.addIssue({ code: "custom", message: "stock_item_not_in_set", path: [...pathPrefix, "set"] });
    }
    return;
  }
  if (data.files.length < 1) {
    ctx.addIssue({ code: "too_small", minimum: 1, inclusive: true, origin: "array", message: "At least one file is required", path: [...pathPrefix, "files"] });
  }
}

// «Резка по контуру»: `lfContourCutInputSchema` / `isLfContourCutFamily` live in
// `largeFormat/lfContourCut.ts` (shared with the quote API and the resolver).
export { isLfContourCutFamily, lfContourCutInputSchema } from "@/lib/largeFormat/lfContourCut";

/** «Пакет файлов»: max artworks on one large-format line (each printed once). */
export const LF_FILE_BATCH_MAX_FILES = 2000;

/**
 * A multi-file large-format line (cut run / «Пакет файлов») lists stored files
 * by id: the same stored file twice would collapse into one on save and lose
 * the other's copies — rejected.
 */
function refineLfDuplicateFilesAtPath(
  data: { productType: string; files: readonly unknown[] },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  if (data.productType !== "large_format_print" || data.files.length < 2) return;
  const seen = new Set<string>();
  data.files.forEach((f, j) => {
    const id = (f as { fileId?: unknown }).fileId;
    if (typeof id !== "string") return;
    if (seen.has(id)) {
      ctx.addIssue({ code: "custom", message: "lf_files_duplicate", path: [...pathPrefix, "files", j, "fileId"] });
    }
    seen.add(id);
  });
}

/**
 * Large-format «Резка по контуру» and «Пакет файлов» on a line.
 * - `contourCut`: large format only; with a family key it must be ORACAL MATT /
 *   GLOSS (a concrete material is checked on resolve, `adminOrderCreateHelpers`).
 * - `lfFileBatch`: large format only; one print per file (`copies` 1) and, when
 *   the line states a quantity, quantity = number of files.
 */
function refineLfContourAndBatchAtPath(
  data: {
    productType: string;
    materialFamilyKey?: string;
    printWidthCm?: number;
    printHeightCm?: number;
    quantity?: number;
    contourCut?: LfContourCutInput | null;
    lfFileBatch?: boolean;
    files: readonly unknown[];
  },
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[],
) {
  const isLf = data.productType === "large_format_print";
  if (data.contourCut != null) {
    if (!isLf) {
      ctx.addIssue({ code: "custom", message: "lf_contour_cut_lf_only", path: [...pathPrefix, "contourCut"] });
    } else if (data.materialFamilyKey && !isLfContourCutFamily(data.materialFamilyKey)) {
      ctx.addIssue({ code: "custom", message: "lf_contour_cut_family", path: [...pathPrefix, "contourCut"] });
    } else if (data.printWidthCm != null && data.printHeightCm != null) {
      // Size vs the cut: ≥ 5 mm a side, the inset leaves a cut shape, the piece fits
      // the 370 mm frame width (its length is a production setting: checked on resolve).
      const issue = lfContourCutPieceIssue(data.printWidthCm * 10, data.printHeightCm * 10, data.contourCut, Infinity);
      if (issue) ctx.addIssue({ code: "custom", message: issue, path: [...pathPrefix, "contourCut"] });
    }
  }
  // A cut line with several artworks (not «Пакет файлов») is one sticker run:
  // every file states its copies and the line quantity is their sum.
  if (isLf && data.contourCut != null && !data.lfFileBatch && data.files.length > 1) {
    let sum = 0;
    let allCopies = true;
    data.files.forEach((f, j) => {
      const copies = (f as { copies?: unknown }).copies;
      if (typeof copies === "number" && Number.isInteger(copies) && copies >= 1) sum += copies;
      else {
        allCopies = false;
        ctx.addIssue({ code: "custom", message: "lf_cut_files_copies", path: [...pathPrefix, "files", j, "copies"] });
      }
    });
    if (allCopies && data.quantity != null && data.quantity !== sum) {
      ctx.addIssue({ code: "custom", message: "lf_cut_files_quantity", path: [...pathPrefix, "quantity"] });
    }
  }
  refineLfDuplicateFilesAtPath(data, ctx, pathPrefix);
  if (!data.lfFileBatch) return;
  if (!isLf) {
    ctx.addIssue({ code: "custom", message: "lf_file_batch_lf_only", path: [...pathPrefix, "lfFileBatch"] });
    return;
  }
  if (data.files.length > LF_FILE_BATCH_MAX_FILES) {
    ctx.addIssue({ code: "custom", message: "lf_file_batch_too_many", path: [...pathPrefix, "files"] });
  }
  if (data.quantity != null && data.quantity !== data.files.length) {
    ctx.addIssue({ code: "custom", message: "lf_file_batch_quantity", path: [...pathPrefix, "quantity"] });
  }
  data.files.forEach((f, j) => {
    const copies = (f as { copies?: unknown }).copies;
    if (copies !== undefined && copies !== 1) {
      ctx.addIssue({ code: "custom", message: "lf_file_batch_copies", path: [...pathPrefix, "files", j, "copies"] });
    }
  });
}

/** Staff manual line total / price per piece (rounded to bani on the server). */
const manualLineTotalMdlSchema = z.number().nonnegative().max(99_999_999.99).nullable().optional();

/**
 * «Набор» (gift set): the line belongs to a set (`src/lib/giftSet/giftSet.ts`).
 * Lines with the same `groupId` are one set; the server checks them against
 * the template and prices the group (staff `manualUnitPriceMdl` = price of one set).
 */
export const giftSetLineInputSchema = z.object({
  groupId: z.string().min(1).max(64),
  templateId: z.string().min(1).max(60),
  quantity: z.number().int().min(1).max(GIFT_SET_MAX_QUANTITY),
  role: z.enum(["pen", "notebook", "mug", "ready", "box"]),
  manualUnitPriceMdl: z.number().positive().max(999_999).nullable().optional(),
  /** Ready set: the zone this line prints. */
  zoneId: z.string().regex(/^[a-z0-9_]{1,30}$/i).nullable().optional(),
  /** Ready set: the set item's colour variant. */
  readyVariantId: z.string().uuid().nullable().optional(),
});

export const adminOrderLineSchema = z.object({
  productType: z.enum(ORDER_LINE_PRODUCT_TYPES),
  mugLayoutData: mugLayoutDataSchema.optional(),
  mugProductId: z.string().uuid().optional(),
  mugOther: z.boolean().optional(),
  notebookLayoutData: notebookLayoutDataSchema.optional(),
  notebookProductId: z.string().uuid().optional(),
  notebookOther: z.boolean().optional(),
  penLayoutData: penLayoutDataSchema.optional(),
  penProductId: z.string().uuid().optional(),
  penOther: z.boolean().optional(),
  largeFormatMaterialId: z.string().uuid().optional(),
  materialFamilyKey: z.string().min(1).max(200).optional(),
  printWidthCm: z.number().optional(),
  printHeightCm: z.number().optional(),
  quantity: z.number().int().min(1).max(999_999).optional(),
  customerType: z.enum(["retail", "dealer"]).optional(),
  /** Optional preset id from the material's size price list; locks the line price. */
  lfSizePresetId: z.string().uuid().nullable().optional(),
  /** Banner finishing (eyelets, hem, pockets), priced on top of the print (`lfLineExtras.ts`). */
  lfFinishing: lfFinishingInputSchema.nullable().optional(),
  /** Roll-up / X-banner set with its stand: fixed set price (`lfKits.ts`). */
  lfKit: z.enum(LF_KIT_IDS).nullable().optional(),
  /** «Резка по контуру» (ORACAL MATT / GLOSS, staff only); null/absent = no contour cut. */
  contourCut: lfContourCutInputSchema.nullable().optional(),
  /** «Край холста»: canvas only (ignored for other materials); absent = mirror / kept on edit. */
  canvasEdge: z.enum(LF_CANVAS_EDGES).optional(),
  /** «Пакет файлов»: every file of this large-format line is one print (not split into lines; staff only). */
  lfFileBatch: z.boolean().optional(),
  /** A repeated long line of photos: its files stay one paper position (not split into lines; staff only). */
  photoPack: z.boolean().optional(),
  sheetPaperId: z.string().uuid().optional(),
  cardSides: z.enum(BUSINESS_CARD_SIDES).optional(),
  cardPresetId: z.enum(SHEET_PRODUCT_PRESET_IDS).optional(),
  cardTrimWidthCm: z.number().optional(),
  cardTrimHeightCm: z.number().optional(),
  /** Sticker sheets: shape, size, cut, format. */
  sticker: stickerLineInputSchema.optional(),
  /** Postcards: purpose, sheet, whole sheets, finishing. */
  postcard: postcardLineInputSchema.optional(),
  /** Flyers: lamination per printed sheet (postcard rates); null / absent = none (edit: absent keeps the stored one). */
  flyerLamination: z.enum(["gloss", "matte"]).nullable().optional(),
  /**
   * Staff «ручная цена» — the line total (MDL) of a sheet, large-format, DTF, UV or
   * sublimation line; null/absent = calculated. Not for dealers.
   */
  manualLineTotalMdl: manualLineTotalMdlSchema,
  /** Staff «ручная цена» per piece of a paper / mug / notebook / pen line (MDL); null/absent = catalog. Not for dealers. */
  manualUnitPriceMdl: manualLineTotalMdlSchema,
  /** DTF on garments: garment, sizes and print zones. */
  dtf: dtfLineInputSchema.optional(),
  /** UV print: stock or client item, quantity and print zones. */
  uv: uvLineInputSchema.optional(),
  /** Sublimation: stock blank and quantity. */
  sublimation: sublimationLineInputSchema.optional(),
  /** Present when the line's layout came from Design Studio. */
  designId: z.string().uuid().optional(),
  /** «Набор»: the set this line belongs to. */
  set: giftSetLineInputSchema.optional(),
  /** «Другое изделие» (`custom_item`): free name + comment; the quantity is `quantity`. */
  customItem: customItemLineInputSchema.optional(),
  /** «Товар со склада» (`stock_item`): the stock variant + comment; the pieces are `quantity`. Not for dealers. */
  stockItem: stockItemLineInputSchema.optional(),
  /** At least one file, except a set box line (none) and «Другое изделие» (optional; `refineLineFilesAtPath`). */
  files: z.array(wizardFileSchema),
});

export const createAdminOrderSchema = z
  .object({
    submitId: submitIdSchema.optional(),
    phone: z.string().min(8, "Phone number must be at least 8 characters"),
    clientName: z.string().max(100).optional(),
    clientId: z.string().uuid().optional(),
    notes: z.string().max(ORDER_STAFF_NOTES_MAX).optional(),
    price: mdlPriceSchema.nullable().optional(),
    /** Legacy single-line body: `productType` + top-level `files`. */
    productType: z.enum(PRODUCT_TYPES).optional(),
    mugLayoutData: mugLayoutDataSchema.optional(),
    mugProductId: z.string().uuid().optional(),
    mugOther: z.boolean().optional(),
    notebookLayoutData: notebookLayoutDataSchema.optional(),
    notebookProductId: z.string().uuid().optional(),
    notebookOther: z.boolean().optional(),
    penLayoutData: penLayoutDataSchema.optional(),
    penProductId: z.string().uuid().optional(),
    penOther: z.boolean().optional(),
    files: z.array(fileSchema).optional(),
    /** Multi-line admin orders: one entry per product block; exclusive with legacy fields. */
    lines: z.array(adminOrderLineSchema).optional(),
    /**
     * Optional reference to an existing InvoiceLineItem. When set, the
     * admin order POST handler will (in the same transaction) attach the
     * newly created order to that line item so that the invoice "Create
     * order from line" flow can be one-shot.
     */
    fromInvoiceLineItemId: z.string().uuid().optional(),
    /**
     * «Срочно» of an order for a DEALER client — the dealer's own urgency, the
     * same as the cabinet checkbox: the fee comes from the dealer's card / the
     * global setting (never from the request) and is added to `price`.
     */
    urgent: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const hasLines = (data.lines?.length ?? 0) > 0;
    const hasLegacy = (data.files?.length ?? 0) > 0;

    if (!hasLines && !hasLegacy) {
      ctx.addIssue({
        code: "custom",
        message: "admin_order_lines_or_legacy_required",
        path: ["lines"],
      });
      return;
    }
    if (hasLines && hasLegacy) {
      ctx.addIssue({
        code: "custom",
        message: "admin_order_lines_and_legacy_conflict",
        path: ["lines"],
      });
      return;
    }
    if (hasLegacy) {
      const productType: ProductType = data.productType ?? "paper_print";
      if (productType === "large_format_print") {
        ctx.addIssue({
          code: "custom",
          message: "lf_requires_multiline_body",
          path: ["lines"],
        });
        return;
      }
      if (isSheetProductType(productType) || productType === "dtf_apparel" || productType === "uv_print" || productType === "sublimation_print") {
        ctx.addIssue({
          code: "custom",
          message: "bc_requires_multiline_body",
          path: ["lines"],
        });
        return;
      }
      refineProductSelection(
        {
          productType,
          mugProductId: data.mugProductId,
          mugOther: data.mugOther,
          notebookProductId: data.notebookProductId,
          notebookOther: data.notebookOther,
          penProductId: data.penProductId,
          penOther: data.penOther,
        },
        ctx,
      );
      return;
    }
    data.lines!.forEach((line, i) => {
      refineProductSelectionAtPath(
        {
          productType: line.productType,
          mugProductId: line.mugProductId,
          mugOther: line.mugOther,
          notebookProductId: line.notebookProductId,
          notebookOther: line.notebookOther,
          penProductId: line.penProductId,
          penOther: line.penOther,
        },
        ctx,
        ["lines", i],
      );
      refineLineFilesAtPath(line, ctx, ["lines", i]);
      refineLargeFormatLineAtPath(line, ctx, ["lines", i]);
      refineLfContourAndBatchAtPath(line, ctx, ["lines", i]);
      refineSheetProductLineAtPath(line, ctx, ["lines", i]);
      refineDtfLineAtPath(line, ctx, ["lines", i], true);
      refineUvLineAtPath(line, ctx, ["lines", i], true);
      refineSublimationLineAtPath(line, ctx, ["lines", i], true);
    });
  });

export type CreateAdminOrderInput = z.infer<typeof createAdminOrderSchema>;

/**
 * Order from the dealer cabinet's order wizard: the staff wizard's lines minus
 * the price tier (always «dealer», set by the route) and Design Studio links.
 * There is no price field — the server prices every line.
 */
export const dealerWizardOrderSchema = z
  .object({
    submitId: submitIdSchema.optional(),
    notes: z.string().max(500).optional(),
    /** When true, only price the lines (files may be placeholders); nothing is saved. */
    dryRun: z.boolean().optional(),
    /** «Срочно»: the server checks the dealer's card and adds its fee (a client amount is never read). */
    urgent: z.boolean().optional(),
    lines: z
      // «Резка по контуру» is open to dealers (same options and dealer rates as staff ordering for a
      // dealer); «Пакет файлов» (`lfFileBatch`) stays staff-only.
      .array(adminOrderLineSchema.omit({ customerType: true, designId: true, manualLineTotalMdl: true, manualUnitPriceMdl: true, lfFileBatch: true, photoPack: true }))
      .min(1)
      .max(50),
  })
  .superRefine((data, ctx) => {
    data.lines.forEach((line, i) => {
      const withTier = { ...line, customerType: "dealer" as const };
      refineProductSelectionAtPath(withTier, ctx, ["lines", i]);
      refineLineFilesAtPath(withTier, ctx, ["lines", i]);
      refineLargeFormatLineAtPath(withTier, ctx, ["lines", i]);
      refineLfContourAndBatchAtPath(withTier, ctx, ["lines", i]);
      refineSheetProductLineAtPath(withTier, ctx, ["lines", i]);
      refuseDealerPostcardPack(line, ctx, ["lines", i]);
      refuseDealerStockItem(line, ctx, ["lines", i]);
      refineDtfLineAtPath(withTier, ctx, ["lines", i], true);
      refineUvLineAtPath(withTier, ctx, ["lines", i], true);
      refineSublimationLineAtPath(withTier, ctx, ["lines", i], true);
    });
  });

export type DealerWizardOrderInput = z.infer<typeof dealerWizardOrderSchema>;
export type AdminOrderLineInput = z.infer<typeof adminOrderLineSchema>;

/** Existing file row: optional field overrides; merged server-side with stored file. */
export const existingAdminOrderFilePatchSchema = z.object({
  fileId: z.string().uuid(),
  copies: z.number().min(1).optional(),
  color: z.enum(["bw", "color"]).optional(),
  paperType: z.string().optional(),
  pageCount: z.number().int().min(1).nullable().optional(),
  /** Sticker «Пакет файлов»: the design's own size; null = the line's, absent = as stored. */
  stickerSize: stickerFileSizeSchema.nullable().optional(),
  photoMagnet: photoMagnetSchema.nullable().optional(),
  photoFinish: photoFinishSchema,
}).transform(withMagnetPaper);

export const adminOrderUpdateLineSchema = z.object({
  /** When omitted or unknown, server creates a new order line row. */
  orderLineId: z.string().uuid().optional(),
  productType: z.enum(ORDER_LINE_PRODUCT_TYPES),
  mugLayoutData: mugLayoutDataSchema.optional(),
  mugProductId: z.string().uuid().optional(),
  mugOther: z.boolean().optional(),
  notebookLayoutData: notebookLayoutDataSchema.optional(),
  notebookProductId: z.string().uuid().optional(),
  notebookOther: z.boolean().optional(),
  penLayoutData: penLayoutDataSchema.optional(),
  penProductId: z.string().uuid().optional(),
  penOther: z.boolean().optional(),
  largeFormatMaterialId: z.string().uuid().optional(),
  /** Material family (e.g. «ORACAL MATT»), billed on the min-sufficient roll as on create; absent with no roll id = kept as stored. */
  materialFamilyKey: z.string().min(1).max(200).optional(),
  printWidthCm: z.number().optional(),
  printHeightCm: z.number().optional(),
  quantity: z.number().int().min(1).max(999_999).optional(),
  customerType: z.enum(["retail", "dealer"]).optional(),
  /** Optional preset id from the material's size price list; locks the line price. */
  lfSizePresetId: z.string().uuid().nullable().optional(),
  /** Banner finishing (eyelets, hem, pockets), priced on top of the print (`lfLineExtras.ts`). */
  lfFinishing: lfFinishingInputSchema.nullable().optional(),
  /** Roll-up / X-banner set with its stand: fixed set price (`lfKits.ts`). */
  lfKit: z.enum(LF_KIT_IDS).nullable().optional(),
  /** «Резка по контуру» (ORACAL MATT / GLOSS, staff only); null/absent = no contour cut. */
  contourCut: lfContourCutInputSchema.nullable().optional(),
  /** «Край холста»: canvas only (ignored for other materials); absent = mirror / kept on edit. */
  canvasEdge: z.enum(LF_CANVAS_EDGES).optional(),
  /** «Пакет файлов»: every file of this large-format line is one print (not split into lines; staff only). */
  lfFileBatch: z.boolean().optional(),
  sheetPaperId: z.string().uuid().optional(),
  cardSides: z.enum(BUSINESS_CARD_SIDES).optional(),
  cardPresetId: z.enum(SHEET_PRODUCT_PRESET_IDS).optional(),
  cardTrimWidthCm: z.number().optional(),
  cardTrimHeightCm: z.number().optional(),
  sticker: stickerLineInputSchema.optional(),
  postcard: postcardLineInputSchema.optional(),
  /** Flyers: lamination per printed sheet; null clears it, absent keeps the stored one. */
  flyerLamination: z.enum(["gloss", "matte"]).nullable().optional(),
  /**
   * Staff «ручная цена» (line total, MDL) of a sheet, large-format, DTF, UV or
   * sublimation line. A number sets it, null clears it (back to the calculated
   * price), absent keeps the stored one (sheets: while the run is unchanged).
   * Not for dealers.
   */
  manualLineTotalMdl: manualLineTotalMdlSchema,
  /** Paper / mug / notebook / pen: staff price per piece (MDL); same rules as above. Not for dealers. */
  manualUnitPriceMdl: manualLineTotalMdlSchema,
  /**
   * Storefront order edit: the line's price as the wizard shows it (MDL). Only
   * updates what the buyer sees on anvi.md (`OrderLine.shopLineData`); the
   * money is `price`. Ignored for studio orders. Not for dealers.
   */
  shopTotalMdl: manualLineTotalMdlSchema,
  dtf: dtfLineInputSchema.optional(),
  uv: uvLineInputSchema.optional(),
  sublimation: sublimationLineInputSchema.optional(),
  designId: z.string().uuid().optional(),
  /** «Набор»: the set this line belongs to (absent = not in a set). */
  set: giftSetLineInputSchema.optional(),
  /** «Другое изделие» (`custom_item`): free name + comment; the quantity is `quantity`. */
  customItem: customItemLineInputSchema.optional(),
  /** «Товар со склада» (`stock_item`): the stock variant + comment; the pieces are `quantity`. Not for dealers. */
  stockItem: stockItemLineInputSchema.optional(),
  /** At least one file, except a set box line (none) and «Другое изделие» (optional; `refineLineFilesAtPath`). */
  files: z.array(z.union([existingAdminOrderFilePatchSchema, wizardFileSchema])),
});

export const updateAdminOrderSchema = z
  .object({
    phone: z.string().min(8, "Phone number must be at least 8 characters"),
    clientName: z.string().max(100).optional(),
    clientId: z.string().uuid().nullable().optional(),
    notes: z.string().max(ORDER_STAFF_NOTES_MAX).nullable().optional(),
    price: mdlPriceSchema.nullable().optional(),
    /** The staff typed `price` in this edit: it stays even when a dealer line has no price (`keepOrClearDealerPrice`). */
    priceTyped: z.boolean().optional(),
    /** Line ids the form was opened with (`assertEditKnowsMergedLinesInTx`). */
    baseLineIds: z.array(z.string().uuid()).max(1000).optional(),
    /** Version of the order the form was opened with (`orderEditGuard.ts`); absent: a page opened before the check. */
    baseVersion: z.string().max(200).optional(),
    lines: z.array(adminOrderUpdateLineSchema).min(1),
  })
  .superRefine((data, ctx) => {
    data.lines.forEach((line, i) => {
      refineProductSelectionAtPath(
        {
          productType: line.productType,
          mugProductId: line.mugProductId,
          mugOther: line.mugOther,
          notebookProductId: line.notebookProductId,
          notebookOther: line.notebookOther,
          penProductId: line.penProductId,
          penOther: line.penOther,
        },
        ctx,
        ["lines", i],
      );
      refineLineFilesAtPath(line, ctx, ["lines", i]);
      if (line.largeFormatMaterialId && line.materialFamilyKey) {
        ctx.addIssue({ code: "custom", message: "lf_material_and_family_conflict", path: ["lines", i, "materialFamilyKey"] });
      }
      refineLfContourAndBatchAtPath(line, ctx, ["lines", i]);
      refineSheetProductLineAtPath(line, ctx, ["lines", i]);
      refineDtfLineAtPath(line, ctx, ["lines", i], true);
      refineUvLineAtPath(line, ctx, ["lines", i], true);
      refineSublimationLineAtPath(line, ctx, ["lines", i], true);
    });
  });

export type UpdateAdminOrderInput = z.infer<typeof updateAdminOrderSchema>;
export type AdminOrderUpdateLineInput = z.infer<typeof adminOrderUpdateLineSchema>;

/**
 * Dealer cabinet edit of an own order (`PUT /api/cabinet/orders/[id]`): the
 * staff wizard's update lines minus the price tier (always «dealer») and
 * Design Studio links. No contact, client or price fields: unknown keys
 * (`price`, costs, …) are stripped and the server prices every line.
 */
export const dealerOrderUpdateSchema = z
  .object({
    notes: z.string().max(500).nullable().optional(),
    /** When true, only price the lines (new files may be placeholders); nothing is saved. */
    dryRun: z.boolean().optional(),
    /** «Срочно» on / off; omitted = unchanged. Staff urgency is never removed by the dealer. */
    urgent: z.boolean().optional(),
    /** Line ids the form was opened with (`assertEditKnowsMergedLinesInTx`). */
    baseLineIds: z.array(z.string().uuid()).max(1000).optional(),
    /** Version of the order the form was opened with (`orderEditGuard.ts`); a dry run ignores it. */
    baseVersion: z.string().max(200).optional(),
    lines: z
      // «Резка по контуру» open to dealers like on create; `null` turns a stored cut off.
      .array(adminOrderUpdateLineSchema.omit({ customerType: true, designId: true, manualLineTotalMdl: true, manualUnitPriceMdl: true, shopTotalMdl: true, lfFileBatch: true }))
      .min(1)
      .max(50),
  })
  .superRefine((data, ctx) => {
    data.lines.forEach((line, i) => {
      const withTier = { ...line, customerType: "dealer" as const };
      refineProductSelectionAtPath(withTier, ctx, ["lines", i]);
      refineLineFilesAtPath(withTier, ctx, ["lines", i]);
      refineLfDuplicateFilesAtPath(withTier, ctx, ["lines", i]);
      refineLfContourAndBatchAtPath(withTier, ctx, ["lines", i]);
      refineSheetProductLineAtPath(withTier, ctx, ["lines", i]);
      refuseDealerPostcardPack(line, ctx, ["lines", i]);
      refuseDealerStockItem(line, ctx, ["lines", i]);
      refineDtfLineAtPath(withTier, ctx, ["lines", i], true);
      refineUvLineAtPath(withTier, ctx, ["lines", i], true);
      refineSublimationLineAtPath(withTier, ctx, ["lines", i], true);
    });
  });

export type DealerOrderUpdateInput = z.infer<typeof dealerOrderUpdateSchema>;

/** Dealer cancel of an own order: a reason is required. */
export const dealerOrderCancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(DEALER_CANCEL_REASON_MIN, "cancel_reason_required")
    .max(DEALER_CANCEL_REASON_MAX),
});

export const updateOrderSchema = z.object({
  status: z
    .enum([
      "NEW",
      "IN_PROGRESS",
      "READY_IN_STUDIO",
      "SENT_TO_WORKSHOP",
      "WORKSHOP_PRINTING",
      "WORKSHOP_READY",
      "RETURNED_TO_STUDIO",
      "DELIVERED",
      "ISSUE",
    ])
    .optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  isWorkshop: z.boolean().optional(),
  isPrio: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  price: mdlPriceSchema.nullable().optional(),
  issueReason: z.string().max(500).optional(),
  /** Silent key of the picked ISSUE reason (`IssueReasonModal`); stored next to the text for analytics. */
  issueReasonCode: z.enum(ISSUE_REASON_CODES).optional(),
  phone: z.string().min(8).optional(),
  clientName: z.string().max(100).nullable().optional(),
  clientId: z.string().uuid().nullable().optional(),
  notes: z.string().max(ORDER_STAFF_NOTES_MAX).nullable().optional(),
  /** Storefront orders (admin only): courier (EVS) tracking number; null / "" clears it. */
  trackingNumber: z.string().trim().max(100).nullable().optional(),
  /** Storefront orders (admin only): «Отправлен» — sets `shippedAt` (false clears it). */
  markShipped: z.boolean().optional(),
  removeFileIds: z.array(z.string().uuid()).optional(),
  addFiles: z.array(fileSchema).optional(),
  updateFiles: z.array(z.object({
    id: z.string().uuid(),
    copies: z.number().min(1).optional(),
    color: z.enum(["bw", "color"]).optional(),
    paperType: z.string().optional(),
  })).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

/**
 * Object key exactly as `POST /api/upload-url` builds it for the order scope:
 * `uploads/<ms timestamp>-<nanoid(8)>-<sanitized name>` (`buildUploadKey`,
 * `sanitizeUploadFileName`: no `/` or `\`, no control characters, ≤ 200 chars).
 */
const ORDER_UPLOAD_KEY_RE = /^uploads\/\d{10,16}-[A-Za-z0-9_-]{8}-[^/\\\u0000-\u001f\u007f]{1,200}$/;

export function isOrderUploadKey(value: string): boolean {
  return ORDER_UPLOAD_KEY_RE.test(value);
}

/** «Вставьте ссылку» links: an absolute `http:` / `https:` URL, ≤ 2048 chars. */
export function isHttpLink(value: string): boolean {
  if (value.length > FILE_URL_MAX_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** A guest `fileUrl`: an order upload key or an external http(s) link. */
export function isGuestFileUrl(value: string): boolean {
  return isOrderUploadKey(value) || isHttpLink(value);
}

const GUEST_STOCK_PRODUCT_TYPES = new Set<ProductType>(["mug", "notebook", "pen"]);

/**
 * Extra checks for a guest `POST /api/orders` body (after `createOrderSchema`).
 * Returns the offending field paths (`files.0.fileUrl`), empty when fine.
 * Staff and cabinet callers are not subject to these.
 */
export function guestOrderFieldIssues(data: CreateOrderInput): string[] {
  const issues: string[] = [];
  if (data.phone !== undefined && !isValidOrderPhone(data.phone)) issues.push("phone");
  const isStockProduct = GUEST_STOCK_PRODUCT_TYPES.has(data.productType);
  const maxCopies = isStockProduct ? GUEST_PRODUCT_MAX_QUANTITY : GUEST_MAX_COPIES;
  let pieces = 0;
  let copiesIssue = false;
  (data.files ?? []).forEach((f, i) => {
    if (!isGuestFileUrl(f.fileUrl)) issues.push(`files.${i}.fileUrl`);
    if (!Number.isInteger(f.copies) || f.copies > maxCopies) {
      issues.push(`files.${i}.copies`);
      copiesIssue = true;
    }
    pieces += f.copies;
  });
  // Mug / notebook / pen stock is deducted per piece across all files.
  if (isStockProduct && !copiesIssue && pieces > GUEST_PRODUCT_MAX_QUANTITY) issues.push("files");
  const layouts = [
    ["mugLayoutData", data.mugLayoutData],
    ["notebookLayoutData", data.notebookLayoutData],
    ["penLayoutData", data.penLayoutData],
  ] as const;
  for (const [key, layout] of layouts) {
    layout?.photoUrls.forEach((u, i) => {
      if (!isOrderUploadKey(u)) issues.push(`${key}.photoUrls.${i}`);
    });
  }
  return issues;
}

/** Field paths of a validation error, for the client (values and messages stay server-side). */
export function zodIssuePaths(error: z.ZodError): string[] {
  return [...new Set(error.issues.map((i) => i.path.join(".") || "(root)"))];
}
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type FileInput = z.infer<typeof fileSchema>;
/** A file of an order line: the wizard fields too. */
export type LineFileInput = z.infer<typeof wizardFileSchema>;

export const ORDER_STATUSES = [
  "NEW",
  "IN_PROGRESS",
  "READY_IN_STUDIO",
  "SENT_TO_WORKSHOP",
  "WORKSHOP_PRINTING",
  "WORKSHOP_READY",
  "RETURNED_TO_STUDIO",
  "DELIVERED",
  "ISSUE",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Orders already made (back in the studio) or handed to the client. A stock receipt
 * never fills their old «докупить» entries — the goods were found elsewhere long ago.
 */
export const FINISHED_ORDER_STATUSES = ["RETURNED_TO_STUDIO", "DELIVERED"] as const satisfies readonly OrderStatus[];

export const CLIENT_KINDS = ["INDIVIDUAL", "LEGAL"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

/** Max length of «Доп. контакты» on the client card. */
export const CLIENT_EXTRA_CONTACTS_MAX = 1000;

export const createClientBodySchema = z
  .object({
    kind: z.enum(CLIENT_KINDS),
    phone: z.string().max(50).optional(),
    personName: z.string().max(200).optional(),
    companyName: z.string().max(200).optional(),
    companyIdno: z.string().max(80).optional(),
    /** «Доп. контакты»: other contact persons / phones, free text (admin only). */
    extraContacts: z.string().trim().max(CLIENT_EXTRA_CONTACTS_MAX).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.kind === "INDIVIDUAL") {
      if (!data.phone?.trim() || data.phone.trim().length < 8) {
        ctx.addIssue({
          code: "custom",
          message: "individual_phone",
          path: ["phone"],
        });
      }
      if (!data.personName?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "individual_name",
          path: ["personName"],
        });
      }
    } else {
      if (!data.companyName?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "legal_company",
          path: ["companyName"],
        });
      }
      if (!data.companyIdno?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "legal_idno",
          path: ["companyIdno"],
        });
      }
      if (!data.personName?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "legal_contact",
          path: ["personName"],
        });
      }
      if (!data.phone?.trim() || data.phone.trim().length < 8) {
        ctx.addIssue({
          code: "custom",
          message: "legal_phone",
          path: ["phone"],
        });
      }
    }
  });

export type CreateClientBody = z.infer<typeof createClientBodySchema>;

/**
 * Order status as the cabinet client and the public track page see it.
 * Internal statuses are folded into steps the client can act on:
 * NEW / IN_PROGRESS → accepted (we check the files), SENT_TO_WORKSHOP →
 * queued, WORKSHOP_PRINTING → printing, WORKSHOP_READY → readyInWorkshop,
 * READY_IN_STUDIO / RETURNED_TO_STUDIO → readyInStudio, DELIVERED →
 * delivered (handed over), ISSUE → issue (needs the client's attention).
 */
export type ClientVisibleStatus =
  | "accepted"
  | "queued"
  | "printing"
  | "readyInWorkshop"
  | "readyInStudio"
  | "delivered"
  | "issue"
  /** Cabinet only: the dealer cancelled the order (`Order.cancelledAt`); not an `Order.status` value. */
  | "cancelled";

/** Cabinet status of an order: «cancelled» when the dealer cancelled it, else {@link getClientVisibleStatus}. */
export function getCabinetVisibleStatus(order: {
  status: string;
  cancelledAt?: Date | string | null;
}): ClientVisibleStatus {
  return order.cancelledAt ? "cancelled" : getClientVisibleStatus(order.status);
}

export function getClientVisibleStatus(status: string): ClientVisibleStatus {
  switch (status) {
    case "SENT_TO_WORKSHOP":
      return "queued";
    case "WORKSHOP_PRINTING":
      return "printing";
    // Print is finished but the job is still physically at the workshop.
    case "WORKSHOP_READY":
      return "readyInWorkshop";
    // Waiting for the client at the studio: finished by the studio itself
    // (READY_IN_STUDIO) or already brought back from the workshop (RETURNED_TO_STUDIO).
    case "READY_IN_STUDIO":
    case "RETURNED_TO_STUDIO":
      return "readyInStudio";
    case "DELIVERED":
      return "delivered";
    case "ISSUE":
      return "issue";
    default:
      // NEW, IN_PROGRESS and anything unknown: accepted, files being checked.
      return "accepted";
  }
}

// ---------------------------------------------------------------------------
// Customer portal (личный кабинет)
// ---------------------------------------------------------------------------

const cabinetPhoneSchema = z
  .string()
  .min(8, "phone_required")
  .max(50);

const cabinetPasswordSchema = z
  .string()
  .min(8, "password_min_length")
  .max(200);

export const cabinetLoginSchema = z.object({
  phone: cabinetPhoneSchema,
  password: cabinetPasswordSchema,
});

export type CabinetLoginInput = z.infer<typeof cabinetLoginSchema>;

/** Body for POST /api/admin/clients/[id]/portal-account (superadmin invite). */
export const clientPortalAccountSchema = z.object({
  password: cabinetPasswordSchema,
});

export type ClientPortalAccountInput = z.infer<typeof clientPortalAccountSchema>;

/** Body for PATCH /api/admin/clients/[id]/dealer (superadmin only). */
export const clientDealerToggleSchema = z.object({
  isDealer: z.boolean(),
});

export type ClientDealerToggleInput = z.infer<typeof clientDealerToggleSchema>;

/** Profile fields a logged-in customer may edit on themselves. Phone is read-only. */
export const cabinetProfileUpdateSchema = z
  .object({
    personName: z.string().max(200).optional(),
    companyName: z.string().max(200).optional(),
    companyIdno: z.string().max(80).optional(),
    email: z.string().email().max(200).optional().or(z.literal("")),
    password: cabinetPasswordSchema.optional(),
  });

export type CabinetProfileUpdateInput = z.infer<typeof cabinetProfileUpdateSchema>;

// ---------------------------------------------------------------------------
// Invoices ("Cont spre plata") + supplier (CompanyProfile) settings
// ---------------------------------------------------------------------------

export const INVOICE_LOCALES = ["ro", "ru", "en"] as const;
export type InvoiceLocale = (typeof INVOICE_LOCALES)[number];

export const INVOICE_STATUSES = [
  "DRAFT",
  "ISSUED",
  "PAID",
  "CANCELLED",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** PATCH body for the singleton supplier profile (superadmin only). */
export const companyProfileUpdateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  fiscalCode: z.string().min(1).max(80).optional(),
  address: z.string().min(1).max(500).optional(),
  iban: z.string().min(1).max(80).optional(),
  bankName: z.string().min(1).max(200).optional(),
  bic: z.string().min(1).max(80).optional(),
  directorName: z.string().max(200).nullable().optional(),
  accountantName: z.string().max(200).nullable().optional(),
  vatRate: z.coerce.number().min(0).max(100).optional(),
  invoiceNumberPadding: z.coerce.number().int().min(1).max(10).optional(),
  invoiceValidityDays: z.coerce.number().int().min(1).max(365).optional(),
  defaultLocale: z.enum(INVOICE_LOCALES).optional(),
  currency: z.string().min(1).max(8).optional(),
  logoPath: z.string().max(2000).nullable().optional(),
  showPublicCabinetLoginCta: z.boolean().optional(),
  /** «Доплата за срочность (дилеры)», MDL (0 = free). */
  dealerUrgencyFeeMdl: mdlPriceSchema.optional(),
  /** Footer studio card (contacts, hours, texts) — always sent whole. */
  studioInfo: studioInfoSchema.optional(),
});

/** Client card: per-dealer «Срочно» override. */
export const dealerUrgencyOverrideSchema = z
  .object({
    mode: z.enum(["default", "custom", "unavailable"]),
    amountMdl: mdlPriceSchema.nullable().optional(),
  })
  .refine((d) => d.mode !== "custom" || (d.amountMdl !== undefined && d.amountMdl !== null), {
    message: "custom_amount_required",
    path: ["amountMdl"],
  });

export type CompanyProfileUpdateInput = z.infer<typeof companyProfileUpdateSchema>;

const invoiceLineItemInputSchema = z.object({
  description: z.string().min(1, "description_required").max(500),
  unit: z.string().min(1).max(16).optional(),
  // Quantity supports up to 3 decimals to allow fractional services if ever needed.
  quantity: z.coerce.number().positive("quantity_positive").max(99999),
  // Unit price is VAT-inclusive in V1 (matches reference PDF).
  unitPrice: z.coerce.number().nonnegative("price_non_negative").max(99999999),
  orderId: z.string().uuid().nullable().optional(),
});

export type InvoiceLineItemInput = z.infer<typeof invoiceLineItemInputSchema>;

export const createInvoiceSchema = z.object({
  clientId: z.string().uuid(),
  locale: z.enum(INVOICE_LOCALES).optional(),
  issueDate: z.coerce.date().optional(),
  validityDays: z.coerce.number().int().min(1).max(365).optional(),
  notes: z.string().max(2000).nullable().optional(),
  lineItems: z
    .array(invoiceLineItemInputSchema)
    .min(1, "line_items_required")
    .max(50, "line_items_max"),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

/**
 * PATCH body for invoices. Allowed fields depend on status (enforced in route):
 * - DRAFT & ISSUED: any field including replacing lineItems and the payer
 *   (clientId). The issued number and frozen supplier snapshot are preserved;
 *   changing the payer on an ISSUED invoice re-freezes the client snapshot.
 * - PAID/CANCELLED: route returns 409 (revert to ISSUED first to edit).
 */
export const updateInvoiceSchema = z.object({
  clientId: z.string().uuid().optional(),
  locale: z.enum(INVOICE_LOCALES).optional(),
  issueDate: z.coerce.date().optional(),
  validityDays: z.coerce.number().int().min(1).max(365).optional(),
  notes: z.string().max(2000).nullable().optional(),
  lineItems: z
    .array(invoiceLineItemInputSchema)
    .min(1)
    .max(50)
    .optional(),
});

export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;

export const markInvoicePaidSchema = z.object({
  paidAt: z.coerce.date().optional(),
  paidNote: z.string().max(500).nullable().optional(),
});

export type MarkInvoicePaidInput = z.infer<typeof markInvoicePaidSchema>;

export const cancelInvoiceSchema = z.object({
  reason: z.string().max(500).nullable().optional(),
});

export type CancelInvoiceInput = z.infer<typeof cancelInvoiceSchema>;

// ---------------------------------------------------------------------------
// Accounting / profitability (superadmin APIs)
// ---------------------------------------------------------------------------

const priceExceptionMdl = z.number().finite().gt(0).max(PRICE_EXCEPTION_MAX_MDL);

/** One row of «Исключения из формулы» (`PriceException`). */
export const priceExceptionSchema = z
  .object({
    item: z.enum(POSTCARD_PURPOSES),
    retailOneMdl: priceExceptionMdl,
    retailTwoMdl: priceExceptionMdl,
    dealerOneMdl: priceExceptionMdl.nullable(),
    dealerTwoMdl: priceExceptionMdl.nullable(),
  })
  .strict();

/**
 * «Производство» settings; `priceExceptions` (optional) replaces
 * `productionCosts.postcard.priceExceptions` — one row per item.
 */
export const accountingProductionSettingsPatchSchema = productionCostsConfigSchema.extend({
  priceExceptions: z
    .array(priceExceptionSchema)
    .max(POSTCARD_PURPOSES.length)
    .refine((rows) => new Set(rows.map((r) => r.item)).size === rows.length, "price_exception_duplicate")
    .optional(),
});

export type AccountingProductionSettingsPatchInput = z.infer<
  typeof accountingProductionSettingsPatchSchema
>;

export const businessExpenseCreateSchema = z
  .object({
    name: z.string().min(1).max(200),
    type: z.enum(BUSINESS_EXPENSE_TYPES),
    amount: z.number().int().min(0).max(999_999_999),
    period: z.enum(BUSINESS_EXPENSE_PERIODS),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    isActive: z.boolean().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: "custom",
        message: "end_before_start",
        path: ["endDate"],
      });
    }
  });

export type BusinessExpenseCreateInput = z.infer<
  typeof businessExpenseCreateSchema
>;

export const businessExpenseUpdateSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    type: z.enum(BUSINESS_EXPENSE_TYPES).optional(),
    amount: z.number().int().min(0).max(999_999_999).optional(),
    period: z.enum(BUSINESS_EXPENSE_PERIODS).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    isActive: z.boolean().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: "custom",
        message: "end_before_start",
        path: ["endDate"],
      });
    }
  });

export type BusinessExpenseUpdateInput = z.infer<
  typeof businessExpenseUpdateSchema
>;

// ---------------------------------------------------------------------------
// Bank statements & payment reconciliation (act de verificare)
// ---------------------------------------------------------------------------

export const BANK_TRANSACTION_DIRECTIONS = ["CREDIT", "DEBIT"] as const;
export type BankTransactionDirection =
  (typeof BANK_TRANSACTION_DIRECTIONS)[number];

export const BANK_MATCH_STATUSES = [
  "UNMATCHED",
  "SUGGESTED",
  "MATCHED",
  "IGNORED",
  "HISTORICAL",
  "ACT_SETTLED",
] as const;
export type BankMatchStatus = (typeof BANK_MATCH_STATUSES)[number];

/** Body for manually allocating a bank transaction to one or more fiscal invoices. */
export const matchTransactionSchema = z.object({
  allocations: z
    .array(
      z.object({
        fiscalInvoiceId: z.string().uuid(),
        // Optional explicit amount; when omitted the engine allocates the
        // remaining invoice balance (capped by the transaction amount).
        amount: z.coerce.number().positive().max(99_999_999).optional(),
        // Fee-tolerant suggestion (foreign payer): a shortfall within
        // max(1 %, 150 lei) is written off as a bank fee. Re-checked server-side.
        feeTolerant: z.boolean().optional(),
        // Re-plan suggestion: release lower-confidence AUTO allocations of
        // other payments from this cited invoice first (never MANUAL ones).
        releaseAuto: z.boolean().optional(),
      }),
    )
    .min(1, "allocations_required")
    .max(50),
  note: z.string().max(500).nullable().optional(),
});

export type MatchTransactionInput = z.infer<typeof matchTransactionSchema>;

/** Body for marking a transaction as intentionally not reconciled. */
export const ignoreTransactionSchema = z.object({
  ignore: z.boolean(),
  note: z.string().max(500).nullable().optional(),
});

export type IgnoreTransactionInput = z.infer<typeof ignoreTransactionSchema>;

/** Body for the auto-match run (optionally scoped to one statement). */
export const autoMatchSchema = z.object({
  statementId: z.string().uuid().optional(),
  /** When true, only high-confidence matches are auto-applied. */
  autoApply: z.boolean().optional(),
  /**
   * When true (default) and e-Factura is live, first pull any fiscal invoices
   * referenced in the bank purposes that we don't yet mirror, so they become
   * matchable.
   */
  pullReferenced: z.boolean().optional(),
});

export type AutoMatchInput = z.infer<typeof autoMatchSchema>;

/** Body for manual cash/card settle of open fiscal invoices (debtors). */
export const settlePosSchema = z.object({
  method: z.enum(["cash", "card"]),
  fiscalInvoiceIds: z.array(z.string().uuid()).min(1).max(50),
  photoKey: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((k) => k.startsWith("receipts/") && !hasDotSegment(k), {
      message: "invalid_photo_key",
    }),
  note: z.string().trim().max(500).nullable().optional(),
});

export type SettlePosInput = z.infer<typeof settlePosSchema>;
