"use client";

/**
 * Per-position product digests shared by the staff orders list and the
 * customer cabinet list: stock item plates (mug / notebook / pen), large
 * format and sheet-product lines, paper-print file specs, the pieces badge.
 *
 * Every piece renders only what it is given; the cabinet passes customer-safe
 * data (no SKU, no sheets / imposition) built by `toCabinetOrderLineView`.
 */

import { psProduct } from "@/lib/storefront/printShop/config";
import { parseShopLang } from "@/lib/storefront/i18n";
import { memo, useState, type ReactNode } from "react";
import { StockItemPhotoButton } from "./StockPhotoLightbox";
import { PRODUCT_TYPE_ICONS, type LineTypeKey } from "@/lib/productTypeIcons";
import {
  AlignJustify,
  CalendarDays,
  CircleOff,
  FileText,
  Grid3x3,
  Link2,
  Palette,
} from "lucide-react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import { lfContourCutLabel } from "@/app/admin/(protected)/orders/new/lfContourCutWizard";
import { computeLfFinishing } from "@/lib/largeFormat/lfFinishing";
import { lfFinishingText } from "@/lib/largeFormat/lfFinishingWizard";
import { formatPaperTypeLabel } from "@/lib/paperTypeLabel";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import { dtfZoneIdFromPaperType } from "@/lib/dtf/dtfConstants";
import { dtfZoneLabel } from "@/lib/dtf/dtfZones";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { uvZoneIdFromPaperType } from "@/lib/uv/uvConstants";
import { parseMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { mugProductDisplayNameFromSnapshot } from "@/lib/mug/mugProductLabels";
import { mugOrderStockQuantityFromFiles } from "@/lib/mug/mugOrderStockQuantity";
import { parseNotebookProductSnapshot } from "@/lib/notebook/notebookProductSnapshot";
import { notebookProductDisplayNameFromSnapshot } from "@/lib/notebook/notebookProductLabels";
import { notebookOrderStockQuantityFromFiles } from "@/lib/notebook/notebookOrderStockQuantity";
import { coerceNotebookPaperKind } from "@/lib/notebook/notebookPaperKind";
import { parsePenProductSnapshot } from "@/lib/pen/penProductSnapshot";
import { penProductDisplayNameFromSnapshot } from "@/lib/pen/penProductLabels";
import { penOrderStockQuantityFromFiles } from "@/lib/pen/penOrderStockQuantity";
import { WhiteEdgeBadge } from "@/components/orders/CanvasEdgeChoice";
import {
  lfLineSummaryPartsFromRaw,
  type LfLineSummaryParts,
} from "@/lib/largeFormat/lfLineSummaryLabel";
import { isGiftSetSku } from "@/lib/giftSet/giftSet";
import {
  toSheetLinePublicSummary,
  type SheetLinePublicSummary,
} from "@/lib/businessCard/sheetLinePublicSummary";

const NotebookIcon = PRODUCT_TYPE_ICONS.notebook;
const MugIcon = PRODUCT_TYPE_ICONS.mug;
const PenIcon = PRODUCT_TYPE_ICONS.pen;
const SublimationIcon = PRODUCT_TYPE_ICONS.sublimation_print;
const UvIcon = PRODUCT_TYPE_ICONS.uv_print;
const LargeFormatPrintIcon = PRODUCT_TYPE_ICONS.large_format_print;

function isExternalUrl(fileUrl: string): boolean {
  return fileUrl.startsWith("http://") || fileUrl.startsWith("https://");
}

type AdminNotebookBadgeSize = "xs" | "sm";

const ADMIN_NOTEBOOK_BADGE_STYLES = {
  ruled: {
    bg: "bg-sky-100",
    text: "text-sky-800",
    ring: "ring-sky-200",
    icon: AlignJustify,
  },
  squared: {
    bg: "bg-indigo-100",
    text: "text-indigo-800",
    ring: "ring-indigo-200",
    icon: Grid3x3,
  },
  dated: {
    bg: "bg-rose-100",
    text: "text-rose-800",
    ring: "ring-rose-200",
    icon: CalendarDays,
  },
} as const;

const ADMIN_NOTEBOOK_BADGE_SIZE_STYLES: Record<
  AdminNotebookBadgeSize,
  { pill: string; pillIconOnly: string; icon: string; label: string }
> = {
  xs: {
    pill: "h-5 gap-1 px-1.5 text-[10px]",
    pillIconOnly: "h-5 w-5",
    icon: "h-3 w-3",
    label: "leading-none",
  },
  sm: {
    pill: "h-6 gap-1 px-2 text-[11px]",
    pillIconOnly: "h-6 w-6",
    icon: "h-3.5 w-3.5",
    label: "leading-none",
  },
};

export function AdminNotebookPaperKindBadge({
  kind,
  t,
  size = "sm",
  iconOnly = false,
  className,
}: {
  kind: unknown;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  size?: AdminNotebookBadgeSize;
  iconOnly?: boolean;
  className?: string;
}) {
  const safeKind = coerceNotebookPaperKind(kind);
  const styles = ADMIN_NOTEBOOK_BADGE_STYLES[safeKind];
  const sizeStyles = ADMIN_NOTEBOOK_BADGE_SIZE_STYLES[size];
  const Icon = styles.icon;
  const label =
    safeKind === "squared"
      ? t.admin.notebookPaperKindSquared
      : safeKind === "dated"
        ? t.admin.notebookPaperKindDated
        : t.admin.notebookPaperKindRuled;

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-full font-semibold ring-1 ring-inset",
        styles.bg,
        styles.text,
        styles.ring,
        iconOnly ? sizeStyles.pillIconOnly : sizeStyles.pill,
        className,
      )}
      title={label}
      aria-label={label}
    >
      <Icon className={cn(sizeStyles.icon, "shrink-0")} aria-hidden />
      {iconOnly ? null : <span className={sizeStyles.label}>{label}</span>}
    </span>
  );
}

export type StockPlateKind = "mug" | "notebook" | "pen" | "sublimation" | "uv" | "stock_item";

const StockGoodsIcon = PRODUCT_TYPE_ICONS.stock_item;

const STOCK_PLATE_STYLES: Record<
  StockPlateKind,
  { plate: string; img: string; empty: string; icon: string; Icon: typeof MugIcon }
> = {
  mug: {
    plate: "border-amber-100 bg-amber-50/60",
    img: "border-amber-100/80 object-cover",
    empty: "border-amber-200",
    icon: "text-amber-600/80",
    Icon: MugIcon,
  },
  notebook: {
    plate: "border-emerald-100 bg-emerald-50/60",
    img: "border-emerald-100/80 object-cover",
    empty: "border-emerald-200",
    icon: "text-emerald-600/80",
    Icon: NotebookIcon,
  },
  pen: {
    plate: "border-pink-100 bg-pink-50/60",
    // `contain`: a pen is long and thin, so a square crop leaves a sliver.
    img: "border-pink-100/80 bg-white object-contain p-0.5",
    empty: "border-pink-200",
    icon: "text-pink-500/80",
    Icon: PenIcon,
  },
  sublimation: {
    plate: "border-orange-100 bg-orange-50/60",
    // `contain`: jugs, bottles, keychains — any shape; a square crop can cut it off.
    img: "border-orange-100/80 bg-white object-contain p-0.5",
    empty: "border-orange-200",
    icon: "text-orange-500/80",
    Icon: SublimationIcon,
  },
  uv: {
    plate: "border-indigo-100 bg-indigo-50/60",
    // `contain`: a thermos or a pen is long and thin.
    img: "border-indigo-100/80 bg-white object-contain p-0.5",
    empty: "border-indigo-200",
    icon: "text-indigo-500/80",
    Icon: UvIcon,
  },
  stock_item: {
    plate: "border-slate-200 bg-slate-50/60",
    // `contain`: any goods of any shape.
    img: "border-slate-200 bg-white object-contain p-0.5",
    empty: "border-slate-300",
    icon: "text-slate-500/80",
    Icon: StockGoodsIcon,
  },
};

/**
 * Tinted plate of a stock item on an order line: photo (click = big view with
 * the item's gallery), name, SKU. Mug / notebook / pen lines read the photo
 * from their snapshot; sublimation / UV lines from the stock card
 * (`fillStockLinePhotoKeys`). Used by the orders list, the customer
 * cabinet, the workshop board card and its «Весь заказ» panel.
 */
export function StockItemPlate({
  kind,
  name,
  sku,
  imageUrl,
  paperKind,
  trailing,
  className,
}: {
  kind: StockPlateKind;
  name: string;
  /** Shown SKU; null = hidden (customer views, «Other», gift-set grouping SKU). */
  sku: string | null;
  /** Browser URL (already resolved from the storage key). */
  imageUrl: string | null;
  /** Notebook paper layout: badge on the photo and under the name. */
  paperKind?: unknown;
  /** Extra chips after the SKU (e.g. the board's ×N pieces badge). */
  trailing?: ReactNode;
  className?: string;
}) {
  const t = useLanguageStore((s) => s.t);
  const st = STOCK_PLATE_STYLES[kind];
  const Icon = st.Icon;
  const hasPaperKind = kind === "notebook" && paperKind != null;
  // A photo that fails to load (expired `uploads/` key, deleted catalog file)
  // falls back to the placeholder: no broken icon, no big view of nothing.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photoUrl = imageUrl && imageUrl !== failedUrl ? imageUrl : null;

  const thumb = photoUrl ? (
    <StockItemPhotoButton imageUrl={photoUrl} name={name} sku={sku} gallerySku={sku}>
      {/* eslint-disable-next-line @next/next/no-img-element -- R2 / public URL from snapshot */}
      <img
        src={photoUrl}
        alt=""
        onError={() => setFailedUrl(photoUrl)}
        className={cn("h-11 w-11 rounded-md border", st.img)}
      />
    </StockItemPhotoButton>
  ) : (
    <div className={cn("flex h-11 w-11 items-center justify-center rounded-md border border-dashed bg-white", st.empty)}>
      <Icon className={cn("h-5 w-5", st.icon)} aria-hidden />
    </div>
  );

  return (
    <div
      className={cn("flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5", st.plate, className)}
      data-testid={`stock-item-plate-${kind}`}
    >
      <div className="relative shrink-0">
        {thumb}
        {hasPaperKind ? (
          <AdminNotebookPaperKindBadge
            kind={paperKind}
            t={t}
            size="xs"
            iconOnly
            className="pointer-events-none absolute -bottom-1 -right-1 shadow-sm ring-2 ring-white"
          />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium leading-snug text-gray-900 line-clamp-2">{name}</p>
        {hasPaperKind || sku || trailing ? (
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5">
            {hasPaperKind ? <AdminNotebookPaperKindBadge kind={paperKind} t={t} size="xs" /> : null}
            {sku ? (
              <span className="min-w-0 truncate font-mono text-[10px] text-gray-500" title={sku}>
                {sku}
              </span>
            ) : null}
            {trailing}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const AdminNotebookProductSnapshotRow = memo(function AdminNotebookProductSnapshotRow({
  snapshotRaw,
  hideSku = false,
  twoSided = false,
  className,
}: {
  snapshotRaw: unknown;
  /** Customer views: the catalog code means nothing to the client. */
  hideSku?: boolean;
  /** «Печать с двух сторон»: the line has a back cover file. */
  twoSided?: boolean;
  className?: string;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const t = useLanguageStore((s) => s.t);
  const snap = parseNotebookProductSnapshot(snapshotRaw);
  if (!snap) return null;

  const showSku = !hideSku && Boolean(snap.sku && snap.sku !== "OTHER" && !isGiftSetSku(snap.sku));
  return (
    <StockItemPlate
      kind="notebook"
      name={notebookProductDisplayNameFromSnapshot(snap, locale)}
      sku={showSku ? (snap.sku ?? null) : null}
      imageUrl={publicAssetUrlFromStorageKey(snap.imageUrl)}
      paperKind={snap.paperKind}
      trailing={
        twoSided ? (
          <span
            className="inline-flex shrink-0 items-center rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-violet-800"
            data-testid="notebook-two-sided"
          >
            {t.notebook.backSide.twoSided}
          </span>
        ) : undefined
      }
      className={className}
    />
  );
});

export const AdminMugProductSnapshotRow = memo(function AdminMugProductSnapshotRow({
  snapshotRaw,
  hideSku = false,
  className,
}: {
  snapshotRaw: unknown;
  /** Customer views: the catalog code means nothing to the client. */
  hideSku?: boolean;
  className?: string;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const snap = parseMugProductSnapshot(snapshotRaw);
  if (!snap) return null;

  const showSku = !hideSku && Boolean(snap.sku && snap.sku !== "OTHER");
  return (
    <StockItemPlate
      kind="mug"
      name={mugProductDisplayNameFromSnapshot(snap, locale)}
      sku={showSku ? (snap.sku ?? null) : null}
      imageUrl={publicAssetUrlFromStorageKey(snap.imageUrl)}
      className={className}
    />
  );
});

export const AdminPenProductSnapshotRow = memo(function AdminPenProductSnapshotRow({
  snapshotRaw,
  hideSku = false,
  className,
}: {
  snapshotRaw: unknown;
  /** Customer views: the catalog code means nothing to the client. */
  hideSku?: boolean;
  className?: string;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const snap = parsePenProductSnapshot(snapshotRaw);
  if (!snap) return null;

  const showSku = !hideSku && Boolean(snap.sku && snap.sku !== "OTHER" && snap.sku !== "—" && !isGiftSetSku(snap.sku));
  return (
    <StockItemPlate
      kind="pen"
      name={penProductDisplayNameFromSnapshot(snap, locale)}
      sku={showSku ? snap.sku : null}
      imageUrl={publicAssetUrlFromStorageKey(snap.imageUrl)}
      className={className}
    />
  );
});

export const AdminLfLineSummaryRow = memo(function AdminLfLineSummaryRow({
  lineDataRaw,
  fileCount,
  className,
}: {
  lineDataRaw: unknown;
  /** Number of files on this line — used to show "N дизайнов" badge when > 1. */
  fileCount?: number;
  className?: string;
}) {
  const parts = lfLineSummaryPartsFromRaw(lineDataRaw);
  if (!parts) return null;
  return (
    <>
      <LfLineSummaryView parts={parts} fileCount={fileCount} className={className} />
      {parts.extrasRu ? (
        // Banner finishing / roll-up set (staff, Russian): what the workshop has to do besides printing.
        <p className="mb-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
          Отделка: {parts.extrasRu}
        </p>
      ) : null}
    </>
  );
});

/** Large-format line digest: material · print size (· copies) · N designs. */
export const LfLineSummaryView = memo(function LfLineSummaryView({
  parts,
  fileCount,
  showQuantity = false,
  showContourCut = false,
  className,
}: {
  parts: LfLineSummaryParts;
  fileCount?: number;
  /** The staff list shows copies on each file instead. */
  showQuantity?: boolean;
  /** Dealer cabinet: «Резка по контуру: …» and banner finishing chips (staff see them in «Отделка»). */
  showContourCut?: boolean;
  className?: string;
}) {
  const t = useLanguageStore((s) => s.t);
  const multiDesign = typeof fileCount === "number" && fileCount > 1;

  return (
    <div
      className={cn(
        "mb-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-sky-100 bg-sky-50/60 px-2 py-1.5 text-[11px] text-gray-600",
        className,
      )}
    >
      <LargeFormatPrintIcon className="h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden />
      <span
        className="min-w-0 truncate font-medium text-gray-800"
        title={parts.materialName}
      >
        {parts.materialName}
      </span>
      <span className="text-gray-300" aria-hidden>·</span>
      <span className="shrink-0 tabular-nums">
        {t.admin.lfOrderLineSizeLabel(parts.widthCm, parts.heightCm)}
      </span>
      {parts.sheetsLabel ? (
        // Sheet material (VATMAN A1): sheets instead of roll metres.
        <>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="shrink-0 tabular-nums font-medium text-sky-900">{parts.sheetsLabel}</span>
        </>
      ) : null}
      {parts.canvasEdge === "white" ? <WhiteEdgeBadge /> : null}
      {showContourCut && parts.contourCut ? (
        <span
          data-testid="lf-line-contour-cut"
          className="inline-flex shrink-0 items-center rounded-md border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-medium leading-none text-sky-900"
        >
          {lfContourCutLabel(parts.contourCut, t.admin.newOrderPage.lfContourCut)}
        </span>
      ) : null}
      {showContourCut && parts.finishing ? (
        <span
          data-testid="lf-line-finishing"
          className="inline-flex items-center rounded-md border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-medium leading-snug text-sky-900"
        >
          {lfFinishingText(computeLfFinishing(parts.finishing, parts.widthCm, parts.heightCm, 1), t.bannerFinishing)}
        </span>
      ) : null}
      {showQuantity && parts.quantity > 1 && (
        <>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="inline-flex shrink-0 items-center justify-center rounded-md border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none text-sky-900">
            ×{parts.quantity}
          </span>
        </>
      )}
      {multiDesign && (
        <>
          <span className="text-gray-300" aria-hidden>·</span>
          <span
            className="inline-flex shrink-0 items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-800 leading-none"
            title={t.admin.lfOrderLineDesignsCount(fileCount)}
          >
            {t.admin.lfOrderLineDesignsCount(fileCount)}
          </span>
          {/* A run of several designs (cut line A × 60 + B × 40): the pieces in all. */}
          {!showQuantity && parts.quantity > fileCount ? (
            <span className="shrink-0 font-semibold tabular-nums text-sky-900" data-testid="lf-designs-pieces">
              {t.admin.lfOrderLineDesignsPieces(parts.quantity)}
            </span>
          ) : null}
        </>
      )}
    </div>
  );
});

/** Business-card / flyer line digest: paper, size, sides, run and sheets used. */
export const AdminBusinessCardLineSummaryRow = memo(function AdminBusinessCardLineSummaryRow({
  lineDataRaw,
  productType,
  workshopSheet,
  className,
}: {
  lineDataRaw: unknown;
  productType: string;
  /** `OrderLine.workshopSheet`: the sheets shown are the ones printed. */
  workshopSheet?: string | null;
  className?: string;
}) {
  const data = toSheetLinePublicSummary(lineDataRaw, { production: true, printed: { productType, workshopSheet } });
  if (!data) return null;
  return <SheetLineSummaryView data={data} productType={productType} className={className} />;
});

function sheetIconKey(productType: string | undefined, data: SheetLinePublicSummary): LineTypeKey {
  if (productType === "business_card" || productType === "flyer" || productType === "sticker_sheet" || productType === "postcard") return productType;
  if (data.postcardRu != null) return "postcard";
  return data.stickerRu != null ? "sticker_sheet" : "business_card";
}

/**
 * Sheet product digest. Sheets used / pieces per sheet render only when the
 * summary carries them (staff view).
 */
export const SheetLineSummaryView = memo(function SheetLineSummaryView({
  data,
  productType,
  className,
}: {
  data: SheetLinePublicSummary;
  /** Line product type for the leading icon; without it sticker data reads as a sticker sheet. */
  productType?: string;
  className?: string;
}) {
  const t = useLanguageStore((s) => s.t);
  const locale = useLanguageStore((s) => s.locale);
  const TypeIcon = PRODUCT_TYPE_ICONS[sheetIconKey(productType, data)];

  return (
    <div
      className={cn(
        "mb-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-teal-100 bg-teal-50/60 px-2 py-1.5 text-[11px] text-gray-600",
        className,
      )}
    >
      <TypeIcon className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden />
      <span className="min-w-0 truncate font-medium text-gray-800" title={data.paperName}>
        {data.paperName}
      </span>
      <span className="text-gray-300" aria-hidden>·</span>
      <span className="shrink-0 tabular-nums">
        {t.admin.bcOrderLineCardSizeLabel(data.widthCm, data.heightCm)}
      </span>
      <span className="text-gray-300" aria-hidden>·</span>
      <span className="shrink-0">
        {data.sides === "two"
          ? t.admin.bcOrderLineSidesTwo
          : t.admin.bcOrderLineSidesOne}
      </span>
      <span className="text-gray-300" aria-hidden>·</span>
      <span className="inline-flex shrink-0 items-center justify-center rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-teal-800">
        {t.admin.bcOrderLineRunLabel(data.quantity)}
      </span>
      {data.sheetsUsed != null && (
        <span className="shrink-0 text-gray-500">
          {t.admin.bcOrderLineSheetsLabel(data.sheetsUsed)}
          {data.sheetFormat ? ` ${data.sheetFormat}` : null}
        </span>
      )}
      {data.cardsPerSheet != null && (
        <span className="shrink-0 text-gray-500">
          {t.admin.bcOrderLinePerSheetLabel(data.cardsPerSheet)}
        </span>
      )}
      {data.stickerRu != null && (
        <span className="min-w-0 max-w-full break-words rounded-md border border-lime-200 bg-lime-50 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-lime-800">
          {data.stickerRu}
        </span>
      )}
      {data.postcardRu != null && (
        <span className="min-w-0 max-w-full rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-rose-800">
          {data.postcardRu}
        </span>
      )}
      {data.pack ? (
        // «Пакет файлов»: the files below are its designs and backs, not one front and one back.
        <span
          className="min-w-0 max-w-full rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-amber-900"
          data-testid="postcard-pack-summary"
        >
          {data.pack.assembly
            ? t.postcardPackBoard.assembly(data.pack.assembly)
            : t.postcardPackBoard.summary(data.pack.designs, data.pack.sets, data.quantity, data.sheetsUsed ?? null)}
        </span>
      ) : null}
      {data.postcardFinishingRu ? (
        <span className="min-w-0 max-w-full rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-sky-800">
          {data.postcardFinishingRu}
        </span>
      ) : null}
      {data.shopProduct != null && (
        <span className="shrink-0 rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-violet-800">
          {psProduct(data.shopProduct)?.name[parseShopLang(locale)] ?? data.shopProduct}
        </span>
      )}
      {data.lamination != null && (
        <span className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-sky-800">
          {data.lamination === "matte" ? t.admin.bcOrderLineLaminationMatte : t.admin.bcOrderLineLaminationGloss}
        </span>
      )}
      {data.roundedCorners && (
        <span className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-sky-800">
          {t.admin.bcOrderLineRoundedCorners}
        </span>
      )}
      {data.artworkFit != null && (
        <span
          className={cn(
            "shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none",
            data.artworkFit === "contain"
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-teal-200 bg-teal-50 text-teal-800",
          )}
        >
          {data.artworkFit === "contain" ? t.admin.bcOrderLineFitContain : t.admin.bcOrderLineFitCover}
        </span>
      )}
    </div>
  );
});

export function skuLinePiecesQty(line: {
  productType: string;
  files: readonly { copies: number; paperType?: string | null }[];
}): number {
  if (line.files.length === 0) return 0;
  if (line.productType === "mug") {
    return mugOrderStockQuantityFromFiles(line.files);
  }
  if (line.productType === "notebook") {
    return notebookOrderStockQuantityFromFiles(line.files);
  }
  if (line.productType === "pen") {
    return penOrderStockQuantityFromFiles(line.files);
  }
  return 0;
}

/** Product types whose line shows a catalog SKU plate + a pieces badge. */
export function isCatalogSkuLine(productType: string): boolean {
  return (
    productType === "mug" || productType === "notebook" || productType === "pen"
  );
}

export function AdminSkuPiecesQtyBadge({
  qty,
  t,
  dense,
}: {
  qty: number;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  dense?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 font-semibold tabular-nums text-violet-950 leading-none shadow-sm",
        dense ? "text-[10px]" : "text-[11px]",
      )}
      title={t.admin.orderPiecesQtyLabel(qty)}
      aria-label={t.admin.orderPiecesQtyLabel(qty)}
    >
      {t.admin.orderSkuPiecesBadge(qty)}
    </span>
  );
}

export interface SpecFile {
  id: string;
  fileName: string;
  fileUrl: string;
  copies: number;
  color: string;
  paperType: string | null;
  pageCount: number | null;
}

/** More files than this with different settings: one line per setting, not per file (their names are in the file list). */
const FILE_SPECS_MAX_ROWS = 12;

export function OrderFileSpecs({
  files,
  t,
  isMug,
  productType,
  compact = false,
  dtfLineDataRaw,
  uvLineDataRaw,
}: {
  files: SpecFile[];
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  isMug?: boolean;
  /** Line product type: sticker artwork tags read «Макет наклейки», not a card face. */
  productType?: string;
  /** DTF line data: a zone file reads «DTF · Полная спина» instead of just «DTF». */
  dtfLineDataRaw?: unknown;
  /** UV line data: a zone file reads «UV · Сторона 2» instead of just «UV». */
  uvLineDataRaw?: unknown;
  /**
   * One line per distinct colour / format / copies, without file names
   * (the customer list shows the files in their own column).
   */
  compact?: boolean;
}) {
  if (files.length === 0) return null;

  if (isMug) {
    return null;
  }

  const allSame =
    files.length > 1 &&
    files.every(
      (f) =>
        f.color === files[0].color &&
        f.paperType === files[0].paperType &&
        f.copies === files[0].copies,
    );

  const dtfZones = productType === "dtf_apparel" ? (parseDtfLineData(dtfLineDataRaw)?.zones ?? []) : [];
  const uvZones = productType === "uv_print" ? (parseUvLineData(uvLineDataRaw)?.zones ?? []) : [];
  const paperLabel = (paper: string | null): string => {
    const zoneId = dtfZoneIdFromPaperType(paper);
    const zone = zoneId ? dtfZones.find((z) => z.id === zoneId) : undefined;
    if (zone) {
      // No place (film only / «по согласованию»): the transfer's format names it.
      return t.dtf.editor.zoneFile.fileTag(zone.unplaced ? zone.presetLabel : dtfZoneLabel(zone, t.dtf.placements));
    }
    const uvZoneId = uvZones.length > 0 ? uvZoneIdFromPaperType(paper) : null;
    const uvZone = uvZoneId ? uvZones.find((z) => z.id === uvZoneId) : undefined;
    if (uvZone) return t.uv.editor.zoneFileTag(uvZone.placementLabel ?? t.uv.placements[uvZone.placement]);
    return formatPaperTypeLabel(paper, t.upload, productType);
  };

  const specBadge = (color: string, paper: string | null, copies: number) => (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-600">
      {color === "color" ? (
        <span className="inline-flex items-center gap-0.5">
          <Palette className="w-3 h-3 text-violet-500" />
          {t.admin.color}
        </span>
      ) : (
        <span className="inline-flex items-center gap-0.5">
          <CircleOff className="w-3 h-3 text-gray-400" />
          {t.admin.bw}
        </span>
      )}
      <span className="text-gray-300">·</span>
      {paperLabel(paper)}
      {copies > 1 && (
        <>
          <span className="text-gray-300">·</span>
          <span
            className="inline-flex shrink-0 items-center justify-center rounded-md border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-800 leading-none shadow-sm"
            title={t.admin.paperFileCopiesLabel(copies)}
            aria-label={t.admin.paperFileCopiesLabel(copies)}
          >
            ×{copies}
          </span>
        </>
      )}
    </span>
  );

  if (compact || (!allSame && files.length > FILE_SPECS_MAX_ROWS)) {
    const seen = new Set<string>();
    const combos = files.filter((f) => {
      const key = `${f.color}|${f.paperType ?? ""}|${f.copies}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return (
      <div className="mb-1 space-y-0.5 rounded bg-gray-50 px-2 py-1">
        {combos.map((f) => (
          <div key={f.id}>{specBadge(f.color, f.paperType, f.copies)}</div>
        ))}
      </div>
    );
  }

  if (allSame) {
    const f = files[0];
    return (
      <div className="bg-gray-50 rounded px-2 py-1 text-[11px] text-gray-500 mb-1">
        <span className="font-medium text-gray-600">{t.admin.allSameSettings}:</span>{" "}
        {specBadge(f.color, f.paperType, f.copies)}
      </div>
    );
  }

  return (
    <div className="space-y-0.5 mb-1">
      {files.map((f) => (
        <div key={f.id} className="flex items-center gap-1.5">
          {isExternalUrl(f.fileUrl) ? (
            <Link2 className="w-3 h-3 text-blue-400 flex-shrink-0" />
          ) : (
            <FileText className="w-3 h-3 text-gray-300 flex-shrink-0" />
          )}
          <span className="text-[11px] text-gray-500 truncate max-w-[100px]" title={f.fileName}>
            {f.fileName}
          </span>
          {specBadge(f.color, f.paperType, f.copies)}
        </div>
      ))}
    </div>
  );
}
