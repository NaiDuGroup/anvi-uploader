import type { PostcardPackAssembly } from "@/lib/postcard/postcardPack";
import type { LineArtworkRule } from "@/lib/files/lineArtwork";
import type { StickerSheetPreviewData } from "@/lib/stickerSheet/stickerSheet";
import type { WorkshopSheetFacts } from "@/lib/sheetProduct/workshopSheet";
import type { ProductType } from "@/lib/validations";
import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import type { LfEyeletMarks } from "@/lib/largeFormat/lfEyeletMarks";
import type { LfRollOption } from "@/lib/largeFormat/lfRollChoice";
import type {
  DtfClientItemKind,
  DtfClientMode,
  DtfGarmentSource,
  DtfPlacement,
  GarmentKind,
} from "@/lib/dtf/dtfConstants";
import type { SublimationSide } from "@/lib/sublimation/sublimationConstants";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";
import type { UvItemSource, UvPlacement } from "@/lib/uv/uvConstants";

// ─── File payload ──────────────────────────────────────────────────────────────

export interface WorkshopBoardFile {
  id: string;
  fileName: string;
  fileUrl: string;
  copies: number;
  color: string;
  paperType: string | null;
  pageCount: number | null;
  orderLineId?: string | null;
  /** Sticker «Пакет файлов» of mixed sizes: this design's own size (mm); null / absent = the line's. */
  stickerWidthMm?: number | null;
  stickerHeightMm?: number | null;
}

// ─── Per-line summary facts ────────────────────────────────────────────────────

export interface LfLineFacts {
  materialName: string;
  rollWidthMeters: string | null;
  /** Explicit printable width override from materialSnapshot (meters string). */
  printableWidthMeters: string | null;
  widthCm: number;
  heightCm: number;
  quantity: number;
  /** Calculated linear meters consumed (from largeFormatLineData). */
  linearMeters: number;
  /** «Край холста» of a canvas line; omitted for other materials. */
  canvasEdge?: LfCanvasEdge;
  /** Banner finishing / roll-up set to do besides the print (Russian); omitted without extras. */
  extrasRu?: string;
  /** Banner ordered without hem or pockets (never for older orders, where it was not asked): nothing folds, so the layout has no white field. */
  noFold?: true;
  /** Banner eyelets as ordered, for the punch marks on the roll layout; omitted without eyelets. */
  eyelets?: Pick<LfEyeletMarks, "eyelets" | "countPerPiece">;
  /**
   * «Резка по контуру» (ORACAL MATT / GLOSS stickers, Purcell): cut options
   * and planned frames; such lines get their own board card and the
   * «Раскладка резки» modal instead of the roll layout.
   */
  contourCut?: {
    shape: "rect" | "rounded" | "traced";
    radiusMm?: number;
    insetMm?: number;
    outline: boolean;
    frames?: number;
  };
  /** Sheet material (VATMAN A1): sheets used, e.g. «3 листа A1»; omitted for rolls. */
  sheets?: {
    count: number;
    label: string;
    sheetWidthCm: number;
    sheetHeightCm: number;
    marginMm: number;
    /** Printed in a confirmed pooled layout («Подтвердить печать»): its whole-sheet share. */
    pooled?: { stockSheets: number; poolSheets: number; orderNumbers: number[] };
  };
}

export interface MugLineFacts {
  sku: string;
  displayName: string;
  imageUrl: string | null;
  bodyColorHex: string | null;
  handleColorHex: string | null;
  quantity: number;
  /**
   * Print area frozen in the line's mug snapshot (cm, unrotated). Absent on
   * old snapshots: the sheet layout then uses `MUG_DEFAULT_PRINT`.
   */
  printWidthCm?: number;
  printHeightCm?: number;
}

export interface NotebookLineFacts {
  sku: string;
  displayName: string;
  imageUrl: string | null;
  coverColorHex: string | null;
  paperKind: string | null;
  quantity: number;
  /** «Печать с двух сторон»: a back cover file (`notebook:back`) goes with the front. */
  twoSided?: true;
  /** Printed as UV-DTF (spiral notebooks): the line sits in the UV-DTF section and its layouts go on the film. */
  transfer?: true;
  /** Print area of one cover layout (cm), from the snapshot; the film size of each layout file. */
  printWidthCm?: number;
  printHeightCm?: number;
  /** UV-DTF: film metres of the covers (default film settings), for the section volume. */
  filmMeters?: number;
}

export interface PenLineFacts {
  sku: string;
  displayName: string;
  /** Storage key of the pen photo frozen in the snapshot (no prices on the board). */
  imageUrl: string | null;
  bodyColorHex: string | null;
  clipColorHex: string | null;
  quantity: number;
}

export interface PaperLineFacts {
  /** Dominant paper type (e.g. "A3", "A4") or "mixed" */
  paperType: string;
  /** Dominant color ("bw" | "color") or "mixed" */
  color: string;
  /**
   * Board name of the line (Russian): the storefront product with the format
   * («Календарь настольный на пружине · 21×14,8 см») or the format alone
   * («A4», «21×14,8 см» for a stored `other:21x14.8`).
   */
  label: string;
  quantity: number;
}

/** Postcard «Пакет файлов»: the designs in print order, their files by id (null = the file is gone / no back). */
export interface PostcardPackFacts {
  separateSets: boolean;
  /** «Собрать в календарь / блок»: the cards are the leaves of one book. */
  assembly?: PostcardPackAssembly;
  /** «Точный размер, не ужимать». */
  exactSize?: true;
  /** «Головой вверх, как книга»: backs head to head with their fronts. */
  headUpBacks?: true;
  cards: Array<{ frontId: string | null; backId: string | null; hasBack: boolean; copies: number; group: string }>;
}

/** Business cards and flyers: one artwork imposed on a cut sheet. */
export interface SheetProductLineFacts {
  paperName: string;
  sheetWidthCm: number;
  sheetHeightCm: number;
  /** Card footprint on the sheet (trim + bleed). */
  cardWidthCm: number;
  cardHeightCm: number;
  /** Finished size after cutting — what the workshop cuts to. */
  cardTrimWidthCm: number;
  cardTrimHeightCm: number;
  /** Cards ordered (the run), not sheets. */
  quantity: number;
  cardsPerSheet: number;
  sheetsUsed: number;
  /** "one" / "two" printed sides. */
  sides: string;
  /** «Лист»: what the line is printed on and what the other sheet would take (absent: sticker sheets, old facts). */
  sheet?: WorkshopSheetFacts;
  /** Storefront product and finishing in Russian («Приглашения · ламинация мат», «скруглённые углы»). */
  finishingRu?: string;
  /** Sticker sheets: what to print / cut and the sheet grid for the small preview. */
  sticker?: StickerSheetPreviewData & {
    summaryRu: string;
    /** What the PRINT pdf holds (marks kept clear): per sheet and sheets. */
    printPerSheet: number;
    printSheets: number;
    /** The stored per-sheet count is no longer what is printed (line saved before the marks rule). */
    perSheetChanged: boolean;
  };
  /** Postcards: «Приглашение · A5 · A4+», workshop steps in order and the sheet preview. */
  postcard?: {
    summaryRu: string;
    stepsRu: string[];
    preview: StickerSheetPreviewData;
    /** Sheet printed on (the cheaper of A4+ / A3+; a whole sheet: the chosen one). Absent on facts built before 2026-12-16. */
    format?: "A4+" | "A3+";
    /** «Лист целиком»: the client cuts, no cards. */
    wholeSheet?: boolean;
    /** «Рез: Гильотина | Purcell» — the workshop's choice (absent for a whole sheet / old facts). */
    cut?: "guillotine" | "purcell";
    /**
     * Cut on the Purcell: what the PRINT pdf holds (marks rule) — per sheet and
     * sheets; `orderSheets` = the sheets the order was priced with (guillotine grid).
     */
    purcell?: { perSheet: number; sheets: number; perSheetChanged: boolean; orderSheets?: number };
    /** «Пакет файлов»: many designs on the line (guillotine only; the sheets are planned from it). */
    pack?: PostcardPackFacts;
  };
  /**
   * «Раскладка: С припусками | Стык в стык» — the workshop's choice for a
   * guillotine line (`OrderLine.workshopLayout`); absent when it does not apply
   * (Purcell, whole sheet, sticker sheets).
   */
  layoutMode?: "bleed" | "butt";
}

/** One transfer printed per garment of a DTF line. */
export interface DtfTransferFacts {
  zoneId: string;
  placement: DtfPlacement;
  /** Free-text place of an «other» zone. */
  placementNote?: string;
  presetLabel: string;
  /** Operator-typed size; the preset label then names only the price class. */
  customSize: boolean;
  widthCm: number;
  heightCm: number;
  /** Artwork uploaded for this zone (`File.paperType = "dtf:<zoneId>"`); null when missing. */
  fileId: string | null;
  /** The baked transfer is handed over: print, do not press. */
  noPress?: boolean;
  /** Client garment: no place picked («место по согласованию»). */
  unplaced?: boolean;
}

export interface DtfLineFacts {
  garmentSource: DtfGarmentSource;
  garmentKind: GarmentKind | null;
  garmentName: string | null;
  /** Item name in every UI language (absent on lines priced before 2026-11-05). */
  garmentNames?: { ro: string; ru: string; en: string } | null;
  colorName: string | null;
  colorHex: string | null;
  /** Total garments; every transfer is printed this many times. */
  quantity: number;
  sizes: { size: string; quantity: number }[];
  transfers: DtfTransferFacts[];
  filmLinearMeters: number;
  /** Client garment: «film» = film only, nothing goes to the press; absent = pressed. */
  clientMode?: DtfClientMode;
  /** Client garment: what the client brought. */
  clientItemKind?: DtfClientItemKind;
  clientItemNote?: string;
}

/** One print zone of a UV line, printed on every piece. */
export interface UvZoneFacts {
  zoneId: string;
  placement: UvPlacement;
  /** Free-text place; shown instead of the placement name when set. */
  placementLabel: string | null;
  customSize: boolean;
  widthCm: number;
  heightCm: number;
  whiteLayers: number;
  varnish: boolean;
  primer: boolean;
  /** Artwork uploaded for this zone (`File.paperType = "uv:<zoneId>"`); null when missing. */
  fileId: string | null;
}

export interface UvLineFacts {
  source: UvItemSource;
  /** Stock item: variant id (groups the board card); null for client items. */
  variantId: string | null;
  /** Stock item name with its variant (Russian, like the other board labels). */
  itemName: string | null;
  sku: string | null;
  /** Stock item: storage key of its photo on the stock card; absent = none / client item. */
  imageUrl?: string | null;
  colorHex: string | null;
  /** Client item: what the client brought. */
  clientItemDescription: string | null;
  clientItemNotes: string | null;
  /** Client item: its real size (cm) and photo of the item / material (dealers since 2026-11-09). */
  clientItemWidthCm?: number | null;
  clientItemHeightCm?: number | null;
  clientItemPhoto?: { fileUrl: string; fileName: string } | null;
  /** «Набор» C: the item is the set's own (thermos), not a client item; its card is grouped by it. */
  giftSetItem?: boolean;
  /** Our thermos: its files say which end goes at the lid. */
  thermos?: boolean;
  /** Stock item: its stock category code («pens», «mugs», «thermoses» …); picks the board subcategory. */
  categoryCode?: string;
  /** Our thermos: the size a replaced file must have. */
  artworkRule?: LineArtworkRule;
  quantity: number;
  zones: UvZoneFacts[];
  /** UV-DTF: printed on film (A + B), laminated and stuck on / handed over as stickers. */
  transfer?: boolean;
  /** UV-DTF: film length for the line (m). */
  filmMeters?: number;
}

/** A sublimation line: a stock blank or the client's item printed on the Epson L1800. */
export interface SublimationLineFacts {
  /** Absent on facts built before client items = «stock». */
  source?: "stock" | "client";
  /** Stock blank; null for the client's item. */
  variantId: string | null;
  /** Blank name with its variant, or «изделие клиента: <описание>» (Russian, like the other board labels). */
  itemName: string;
  /** Stock blank: the same name in each UI language (dialog lists follow the UI language). */
  itemNames?: { ro: string; ru: string; en: string };
  sku: string | null;
  /** Stock blank: storage key of its photo on the stock card; absent = none / client item. */
  imageUrl?: string | null;
  colorHex: string | null;
  categoryCode: string | null;
  /** Client's item: print size («20×30 см») and note. */
  sizeLabel?: string | null;
  clientItemNotes?: string | null;
  quantity: number;
  /** Printed on both sides: the artwork of each side (null = its file is missing). */
  sides?: { side: SublimationSide; fileId: string | null }[];
  twoSided?: boolean;
  /** Pillows: largest artwork on the A3 sheets (`src/lib/pillow`); puzzles: the print file (blank + bleed). */
  printSize?: { widthCm: number; heightCm: number };
  /** Puzzles: the real size of the blank. */
  blankSize?: { widthCm: number; heightCm: number };
  /** Puzzles: the sheet the stock card prints them on now; absent = A3. */
  sheet?: "a4" | "a3" | "a3plus";
  /** Puzzles cut out in a shape (the heart, `puzzleShapeOfSku`): the picture is never turned. */
  shape?: PuzzleShape;
  /** A stock mug («mugs» category): its print area frozen on the line (wrap × height), for the A4 mug sheets. */
  mugPrintSize?: { widthCm: number; heightCm: number };
  /** Put together with another stock item (pillow insert), e.g. «Наполнитель 40×40 см». */
  componentName?: string;
  /** Artwork files attached to the line. */
  fileCount: number;
}

/** Film the DTF printer runs on; all DTF lines are nested onto it together. */
export interface DtfFilmSpec {
  printableWidthCm: number;
  gapCm: number;
  /** Default gap between transfer outlines in the workshop layout (mm). */
  layoutGapMm?: number;
}

export type LineFacts =
  | { kind: "lf"; data: LfLineFacts }
  | { kind: "sheet_product"; data: SheetProductLineFacts }
  | { kind: "mug"; data: MugLineFacts }
  | { kind: "notebook"; data: NotebookLineFacts }
  | { kind: "pen"; data: PenLineFacts }
  | { kind: "dtf"; data: DtfLineFacts }
  | { kind: "uv"; data: UvLineFacts }
  | { kind: "sublimation"; data: SublimationLineFacts }
  | { kind: "paper"; data: PaperLineFacts }
  | { kind: "custom"; data: CustomItemLineFacts }
  | { kind: "stock_goods"; data: StockGoodsLineFacts };

/** «Товар со склада»: goods to put into the order, nothing is printed. */
export interface StockGoodsLineFacts {
  variantId: string | null;
  name: string;
  /** The same name in each UI language. */
  names: { ru: string; ro: string; en: string };
  sku: string | null;
  imageUrl: string | null;
  comment: string | null;
  quantity: number;
}

/** «Другое изделие (цену назначит студия)»: free name, comment, pieces; no layout. */
export interface CustomItemLineFacts {
  name: string;
  comment: string | null;
  quantity: number;
  fileCount: number;
}

// ─── Board line item ───────────────────────────────────────────────────────────

export interface WorkshopBoardLine {
  /** Unique: `{orderId}::{orderLineId}` */
  uid: string;
  orderId: string;
  orderLineId: string;
  /** Staff discussion of this line: «Ветка · 3» / «Решено» (null = no messages). */
  lineThread?: { count: number; resolved: boolean } | null;
  orderNumber: number;
  /** 1-based index of this line within the order */
  lineIndex: number;
  /** Total lines in this order */
  totalLines: number;
  /** Photos (copies) of the order still out at the photo lab: «ещё 20 фото в лаборатории». */
  labPhotos?: number;
  /** «Товар со склада» lines of the order: goods to put in with this work (they have no card of their own then). */
  stockGoods?: { names: { ru: string; ro: string; en: string }; quantity: number }[];
  phone: string;
  clientName: string | null;
  /** The ORDER's status (derived from its lines in the workshop phase). */
  status: string;
  /**
   * This line's own production status (`OrderLine.productionStatus`:
   * WAITING / NEEDS_LAYOUT / PRINTING / DONE). Selection and display on the
   * board read this, via `boardLineStatus(status, lineStatus)`.
   */
  lineStatus: string;
  /**
   * «Нужен макет» (step 3): reason code, workshop comment and since when (ISO);
   * null unless `lineStatus` is NEEDS_LAYOUT. Production pickers skip such a
   * line (`isLineHeldForLayout`).
   */
  layoutIssue?: { reason: string | null; note: string | null; since: string | null } | null;
  /** Last replacement of a flagged line's file (ISO): «✓ Макет исправлен 14:20». */
  layoutFixedAt?: string | null;
  /** Step 4: the owner replaced the file of the waiting line (ISO) — «Файл заменён дилером 14:20». */
  ownerReplacedAt?: string | null;
  /** "dealer" | "client" — who replaced it. */
  ownerReplacedRole?: string | null;
  isPrio: boolean;
  /** Last dealer edit from the cabinet (ISO): «Изменён дилером …» on the card. */
  dealerEditedAt?: string | null;
  /** The order's client is a dealer (`StudioCustomer.isDealer`): «Дилер» chip. */
  isDealerOrder?: boolean;
  /** Dealer orders: the dealer's company (or person) name — the label tabs of the mug sheets. */
  dealerName?: string | null;
  /** «Без цены»: dealer / staff goods order not priced yet — it cannot go to print (`orderPriceGuard.ts`). */
  noPrice?: boolean;
  /** «срочно по заявке дилера · +50 лей» (null = no dealer request). */
  dealerUrgency?: { feeMdl: number; waived: boolean } | null;
  /** Unread comments FOR the reader (`comments/audience.ts`): red badge; else grey `commentCount`. */
  unreadCommentCount: number;
  /** Red «@» chip: the reader has an unseen mention in this order's comments. */
  hasUnseenMention?: boolean;
  commentCount: number;
  createdAt: string;
  productType: ProductType;
  /** «Набор»: badge «Набор: … ×N» and the component of this line (null outside a set). */
  giftSet?: {
    label: string;
    role: string | null;
    quantity: number;
    /** «+ коробка 30×23×8,5» (A/B) / «в коробке набора» (C). */
    packNote?: string | null;
    /** Something the set takes was short when the order was saved. */
    procurement?: boolean;
  } | null;
  facts: LineFacts;
  files: WorkshopBoardFile[];
  notes: string | null;
  createdByName: string | null;
  sentToWorkshopByName: string | null;
}

// ─── Aggregates ────────────────────────────────────────────────────────────────

export interface WorkshopBoardAggregate {
  lineCount: number;
  orderCount: number;
  /** Total pieces (mug/notebook copies, LF quantity, paper copies) */
  totalQty: number;
  /** LF only: sum of calculatedLinearMeters across all lines in group */
  totalLinearMeters?: number;
  /**
   * LF sheet-material group: sheets with lines pooled on shared sheets (e.g.
   * «2 листа A1 (по строкам 3)» when pooling saves sheets, else «3 листа A1»).
   */
  totalSheetsLabel?: string;
}

// ─── Group (by material/SKU) ───────────────────────────────────────────────────

/** Per-material line tally inside a family-grouped LF group. */
export interface LfMaterialBreakdownEntry {
  name: string;
  lineCount: number;
}

export interface WorkshopBoardGroupMeta {
  /** LF: roll width in meters (widest among the group's line snapshots). */
  rollWidthMeters?: string | null;
  /** LF: printable width override paired with `rollWidthMeters` (meters string). */
  printableWidthMeters?: string | null;
  /** LF: material family key (name without the trailing roll-size token). */
  familyKey?: string;
  /** LF: distinct ordered materials in this group with line counts. */
  materialBreakdown?: LfMaterialBreakdownEntry[];
  /** Mug/pen: body colour hex for visual indicator */
  bodyColorHex?: string | null;
  /** Mug: handle colour hex */
  handleColorHex?: string | null;
  /** Notebook: cover colour hex */
  coverColorHex?: string | null;
  /** Pen: clip colour hex */
  clipColorHex?: string | null;
  /** DTF: film used for the shared transfer layout. */
  dtfFilm?: DtfFilmSpec;
  /** LF: the group is a sheet material (whole sheets, no roll layout). */
  lfSheet?: boolean;
  /** LF: the card has «Резка по контуру» lines (cut frames: «Раскладка резки», frames on the roll layout). */
  lfContourCut?: boolean;
}

export interface WorkshopBoardGroup {
  /** Stable grouping key (material name, SKU, or paper combo) */
  key: string;
  /** Human-readable label shown in group header */
  label: string;
  aggregate: WorkshopBoardAggregate;
  lines: WorkshopBoardLine[];
  meta: WorkshopBoardGroupMeta;
}

// ─── Section (by product type) ─────────────────────────────────────────────────

/**
 * What a board section (overview tile, filter, collapsible block) is keyed by:
 * the product type. «uv_dtf» is no longer a board section (UV-DTF lines are
 * subcategories of «UV» since 2026-12-17); the key stays for workshop
 * analytics, which still split UV-DTF from direct UV, and for old saved filters.
 */
export type BoardSectionKey = ProductType | "uv_dtf";

export interface WorkshopBoardSection {
  /** Section identity; equals `productType`. */
  key: BoardSectionKey;
  /** The section's own product type («uv_print» for UV-DTF; lines inside may differ, e.g. notebooks under UV). */
  productType: ProductType;
  /** Every group of the section (in `subcategories` order when there are any). */
  groups: WorkshopBoardGroup[];
  totals: WorkshopBoardAggregate;
  /**
   * Subcategories of the section («Блокноты», «Термосы», «Ручки», «Кружки», «Прочие изделия» inside
   * «UV-печать»): the same groups as `groups`, split; each group is in exactly
   * one. Absent when the section has only «other» lines (drawn as before).
   */
  subcategories?: WorkshopBoardSubcategory[];
  /**
   * «UV» section: its UV-DTF lines together (the `uv_dtf_*` subcategories),
   * printed as one film layout; totals count each line once (film metres).
   */
  uvDtf?: { totals: WorkshopBoardAggregate };
}

/**
 * Subcategory of a board section: kinds of item done together on one printer
 * (`boardSubcategoryKey`). Generic, so the board can later be split by printer.
 */
export type BoardSubcategoryKey =
  | "uv_dtf_notebook"
  | "uv_dtf_mug"
  | "uv_dtf_sticker"
  | "uv_dtf_other"
  | "notebook"
  | "thermos"
  | "pen"
  | "mug"
  | "other";

/** UV-DTF subcategories of the «UV» section: by the item the film goes on (owner, 2026-12-17). */
export const UV_DTF_SUBCATEGORIES: readonly BoardSubcategoryKey[] = [
  "uv_dtf_notebook",
  "uv_dtf_mug",
  "uv_dtf_sticker",
  "uv_dtf_other",
];

export function isUvDtfSubcategory(key: BoardSubcategoryKey): boolean {
  return UV_DTF_SUBCATEGORIES.includes(key);
}

/** Display order of subcategories inside a section: the UV-DTF block first, then direct print. */
export const SUBCATEGORY_ORDER: readonly BoardSubcategoryKey[] = [
  ...UV_DTF_SUBCATEGORIES,
  "notebook",
  "thermos",
  "pen",
  "mug",
  "other",
];

/**
 * One subcategory as a section of its own (its groups and totals only), for
 * the tools that batch a whole kind (notebook sheets, mug sheets); null when
 * the section has no such lines.
 */
export function subcategorySection(
  section: WorkshopBoardSection,
  sub: BoardSubcategoryKey,
  key: BoardSectionKey,
  productType: ProductType,
): WorkshopBoardSection | null {
  const found = section.subcategories?.find((c) => c.key === sub);
  return found ? { key, productType, groups: found.groups, totals: found.totals } : null;
}

export interface WorkshopBoardSubcategory {
  key: BoardSubcategoryKey;
  groups: WorkshopBoardGroup[];
  totals: WorkshopBoardAggregate;
}

// ─── LF roll candidates (catalog rolls the workshop may print on) ──────────────

/**
 * An active LF catalog material enriched with its family key, so the client
 * can offer every roll of a family (e.g. ORACAL MATT 1.27 m / 1.62 m) as a
 * print target and compare layout costs via `evaluateLfRollOptions`.
 */
export interface LfRollCandidate extends LfRollOption {
  familyKey: string;
}

// ─── Top-level payload ─────────────────────────────────────────────────────────

export interface WorkshopBoardData {
  sections: WorkshopBoardSection[];
  /** Active LF materials for the layout roll picker (admin-only board). */
  lfRollCandidates: LfRollCandidate[];
  fetchedAt: string;
}

// ─── Section order ─────────────────────────────────────────────────────────────

export const SECTION_ORDER: readonly BoardSectionKey[] = [
  "large_format_print",
  "business_card",
  "flyer",
  "sticker_sheet",
  "postcard",
  "mug",
  "notebook",
  "pen",
  "dtf_apparel",
  "uv_print",
  "uv_dtf",
  "sublimation_print",
  "paper_print",
  "custom_item",
  "stock_item",
];

export function isBoardSectionKey(value: string): value is BoardSectionKey {
  return (SECTION_ORDER as readonly string[]).includes(value);
}
