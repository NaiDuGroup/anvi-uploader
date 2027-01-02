"use client";

import { OrderSendError, orderSendFailure, orderSendText, sendOrder } from "@/lib/orderSubmit/sendOrder";
import { artworkErrorText } from "@/lib/files/lineArtwork";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import type { GarmentPriceTier } from "@/lib/dtf/garmentPriceTiers";
import { mugPickerPriceLabel, mugUnitPriceMdl } from "@/lib/mug/mugUnitPrice";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  usePublicMugProducts,
  usePublicNotebookProducts,
  usePublicPenProducts,
  usePublicLargeFormatMaterials,
  usePublicSheetPapers,
  type PublicLargeFormatMaterial,
  type PublicSheetPaper,
} from "@/lib/swr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Pencil,
  Plus,
  Send,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MenuSelect,
  type MenuSelectOption,
} from "@/components/ui/MenuSelect";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { exportCanvasAsBlob, blobToFile } from "@/lib/mug/exportLayout";
import {
  getImageDimensions,
  layoutTarget,
  validateLayoutSize,
  type SizeValidationResult,
} from "@/lib/imageDimensions";
import { layoutLowDpiNote, layoutSizeProblemText } from "@/lib/files/layoutSizeText";
import type {
  MugLayoutData,
  NotebookLayoutData,
  PenLayoutData,
  ProductType,
} from "@/lib/validations";
import {
  PaperOrderForm,
  EMPTY_PAPER_VALUE,
  MAX_ADMIN_COPIES,
  parseAdminCopiesInput,
  MugOrderForm,
  EMPTY_MUG_VALUE,
  type MugOrderFormHandle,
  NotebookOrderForm,
  EMPTY_NOTEBOOK_VALUE,
  type NotebookOrderFormHandle,
  PenOrderForm,
  EMPTY_PEN_VALUE,
  type PenOrderFormHandle,
  type PaperFormValue,
  type MugFormValue,
  type NotebookFormValue,
  type PenFormValue,
} from "@/app/admin/_components/orderForms";
import {
  uploadFile,
  uploadPhotoUrl,
} from "@/app/admin/_components/orderForms/uploadHelpers";
import type {
  MugProductOption,
  MugProductSelection,
} from "@/app/mug/_components/MugProductPicker";
import type {
  NotebookProductOption,
  NotebookProductSelection,
} from "@/app/notebook/_components/NotebookProductPicker";
import type {
  PenProductOption,
  PenProductSelection,
} from "@/app/pen/_components/PenProductPicker";
import { mugProductDisplayName } from "@/lib/mug/mugProductLabels";
import { notebookProductDisplayName } from "@/lib/notebook/notebookProductLabels";
import { penProductDisplayName } from "@/lib/pen/penProductLabels";
import { LfRollPackPreview } from "@/app/admin/_components/LfRollPackPreview";
import { BusinessCardSheetPreview } from "@/app/admin/_components/BusinessCardSheetPreview";
import {
  BUSINESS_CARD_BACK_PAPER_TYPE,
  BUSINESS_CARD_FRONT_PAPER_TYPE,
  refitQuantityToWholeSheets,
  snapQuantityToWholeSheets,
  type BusinessCardSides,
} from "@/lib/businessCard/businessCardConstants";
import { defaultSheetPaperId } from "@/lib/businessCard/defaultSheetPaper";
import {
  findSheetProductPreset,
  sheetFootprintFromTrim,
  sheetPaperDisplayName,
  sheetProductConfig,
  type SheetProductPresetId,
  type SheetProductType,
} from "@/lib/sheetProduct/sheetProductConfig";
import {
  computeBusinessCardSheetLayout,
  sheetsForQuantity,
  type BusinessCardSheetLayout,
} from "@/lib/businessCard/businessCardSheetLayout";
import { computeLargeFormatRollLayout } from "@/lib/largeFormat/largeFormatRollPack";
import { lfSheetLayoutAsRollPreview, lfSheetSizeCmLabel, packLfSheets } from "@/lib/largeFormat/lfSheet";
import type { LargeFormatRollPackResult } from "@/lib/largeFormat/largeFormatRollPack";
import { resolveGalleryWrapCm } from "@/lib/largeFormat/lfLayoutBorder";
import { isLfCanvasMaterial, type LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { whiteEdgeReminder } from "@/lib/orderTypeHint/whiteEdgeHint";
import { CanvasEdgeField } from "@/components/orders/CanvasEdgeChoice";
import { BannerFinishingField } from "@/components/orders/BannerFinishingField";
import { LF_EYELET_COUNT_MAX } from "@/lib/largeFormat/lfFinishing";
import { isLfBannerMaterial, lfFinishingAfterMaterial, type LfEyeletsPick } from "@/lib/largeFormat/lfFinishingWizard";
import type { LfLineExtrasInput } from "@/lib/largeFormat/lfLineExtras";
import { cabinetLfFinishingProblem, cabinetLfLineFields } from "@/lib/largeFormat/cabinetLfLine";
import { cn } from "@/lib/utils";
import { formatAmountMdl } from "@/lib/money";
import type { TranslationDictionary } from "@/lib/i18n/types";
import {
  groupMaterialsForUi,
  parseSelectionValue,
  resolveFamilyPreviewMaterial as resolveFamilyPreviewMaterialUi,
  selectionValueFromMaterialOrFamily,
  type MaterialOrFamily,
} from "@/lib/largeFormat/lfMaterialFamilyUi";
import { resolveFamilyPreviewMaterial } from "@/lib/largeFormat/resolveFamilyPreviewMaterial";
import { ArtworkSizeCheckLine } from "@/components/ArtworkSizeCheckLine";
import { PickedFileNotice } from "@/components/printClean/PickedFileNotice";
import { sizeFromStrings } from "@/lib/files/declaredPrintSize";
import { checkArtworkSize } from "@/lib/files/artworkSizeCheck";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import type { PickedPrintMethod } from "@/lib/printClean/uploadCheck";

export interface CabinetViewer {
  /** Studio customer's display name. */
  displayName: string;
  /** Studio customer's normalised phone (read-only). */
  phone: string;
  /** "Dealer" pill controls only — the actual price is resolved server-side. */
  isDealer: boolean;
  /** Initials shown in the avatar circle. */
  initials: string;
}

type TabLabelKey =
  | "tabPaper"
  | "tabMug"
  | "tabNotebook"
  | "tabPen"
  | "tabLargeFormat"
  | "tabBusinessCard"
  | "tabFlyer";

type TabConfig = {
  id: ProductType;
  Icon: LucideIcon;
  label: TabLabelKey;
};

const TABS: TabConfig[] = [
  { id: "paper_print", Icon: PRODUCT_TYPE_ICONS.paper_print, label: "tabPaper" },
  { id: "mug", Icon: PRODUCT_TYPE_ICONS.mug, label: "tabMug" },
  { id: "notebook", Icon: PRODUCT_TYPE_ICONS.notebook, label: "tabNotebook" },
  { id: "pen", Icon: PRODUCT_TYPE_ICONS.pen, label: "tabPen" },
  { id: "large_format_print", Icon: PRODUCT_TYPE_ICONS.large_format_print, label: "tabLargeFormat" },
  { id: "business_card", Icon: PRODUCT_TYPE_ICONS.business_card, label: "tabBusinessCard" },
  { id: "flyer", Icon: PRODUCT_TYPE_ICONS.flyer, label: "tabFlyer" },
];

/**
 * Local state for a business-card or flyer position. The customer supplies one
 * artwork per side; the sheet imposition is produced in the workshop.
 */
type BcFormValue = {
  sheetPaperId: string | null;
  /** Finished size standard, or `"custom"` for the free-form fields below. */
  presetId: SheetProductPresetId;
  trimWidthStr: string;
  trimHeightStr: string;
  quantityStr: string;
  sides: BusinessCardSides;
  frontFile: File | null;
  backFile: File | null;
};

function emptySheetProductValue(productType: SheetProductType): BcFormValue {
  return {
    sheetPaperId: null,
    presetId: sheetProductConfig(productType).defaultPresetId,
    trimWidthStr: "",
    trimHeightStr: "",
    quantityStr: "",
    sides: "one",
    frontFile: null,
    backFile: null,
  };
}

const INACTIVE_ITEM_STATUS: LfItemStatus = {
  active: false,
  valid: false,
  priceMdl: null,
};

/** Finished size the form is currently describing, or null when incomplete. */
function bcTrimSize(
  productType: SheetProductType,
  presetId: SheetProductPresetId,
  trimWidthStr: string,
  trimHeightStr: string,
): { trimWidthCm: number; trimHeightCm: number } | null {
  const config = sheetProductConfig(productType);
  const preset = findSheetProductPreset(productType, presetId);
  if (preset) {
    return {
      trimWidthCm: preset.trimWidthCm,
      trimHeightCm: preset.trimHeightCm,
    };
  }
  const trimWidthCm = Number.parseFloat(trimWidthStr.replace(",", "."));
  const trimHeightCm = Number.parseFloat(trimHeightStr.replace(",", "."));
  const inRange = (cm: number): boolean =>
    Number.isFinite(cm) &&
    cm >= config.minSideCm &&
    cm <= config.maxSideCm;
  if (!inRange(trimWidthCm) || !inRange(trimHeightCm)) return null;
  return { trimWidthCm, trimHeightCm };
}

/** Per-sheet yield shown on a preset chip; 0 until a paper is picked. */
function bcCardsPerSheetForTrim(
  productType: SheetProductType,
  paper: PublicSheetPaper | null,
  trim: { trimWidthCm: number; trimHeightCm: number },
): number {
  if (!paper) return 0;
  return computeBusinessCardSheetLayout({
    sheetWidthCm: paper.sheetWidthCm,
    sheetHeightCm: paper.sheetHeightCm,
    ...sheetFootprintFromTrim(
      trim.trimWidthCm,
      trim.trimHeightCm,
      sheetProductConfig(productType).bleedCm,
    ),
  }).cardsPerSheet;
}

/**
 * `value` with its run moved onto whole sheets of the paper and size it
 * describes, so the field always shows what will be printed. `refit` is for a
 * new sheet capacity (nearest sheet, no ratcheting when switching back and
 * forth); `round_up` is for a typed run, which must never shrink. An empty or
 * half-typed form is returned unchanged.
 */
function bcWithWholeSheetQuantity(
  productType: SheetProductType,
  value: BcFormValue,
  papers: readonly PublicSheetPaper[],
  mode: "round_up" | "refit",
): BcFormValue {
  const paper = papers.find((p) => p.id === value.sheetPaperId) ?? null;
  const trim = bcTrimSize(
    productType,
    value.presetId,
    value.trimWidthStr,
    value.trimHeightStr,
  );
  const typed = Number.parseInt(value.quantityStr, 10);
  if (!trim || !Number.isInteger(typed) || typed < 1) return value;
  const cardsPerSheet = bcCardsPerSheetForTrim(productType, paper, trim);
  if (cardsPerSheet === 0) return value;
  const quantity =
    mode === "refit"
      ? refitQuantityToWholeSheets(typed, cardsPerSheet)
      : snapQuantityToWholeSheets(typed, cardsPerSheet);
  const quantityStr = String(
    Math.min(quantity, sheetProductConfig(productType).maxQuantity),
  );
  return quantityStr === value.quantityStr ? value : { ...value, quantityStr };
}

/** Result of the debounced server price quote for the business-card position. */
type BcQuoteState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "ok";
      totalMdl: number;
      sheets: number;
      pricePerSheetMdl: number;
      /** Average per piece. */
      pricePerCardMdl: number;
      quantity: number;
    }
  | { status: "error"; code: string };

/** Local state for a large-format sub-position. */
type LfFormValue = {
  /**
   * Selection value: either `material:<id>` for a concrete roll or
   * `family:<key>` for a family-based (min-sufficient billing) material.
   */
  selectionValue: string | null;
  /** Selected size preset id, or null for a custom width/height. */
  presetId: string | null;
  widthStr: string;
  heightStr: string;
  quantityStr: string;
  /** «Край холста» (canvas only). */
  canvasEdge: LfCanvasEdge;
  /** Banner finishing: eyelets, hem, pockets (`BannerFinishingField`). */
  lfExtras: LfLineExtrasInput | null;
  /** Banner: «Без люверсов» chosen, or «Своё количество» being typed; null with no eyelets = not answered. */
  lfEyeletsPick: LfEyeletsPick | null;
  /** Print-ready artwork, uploaded on submit (mirrors the paper flow). */
  file: File | null;
};

const EMPTY_LF_VALUE: LfFormValue = {
  selectionValue: null,
  presetId: null,
  widthStr: "",
  heightStr: "",
  quantityStr: "1",
  canvasEdge: "mirror",
  lfExtras: null,
  lfEyeletsPick: null,
  file: null,
};

/** Result of the debounced server price quote for an LF position. */
type LfQuoteState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "ok";
      totalMdl: number;
      linearMeters: number;
      /** Sheet material: whole sheets and the sheet format («A1»). */
      sheets?: { count: number; format: string };
      customerType: "retail" | "dealer";
    }
  | { status: "error"; code: string };

type SubmitFailure = { kind: "generic"; message: string };

/** Shared selection shape of MugProductSelection / NotebookProductSelection. */
type RowSelection = { type: "catalog"; productId: string } | { type: "other" };

/** `MenuSelect` sentinel for the "other / not in catalog" choice. */
const OTHER_SKU = "__other__";

function selectionToValue(sel: RowSelection | null): string {
  if (sel?.type === "catalog") return sel.productId;
  if (sel?.type === "other") return OTHER_SKU;
  return "";
}

function valueToSelection(v: string): RowSelection {
  return v === OTHER_SKU ? { type: "other" } : { type: "catalog", productId: v };
}

/**
 * One layout row inside the mug/notebook block. Upload rows come from the
 * block's dropzone (one file = one row = one order line); editor rows are
 * added via the "design in editor" button and render the full editor form.
 */
type ProductRow<V> = {
  id: string;
  value: V;
  /**
   * Pixel size of the uploaded layout, read once when the file is added.
   * `null` = unreadable (validation skipped), absent on editor rows.
   */
  dims?: { width: number; height: number } | null;
};

type MugRow = ProductRow<MugFormValue>;
type NotebookRow = ProductRow<NotebookFormValue>;
type PenRow = ProductRow<PenFormValue>;

type LfItem = { id: string; value: LfFormValue };

/**
 * Status reported by each LF sub-position. `active` means the customer
 * actually started filling it (file attached or a size typed) — inactive
 * items are ignored on submit instead of blocking it.
 */
type LfItemStatus = {
  active: boolean;
  valid: boolean;
  priceMdl: number | null;
  /** Banner: the eyelet question is not answered yet (shown next to the submit button). */
  finishingProblem?: ReturnType<typeof cabinetLfFinishingProblem>;
};

function sameItemStatus(a: LfItemStatus, b: LfItemStatus): boolean {
  return (
    a.active === b.active &&
    a.valid === b.valid &&
    a.priceMdl === b.priceMdl &&
    (a.finishingProblem ?? null) === (b.finishingProblem ?? null)
  );
}

/** Derived validity/price of a mug/notebook row (all inputs are sync). */
type RowState = {
  valid: boolean;
  priceMdl: number | null;
  sizeCheck: SizeValidationResult | null;
};

type CatalogItemLike = {
  id: string;
  printWidthCm: number;
  printHeightCm: number;
  printDpi: number;
  sellPrice?: number | null;
  /** Mugs: run-size prices as this viewer pays them (`/api/mug-products`). */
  priceTiers?: GarmentPriceTier[];
};

function computeRowState(
  row: ProductRow<{
    mode: "editor" | "upload";
    selection: RowSelection | null;
    customLayoutFile: File | null;
    photos: string[];
    copiesStr: string;
  }>,
  items: CatalogItemLike[],
): RowState {
  const copies = parseAdminCopiesInput(row.value.copiesStr);
  const selection = row.value.selection;
  const item =
    selection?.type === "catalog"
      ? items.find((i) => i.id === selection.productId)
      : undefined;

  let sizeCheck: SizeValidationResult | null = null;
  if (row.value.mode === "upload" && item && row.dims) {
    sizeCheck = validateLayoutSize(row.dims, layoutTarget(item.printWidthCm, item.printHeightCm, item.printDpi));
  }

  let valid = selection != null && copies !== null;
  if (valid) {
    if (row.value.mode === "upload") {
      valid = row.value.customLayoutFile != null && !(sizeCheck && !sizeCheck.ok);
    } else {
      valid = row.value.photos.length > 0;
    }
  }

  // Run-size tier by the row quantity when the item has tiers (mugs), else the one price.
  const unit =
    item && copies !== null
      ? mugUnitPriceMdl(
          { sellPrice: item.sellPrice ?? null, dealerPrice: null, priceTiers: item.priceTiers },
          copies,
          "retail",
        )
      : null;
  const priceMdl = valid && unit != null && copies !== null ? unit * copies : null;
  return { valid, priceMdl, sizeCheck };
}

/** Frees blob URLs owned by a removed mug/notebook row. */
function revokeRowBlobUrls(value: {
  customLayoutUrl: string | null;
  photos: string[];
}): void {
  if (value.customLayoutUrl?.startsWith("blob:")) {
    URL.revokeObjectURL(value.customLayoutUrl);
  }
  for (const url of value.photos) {
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  }
}

/**
 * Cabinet "new order" page organised around product-type tabs (Paper / Mug /
 * Notebook / Large format). Only the active tab is visible — inactive panels
 * stay mounted (`hidden`) so mug/notebook canvases and LF quotes survive
 * switches. Each tab still accepts multiple positions; empty tabs are
 * skipped on submit. Submission posts `lines[]` to `POST /api/orders`.
 */
export default function CabinetNewOrderClient({
  viewer,
}: {
  viewer: CabinetViewer;
}) {
  const router = useRouter();
  const { t, locale } = useLanguageStore();
  const tt = t.cabinet.newOrder;

  const { items: rawMugItems } = usePublicMugProducts();
  const mugProductItems = rawMugItems as MugProductOption[];
  const { items: rawNotebookItems } = usePublicNotebookProducts();
  const notebookProductItems = rawNotebookItems as NotebookProductOption[];
  const { items: rawPenItems } = usePublicPenProducts();
  const penProductItems = rawPenItems as PenProductOption[];
  const { items: lfMaterials } = usePublicLargeFormatMaterials();
  const { items: sheetPapers } = usePublicSheetPapers();

  const [paper, setPaper] = useState<PaperFormValue>(EMPTY_PAPER_VALUE);

  const [mugSelection, setMugSelection] = useState<MugProductSelection | null>(null);
  const [mugRows, setMugRows] = useState<MugRow[]>([]);
  const [nbSelection, setNbSelection] = useState<NotebookProductSelection | null>(null);
  const [nbRows, setNbRows] = useState<NotebookRow[]>([]);
  const [penSelection, setPenSelection] = useState<PenProductSelection | null>(null);
  const [penRows, setPenRows] = useState<PenRow[]>([]);

  const [lfItems, setLfItems] = useState<LfItem[]>([
    { id: "lf-initial", value: EMPTY_LF_VALUE },
  ]);
  const [lfStatuses, setLfStatuses] = useState<Record<string, LfItemStatus>>({});

  const [bc, setBc] = useState<BcFormValue>(() =>
    emptySheetProductValue("business_card"),
  );
  const [bcStatus, setBcStatus] = useState<LfItemStatus>(INACTIVE_ITEM_STATUS);
  const [flyer, setFlyer] = useState<BcFormValue>(() =>
    emptySheetProductValue("flyer"),
  );
  const [flyerStatus, setFlyerStatus] =
    useState<LfItemStatus>(INACTIVE_ITEM_STATUS);

  const [notes, setNotes] = useState("");
  const submitIds = useSubmitIds();
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const [activeTab, setActiveTab] = useState<ProductType>("paper_print");

  const mugFormRefs = useRef(new Map<string, MugOrderFormHandle | null>());
  const notebookFormRefs = useRef(new Map<string, NotebookOrderFormHandle | null>());
  const penFormRefs = useRef(new Map<string, PenOrderFormHandle | null>());

  // Pre-select the first catalog SKU in each block once the catalog loads.
  useEffect(() => {
    if (!mugSelection && mugProductItems.length > 0) {
      setMugSelection({ type: "catalog", productId: mugProductItems[0]!.id });
    }
  }, [mugProductItems, mugSelection]);
  useEffect(() => {
    if (!nbSelection && notebookProductItems.length > 0) {
      setNbSelection({ type: "catalog", productId: notebookProductItems[0]!.id });
    }
  }, [notebookProductItems, nbSelection]);
  useEffect(() => {
    if (!penSelection && penProductItems.length > 0) {
      setPenSelection({ type: "catalog", productId: penProductItems[0]!.id });
    }
  }, [penProductItems, penSelection]);

  // ---- Mug rows ------------------------------------------------------------

  const addMugFiles = useCallback(
    async (files: File[]) => {
      const rows: MugRow[] = [];
      for (const file of files) {
        let dims: { width: number; height: number } | null = null;
        try {
          dims = await getImageDimensions(file);
        } catch {
          dims = null;
        }
        rows.push({
          id: crypto.randomUUID(),
          dims,
          value: {
            ...EMPTY_MUG_VALUE,
            mode: "upload",
            selection: mugSelection,
            customLayoutFile: file,
            customLayoutUrl: URL.createObjectURL(file),
          },
        });
      }
      setMugRows((prev) => [...prev, ...rows]);
    },
    [mugSelection],
  );

  const addMugEditorRow = useCallback(() => {
    setMugRows((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        value: { ...EMPTY_MUG_VALUE, mode: "editor", selection: mugSelection },
      },
    ]);
  }, [mugSelection]);

  const patchMugRow = useCallback(
    (id: string, updater: (prev: MugFormValue) => MugFormValue) => {
      setMugRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, value: updater(r.value) } : r)),
      );
    },
    [],
  );

  const removeMugRow = useCallback((id: string) => {
    setMugRows((prev) => {
      const target = prev.find((r) => r.id === id);
      if (target) revokeRowBlobUrls(target.value);
      return prev.filter((r) => r.id !== id);
    });
    mugFormRefs.current.delete(id);
  }, []);

  // ---- Notebook rows -------------------------------------------------------

  const addNbFiles = useCallback(
    async (files: File[]) => {
      const rows: NotebookRow[] = [];
      for (const file of files) {
        let dims: { width: number; height: number } | null = null;
        try {
          dims = await getImageDimensions(file);
        } catch {
          dims = null;
        }
        rows.push({
          id: crypto.randomUUID(),
          dims,
          value: {
            ...EMPTY_NOTEBOOK_VALUE,
            mode: "upload",
            selection: nbSelection,
            customLayoutFile: file,
            customLayoutUrl: URL.createObjectURL(file),
          },
        });
      }
      setNbRows((prev) => [...prev, ...rows]);
    },
    [nbSelection],
  );

  const addNbEditorRow = useCallback(() => {
    setNbRows((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        value: { ...EMPTY_NOTEBOOK_VALUE, mode: "editor", selection: nbSelection },
      },
    ]);
  }, [nbSelection]);

  const patchNbRow = useCallback(
    (id: string, updater: (prev: NotebookFormValue) => NotebookFormValue) => {
      setNbRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, value: updater(r.value) } : r)),
      );
    },
    [],
  );

  const removeNbRow = useCallback((id: string) => {
    setNbRows((prev) => {
      const target = prev.find((r) => r.id === id);
      if (target) revokeRowBlobUrls(target.value);
      return prev.filter((r) => r.id !== id);
    });
    notebookFormRefs.current.delete(id);
  }, []);

  // ---- Pen rows ------------------------------------------------------------

  const addPenFiles = useCallback(
    async (files: File[]) => {
      const rows: PenRow[] = [];
      for (const file of files) {
        let dims: { width: number; height: number } | null = null;
        try {
          dims = await getImageDimensions(file);
        } catch {
          dims = null;
        }
        rows.push({
          id: crypto.randomUUID(),
          dims,
          value: {
            ...EMPTY_PEN_VALUE,
            mode: "upload",
            selection: penSelection,
            customLayoutFile: file,
            customLayoutUrl: URL.createObjectURL(file),
          },
        });
      }
      setPenRows((prev) => [...prev, ...rows]);
    },
    [penSelection],
  );

  const addPenEditorRow = useCallback(() => {
    setPenRows((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        value: { ...EMPTY_PEN_VALUE, mode: "editor", selection: penSelection },
      },
    ]);
  }, [penSelection]);

  const patchPenRow = useCallback(
    (id: string, updater: (prev: PenFormValue) => PenFormValue) => {
      setPenRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, value: updater(r.value) } : r)),
      );
    },
    [],
  );

  const removePenRow = useCallback((id: string) => {
    setPenRows((prev) => {
      const target = prev.find((r) => r.id === id);
      if (target) revokeRowBlobUrls(target.value);
      return prev.filter((r) => r.id !== id);
    });
    penFormRefs.current.delete(id);
  }, []);

  // ---- Large-format items --------------------------------------------------

  const addLfItem = useCallback(() => {
    setLfItems((prev) => [
      ...prev,
      { id: crypto.randomUUID(), value: EMPTY_LF_VALUE },
    ]);
  }, []);

  const patchLfItem = useCallback((id: string, next: LfFormValue) => {
    setLfItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, value: next } : it)),
    );
  }, []);

  const removeLfItem = useCallback((id: string) => {
    setLfItems((prev) => prev.filter((it) => it.id !== id));
    setLfStatuses((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const reportLfStatus = useCallback((id: string, status: LfItemStatus) => {
    setLfStatuses((prev) => {
      const cur = prev[id];
      if (
        cur &&
        cur.active === status.active &&
        cur.valid === status.valid &&
        cur.priceMdl === status.priceMdl
      ) {
        return prev;
      }
      return { ...prev, [id]: status };
    });
  }, []);

  const reportBcStatus = useCallback((status: LfItemStatus) => {
    setBcStatus((prev) => sameItemStatus(prev, status) ? prev : status);
  }, []);
  const reportFlyerStatus = useCallback((status: LfItemStatus) => {
    setFlyerStatus((prev) => sameItemStatus(prev, status) ? prev : status);
  }, []);

  // ---- Derived validity / totals --------------------------------------------

  const mugRowStates = useMemo(() => {
    const m = new Map<string, RowState>();
    for (const row of mugRows) m.set(row.id, computeRowState(row, mugProductItems));
    return m;
  }, [mugRows, mugProductItems]);

  const nbRowStates = useMemo(() => {
    const m = new Map<string, RowState>();
    for (const row of nbRows) {
      m.set(row.id, computeRowState(row, notebookProductItems));
    }
    return m;
  }, [nbRows, notebookProductItems]);

  const penRowStates = useMemo(() => {
    const m = new Map<string, RowState>();
    for (const row of penRows) m.set(row.id, computeRowState(row, penProductItems));
    return m;
  }, [penRows, penProductItems]);

  const paperIncluded = paper.files.length > 0;
  const paperValid = parseAdminCopiesInput(paper.copiesStr) !== null;
  const activeLfCount = lfItems.filter((it) => lfStatuses[it.id]?.active).length;

  const lfShared = useLfSharedPrices(lfItems, lfStatuses);
  const lfFinishingProblem =
    lfItems.map((it) => lfStatuses[it.id]).find((st) => st?.active && st.finishingProblem)?.finishingProblem ?? null;

  const bcIncluded = bcStatus.active;
  const flyerIncluded = flyerStatus.active;

  const lineCount =
    paper.files.length +
    mugRows.length +
    nbRows.length +
    penRows.length +
    activeLfCount +
    (bcIncluded ? 1 : 0) +
    (flyerIncluded ? 1 : 0);

  const canSubmit =
    lineCount > 0 &&
    (!paperIncluded || paperValid) &&
    mugRows.every((r) => mugRowStates.get(r.id)?.valid === true) &&
    nbRows.every((r) => nbRowStates.get(r.id)?.valid === true) &&
    penRows.every((r) => penRowStates.get(r.id)?.valid === true) &&
    lfItems.every((it) => {
      const st = lfStatuses[it.id];
      return !st?.active || st.valid;
    }) &&
    (!bcIncluded || bcStatus.valid) &&
    (!flyerIncluded || flyerStatus.valid);

  // Shown only when every included line has a client-side price estimate — a
  // partial sum would mislead. The server remains authoritative.
  const estimatedTotal = useMemo<number | null>(() => {
    const prices: (number | null)[] = [];
    if (paperIncluded) prices.push(null);
    for (const row of mugRows) prices.push(mugRowStates.get(row.id)?.priceMdl ?? null);
    for (const row of nbRows) prices.push(nbRowStates.get(row.id)?.priceMdl ?? null);
    for (const row of penRows) prices.push(penRowStates.get(row.id)?.priceMdl ?? null);
    for (const it of lfItems) {
      const st = lfStatuses[it.id];
      if (!st?.active) continue;
      const shared = lfShared[it.id];
      prices.push(st.priceMdl == null || shared === "loading" ? null : (shared?.priceMdl ?? st.priceMdl));
    }
    if (bcIncluded) prices.push(bcStatus.priceMdl);
    if (flyerIncluded) prices.push(flyerStatus.priceMdl);
    if (prices.length === 0) return null;
    let sum = 0;
    for (const p of prices) {
      if (p == null) return null;
      sum += p;
    }
    return sum;
  }, [
    paperIncluded,
    mugRows,
    mugRowStates,
    nbRows,
    nbRowStates,
    penRows,
    penRowStates,
    lfItems,
    lfStatuses,
    lfShared,
    bcIncluded,
    bcStatus,
    flyerIncluded,
    flyerStatus,
  ]);

  // ---- Line builders (submit) -----------------------------------------------

  async function buildPaperLines(): Promise<Record<string, unknown>[]> {
    const copies = parseAdminCopiesInput(paper.copiesStr);
    if (paper.files.length === 0 || copies === null) {
      throw new Error("Invalid file list / copies");
    }
    const resolvedPaper =
      paper.paperType === "other" &&
      paper.customWidth.trim() &&
      paper.customHeight.trim()
        ? `other:${paper.customWidth.trim()}x${paper.customHeight.trim()}`
        : paper.paperType;
    const fileData = await Promise.all(
      paper.files.map(async (entry) => {
        // A pasted link is stored as is (name = address), like on the home page.
        const upload = entry.linkUrl
          ? { fileName: entry.linkUrl, fileUrl: entry.linkUrl }
          : await uploadFile(entry.file);
        return {
          fileName: upload.fileName,
          fileUrl: upload.fileUrl,
          copies,
          color: paper.color,
          paperType: resolvedPaper,
          pageCount: entry.pageCount,
        };
      }),
    );
    return fileData.map((file) => ({ productType: "paper_print", files: [file] }));
  }

  async function buildMugLine(row: MugRow): Promise<Record<string, unknown>> {
    const value = row.value;
    const copies = parseAdminCopiesInput(value.copiesStr);
    if (copies === null) throw new Error("Invalid copies");

    const mugOther = value.selection?.type === "other";
    const mugCatId =
      value.selection?.type === "catalog" ? value.selection.productId : null;

    let mugFile: File;
    let mugLayoutData: MugLayoutData | undefined;

    if (value.mode === "upload") {
      if (!value.customLayoutFile) throw new Error("No layout file");
      mugFile = value.customLayoutFile;
      mugLayoutData = {
        templateId: "text_photo",
        text: "",
        fontFamily: "Roboto",
        textColor: "#000000",
        backgroundColor: "transparent",
        photoUrls: [],
        photoSettings: [],
      };
    } else {
      await mugFormRefs.current.get(row.id)?.prepareForExport();
      const canvas = mugFormRefs.current.get(row.id)?.getCanvas();
      if (!canvas) throw new Error("Canvas not available");

      const photoFileKeys = await Promise.all(value.photos.map(uploadPhotoUrl));

      mugLayoutData = {
        templateId: value.template.id,
        text: value.text,
        fontFamily: value.fontFamily,
        textColor: value.textColor,
        backgroundColor: value.backgroundColor,
        photoUrls: photoFileKeys,
        photoSettings: value.photoSettings,
      };

      // The PNG says the catalog item's own print dpi, so the file reads as the print size.
      const blob = await exportCanvasAsBlob(canvas, mugProductItems.find((p) => p.id === mugCatId)?.printDpi);
      mugFile = blobToFile(blob, `mug-layout-${Date.now()}.png`);
    }

    const { fileName, fileUrl } = await uploadFile(mugFile);

    return {
      productType: "mug",
      mugLayoutData,
      mugOther,
      ...(mugCatId ? { mugProductId: mugCatId } : {}),
      files: [{ fileName, fileUrl, copies, color: "color" }],
    };
  }

  async function buildNotebookLine(row: NotebookRow): Promise<Record<string, unknown>> {
    const value = row.value;
    const copies = parseAdminCopiesInput(value.copiesStr);
    if (copies === null) throw new Error("Invalid copies");

    const notebookOther = value.selection?.type === "other";
    const notebookCatId =
      value.selection?.type === "catalog" ? value.selection.productId : null;

    let notebookFile: File;
    let notebookLayoutData: NotebookLayoutData | undefined;

    if (value.mode === "upload") {
      if (!value.customLayoutFile) throw new Error("No layout file");
      notebookFile = value.customLayoutFile;
      notebookLayoutData = {
        templateId: "text_photo",
        text: "",
        fontFamily: "Roboto",
        textColor: "#000000",
        backgroundColor: "transparent",
        photoUrls: [],
        photoSettings: [],
      };
    } else {
      await notebookFormRefs.current.get(row.id)?.prepareForExport();
      const canvas = notebookFormRefs.current.get(row.id)?.getCanvas();
      if (!canvas) throw new Error("Canvas not available");

      const photoFileKeys = await Promise.all(value.photos.map(uploadPhotoUrl));

      notebookLayoutData = {
        templateId: value.template.id,
        text: value.text,
        fontFamily: value.fontFamily,
        textColor: value.textColor,
        backgroundColor: value.backgroundColor,
        photoUrls: photoFileKeys,
        photoSettings: value.photoSettings,
      };

      // The PNG says the catalog item's own print dpi, so the file reads as the print size.
      const blob = await exportCanvasAsBlob(canvas, notebookProductItems.find((p) => p.id === notebookCatId)?.printDpi);
      notebookFile = blobToFile(blob, `notebook-layout-${Date.now()}.png`);
    }

    const { fileName, fileUrl } = await uploadFile(notebookFile);

    return {
      productType: "notebook",
      notebookLayoutData,
      notebookOther,
      ...(notebookCatId ? { notebookProductId: notebookCatId } : {}),
      files: [{ fileName, fileUrl, copies, color: "color" }],
    };
  }

  async function buildPenLine(row: PenRow): Promise<Record<string, unknown>> {
    const value = row.value;
    const copies = parseAdminCopiesInput(value.copiesStr);
    if (copies === null) throw new Error("Invalid copies");

    const penOther = value.selection?.type === "other";
    const penCatId =
      value.selection?.type === "catalog" ? value.selection.productId : null;

    let penFile: File;
    let penLayoutData: PenLayoutData;

    if (value.mode === "upload") {
      if (!value.customLayoutFile) throw new Error("No layout file");
      penFile = value.customLayoutFile;
      penLayoutData = {
        templateId: "photo_only",
        text: "",
        fontFamily: "Roboto",
        textColor: "#000000",
        backgroundColor: "transparent",
        photoUrls: [],
        photoSettings: [],
      };
    } else {
      await penFormRefs.current.get(row.id)?.prepareForExport();
      const canvas = penFormRefs.current.get(row.id)?.getCanvas();
      if (!canvas) throw new Error("Canvas not available");

      const photoFileKeys = await Promise.all(value.photos.map(uploadPhotoUrl));

      penLayoutData = {
        templateId: value.template.id,
        text: value.text,
        fontFamily: value.fontFamily,
        textColor: value.textColor,
        backgroundColor: value.backgroundColor,
        photoUrls: photoFileKeys,
        photoSettings: value.photoSettings,
      };

      // The PNG says the catalog item's own print dpi, so the file reads as the print size.
      const blob = await exportCanvasAsBlob(canvas, penProductItems.find((p) => p.id === penCatId)?.printDpi);
      penFile = blobToFile(blob, `pen-layout-${Date.now()}.png`);
    }

    const { fileName, fileUrl } = await uploadFile(penFile);

    return {
      productType: "pen",
      penLayoutData,
      penOther,
      ...(penCatId ? { penProductId: penCatId } : {}),
      files: [{ fileName, fileUrl, copies, color: "color", paperType: "pen_layout" }],
    };
  }

  async function buildLfLine(value: LfFormValue): Promise<Record<string, unknown>> {
    const fields = cabinetLfLineFields(value);
    if (!value.selectionValue) throw new Error("No material selected");
    if (!value.file) throw new Error("No print file");
    if (!fields) throw new Error("Invalid size");

    const { fileName, fileUrl } = await uploadFile(value.file);

    return {
      productType: "large_format_print",
      ...fields,
      // The server keeps it for canvas only.
      ...(value.canvasEdge === "white" ? { canvasEdge: "white" } : {}),
      files: [
        {
          fileName,
          fileUrl,
          copies: fields.quantity,
          color: "color",
          paperType: "large_format",
        },
      ],
    };
  }

  /**
   * One business-card or flyer position. The customer attaches a single
   * artwork per printed side; the imposed sheet is built in the workshop, so
   * the files are uploaded as-is and tagged with the side they belong to.
   */
  async function buildBcLine(
    productType: SheetProductType,
    value: BcFormValue,
  ): Promise<Record<string, unknown>> {
    const typedQuantity = Number.parseInt(value.quantityStr, 10);
    const trim = bcTrimSize(
      productType,
      value.presetId,
      value.trimWidthStr,
      value.trimHeightStr,
    );
    if (!value.sheetPaperId) throw new Error("No paper selected");
    if (!value.frontFile) throw new Error("No card artwork");
    if (!trim) throw new Error("Invalid card size");
    if (!Number.isInteger(typedQuantity) || typedQuantity < 1) {
      throw new Error("Invalid quantity");
    }
    if (value.sides === "two" && !value.backFile) {
      throw new Error("No back artwork");
    }

    // The server rejects a run that would leave a part-filled sheet, so send the
    // same rounded-up figure the form has been quoting.
    const paper = sheetPapers?.find((p) => p.id === value.sheetPaperId) ?? null;
    const cardsPerSheet = bcCardsPerSheetForTrim(productType, paper, trim);
    const quantity = snapQuantityToWholeSheets(typedQuantity, cardsPerSheet);

    const faces: { file: File; paperType: string }[] = [
      { file: value.frontFile, paperType: BUSINESS_CARD_FRONT_PAPER_TYPE },
      ...(value.sides === "two" && value.backFile
        ? [{ file: value.backFile, paperType: BUSINESS_CARD_BACK_PAPER_TYPE }]
        : []),
    ];

    const files = await Promise.all(
      faces.map(async ({ file, paperType }) => {
        const uploaded = await uploadFile(file);
        return {
          fileName: uploaded.fileName,
          fileUrl: uploaded.fileUrl,
          copies: 1,
          color: "color" as const,
          paperType,
        };
      }),
    );

    return {
      productType,
      sheetPaperId: value.sheetPaperId,
      quantity,
      cardSides: value.sides,
      cardPresetId: value.presetId,
      cardTrimWidthCm: trim.trimWidthCm,
      cardTrimHeightCm: trim.trimHeightCm,
      files,
    };
  }

  async function handleSubmit(): Promise<void> {
    if (submitting || !canSubmit) return;
    setFailure(null);
    setSubmitting(true);

    try {
      // The price follows the declared size: an artwork bigger than that cannot be sent.
      for (const it of lfItems) {
        if (!lfStatuses[it.id]?.active || !it.value.file) continue;
        const meta = await readLocalFileMetaCached(it.value.file);
        const check = checkArtworkSize(meta, sizeFromStrings(it.value.widthStr, it.value.heightStr));
        if (check?.issues.includes("larger")) {
          setFailure({ kind: "generic", message: t.fileMeta.check.blocked });
          return;
        }
      }

      const submitId = submitIds.for({
        notes: notes.trim(),
        paper: paperIncluded ? paper : null,
        mugs: mugRows.map((r) => r.value),
        notebooks: nbRows.map((r) => r.value),
        pens: penRows.map((r) => r.value),
        largeFormat: lfItems.filter((it) => lfStatuses[it.id]?.active).map((it) => it.value),
        cards: bcIncluded ? bc : null,
        flyers: flyerIncluded ? flyer : null,
      });
      const lines: Record<string, unknown>[] = [];
      if (paperIncluded) lines.push(...(await buildPaperLines()));
      for (const row of mugRows) lines.push(await buildMugLine(row));
      for (const row of nbRows) lines.push(await buildNotebookLine(row));
      for (const row of penRows) lines.push(await buildPenLine(row));
      for (const it of lfItems) {
        if (lfStatuses[it.id]?.active) lines.push(await buildLfLine(it.value));
      }
      if (bcIncluded) lines.push(await buildBcLine("business_card", bc));
      if (flyerIncluded) lines.push(await buildBcLine("flyer", flyer));

      const created = await sendOrder<{ id: string }>("/api/orders", {
        submitId,
        notes: notes.trim() || undefined,
        lines,
      });
      submitIds.clear();
      router.push(`/cabinet/orders/${created.id}`);
      router.refresh();
    } catch (err) {
      const { code, error: reason } = err instanceof OrderSendError ? err.body : {};
      setFailure({
        kind: "generic",
        message:
          orderSendText(orderSendFailure(err), t.orderSend) ??
          artworkErrorText(err, t.fileMeta, locale) ??
          (code === "artwork_larger_than_ordered" ? t.fileMeta.check.blocked : null) ??
          lfErrorMessage(code, t) ??
          bcErrorMessage(code, t) ??
          reason ??
          (err instanceof Error && !(err instanceof OrderSendError) ? err.message : t.cabinet.newOrder.submitFailed),
      });
    } finally {
      setSubmitting(false);
    }
  }

  // ---- SKU select options (compact per-row picker) ---------------------------

  const mugSkuOptions = useMemo<MenuSelectOption<string>[]>(
    () => [
      ...mugProductItems.map((p) => ({
        value: p.id,
        label: mugProductDisplayName(p, locale),
        description: (() => {
          const price = mugPickerPriceLabel(p, t.admin.currency, locale);
          return price ? `${p.sku} · ${price}` : p.sku;
        })(),
        leading: skuOptionThumb(p.imagePublicUrl, p.bodyColorHex),
      })),
      { value: OTHER_SKU, label: t.admin.mugProductOtherLabel },
    ],
    [mugProductItems, locale, t],
  );

  const nbSkuOptions = useMemo<MenuSelectOption<string>[]>(
    () => [
      ...notebookProductItems.map((p) => ({
        value: p.id,
        label: notebookProductDisplayName(p, locale),
        description: skuOptionDescription(
          p.sku,
          p.sellPrice ?? null,
          t.admin.currency,
        ),
        leading: skuOptionThumb(p.imagePublicUrl, p.coverColorHex),
      })),
      { value: OTHER_SKU, label: t.admin.notebookProductOtherLabel },
    ],
    [notebookProductItems, locale, t],
  );

  const penSkuOptions = useMemo<MenuSelectOption<string>[]>(
    () => [
      ...penProductItems.map((p) => ({
        value: p.id,
        label: penProductDisplayName(p, locale),
        description: skuOptionDescription(
          p.sku,
          p.sellPrice ?? null,
          t.admin.currency,
        ),
        leading: skuOptionThumb(p.imagePublicUrl, p.bodyColorHex),
      })),
      { value: OTHER_SKU, label: t.pen.penProductOtherLabel },
    ],
    [penProductItems, locale, t],
  );

  const mugUploadRows = mugRows.filter((r) => r.value.mode === "upload");
  const mugEditorRows = mugRows.filter((r) => r.value.mode === "editor");
  const nbUploadRows = nbRows.filter((r) => r.value.mode === "upload");
  const nbEditorRows = nbRows.filter((r) => r.value.mode === "editor");
  const penUploadRows = penRows.filter((r) => r.value.mode === "upload");
  const penEditorRows = penRows.filter((r) => r.value.mode === "editor");

  return (
    <div className="space-y-5 sm:space-y-6">
      <Link
        href="/cabinet/orders"
        className="inline-flex items-center gap-1 text-sm font-medium text-gray-500 transition-colors hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" />
        {tt.backToOrders}
      </Link>

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {tt.title}
          </h1>
          <p className="mt-1 text-sm text-gray-500 sm:text-base">
            {tt.subtitle}
          </p>
        </div>

        <ViewerBanner viewer={viewer} sendingAs={tt.sendingAs} />
      </header>

      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <Tabs
          tabs={TABS}
          active={activeTab}
          onSelect={setActiveTab}
          labels={{
            tabPaper: tt.tabPaper,
            tabMug: tt.tabMug,
            tabNotebook: tt.tabNotebook,
            tabPen: tt.tabPen,
            tabLargeFormat: tt.tabLargeFormat,
            tabBusinessCard: tt.tabBusinessCard,
            tabFlyer: tt.tabFlyer,
          }}
          counts={{
            paper_print: paper.files.length,
            mug: mugRows.length,
            notebook: nbRows.length,
            pen: penRows.length,
            business_card: bcIncluded ? 1 : 0,
            flyer: flyerIncluded ? 1 : 0,
            sticker_sheet: 0,
            postcard: 0,
            large_format_print: activeLfCount,
            dtf_apparel: 0,
            uv_print: 0,
            sublimation_print: 0,
            custom_item: 0,
            stock_item: 0,
          }}
        />

        <div className="space-y-4 p-3 sm:space-y-5 sm:p-4">
          <div
            className={activeTab === "paper_print" ? "space-y-4" : "hidden"}
            aria-hidden={activeTab !== "paper_print"}
          >
            <PaperOrderForm value={paper} onChange={setPaper} t={t} allowLinks />
          </div>

          <div
            className={
              activeTab === "mug" ? "space-y-3" : "hidden"
            }
            aria-hidden={activeTab !== "mug"}
          >
            <BlockDropzone
              title={tt.blockDropTitle}
              onFiles={(files) => void addMugFiles(files)}
            />
            {mugUploadRows.map((row) => {
              const state = mugRowStates.get(row.id);
              return (
                <UploadRowView
                  key={row.id}
                  fileName={row.value.customLayoutFile?.name ?? ""}
                  file={row.value.customLayoutFile ?? null}
                  previewUrl={row.value.customLayoutUrl}
                  selectionValue={selectionToValue(row.value.selection)}
                  options={mugSkuOptions}
                  onSelectionChange={(v) =>
                    patchMugRow(row.id, (prev) => ({
                      ...prev,
                      selection: valueToSelection(v),
                    }))
                  }
                  copiesStr={row.value.copiesStr}
                  onCopiesChange={(copiesStr) =>
                    patchMugRow(row.id, (prev) => ({ ...prev, copiesStr }))
                  }
                  priceMdl={state?.priceMdl ?? null}
                  sizeCheck={state?.sizeCheck ?? null}
                  onRemove={() => removeMugRow(row.id)}
                  t={t}
                />
              );
            })}
            <Button
              type="button"
              variant="outline"
              onClick={addMugEditorRow}
              className="w-full border-dashed"
            >
              <Pencil className="h-4 w-4" />
              {tt.designInEditor}
            </Button>

        {mugEditorRows.map((row) => (
          <EditorRowCard
            key={row.id}
            title={tt.editorRowTitle}
            selectionValue={selectionToValue(row.value.selection)}
            options={mugSkuOptions}
            onSelectionChange={(v) =>
              patchMugRow(row.id, (prev) => ({
                ...prev,
                selection: valueToSelection(v),
              }))
            }
            copiesStr={row.value.copiesStr}
            onCopiesChange={(copiesStr) =>
              patchMugRow(row.id, (prev) => ({ ...prev, copiesStr }))
            }
            priceMdl={mugRowStates.get(row.id)?.priceMdl ?? null}
            onRemove={() => removeMugRow(row.id)}
            t={t}
          >
            <MugOrderForm
              ref={(h) => {
                mugFormRefs.current.set(row.id, h);
              }}
              value={row.value}
              onChange={(next) =>
                patchMugRow(row.id, (prev) =>
                  typeof next === "function" ? next(prev) : next,
                )
              }
              productItems={mugProductItems}
              t={t}
              hideProductPicker
              hideCopiesBar
            />
          </EditorRowCard>
        ))}
          </div>

          <div
            className={
              activeTab === "notebook" ? "space-y-3" : "hidden"
            }
            aria-hidden={activeTab !== "notebook"}
          >
            <BlockDropzone
              title={tt.blockDropTitle}
              onFiles={(files) => void addNbFiles(files)}
            />
            {nbUploadRows.map((row) => {
              const state = nbRowStates.get(row.id);
              return (
                <UploadRowView
                  key={row.id}
                  fileName={row.value.customLayoutFile?.name ?? ""}
                  printMethod="uv"
                  file={row.value.customLayoutFile ?? null}
                  previewUrl={row.value.customLayoutUrl}
                  selectionValue={selectionToValue(row.value.selection)}
                  options={nbSkuOptions}
                  onSelectionChange={(v) =>
                    patchNbRow(row.id, (prev) => ({
                      ...prev,
                      selection: valueToSelection(v),
                    }))
                  }
                  copiesStr={row.value.copiesStr}
                  onCopiesChange={(copiesStr) =>
                    patchNbRow(row.id, (prev) => ({ ...prev, copiesStr }))
                  }
                  priceMdl={state?.priceMdl ?? null}
                  sizeCheck={state?.sizeCheck ?? null}
                  onRemove={() => removeNbRow(row.id)}
                  t={t}
                />
              );
            })}
            <Button
              type="button"
              variant="outline"
              onClick={addNbEditorRow}
              className="w-full border-dashed"
            >
              <Pencil className="h-4 w-4" />
              {tt.designInEditor}
            </Button>

        {nbEditorRows.map((row) => (
          <EditorRowCard
            key={row.id}
            title={tt.editorRowTitle}
            selectionValue={selectionToValue(row.value.selection)}
            options={nbSkuOptions}
            onSelectionChange={(v) =>
              patchNbRow(row.id, (prev) => ({
                ...prev,
                selection: valueToSelection(v),
              }))
            }
            copiesStr={row.value.copiesStr}
            onCopiesChange={(copiesStr) =>
              patchNbRow(row.id, (prev) => ({ ...prev, copiesStr }))
            }
            priceMdl={nbRowStates.get(row.id)?.priceMdl ?? null}
            onRemove={() => removeNbRow(row.id)}
            t={t}
          >
            <NotebookOrderForm
              ref={(h) => {
                notebookFormRefs.current.set(row.id, h);
              }}
              value={row.value}
              onChange={(next) =>
                patchNbRow(row.id, (prev) =>
                  typeof next === "function" ? next(prev) : next,
                )
              }
              productItems={notebookProductItems}
              t={t}
              hideProductPicker
              hideCopiesBar
            />
          </EditorRowCard>
        ))}
          </div>

          <div
            className={activeTab === "pen" ? "space-y-3" : "hidden"}
            aria-hidden={activeTab !== "pen"}
          >
            <BlockDropzone
              title={tt.blockDropTitle}
              onFiles={(files) => void addPenFiles(files)}
            />
            {penUploadRows.map((row) => {
              const state = penRowStates.get(row.id);
              return (
                <UploadRowView
                  key={row.id}
                  fileName={row.value.customLayoutFile?.name ?? ""}
                  printMethod="uv"
                  file={row.value.customLayoutFile ?? null}
                  previewUrl={row.value.customLayoutUrl}
                  selectionValue={selectionToValue(row.value.selection)}
                  options={penSkuOptions}
                  onSelectionChange={(v) =>
                    patchPenRow(row.id, (prev) => ({
                      ...prev,
                      selection: valueToSelection(v),
                    }))
                  }
                  copiesStr={row.value.copiesStr}
                  onCopiesChange={(copiesStr) =>
                    patchPenRow(row.id, (prev) => ({ ...prev, copiesStr }))
                  }
                  priceMdl={state?.priceMdl ?? null}
                  sizeCheck={state?.sizeCheck ?? null}
                  onRemove={() => removePenRow(row.id)}
                  t={t}
                />
              );
            })}
            <Button
              type="button"
              variant="outline"
              onClick={addPenEditorRow}
              className="w-full border-dashed"
            >
              <Pencil className="h-4 w-4" />
              {tt.designInEditor}
            </Button>

            {penEditorRows.map((row) => (
              <EditorRowCard
                key={row.id}
                title={tt.editorRowTitle}
                selectionValue={selectionToValue(row.value.selection)}
                options={penSkuOptions}
                onSelectionChange={(v) =>
                  patchPenRow(row.id, (prev) => ({
                    ...prev,
                    selection: valueToSelection(v),
                  }))
                }
                copiesStr={row.value.copiesStr}
                onCopiesChange={(copiesStr) =>
                  patchPenRow(row.id, (prev) => ({ ...prev, copiesStr }))
                }
                priceMdl={penRowStates.get(row.id)?.priceMdl ?? null}
                onRemove={() => removePenRow(row.id)}
                t={t}
              >
                <PenOrderForm
                  ref={(h) => {
                    penFormRefs.current.set(row.id, h);
                  }}
                  value={row.value}
                  onChange={(next) =>
                    patchPenRow(row.id, (prev) =>
                      typeof next === "function" ? next(prev) : next,
                    )
                  }
                  productItems={penProductItems}
                  t={t}
                  hideProductPicker
                  hideCopiesBar
                />
              </EditorRowCard>
            ))}
          </div>

          <div
            className={
              activeTab === "large_format_print" ? "space-y-4" : "hidden"
            }
            aria-hidden={activeTab !== "large_format_print"}
          >
        {lfItems.map((item) => (
          <LfItemBody
            key={item.id}
            itemId={item.id}
            value={item.value}
            materials={lfMaterials}
            notes={notes}
            shared={lfShared[item.id] ?? null}
            onChange={(next) => patchLfItem(item.id, next)}
            onStatus={reportLfStatus}
            onSpawnFiles={(files, source) => {
              setLfItems((prev) => [
                ...prev,
                ...files.map((file) => ({
                  id: crypto.randomUUID(),
                  value: { ...source, file },
                })),
              ]);
            }}
            onRemove={
              lfItems.length > 1 ? () => removeLfItem(item.id) : undefined
            }
            removeLabel={tt.removePosition}
            t={t}
          />
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={addLfItem}
          className="w-full border-dashed"
        >
          <Plus className="h-4 w-4" />
          {tt.lfAddSize}
        </Button>
          </div>

          <div
            className={activeTab === "business_card" ? "space-y-4" : "hidden"}
            aria-hidden={activeTab !== "business_card"}
          >
            <BusinessCardSection
              productType="business_card"
              value={bc}
              papers={sheetPapers}
              onChange={setBc}
              onStatus={reportBcStatus}
              t={t}
            />
          </div>

          <div
            className={activeTab === "flyer" ? "space-y-4" : "hidden"}
            aria-hidden={activeTab !== "flyer"}
          >
            <BusinessCardSection
              productType="flyer"
              value={flyer}
              papers={sheetPapers}
              onChange={setFlyer}
              onStatus={reportFlyerStatus}
              t={t}
            />
          </div>
        </div>
      </div>

      {/* Order-level footer: summary, notes, submit. */}
      <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-medium text-gray-700">
            {tt.positionsSummary(lineCount)}
          </span>
          {estimatedTotal != null ? (
            <span className="text-gray-500">
              {tt.estimatedTotal}{" "}
              <span className="font-bold tabular-nums text-gray-900">
                {formatAmountMdl(estimatedTotal, t.admin.currency)}
              </span>
            </span>
          ) : null}
        </div>

        {lfFinishingProblem ? (
          <p className="text-sm text-red-700" data-testid="submit-finishing-problem">
            {tt.tabLargeFormat}:{" "}
            {lfFinishingProblem === "eyelets_required"
              ? t.bannerFinishing.required
              : t.bannerFinishing.countRequired(LF_EYELET_COUNT_MAX)}
          </p>
        ) : null}

        {failure ? (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {failure.message}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <input
            id="cabinet-order-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value.slice(0, 500))}
            placeholder={tt.notesPlaceholder}
            aria-label={tt.notesLabel}
            className="h-10 flex-1 rounded-lg border border-gray-200 bg-white px-3 text-sm shadow-sm focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold"
          />
          <Button
            type="button"
            size="lg"
            onClick={handleSubmit}
            disabled={!canSubmit || submitting}
            className="sm:shrink-0"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {submitting ? tt.submitting : tt.submit}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Product-type tab strip with a count badge on filled tabs. */
function Tabs({
  tabs,
  active,
  onSelect,
  labels,
  counts,
}: {
  tabs: TabConfig[];
  active: ProductType;
  onSelect: (id: ProductType) => void;
  labels: Record<TabLabelKey, string>;
  counts: Record<ProductType, number>;
}) {
  return (
    <div
      role="tablist"
      aria-label="Product type"
      className="flex overflow-x-auto border-b border-gray-200 bg-gray-50/60"
    >
      {tabs.map((tab) => {
        const Icon = tab.Icon;
        const isActive = active === tab.id;
        const count = counts[tab.id];
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(tab.id)}
            className={cn(
              // Phone: the strip scrolls sideways, every tab stays reachable.
              "relative flex flex-auto shrink-0 items-center justify-center gap-2 px-3 py-3 text-sm font-medium transition-colors",
              "sm:flex-none sm:px-5",
              isActive
                ? "text-gray-900"
                : "text-gray-500 hover:bg-white hover:text-gray-800",
            )}
          >
            <Icon className="h-4 w-4" />
            <span>{labels[tab.label]}</span>
            {count > 0 ? (
              <span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-gold-dark">
                {count}
              </span>
            ) : null}
            {isActive ? (
              <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-t-full bg-gold sm:inset-x-5" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Compact multi-file dropzone used inside the mug/notebook blocks. */
function BlockDropzone({
  title,
  onFiles,
}: {
  title: string;
  onFiles: (files: File[]) => void;
}) {
  return (
    <FileDropzone
      accept="image/png,image/jpeg,image/webp"
      multiple
      onFiles={onFiles}
      ariaLabel={title}
      className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/40 px-4 py-5 text-center transition-colors hover:border-gold hover:bg-gold-light/20"
      dragActiveClassName="border-gold bg-gold-light/30"
    >
      <Upload className="h-5 w-5 text-gray-500" />
      <span className="text-xs font-medium text-gray-700">{title}</span>
    </FileDropzone>
  );
}

/** Small copies input shared by upload rows and editor row headers. */
function CopiesInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
}) {
  const valid = parseAdminCopiesInput(value) !== null;
  return (
    <Input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 7))}
      onBlur={() => {
        const digits = value.replace(/\D/g, "");
        if (digits === "") {
          onChange("1");
          return;
        }
        let n = parseInt(digits, 10);
        if (!Number.isFinite(n) || n < 1) n = 1;
        if (n > MAX_ADMIN_COPIES) n = MAX_ADMIN_COPIES;
        onChange(String(n));
      }}
      aria-label={ariaLabel}
      aria-invalid={!valid}
      className="h-9 w-16 shrink-0 text-right tabular-nums"
    />
  );
}

/**
 * Compact uploaded-layout row: thumbnail + name + per-row SKU select +
 * copies + price + remove, with an inline size-mismatch warning.
 */
function UploadRowView({
  fileName,
  file,
  printMethod = null,
  previewUrl,
  selectionValue,
  options,
  onSelectionChange,
  copiesStr,
  onCopiesChange,
  priceMdl,
  sizeCheck,
  onRemove,
  t,
}: {
  fileName: string;
  file: File | null;
  /** UV: hidden half-transparent places of the file are pointed out. */
  printMethod?: PickedPrintMethod | null;
  previewUrl: string | null;
  selectionValue: string;
  options: MenuSelectOption<string>[];
  onSelectionChange: (v: string) => void;
  copiesStr: string;
  onCopiesChange: (v: string) => void;
  priceMdl: number | null;
  sizeCheck: SizeValidationResult | null;
  onRemove: () => void;
  t: TranslationDictionary;
}) {
  const tt = t.cabinet.newOrder;
  const locale = useLanguageStore((st) => st.locale);
  return (
    <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt=""
            className="h-12 w-12 shrink-0 rounded-lg border border-gray-100 bg-gray-50 object-cover"
          />
        ) : null}
        <div className="min-w-0 flex-1 basis-32">
          <p className="truncate text-sm font-medium text-gray-900" title={fileName}>
            {fileName}
          </p>
          {priceMdl != null ? (
            <p className="text-xs font-semibold tabular-nums text-gold">
              {formatAmountMdl(priceMdl, t.admin.currency)}
            </p>
          ) : null}
        </div>
        <MenuSelect
          value={selectionValue}
          options={options}
          onChange={onSelectionChange}
          ariaLabel={tt.modelLabel}
          className="min-w-[16rem] flex-1"
          popoverMinWidthPx={320}
          searchable={options.length > 6}
          searchPlaceholder={t.productPicker.searchPlaceholder}
        />
        <CopiesInput
          value={copiesStr}
          onChange={onCopiesChange}
          ariaLabel={t.upload.copiesLabel}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={tt.removePosition}
          title={tt.removePosition}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <PickedFileNotice file={file} method={printMethod} />
      {sizeCheck && layoutLowDpiNote(sizeCheck, t, locale) ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          {layoutLowDpiNote(sizeCheck, t, locale)}
        </p>
      ) : null}
      {sizeCheck && !sizeCheck.ok ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {layoutSizeProblemText(sizeCheck, t, locale)}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Expanded editor-row card: header (title, per-row SKU select, copies,
 * remove) + the full mug/notebook editor form as children.
 */
function EditorRowCard({
  title,
  selectionValue,
  options,
  onSelectionChange,
  copiesStr,
  onCopiesChange,
  priceMdl,
  onRemove,
  t,
  children,
}: {
  title: string;
  selectionValue: string;
  options: MenuSelectOption<string>[];
  onSelectionChange: (v: string) => void;
  copiesStr: string;
  onCopiesChange: (v: string) => void;
  priceMdl: number | null;
  onRemove: () => void;
  t: TranslationDictionary;
  children: React.ReactNode;
}) {
  const tt = t.cabinet.newOrder;
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-gray-100 bg-gray-50/60 px-3 py-2.5">
        <Pencil className="h-4 w-4 shrink-0 text-gold" />
        <span className="min-w-0 flex-1 basis-32 truncate text-sm font-medium text-gray-900">
          {title}
        </span>
        {priceMdl != null ? (
          <span className="text-xs font-semibold tabular-nums text-gold">
            {formatAmountMdl(priceMdl, t.admin.currency)}
          </span>
        ) : null}
        <MenuSelect
          value={selectionValue}
          options={options}
          onChange={onSelectionChange}
          ariaLabel={tt.modelLabel}
          className="min-w-[16rem] flex-1"
          popoverMinWidthPx={320}
          searchable={options.length > 6}
          searchPlaceholder={t.productPicker.searchPlaceholder}
        />
        <CopiesInput
          value={copiesStr}
          onChange={onCopiesChange}
          ariaLabel={t.upload.copiesLabel}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={tt.removePosition}
          title={tt.removePosition}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <div className="p-3 sm:p-4">{children}</div>
    </div>
  );
}

/** Price of a position inside the order: positions on one roll share its layout and split the price. */
type LfSharedPrice = {
  priceMdl: number;
  /** Positions in the shared layout; 1 = priced on its own. */
  groupSize: number;
};
type LfSharedPrices = Record<string, LfSharedPrice | "loading">;

/**
 * Two or more large-format positions: the server prices them together exactly
 * as it will on submit (`/api/large-format-quote/order`), so the shown prices
 * and the total equal the saved order. Empty for one position (its own quote
 * is the price) and when the quote failed.
 */
function useLfSharedPrices(items: LfItem[], statuses: Record<string, LfItemStatus>): LfSharedPrices {
  const rows = items.flatMap((it) => {
    const line = statuses[it.id]?.active ? cabinetLfLineFields(it.value) : null;
    return line ? [{ id: it.id, line }] : [];
  });
  const key = rows.length >= 2 ? JSON.stringify(rows) : "";
  const [answer, setAnswer] = useState<{ key: string; prices: LfSharedPrices } | null>(null);

  useEffect(() => {
    if (!key) return;
    const asked = JSON.parse(key) as typeof rows;
    let cancelled = false;
    const handle = setTimeout(async () => {
      const prices: LfSharedPrices = {};
      try {
        const res = await fetch("/api/large-format-quote/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: asked.map((r) => r.line) }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          lines?: ({ totalSellPriceMdl: number; standaloneSellPriceMdl?: number } | null)[];
        };
        if (res.ok && body.ok && body.lines) {
          const material = (i: number) => asked[i]!.line.materialFamilyKey ?? asked[i]!.line.largeFormatMaterialId;
          const inGroup = (i: number) => body.lines![i]?.standaloneSellPriceMdl !== undefined;
          asked.forEach((r, i) => {
            const priced = body.lines![i];
            if (!priced) return;
            prices[r.id] = {
              priceMdl: priced.totalSellPriceMdl,
              groupSize: inGroup(i) ? asked.filter((_, j) => inGroup(j) && material(j) === material(i)).length : 1,
            };
          });
        }
      } catch {
        // Offline: the positions keep their own quotes; the server prices the order anyway.
      }
      if (!cancelled) setAnswer({ key, prices });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [key]);

  return useMemo(() => {
    if (!key) return {};
    if (answer?.key === key) return answer.prices;
    return Object.fromEntries((JSON.parse(key) as { id: string }[]).map((r) => [r.id, "loading" as const]));
  }, [key, answer]);
}

/**
 * One large-format sub-position: material + size + quantity + artwork, with
 * a local roll-pack preview and a debounced server price quote (tier
 * resolved server-side from the session). Reports `active` so untouched
 * sub-forms don't block submission.
 */
function LfItemBody({
  itemId,
  value,
  materials,
  notes,
  shared,
  onChange,
  onStatus,
  onSpawnFiles,
  onRemove,
  removeLabel,
  t,
}: {
  itemId: string;
  value: LfFormValue;
  materials: PublicLargeFormatMaterial[];
  /** Order note: read for the «white sides» reminder. */
  notes: string;
  /** Its price together with the other positions of the order; null = its own quote is the price. */
  shared: LfSharedPrice | "loading" | null;
  onChange: (next: LfFormValue) => void;
  onStatus: (id: string, status: LfItemStatus) => void;
  /** Extra files dropped on this card become sibling positions with the same size. */
  onSpawnFiles: (files: File[], source: LfFormValue) => void;
  onRemove?: () => void;
  removeLabel: string;
  t: TranslationDictionary;
}) {
  const [quote, setQuote] = useState<LfQuoteState>({ status: "idle" });

  const widthCm = Number.parseFloat(value.widthStr);
  const heightCm = Number.parseFloat(value.heightStr);
  const qty = Number.parseInt(value.quantityStr, 10);
  const dimsValid =
    Number.isFinite(widthCm) &&
    widthCm > 0 &&
    Number.isFinite(heightCm) &&
    heightCm > 0 &&
    Number.isInteger(qty) &&
    qty >= 1;

  // Family selection re-resolves to min-sufficient roll once dims are known
  // (mirrors server pickBillingRoll). Without dims, fall back to representative.
  const material = useMemo<PublicLargeFormatMaterial | null>(() => {
    const resolveFamilyPreviewMaterial = resolveFamilyPreviewMaterialUi;
    if (dimsValid) {
      return resolveFamilyPreviewMaterial({
        selectionValue: value.selectionValue,
        materials,
        printWidthCm: widthCm,
        printHeightCm: heightCm,
        quantity: qty,
      });
    }
    return resolveFamilyPreviewMaterial({
      selectionValue: value.selectionValue,
      materials,
      printWidthCm: null,
      printHeightCm: null,
      quantity: 1,
    });
  }, [materials, value.selectionValue, dimsValid, widthCm, heightCm, qty]);

  // The customer "started" this sub-position: artwork attached or a size
  // typed. Auto-selected material alone doesn't count.
  const active =
    value.file != null ||
    value.widthStr.trim() !== "" ||
    value.heightStr.trim() !== "";

  // Local roll-pack preview — mirrors the server packing (gallery-wrap margin +
  // effective printable width) so "fits / does not fit" matches the order-time
  // result without a round-trip.
  const pack = useMemo<LargeFormatRollPackResult | null>(() => {
    if (!dimsValid) return null;
    if (!material) {
      // Family selected but no roll fits — surface as does-not-fit.
      const sel = parseSelectionValue(value.selectionValue);
      if (sel.type === "family") {
        return {
          ok: false as const,
          code: "does_not_fit" as const,
        };
      }
      return null;
    }
    if (material.materialForm === "sheet") {
      // Sheet material (VATMAN A1): pieces on sheets; the preview shows the first sheet.
      if (!material.sheet) return { ok: false as const, code: "does_not_fit" as const };
      const sp = packLfSheets({ itemWidthCm: widthCm, itemHeightCm: heightCm, quantity: qty, sheet: material.sheet });
      if (!sp.ok) {
        return { ok: false as const, code: sp.code === "quantity_too_large" ? ("quantity_too_large" as const) : ("does_not_fit" as const) };
      }
      return { ok: true as const, layout: lfSheetLayoutAsRollPreview(sp.layout) };
    }
    const wrap = resolveGalleryWrapCm(material.name);
    return computeLargeFormatRollLayout({
      printableWidthCm: material.printableWidthMeters * 100,
      nominalRollWidthMeters: material.rollWidthMeters,
      printWidthCm: widthCm + 2 * wrap,
      printHeightCm: heightCm + 2 * wrap,
      quantity: qty,
    });
  }, [material, dimsValid, widthCm, heightCm, qty, value.selectionValue]);

  // Auto-select the first material once the catalog loads.
  useEffect(() => {
    if (value.selectionValue || materials.length === 0) return;
    onChange({ ...value, selectionValue: `material:${materials[0]!.id}` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materials, value.selectionValue]);

  const lineFields = cabinetLfLineFields(value);
  const quoteBody: string | null = lineFields ? JSON.stringify(lineFields) : null;
  const finishingProblem = cabinetLfFinishingProblem(value, material?.name);

  // Debounced price quote. The server is authoritative (tier derived from the
  // session); we only call it when inputs are valid and the size fits the roll.
  useEffect(() => {
    if (!quoteBody || !dimsValid) {
      setQuote({ status: "idle" });
      return;
    }
    if (!material || (pack && !pack.ok)) {
      setQuote({
        status: "error",
        code:
          pack && !pack.ok && pack.code === "quantity_too_large"
            ? "lf_pack_quantity_too_large"
            : material?.materialForm === "sheet"
              ? "lf_sheet_does_not_fit"
              : "lf_pack_does_not_fit",
      });
      return;
    }

    let cancelled = false;
    setQuote({ status: "loading" });
    const handle = setTimeout(async () => {
      try {
        const res = await fetch("/api/large-format-quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: quoteBody,
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          totalSellPriceMdl?: number;
          calculatedLinearMeters?: number;
          sheetsCount?: number;
          sheetFormat?: string;
          customerType?: "retail" | "dealer";
          code?: string;
        };
        if (cancelled) return;
        if (res.ok && body.ok && typeof body.totalSellPriceMdl === "number") {
          setQuote({
            status: "ok",
            totalMdl: body.totalSellPriceMdl,
            linearMeters: body.calculatedLinearMeters ?? 0,
            ...(typeof body.sheetsCount === "number" && typeof body.sheetFormat === "string"
              ? { sheets: { count: body.sheetsCount, format: body.sheetFormat } }
              : {}),
            customerType: body.customerType ?? "retail",
          });
        } else {
          setQuote({ status: "error", code: body.code ?? "quote_failed" });
        }
      } catch {
        if (!cancelled) setQuote({ status: "error", code: "quote_failed" });
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [quoteBody, dimsValid, material, pack]);

  useEffect(() => {
    const valid =
      !!value.selectionValue &&
      value.file != null &&
      dimsValid &&
      pack != null &&
      pack.ok &&
      finishingProblem === null &&
      quote.status === "ok";
    onStatus(itemId, {
      active,
      valid,
      finishingProblem,
      priceMdl: valid && quote.status === "ok" ? quote.totalMdl : null,
    });
  }, [itemId, active, value.selectionValue, value.file, dimsValid, pack, finishingProblem, quote, onStatus]);

  const section = (
    <LargeFormatSection
      materials={materials}
      material={material}
      value={value}
      active={active}
      notes={notes}
      onChange={onChange}
      onExtraFiles={(files) => onSpawnFiles(files, value)}
      pack={pack}
      quote={quote}
      shared={shared}
      t={t}
    />
  );

  if (!onRemove) return section;

  return (
    <div className="space-y-2 rounded-xl border border-gray-200 p-3 sm:p-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          title={removeLabel}
          className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      {section}
    </div>
  );
}

/** Pinned customer banner — replaces the admin "client picker" step. */
function ViewerBanner({
  viewer,
  sendingAs,
}: {
  viewer: CabinetViewer;
  sendingAs: (name: string) => string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-2.5 shadow-sm">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/15 text-sm font-bold uppercase text-gold-dark">
        {viewer.initials}
      </span>
      <div className="min-w-0 leading-tight">
        <p className="truncate text-xs text-gray-500">
          {sendingAs(viewer.displayName)}
        </p>
        <p className="truncate text-sm font-semibold text-gray-900">
          {viewer.phone}
        </p>
      </div>
    </div>
  );
}

/** Maps a server/preview LF error code to a localized inline message. */
function lfErrorMessage(
  code: string | undefined,
  t: TranslationDictionary,
): string | null {
  if (!code) return null;
  switch (code) {
    case "lf_pack_does_not_fit":
      return t.cabinet.newOrder.lfDoesNotFit;
    case "lf_sheet_does_not_fit":
      return t.cabinet.newOrder.lfSheetDoesNotFitAny;
    case "lf_sheet_no_price":
      return t.cabinet.newOrder.lfSheetNoPrice;
    case "lf_pack_quantity_too_large":
      return t.cabinet.newOrder.lfQuantityTooLarge;
    case "large_format_requires_login":
    case "lines_require_login":
      return t.cabinet.newOrder.lfRequiresLogin;
    default:
      return null;
  }
}

/**
 * Large-format roll printing section. Customer picks a material + size (preset
 * or custom) + quantity; we render a live roll-pack preview and a debounced
 * server price quote (tier resolved server-side). The artwork file is uploaded
 * on submit. Cost/margin details are intentionally never shown — only the final
 * sell price.
 */
function LargeFormatSection({
  materials,
  material,
  value,
  active,
  notes,
  onChange,
  onExtraFiles,
  pack,
  quote,
  shared,
  t,
}: {
  materials: PublicLargeFormatMaterial[];
  material: PublicLargeFormatMaterial | null;
  value: LfFormValue;
  /** The customer started this position (size or file). */
  active: boolean;
  notes: string;
  onChange: (next: LfFormValue) => void;
  onExtraFiles: (files: File[]) => void;
  pack: LargeFormatRollPackResult | null;
  quote: LfQuoteState;
  shared: LfSharedPrice | "loading" | null;
  t: TranslationDictionary;
}) {
  const tt = t.cabinet.newOrder;
  const currency = t.admin.currency;
  const presets = material?.sizePresets ?? [];
  const dimsLocked = value.presetId != null;
  const lineFields = cabinetLfLineFields(value);

  const diagram =
    pack && pack.ok
      ? {
          printableWidthCm: pack.layout.printableWidthCm,
          totalAlongCm: pack.layout.totalAlongCm,
          placements: pack.layout.placements,
        }
      : undefined;

  const grouped = useMemo(() => {
    return groupMaterialsForUi(materials).map((item: MaterialOrFamily) => ({
      item,
      selectionValue: selectionValueFromMaterialOrFamily(item),
    }));
  }, [materials]);

  if (grouped.length === 0) {
    return (
      <Section label={tt.lfMaterialLabel}>
        <p className="text-sm text-gray-500">{tt.lfNoMaterials}</p>
      </Section>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,440px)_1fr]">
      <Section label={tt.lfMaterialLabel}>
        <div
          role="radiogroup"
          aria-label={tt.lfMaterialLabel}
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5 xl:grid-cols-2"
        >
          {grouped.map(({ item, selectionValue }: { item: MaterialOrFamily; selectionValue: string }) => {
            const displayName = item.type === "family" ? item.displayName : item.material.name;
            const repr = item.type === "family" ? item.representative : item.material;
            const sellPrice = (repr as PublicLargeFormatMaterial).sellPricePerLinearMeter;
            return (
              <LfMaterialCard
                key={selectionValue}
                selected={value.selectionValue === selectionValue}
                onClick={() =>
                  onChange({
                    ...value,
                    selectionValue,
                    presetId: null,
                    canvasEdge: isLfCanvasMaterial(repr.name) ? value.canvasEdge : "mirror",
                    // Finishing belongs to the banner: another material forgets it.
                    ...lfFinishingAfterMaterial(value, material?.name, repr.name),
                  })
                }
                name={displayName}
                rateLabel={
                  (repr as PublicLargeFormatMaterial).materialForm === "sheet"
                    ? `${formatAmountMdl((repr as PublicLargeFormatMaterial).sellPricePerSheet ?? 0, currency)} / ${tt.lfPerSheet}`
                    : `${formatAmountMdl(sellPrice, currency)} / ${tt.lfPerLinearMeter}`
                }
              />
            );
          })}
        </div>
      </Section>

      <div className="min-w-0 space-y-4">
        <Section label={tt.lfSizeLabel}>
          {presets.length > 0 ? (
            <div className="mb-3 flex flex-wrap gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={value.presetId === p.id}
                  onClick={() =>
                    onChange({
                      ...value,
                      presetId: p.id,
                      widthStr: String(p.widthCm),
                      heightStr: String(p.heightCm),
                    })
                  }
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    value.presetId === p.id
                      ? "border-gold bg-amber-50 text-amber-950"
                      : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                  )}
                >
                  {p.widthCm}×{p.heightCm}
                  {p.priceMdl != null ? (
                    <span className="tabular-nums text-gold">
                      {" "}
                      · {formatAmountMdl(p.priceMdl, currency)}
                    </span>
                  ) : null}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={value.presetId == null}
                onClick={() => onChange({ ...value, presetId: null })}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  value.presetId == null
                    ? "border-gold bg-amber-50 text-amber-950"
                    : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                )}
              >
                {tt.lfPresetCustom}
              </button>
            </div>
          ) : null}

          <div className="grid grid-cols-3 gap-2.5">
            <NumberField
              label={tt.lfWidthLabel}
              value={value.widthStr}
              readOnly={dimsLocked}
              onChange={(widthStr) => onChange({ ...value, widthStr })}
            />
            <NumberField
              label={tt.lfHeightLabel}
              value={value.heightStr}
              readOnly={dimsLocked}
              onChange={(heightStr) => onChange({ ...value, heightStr })}
            />
            <NumberField
              label={tt.lfQuantityLabel}
              value={value.quantityStr}
              min={1}
              step={1}
              onChange={(quantityStr) => onChange({ ...value, quantityStr })}
            />
          </div>

          {isLfCanvasMaterial(material?.name) ? (
            <div className="mt-3">
              <CanvasEdgeField
                value={value.canvasEdge}
                reminder={whiteEdgeReminder(value.canvasEdge, [notes, value.file?.name])}
                onChange={(canvasEdge) => onChange({ ...value, canvasEdge })}
              />
            </div>
          ) : null}

          {isLfBannerMaterial(material?.name) ? (
            <div className="mt-3">
              <BannerFinishingField
                row={value}
                size={lineFields ? { widthCm: lineFields.printWidthCm, heightCm: lineFields.printHeightCm } : null}
                quantity={lineFields?.quantity ?? 1}
                untouched={!active && value.lfEyeletsPick === null}
                onChange={(next) => onChange({ ...value, ...next })}
              />
            </div>
          ) : null}

          <LfRollPackPreview
            title={material?.materialForm === "sheet" ? tt.lfSheetPreviewTitle : tt.lfPreviewTitle}
            emptyHint={material?.materialForm === "sheet" ? tt.lfSheetPreviewEmpty : tt.lfPreviewEmpty}
            diagram={diagram}
          />

          {pack && !pack.ok ? (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {pack.code === "quantity_too_large"
                ? tt.lfQuantityTooLarge
                : material?.materialForm === "sheet" && material.sheet
                  ? tt.lfSheetDoesNotFit(lfSheetSizeCmLabel(material.sheet))
                  : tt.lfDoesNotFit}
            </p>
          ) : null}
        </Section>

        <Section label={tt.lfEstimatedPrice}>
          <LfPriceBlock
            quote={quote}
            shared={shared}
            currency={currency}
            t={t}
            selectionValue={value.selectionValue}
            materials={materials}
            printWidthCm={Number.parseFloat(value.widthStr)}
            printHeightCm={Number.parseFloat(value.heightStr)}
            quantity={Number.parseInt(value.quantityStr, 10)}
          />
        </Section>

        <Section label={tt.lfUploadLabel}>
          <FileDropzone
            multiple
            onFiles={(files) => {
              const [first, ...rest] = files;
              if (!first) return;
              onChange({ ...value, file: first });
              if (rest.length > 0) onExtraFiles(rest);
            }}
            ariaLabel={tt.lfUploadLabel}
            className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/40 px-4 py-6 text-center transition-colors hover:border-amber-300 hover:bg-amber-50/30"
            dragActiveClassName="border-amber-300 bg-amber-50/30"
          >
            <Upload className="h-5 w-5 text-gray-500" />
            <span className="text-xs font-medium text-gray-700">
              {value.file ? tt.lfFileChosen(value.file.name) : tt.lfUploadHint}
            </span>
          </FileDropzone>
          {value.file && (
            <ArtworkSizeCheckLine
              className="mt-2"
              file={value.file}
              declared={sizeFromStrings(value.widthStr, value.heightStr)}
            />
          )}
        </Section>
      </div>
    </div>
  );
}

/** Single large-format material card: name + per-linear-meter sell rate. */
function LfMaterialCard({
  selected,
  onClick,
  name,
  rateLabel,
}: {
  selected: boolean;
  onClick: () => void;
  name: string;
  rateLabel: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      title={name}
      className={cn(
        "flex flex-col gap-0.5 rounded-xl border-2 bg-white px-3 py-2.5 text-left transition-all",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
        selected
          ? "border-gold ring-1 ring-gold/25 shadow-sm"
          : "border-gray-200 hover:border-gray-300",
      )}
    >
      <span className="line-clamp-2 text-xs font-medium leading-tight text-gray-900">
        {name}
      </span>
      <span className="text-[11px] font-semibold tabular-nums text-gold">
        {rateLabel}
      </span>
    </button>
  );
}

/**
 * Business card / flyer section. The customer picks a sheet paper, a size, a
 * run and one or two sides, then attaches a single artwork per side — the
 * workshop imposes it on the sheet. Sheets are computed locally so the "96 pcs
 * = 8 sheets" summary and the layout preview update instantly, while the price
 * comes from the server (tier resolved from the session).
 */
function BusinessCardSection({
  productType,
  value,
  papers,
  onChange,
  onStatus,
  t,
}: {
  productType: SheetProductType;
  value: BcFormValue;
  papers: PublicSheetPaper[];
  onChange: (next: BcFormValue) => void;
  onStatus: (status: LfItemStatus) => void;
  t: TranslationDictionary;
}) {
  const tt = t.cabinet.newOrder;
  const currency = t.admin.currency;
  const config = sheetProductConfig(productType);
  const isFlyer = productType === "flyer";
  const copy = {
    uploadFront: isFlyer ? tt.flyerUploadLabelFront : tt.bcUploadLabelFront,
    uploadBack: isFlyer ? tt.flyerUploadLabelBack : tt.bcUploadLabelBack,
    uploadHint: isFlyer ? tt.flyerUploadHint : tt.bcUploadHint,
    noPapers: isFlyer ? tt.flyerNoPapers : tt.bcNoPapers,
    doesNotFit: isFlyer ? tt.flyerDoesNotFit : tt.bcDoesNotFit,
    bleedHint: isFlyer
      ? tt.flyerBleedHint(config.bleedCm * 10)
      : tt.bcBleedHint(config.bleedCm * 10),
  };
  const [quote, setQuote] = useState<BcQuoteState>({ status: "idle" });

  const paper = papers.find((p) => p.id === value.sheetPaperId) ?? null;
  const quantity = Number.parseInt(value.quantityStr, 10);
  const trim = useMemo(
    () =>
      bcTrimSize(
        productType,
        value.presetId,
        value.trimWidthStr,
        value.trimHeightStr,
      ),
    [productType, value.presetId, value.trimWidthStr, value.trimHeightStr],
  );

  const layout = useMemo<BusinessCardSheetLayout | null>(() => {
    if (!paper || !trim) return null;
    return computeBusinessCardSheetLayout({
      sheetWidthCm: paper.sheetWidthCm,
      sheetHeightCm: paper.sheetHeightCm,
      ...sheetFootprintFromTrim(trim.trimWidthCm, trim.trimHeightCm, config.bleedCm),
    });
  }, [paper, trim, config.bleedCm]);

  const cardsPerSheet = layout?.cardsPerSheet ?? 0;
  // A run must fill whole sheets, so anything typed in between is quoted and
  // ordered at the next multiple up.
  const snappedQuantity =
    Number.isInteger(quantity) && quantity >= 1 && cardsPerSheet > 0
      ? snapQuantityToWholeSheets(quantity, cardsPerSheet)
      : quantity;
  const quantityValid =
    Number.isInteger(snappedQuantity) &&
    snappedQuantity >= 1 &&
    snappedQuantity <= config.maxQuantity;
  const wasSnapped = quantityValid && snappedQuantity !== quantity;
  const sheets = quantityValid
    ? sheetsForQuantity(snappedQuantity, cardsPerSheet)
    : 0;
  const doesNotFit = paper != null && trim != null && cardsPerSheet === 0;

  const quantityPresets = useMemo(
    () =>
      cardsPerSheet > 0
        ? config.sheetPresets
            .map((sheetCount) => sheetCount * cardsPerSheet)
            .filter((q) => q <= config.maxQuantity)
        : [],
    [cardsPerSheet, config],
  );

  // The customer "started" this position: artwork attached or a run typed.
  const active = value.frontFile != null || value.quantityStr.trim() !== "";
  const filesReady =
    value.frontFile != null &&
    (value.sides === "one" || value.backFile != null);

  /** Paper or size change: the sheet capacity moves, so the run is re-fitted. */
  function changeLayout(patch: Partial<BcFormValue>): void {
    onChange(
      bcWithWholeSheetQuantity(productType, { ...value, ...patch }, papers, "refit"),
    );
  }

  // Auto-select the first paper once the catalog loads.
  useEffect(() => {
    if (value.sheetPaperId || papers.length === 0) return;
    onChange({ ...value, sheetPaperId: defaultSheetPaperId(productType, papers) ?? papers[0]!.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [papers, value.sheetPaperId]);

  // Debounced price quote; the server is authoritative.
  useEffect(() => {
    if (!value.sheetPaperId || !quantityValid || doesNotFit) {
      setQuote(
        doesNotFit
          ? { status: "error", code: "bc_card_does_not_fit" }
          : { status: "idle" },
      );
      return;
    }

    let cancelled = false;
    setQuote({ status: "loading" });
    const handle = setTimeout(async () => {
      try {
        const res = await fetch("/api/business-card-quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productType,
            sheetPaperId: value.sheetPaperId,
            quantity: snappedQuantity,
            sides: value.sides,
            cardPresetId: value.presetId,
            cardTrimWidthCm: trim?.trimWidthCm,
            cardTrimHeightCm: trim?.trimHeightCm,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          totalSellPriceMdl?: number;
          sheetsUsed?: number;
          pricePerSheetMdl?: number;
          pricePerCardMdl?: number | null;
          quantity?: number;
          code?: string;
        };
        if (cancelled) return;
        if (res.ok && body.ok && typeof body.totalSellPriceMdl === "number") {
          setQuote({
            status: "ok",
            totalMdl: body.totalSellPriceMdl,
            sheets: body.sheetsUsed ?? 0,
            pricePerSheetMdl: body.pricePerSheetMdl ?? 0,
            pricePerCardMdl: body.pricePerCardMdl ?? 0,
            quantity: body.quantity ?? snappedQuantity,
          });
        } else {
          setQuote({ status: "error", code: body.code ?? "quote_failed" });
        }
      } catch {
        if (!cancelled) setQuote({ status: "error", code: "quote_failed" });
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [
    productType,
    value.sheetPaperId,
    value.sides,
    value.presetId,
    trim,
    snappedQuantity,
    quantityValid,
    doesNotFit,
  ]);

  useEffect(() => {
    onStatus({
      active,
      valid: filesReady && quantityValid && !doesNotFit && quote.status === "ok",
      priceMdl: quote.status === "ok" ? quote.totalMdl : null,
    });
  }, [active, filesReady, quantityValid, doesNotFit, quote, onStatus]);

  if (papers.length === 0) {
    return (
      <Section label={tt.bcPaperLabel}>
        <p className="text-sm text-gray-500">{copy.noPapers}</p>
      </Section>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,440px)_1fr]">
      <Section label={tt.bcPaperLabel}>
        <div
          role="radiogroup"
          aria-label={tt.bcPaperLabel}
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5 xl:grid-cols-2"
        >
          {papers.map((p) => (
            <LfMaterialCard
              key={p.id}
              selected={value.sheetPaperId === p.id}
              onClick={() => changeLayout({ sheetPaperId: p.id })}
              name={`${sheetPaperDisplayName(p)} · ${p.sheetWidthCm}×${p.sheetHeightCm}`}
              rateLabel={`${formatAmountMdl(p.pricePerSheet, currency)} / ${tt.bcPerSheet}`}
            />
          ))}
        </div>

        <div className="mt-4">
          <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-500">
            {tt.bcSizeLabel}
          </span>
          <div
            role="radiogroup"
            aria-label={tt.bcSizeLabel}
            className="flex flex-col gap-1.5"
          >
            {config.presets.map((preset) => {
              const sizeLabel = tt.bcSizePresetLabel(
                preset.trimWidthCm,
                preset.trimHeightCm,
                bcCardsPerSheetForTrim(productType, paper, preset),
              );
              return (
                <BcSizeOption
                  key={preset.id}
                  selected={value.presetId === preset.id}
                  onClick={() => changeLayout({ presetId: preset.id })}
                  label={preset.name ? `${preset.name} · ${sizeLabel}` : sizeLabel}
                />
              );
            })}
            <BcSizeOption
              selected={value.presetId === "custom"}
              onClick={() => changeLayout({ presetId: "custom" })}
              label={tt.bcSizeCustomLabel}
            />
          </div>

          {value.presetId === "custom" && (
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <NumberField
                label={tt.bcSizeCustomWidth}
                value={value.trimWidthStr}
                min={config.minSideCm}
                step={0.1}
                onChange={(trimWidthStr) => onChange({ ...value, trimWidthStr })}
                onBlur={() => changeLayout({})}
              />
              <NumberField
                label={tt.bcSizeCustomHeight}
                value={value.trimHeightStr}
                min={config.minSideCm}
                step={0.1}
                onChange={(trimHeightStr) =>
                  onChange({ ...value, trimHeightStr })
                }
                onBlur={() => changeLayout({})}
              />
            </div>
          )}

          <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
            {copy.bleedHint}
          </p>
        </div>
      </Section>

      <div className="min-w-0 space-y-4">
        <Section label={tt.bcQuantityLabel}>
          <div className="mb-3 flex flex-wrap gap-2">
            {quantityPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={snappedQuantity === preset}
                onClick={() =>
                  onChange({ ...value, quantityStr: String(preset) })
                }
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  snappedQuantity === preset
                    ? "border-gold bg-amber-50 text-amber-950"
                    : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                )}
              >
                {tt.bcQuantityPresetLabel(preset)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumberField
              label={tt.bcQuantityLabel}
              value={value.quantityStr}
              min={cardsPerSheet > 0 ? cardsPerSheet : 1}
              step={cardsPerSheet > 0 ? cardsPerSheet : 1}
              hint={
                cardsPerSheet > 0
                  ? tt.bcQuantityStepHint(cardsPerSheet)
                  : undefined
              }
              onChange={(quantityStr) => onChange({ ...value, quantityStr })}
              onBlur={() =>
                onChange(
                  bcWithWholeSheetQuantity(productType, value, papers, "round_up"),
                )
              }
            />
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                {tt.bcSidesLabel}
              </span>
              <div className="flex gap-1.5">
                {(
                  [
                    ["one", tt.bcSidesOne],
                    ["two", tt.bcSidesTwo],
                  ] as const
                ).map(([side, label]) => (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={value.sides === side}
                    onClick={() =>
                      onChange({
                        ...value,
                        sides: side,
                        // Dropping to one side discards the now-unused back artwork.
                        backFile: side === "one" ? null : value.backFile,
                      })
                    }
                    className={cn(
                      "flex-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                      value.sides === side
                        ? "border-gold bg-amber-50 text-amber-950"
                        : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </label>
          </div>

          {quantityValid && sheets > 0 ? (
            <p className="mt-2.5 text-xs font-medium text-gray-700">
              {tt.bcSheetsSummary(snappedQuantity, sheets, cardsPerSheet)}
            </p>
          ) : null}

          {wasSnapped ? (
            <p className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {tt.bcQuantitySnapHint(quantity, snappedQuantity)}
            </p>
          ) : null}

          <BusinessCardSheetPreview
            title={tt.bcPreviewTitle}
            emptyHint={copy.uploadHint}
            layout={layout}
          />

          {doesNotFit ? (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {copy.doesNotFit}
            </p>
          ) : null}
        </Section>

        <Section label={tt.bcEstimatedPrice}>
          {quote.status === "ok" ? (
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-lg font-bold tabular-nums text-gray-900">
                {formatAmountMdl(quote.totalMdl, currency)}
              </span>
              <span className="text-xs text-gray-500">
                {`${formatAmountMdl(quote.pricePerCardMdl, currency)} / ${tt.bcPerCard}`}
              </span>
            </div>
          ) : quote.status === "loading" ? (
            <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
          ) : quote.status === "error" ? (
            <p className="text-xs text-red-700">
              {bcErrorMessage(quote.code, t, copy.doesNotFit) ?? tt.submitFailed}
            </p>
          ) : (
            <p className="text-xs text-gray-500">{copy.uploadHint}</p>
          )}
        </Section>

        <Section label={copy.uploadFront}>
          <BcArtworkDropzone
            label={copy.uploadFront}
            hint={copy.uploadHint}
            file={value.frontFile}
            fileChosen={tt.lfFileChosen}
            onFile={(frontFile) => onChange({ ...value, frontFile })}
          />
          {value.sides === "two" ? (
            <div className="mt-3">
              <BcArtworkDropzone
                label={copy.uploadBack}
                hint={copy.uploadHint}
                file={value.backFile}
                fileChosen={tt.lfFileChosen}
                onFile={(backFile) => onChange({ ...value, backFile })}
              />
            </div>
          ) : null}
        </Section>
      </div>
    </div>
  );
}

/** One card face dropzone — a single artwork, replaced on every new drop. */
function BcArtworkDropzone({
  label,
  hint,
  file,
  fileChosen,
  onFile,
}: {
  label: string;
  hint: string;
  file: File | null;
  fileChosen: (name: string) => string;
  onFile: (file: File) => void;
}) {
  return (
    <div>
    <FileDropzone
      onFiles={(files) => {
        const [first] = files;
        if (first) onFile(first);
      }}
      ariaLabel={label}
      className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/40 px-4 py-6 text-center transition-colors hover:border-amber-300 hover:bg-amber-50/30"
      dragActiveClassName="border-amber-300 bg-amber-50/30"
    >
      <Upload className="h-5 w-5 text-gray-500" />
      <span className="text-xs font-medium text-gray-700">
        {file ? fileChosen(file.name) : `${label} — ${hint}`}
      </span>
    </FileDropzone>
    {file && <ArtworkSizeCheckLine className="mt-1.5" file={file} />}
    </div>
  );
}

/** Maps a server/preview business-card error code to a localized message. */
function bcErrorMessage(
  code: string | undefined,
  t: TranslationDictionary,
  doesNotFit: string = t.cabinet.newOrder.bcDoesNotFit,
): string | null {
  if (!code) return null;
  switch (code) {
    case "bc_card_does_not_fit":
    case "bc_paper_card_does_not_fit":
      return doesNotFit;
    case "business_card_requires_login":
    case "lines_require_login":
      return t.cabinet.newOrder.bcRequiresLogin;
    default:
      return null;
  }
}

/** Small labelled numeric input used by the LF size row. */
function NumberField({
  label,
  value,
  onChange,
  readOnly,
  min,
  step,
  hint,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  min?: number;
  step?: number;
  hint?: string;
  onBlur?: () => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
        {label}
      </span>
      <input
        type="number"
        inputMode="decimal"
        value={value}
        readOnly={readOnly}
        min={min}
        step={step}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className={cn(
          "h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm shadow-sm",
          "focus:border-gold focus:outline-none focus:ring-1 focus:ring-gold",
          readOnly && "cursor-not-allowed bg-gray-50 text-gray-500",
        )}
      />
      {hint ? <span className="text-[10px] text-gray-500">{hint}</span> : null}
    </label>
  );
}

/** One finished-size choice in the business-card size picker. */
function BcSizeOption({
  selected,
  onClick,
  label,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        "rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors",
        selected
          ? "border-gold bg-amber-50 text-amber-950"
          : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
      )}
    >
      {label}
    </button>
  );
}

/** Final-price display for the LF line (loading / ok / error states). */
function LfPriceBlock({
  quote,
  shared,
  currency,
  t,
  selectionValue,
  materials,
  printWidthCm,
  printHeightCm,
  quantity,
}: {
  quote: LfQuoteState;
  shared: LfSharedPrice | "loading" | null;
  currency: string;
  t: TranslationDictionary;
  selectionValue: string | null;
  materials: readonly PublicLargeFormatMaterial[];
  printWidthCm: number;
  printHeightCm: number;
  quantity: number;
}) {
  const tt = t.cabinet.newOrder;

  // Resolve billing roll for family-based pricing hint
  const billingRollInfo = useMemo(() => {
    if (quote.status !== "ok" || !selectionValue) return null;
    if (!Number.isFinite(printWidthCm) || !Number.isFinite(printHeightCm) || !Number.isFinite(quantity)) {
      return null;
    }

    const result = resolveFamilyPreviewMaterial({
      selectionValue,
      materials,
      printWidthCm,
      printHeightCm,
      quantity,
    });

    if (result.isFamily && result.billingRollWidthMeters) {
      return { widthMeters: result.billingRollWidthMeters };
    }
    return null;
  }, [quote.status, selectionValue, materials, printWidthCm, printHeightCm, quantity]);

  if (quote.status === "loading" || (quote.status === "ok" && shared === "loading")) {
    return (
      <p className="flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" />
      </p>
    );
  }
  if (quote.status === "error") {
    return (
      <p className="text-sm text-red-700">
        {lfErrorMessage(quote.code, t) ?? tt.submitFailed}
      </p>
    );
  }
  if (quote.status === "ok") {
    const inOrder = shared === "loading" ? null : shared;
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xl font-bold tabular-nums text-gray-900" data-testid="lf-price">
          {formatAmountMdl(inOrder?.priceMdl ?? quote.totalMdl, currency)}
        </span>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
          {quote.customerType === "dealer" ? tt.lfTierDealer : tt.lfTierRetail}
        </span>
        <span className="text-xs text-gray-500">
          {quote.sheets
            ? tt.lfSheetsCount(quote.sheets.count, quote.sheets.format)
            : tt.lfLinearMeters(quote.linearMeters)}
        </span>
        {billingRollInfo && (
          <span className="text-xs text-gray-500">
            · {tt.lfBillingRollHint(billingRollInfo.widthMeters)}
          </span>
        )}
        {inOrder && inOrder.groupSize > 1 && inOrder.priceMdl < quote.totalMdl ? (
          <span className="w-full text-xs text-gray-500">
            {t.admin.newOrderPage.lfPooledShareNote(inOrder.groupSize, quote.totalMdl, currency)}
          </span>
        ) : null}
      </div>
    );
  }
  return <p className="text-sm text-gray-400">{tt.lfPreviewEmpty}</p>;
}

/** Thumbnail shown in the per-row SKU select (catalog photo or color swatch). */
function skuOptionThumb(
  imageUrl: string | null,
  fallbackBg: string,
): ReactNode {
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-gray-50"
      style={imageUrl ? undefined : { backgroundColor: fallbackBg }}
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" className="h-full w-full object-contain" />
      ) : null}
    </span>
  );
}

/** Secondary line for a SKU option: "SKU · 80.00 MDL". */
function skuOptionDescription(
  sku: string,
  price: number | null,
  currency: string,
): string {
  return price != null
    ? `${sku} · ${formatAmountMdl(price, currency)}`
    : sku;
}

/** Bordered "card-like" wrapper with a small label, paired with the SKU grid. */
function Section({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {label}
      </h3>
      {children}
    </section>
  );
}
