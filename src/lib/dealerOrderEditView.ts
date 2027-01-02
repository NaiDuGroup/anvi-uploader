import { isManualUnitPriceType, storedManualLineTotalMdl, storedManualUnitPriceMdl } from "@/lib/orderLines/manualLinePrice";
import { photoMagnetsOfFiles } from "@/lib/shop/photoLineRecord";
import { clientStockItemLineData, isStockItemProductType } from "@/lib/stockItem/stockItem";
import { CUSTOM_ITEM_PRODUCT_TYPE, parseCustomItemLineData } from "@/lib/customItem";
import { toPublicProductSnapshot } from "@/lib/cabinetOrderLineView";
import { UV_DTF_WHITE_LAYERS } from "@/lib/uv/uvConstants";
import { storedLfContourCutInput } from "@/lib/largeFormat/lfContourCut";
import { storedManualSheetLineTotalMdl } from "@/lib/businessCard/manualSheetLinePrice";

/**
 * What the dealer wizard needs to reopen an own order in edit mode, and
 * nothing more. The stored line JSON (DTF / UV / sublimation / large format /
 * sheets) carries purchase costs, consumption, margins and production
 * settings, so every line is rebuilt here from a whitelist of the fields the
 * wizard's hydration reads (`dtfDraftFromLineData`, `uvDraftFromLineData`,
 * `sublimationDraftFromLineData`, the LF / sheet prefill). The `consumption`,
 * `pricing` and `costs` keys the client parsers require are sent empty.
 */

type Json = Record<string, unknown>;

function obj(raw: unknown): Json | null {
  return raw != null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Json) : null;
}

function pick(src: Json | null, keys: readonly string[]): Json {
  const out: Json = {};
  if (!src) return out;
  for (const k of keys) {
    if (k in src && src[k] !== undefined) out[k] = src[k];
  }
  return out;
}

/** Placeholders for the keys the client parsers require (never the real figures). */
const EMPTY_FIGURES = { consumption: {}, pricing: {}, costs: {} } as const;

const DTF_ZONE_KEYS = ["id", "placement", "placementNote", "presetId", "customSize", "widthCm", "heightCm", "noPress", "unplaced"] as const;
const UV_ZONE_KEYS = ["id", "placement", "placementLabel", "widthCm", "heightCm", "whiteLayers", "varnish", "primer"] as const;

export function dealerEditDtfLineData(raw: unknown): Json | null {
  const d = obj(raw);
  if (!d || !Array.isArray(d.sizes) || !Array.isArray(d.zones)) return null;
  const garment = obj(d.garment);
  return {
    ...pick(d, ["version", "garmentSource", "customerType", "quantity", "layoutKey", "clientMode", "clientItemKind", "clientItemNote"]),
    garment: garment ? pick(garment, ["garmentProductId"]) : null,
    sizes: (d.sizes as unknown[]).map((s) => pick(obj(s), ["size", "quantity"])),
    zones: (d.zones as unknown[]).map((z) => pick(obj(z), DTF_ZONE_KEYS)),
    ...EMPTY_FIGURES,
  };
}

export function dealerEditUvLineData(raw: unknown): Json | null {
  const d = obj(raw);
  if (!d || !Array.isArray(d.zones)) return null;
  const item = obj(d.item);
  const clientItem = obj(d.clientItem);
  // UV-DTF is always printed with two white layers, whatever an old line stored.
  const transfer: boolean = d.technique === "transfer" || d.source === "stickers";
  return {
    ...pick(d, ["version", "source", "technique", "customerType", "quantity"]),
    item: item ? pick(item, ["variantId"]) : null,
    clientItem: clientItem
      ? pick(clientItem, ["description", "notes", "itemWidthCm", "itemHeightCm", "photo"])
      : null,
    zones: (d.zones as unknown[]).map((z) => {
      const zone = pick(obj(z), UV_ZONE_KEYS);
      return transfer ? { ...zone, whiteLayers: UV_DTF_WHITE_LAYERS } : zone;
    }),
    ...EMPTY_FIGURES,
  };
}

export function dealerEditSublimationLineData(raw: unknown): Json | null {
  const d = obj(raw);
  if (!d) return null;
  const item = obj(d.item);
  const clientItem = obj(d.clientItem);
  return {
    ...pick(d, ["version", "source", "customerType", "quantity", "sides"]),
    item: item ? pick(item, ["variantId"]) : null,
    clientItem: clientItem ? pick(clientItem, ["description", "notes", "widthCm", "heightCm"]) : null,
    ...EMPTY_FIGURES,
  };
}

export function dealerEditLargeFormatLineData(raw: unknown): Json | null {
  const d = obj(raw);
  if (!d) return null;
  const material = obj(d.materialSnapshot);
  const preset = obj(d.sizePresetSnapshot);
  const finishing = obj(d.finishing);
  const kit = obj(d.kit);
  // «Резка по контуру»: the cut as chosen (shape, radius, inset, outline) — no
  // frames, metres or fee. The wizard needs it to load a cut line with several
  // artworks as rows with their own copies (`lfHydratedRowCopies`).
  const cut = storedLfContourCutInput(obj(d.contourCut) as Parameters<typeof storedLfContourCutInput>[0]);
  return {
    ...pick(d, ["printWidthCm", "printHeightCm", "quantity", "customerType", "materialFamilyKey", "pricingPolicy"]),
    materialSnapshot: material ? pick(material, ["id"]) : {},
    ...(preset ? { sizePresetSnapshot: pick(preset, ["presetId"]) } : {}),
    ...(finishing ? { finishing: pick(finishing, ["input"]) } : {}),
    ...(d.noFinishing === true ? { noFinishing: true } : {}),
    ...(kit ? { kit: pick(kit, ["id"]) } : {}),
    ...(cut ? { contourCut: cut } : {}),
    ...(d.canvasEdge === "white" ? { canvasEdge: "white" } : {}),
  };
}

/** What `postcardDraftFromLineData` / `stickerDraftFromLineData` read: the options as chosen, no rates, passes or breakdown. */
const POSTCARD_OPTION_KEYS = ["purpose", "format", "wholeSheet", "lamination", "creaseLines", "roundedCorners", "figuredCut"] as const;
/** «pooled» / «mixedSizes» / «sizes»: a staff-made «Пакет файлов» comes back as one row with every design and its size. */
const STICKER_OPTION_KEYS = [
  "shape",
  "widthMm",
  "heightMm",
  "cut",
  "format",
  "quantityMode",
  "cutModeChoice",
  "cutMode",
  "kaymaMm",
  "pooled",
  "mixedSizes",
  "sizes",
] as const;

/**
 * «Пакет файлов» made by the staff: the dealer's wizard shows it read-only and
 * the server saves it as stored (`dealerEditStructureLines`). The files' storage
 * keys stay out, the files themselves come with the line.
 */
function dealerEditPostcardPack(raw: unknown): Json {
  const pack = obj(raw);
  if (!pack || !Array.isArray(pack.cards)) return {};
  return {
    pack: {
      separateSets: pack.separateSets !== false,
      ...pick(pack, ["assembly", "exactSize", "headUpBacks"]),
      cards: (pack.cards as unknown[]).map((c) => {
        const card = obj(c);
        return { front: "", back: card?.back == null ? null : "", ...pick(card, ["copies", "group"]) };
      }),
    },
  };
}

export function dealerEditBusinessCardLineData(raw: unknown): Json | null {
  const d = obj(raw);
  if (!d) return null;
  const paper = obj(d.paperSnapshot);
  const postcard = obj(d.postcard);
  const sticker = obj(d.stickerSheet);
  // Without it the wizard shows a laminated flyer as «без ламинации» and the save takes it off. No rates.
  const lamination = obj(d.flyerLamination)?.finish ?? obj(d.shopPrint)?.lamination;
  return {
    ...pick(d, [
      "quantity",
      "cardsPerSheet",
      "sheetsUsed",
      "cardWidthCm",
      "cardHeightCm",
      "cardTrimWidthCm",
      "cardTrimHeightCm",
      "bleedCm",
      "sides",
      "customerType",
      "presetId",
    ]),
    // Without these the wizard saves the line with no postcard / sticker block and the server refuses it.
    ...(postcard ? { postcard: { ...pick(postcard, POSTCARD_OPTION_KEYS), ...dealerEditPostcardPack(postcard.pack) } } : {}),
    ...(sticker ? { stickerSheet: pick(sticker, STICKER_OPTION_KEYS) } : {}),
    ...(lamination ? { flyerLamination: { finish: lamination } } : {}),
    paperSnapshot: paper ? pick(paper, ["id"]) : {},
    layout: {},
  };
}

/**
 * The price a sheet line (cards, flyers, postcards, stickers) was sold to the
 * dealer at: the wizard shows it while the run is unchanged and the server keeps
 * it on save (`keepStoredSheetLinePricing`). Null for a «ручная цена» line
 * (`studioPrice` carries that one) and for a line stored without figures.
 */
export function dealerEditSheetSoldPrice(
  raw: unknown,
): { totalMdl: number; perSheetMdl: number; exception?: { item: string; perPieceMdl: number } } | null {
  const d = obj(raw);
  if (!d || storedManualSheetLineTotalMdl(d as { manualTotalSellPriceMdl?: number }) != null) return null;
  const money = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const totalMdl = money(d.totalSellPriceMdl);
  const perSheetMdl = money(d.pricePerSheetMdl);
  if (totalMdl == null || perSheetMdl == null) return null;
  // Sold by «Исключения из формулы» (the dealer's own price per piece): another purpose re-prices it.
  const ex = obj(obj(d.sheetPricing)?.exception);
  const exPer = money(ex?.perPieceMdl);
  const exception = ex && typeof ex.item === "string" && exPer != null ? { item: ex.item, perPieceMdl: exPer } : null;
  return { totalMdl, perSheetMdl, ...(exception ? { exception } : {}) };
}

/**
 * «Набор»: what the wizard needs to rebuild a set row (template, component,
 * N sets, zones) — no prices (the server re-prices the set at the dealer price).
 */
export function dealerEditSetData(raw: unknown): Json | null {
  const d = obj(raw);
  if (!d) return null;
  return pick(d, ["version", "templateId", "name", "kind", "role", "roleLabel", "quantity", "customerType", "zoneIds", "zoneId", "readyVariantId", "readyColourLabel"]);
}

export interface DealerEditLineSource {
  id: string;
  sortOrder: number;
  productType: string;
  stockVariantId: string | null;
  largeFormatMaterialId: string | null;
  sheetPaperId: string | null;
  /** WAITING / NEEDS_LAYOUT (a started line locks the order); optional: older callers do not select it. */
  productionStatus?: string | null;
  mugLayoutData: unknown;
  notebookLayoutData: unknown;
  penLayoutData: unknown;
  mugProductSnapshot: unknown;
  notebookProductSnapshot: unknown;
  penProductSnapshot: unknown;
  largeFormatLineData: unknown;
  businessCardLineData: unknown;
  dtfLineData: unknown;
  uvLineData: unknown;
  sublimationLineData: unknown;
  /** «Набор»: set group id + set data (optional: older callers do not select them). */
  setGroupId?: string | null;
  setData?: unknown;
  /** «Другое изделие»: the dealer's own name / comment / pieces (optional: older callers do not select it). */
  customItemData?: unknown;
  /** «Товар со склада», sold by the staff: only the goods and the pieces are passed on. */
  stockItemData?: unknown;
  /** Print record of a photo line: only size and finish of its magnets are passed on. */
  shopLineData?: unknown;
  /** Studio «ручная цена» per piece (the dealer's price, shown read-only in the edit wizard). */
  manualUnitPriceMdl?: number | string | { toString(): string } | null;
  files: {
    id: string;
    fileName: string;
    /** Never passed on (matches a file with the print record). */
    fileUrl?: string;
    copies: number;
    color: string;
    paperType: string | null;
    pageCount: number | null;
    /** Sticker «Пакет файлов» of mixed sizes: the design's own size (optional: older callers do not select it). */
    stickerWidthMm?: number | null;
    stickerHeightMm?: number | null;
  }[];
}

/** Studio «ручная цена» of a line: per piece or the line total; null when the calculator prices it. */
function dealerEditStudioPrice(line: DealerEditLineSource): { unitMdl: number | null; lineTotalMdl: number | null } | null {
  const unitMdl = isManualUnitPriceType(line.productType) ? storedManualUnitPriceMdl(line.manualUnitPriceMdl == null ? null : Number(line.manualUnitPriceMdl.toString())) : null;
  const raw =
    line.productType === "large_format_print"
      ? line.largeFormatLineData
      : line.productType === "dtf_apparel"
        ? line.dtfLineData
        : line.productType === "uv_print"
          ? line.uvLineData
          : line.productType === "sublimation_print"
            ? line.sublimationLineData
            : line.businessCardLineData;
  const lineTotalMdl = isManualUnitPriceType(line.productType) ? null : storedManualLineTotalMdl(raw);
  return unitMdl == null && lineTotalMdl == null ? null : { unitMdl, lineTotalMdl };
}

/** One line for the dealer wizard's edit hydration (same shape as the admin GET, cost-free). */
export function toDealerEditLine(line: DealerEditLineSource) {
  const magnets = line.productType === "paper_print" ? photoMagnetsOfFiles(line.shopLineData, line.files.map((f) => ({ ...f, fileUrl: f.fileUrl ?? "" }))) : [];
  return {
    id: line.id,
    sortOrder: line.sortOrder,
    productType: line.productType,
    stockVariantId: line.stockVariantId,
    largeFormatMaterialId: line.largeFormatMaterialId,
    sheetPaperId: line.sheetPaperId,
    // The wizard puts lines given «Резка по контуру» in this edit together, but not one that waits for a layout.
    productionStatus: line.productionStatus ?? null,
    // The dealer's own designs: text, fonts, colours and photo URLs they uploaded.
    mugLayoutData: line.mugLayoutData ?? null,
    notebookLayoutData: line.notebookLayoutData ?? null,
    penLayoutData: line.penLayoutData ?? null,
    mugProductSnapshot: toPublicProductSnapshot(line.mugProductSnapshot),
    notebookProductSnapshot: toPublicProductSnapshot(line.notebookProductSnapshot),
    penProductSnapshot: toPublicProductSnapshot(line.penProductSnapshot),
    largeFormatLineData: dealerEditLargeFormatLineData(line.largeFormatLineData),
    businessCardLineData: dealerEditBusinessCardLineData(line.businessCardLineData),
    dtfLineData: dealerEditDtfLineData(line.dtfLineData),
    uvLineData: dealerEditUvLineData(line.uvLineData),
    sublimationLineData: dealerEditSublimationLineData(line.sublimationLineData),
    setGroupId: line.setGroupId ?? null,
    setData: line.setGroupId ? dealerEditSetData(line.setData) : null,
    customItemData: line.productType === CUSTOM_ITEM_PRODUCT_TYPE ? parseCustomItemLineData(line.customItemData) : null,
    stockItemData: isStockItemProductType(line.productType) ? clientStockItemLineData(line.stockItemData) : null,
    // The studio's prices of this line (what the dealer pays), so the edit wizard shows them
    // instead of «Цену назначит студия»; the server keeps them on save (`applyStoredLinePricesToResolved`).
    studioPrice: dealerEditStudioPrice(line),
    sheetSoldPrice: dealerEditSheetSoldPrice(line.businessCardLineData),
    files: line.files.map((f, i) => ({
      id: f.id,
      fileName: f.fileName,
      copies: f.copies,
      color: f.color,
      paperType: f.paperType,
      pageCount: f.pageCount,
      ...(magnets[i] ? { photoMagnet: magnets[i] } : {}),
      ...(f.stickerWidthMm != null && f.stickerHeightMm != null ? { stickerWidthMm: f.stickerWidthMm, stickerHeightMm: f.stickerHeightMm } : {}),
    })),
  };
}

export type DealerEditLine = ReturnType<typeof toDealerEditLine>;
