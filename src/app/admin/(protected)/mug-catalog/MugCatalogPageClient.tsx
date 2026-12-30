"use client";

import { StockItemMediaEditor } from "@/app/admin/_components/stock/unified/StockItemMediaEditor";
import { ShopListBadge, ShopListFilterBar, useShopListingStates } from "@/app/admin/_components/stock/unified/ShopListingState";
import { ShopListingSection, type ShopListingHandle } from "@/app/admin/_components/stock/unified/ShopListingSection";
import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  MUG_FINISHES,
  MUG_GRADIENT_HEIGHT_MAX,
  MUG_GRADIENT_HEIGHT_MIN,
  MUG_SURFACE_DEFAULTS,
  type MugFinish,
  type MugSurface,
} from "@/lib/mug/mugSurface";
import {
  MUG_HANDLE_STYLES,
  MUG_SHAPE_DEFAULTS,
  MUG_SHAPE_LIMITS,
  MUG_SHAPE_PRESETS,
  parseMugShape,
  type MugHandleStyle,
  type MugShape,
  type MugShapePresetKey,
} from "@/lib/mug/mugShape";
import type { MugAutofillFields, MugAutofillNote } from "@/lib/mug/mugAutofill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  ArrowLeft,
  CircleDollarSign,
  Copy,
  Handshake,
  Loader2,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Store,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n";
import { AdminConfirmDialog } from "@/app/admin/_components/AdminConfirmDialog";
import {
  AdminTableIconActions,
  adminTableOutlineIconButtonClass,
  adminTableOutlineLabeledButtonClass,
} from "@/app/admin/_components/AdminTableIconActions";
import { CatalogBulkReceiptModal } from "@/app/admin/_components/stock/CatalogBulkReceiptModal";
import { CatalogItemReceiptModal } from "@/app/admin/_components/stock/CatalogItemReceiptModal";
import { CatalogUnitCost } from "@/app/admin/_components/stock/CatalogUnitCost";
import {
  CatalogStockKind,
  catalogStockEndpoints,
  type CatalogStockEndpoints,
  type CatalogStockProduct,
} from "@/app/admin/_components/stock/catalogStock";
import {
  DPI_PRESETS,
  MUG_DEFAULT_PRINT,
  cmToPx,
  type Dpi,
} from "@/lib/printDimensions";
import {
  formatAmountInput,
  parseAmountMdl,
  sanitizeMoneyInput,
} from "@/lib/money";
import { useMugProducts } from "@/lib/swr";
import type { GarmentPriceTier } from "@/lib/dtf/garmentPriceTiers";
import {
  draftsToTiers,
  sameTiers,
  tiersToDrafts,
  type TierDraft,
  type TierParseError,
} from "@/lib/stock/unified/garmentTiers";
import { StockTierEditor } from "@/app/admin/_components/stock/unified/StockTierEditor";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";

type Row = {
  id: string;
  sku: string;
  nameRo: string;
  nameRu: string;
  nameEn: string;
  stockQuantity: number;
  sellPrice: number | null;
  dealerPrice: number | null;
  /** Run-size prices; [] = one price («Розница») for any quantity. */
  priceTiers?: GarmentPriceTier[];
  purchaseCost: number | null;
  avgPurchaseCost: number | null;
  imageUrl: string | null;
  imagePublicUrl: string | null;
  bodyColorHex: string;
  handleColorHex: string;
  innerColorHex: string | null;
  rimColorHex: string | null;
  printWidthCm: number;
  printHeightCm: number;
  printDpi: number;
  has3dPreview: boolean;
  finish?: MugFinish;
  gradientColorHex?: string | null;
  gradientHeightPct?: number;
  bodyHeightCm?: number;
  topDiameterCm?: number;
  bottomDiameterCm?: number;
  handleStyle?: MugHandleStyle;
  /** Cork cup under the ceramic (cm); null = none. */
  corkBaseHeightCm?: number | null;
  baseRoundCm?: number | null;
  hasLid?: boolean;
  /** Own print methods; [] = sublimation (the category's). */
  printMethods: string[];
  /** UV mug printed with a UV-DTF sticker. */
  uvDtf?: boolean;
  isActive: boolean;
  sortOrder: number;
  internalNotes: string | null;
  /** Unified stock item id (photos / description). */
  itemId?: string;
  updatedAt: string;
};

type AdminMugCatalogStrings = Pick<
  TranslationDictionary["admin"],
  | "printDimensions"
  | "stockSections"
  | "mugCatalogAdd"
  | "mugCatalogSearchPlaceholder"
  | "mugCatalogSearchEmpty"
  | "mugCatalogBadgeActive"
  | "mugCatalogBadgeInactive"
  | "mugCatalogColSku"
  | "mugCatalogColNameRo"
  | "mugCatalogColNameRu"
  | "mugCatalogColNameEn"
  | "mugCatalogNamesSection"
  | "mugCatalogColPhoto"
  | "mugCatalogColStock"
  | "mugCatalogPhotoDrop"
  | "mugCatalogSkuTaken"
  | "mugCatalogPrintSizeTurned"
  | "mugCatalogPrintSizeSwap"
  | "mugCatalogColBody"
  | "mugCatalogColHandle"
  | "mugCatalogColInner"
  | "mugCatalogColRim"
  | "mugCatalogSurfaceSection"
  | "mugCatalogFinish"
  | "mugCatalogFinishGlossy"
  | "mugCatalogFinishMatte"
  | "mugCatalogFinishMetallic"
  | "mugCatalogFinishGlitter"
  | "mugCatalogFinishMarble"
  | "mugCatalogGradient"
  | "mugCatalogGradientHint"
  | "mugCatalogGradientHeight"
  | "mugCatalogPreview3d"
  | "mugCatalogShapeSection"
  | "mugCatalogAutofillTitle"
  | "mugCatalogAutofillHint"
  | "mugCatalogAutofillButton"
  | "mugCatalogAutofillDone"
  | "mugCatalogAutofillError"
  | "mugCatalogAutofillNoteSupplierSize"
  | "mugCatalogAutofillNoteSupplierColor"
  | "mugCatalogAutofillNoteNameColor"
  | "mugCatalogAutofillNoteNoColor"
  | "mugCatalogAutofillNoteSpoon"
  | "mugCatalogAutofillNoteMarble"
  | "mugCatalogAutofillNoteDecor"
  | "mugCatalogShapeHint"
  | "mugCatalogShapePresetStd330"
  | "mugCatalogShapePresetTall450"
  | "mugCatalogShapePresetConical"
  | "mugCatalogShapePresetEnamel"
  | "mugCatalogShapePresetTumbler"
  | "mugCatalogBodyHeight"
  | "mugCatalogTopDiameter"
  | "mugCatalogBottomDiameter"
  | "mugCatalogCorkHeight"
  | "mugCatalogCorkHint"
  | "mugCatalogBaseRound"
  | "mugCatalogBaseRoundHint"
  | "mugCatalogHasLid"
  | "mugCatalogHandle"
  | "mugCatalogHandleClassic"
  | "mugCatalogHandleHeart"
  | "mugCatalogHandleNone"
  | "mugCatalogColorsSection"
  | "mugCatalogColActive"
  | "mugCatalogColSellPrice"
  | "mugCatalogFieldPurchaseCost"
  | "mugCatalogColDealerPrice"
  | "mugCatalogTiersTitle"
  | "mugCatalogTiersHint"
  | "mugCatalogTiersEmpty"
  | "mugCatalogSellFromTiers"
  | "mugCatalogTiersErrorInvalid"
  | "mugCatalogTiersErrorDuplicate"
  | "mugCatalogTiersErrorNeedSingle"
  | "mugCatalogTiersErrorTooMany"
  | "mugCatalogOpenEdit"
  | "mugCatalogCopy"
  | "mugCatalogDelete"
  | "mugCatalogDeleteConfirmTitle"
  | "mugCatalogDeleteConfirmDescription"
  | "mugCatalogDeleteBlockedTitle"
  | "mugCatalogDeleteBlockedDescription"
  | "mugCatalogDeleteDeactivateInstead"
  | "mugCatalogDeleteFailed"
  | "mugCatalogColActions"
  | "mugCatalogModalAddTitle"
  | "mugCatalogModalEditTitle"
  | "mugCatalogCancel"
  | "mugCatalogInternalNotes"
  | "mugCatalogSave"
  | "orderStockInsufficient"
  | "mugCatalogReceiptOpen"
  | "catalogStockReceiptBtn"
>;


const catalogMetricIconCls = "h-3.5 w-3.5 shrink-0 text-gray-500";

const STOCK_ENDPOINTS: CatalogStockEndpoints = catalogStockEndpoints(CatalogStockKind.Mug);

function toStockProduct(r: Row): CatalogStockProduct {
  return {
    id: r.id,
    sku: r.sku,
    name: r.nameRo,
    stockQuantity: r.stockQuantity,
    avgPurchaseCost: r.avgPurchaseCost,
    purchaseCost: r.purchaseCost,
  };
}

/** List cell: «120 / от 2 — 90 / от 10 — 70» for a tiered mug, else «Розница». */
function sellPriceCell(r: Row, fromWord: string): string {
  const tiers: GarmentPriceTier[] = r.priceTiers ?? [];
  if (tiers.length < 2) {
    const single: number | null = tiers[0]?.priceMdl ?? r.sellPrice;
    return single == null ? "—" : formatAmountInput(single);
  }
  return tiers
    .map((tier) =>
      tier.minQty === 1
        ? formatAmountInput(tier.priceMdl)
        : `${fromWord} ${tier.minQty} — ${formatAmountInput(tier.priceMdl)}`,
    )
    .join(" / ");
}

function rowMatchesSearch(r: Row, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return (
    r.sku.toLowerCase().includes(s) ||
    r.nameRo.toLowerCase().includes(s) ||
    r.nameRu.toLowerCase().includes(s) ||
    r.nameEn.toLowerCase().includes(s)
  );
}

export default function MugCatalogPageClient() {
  const { t } = useLanguageStore();
  const { items: rawItems, error: loadError, isLoading: loading, mutate } = useMugProducts();
  const [localItems, setLocalItems] = useState<Row[] | null>(null);
  const items = localItems ?? (rawItems as Row[]);
  const setItems = useCallback((updater: (prev: Row[]) => Row[]) => {
    setLocalItems((prev) => updater(prev ?? (rawItems as Row[])));
  }, [rawItems]);
  const [error, setError] = useState<string | null>(null);
  const swrError = loadError ? (loadError instanceof Error ? loadError.message : "Failed to load") : null;
  const [savingId, setSavingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { mode: "add" } | { mode: "edit"; row: Row }>(null);
  const [search, setSearch] = useState("");
  const [bulkReceiptOpen, setBulkReceiptOpen] = useState<boolean>(false);
  const [receiptRow, setReceiptRow] = useState<Row | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const [blockedDelete, setBlockedDelete] = useState<Row | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const shop = useShopListingStates("mugs");
  const filteredItems = items.filter((r) => rowMatchesSearch(r, search) && shop.matches(r.itemId));

  const load = useCallback(() => { setLocalItems(null); mutate(); }, [mutate]);

  async function uploadFile(file: File): Promise<string> {
    const urlRes = await fetch("/api/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || "image/jpeg",
        fileSize: file.size,
        scope: "mugCatalog",
      }),
    });
    if (!urlRes.ok) throw new Error("upload_url");
    const { uploadUrl, fileKey } = await urlRes.json();
    const up = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    if (!up.ok) throw new Error("upload_put");
    return fileKey as string;
  }

  async function persistPayload(
    body: Record<string, unknown>,
    mode: "add" | "edit",
    id?: string,
  ) {
    const url = mode === "add" ? "/api/admin/mug-products" : `/api/admin/mug-products/${id}`;
    const res = await fetch(url, {
      method: mode === "add" ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const errJson = (await res.json().catch(() => ({}))) as {
      error?: string;
      hint?: string;
      prismaMessage?: string;
    };
    if (!res.ok) {
      if (errJson.error === "sku_taken") throw new Error("sku_taken");
      if (errJson.error === "print_size_turned") throw new Error(t.admin.mugCatalogPrintSizeTurned);
      if (errJson.error === "database_schema_outdated" && errJson.hint) {
        throw new Error(errJson.hint);
      }
      if (errJson.error === "prisma_client_stale" && errJson.hint) {
        throw new Error(errJson.hint);
      }
      if (errJson.error === "prisma_validation_failed" && errJson.hint) {
        const detail = errJson.prismaMessage ?? "";
        throw new Error(detail ? `${errJson.hint}\n\n${detail}` : errJson.hint);
      }
      throw new Error(errJson.error ?? "save_failed");
    }
    await load();
  }

  async function toggleActive(row: Row) {
    if (togglingId || savingId) return;
    const nextActive = !row.isActive;
    setTogglingId(row.id);
    setError(null);
    setItems((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, isActive: nextActive } : r)),
    );
    try {
      const res = await fetch(`/api/admin/mug-products/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error ?? "toggle_failed");
      }
      const data = (await res.json().catch(() => ({}))) as { item?: Row };
      if (data.item) {
        const updated = data.item;
        setItems((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      }
    } catch (e) {
      setItems((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, isActive: row.isActive } : r)),
      );
      setError(e instanceof Error ? e.message : "toggle_failed");
    } finally {
      setTogglingId(null);
      shop.reload();
    }
  }

  async function confirmDeleteRow(row: Row) {
    if (deleteBusy || savingId) return;
    setDeleteBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/mug-products/${row.id}`, {
        method: "DELETE",
      });
      if (res.status === 409) {
        setPendingDelete(null);
        setBlockedDelete(row);
        return;
      }
      if (!res.ok) {
        throw new Error(t.admin.mugCatalogDeleteFailed);
      }
      setPendingDelete(null);
      setItems((prev) => prev.filter((r) => r.id !== row.id));
      void mutate();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.admin.mugCatalogDeleteFailed);
      setPendingDelete(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function deactivateBlockedRow(row: Row) {
    setBlockedDelete(null);
    if (row.isActive) {
      await toggleActive(row);
    }
  }

  async function copyRow(sourceId: string) {
    setSavingId(`copy:${sourceId}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/mug-products/${sourceId}/duplicate`, {
        method: "POST",
      });
      const errJson = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(errJson.error ?? "copy_failed");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "copy_failed");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 py-6">
      <Link
        href="/admin/stock"
        className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.admin.backToStockHub}
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <h1 className="shrink-0 text-2xl font-bold tracking-tight text-gray-900">
            {t.admin.stockSections.mugs.title}
          </h1>
          <div className="relative w-full min-w-0 sm:max-w-sm sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              aria-hidden
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.admin.mugCatalogSearchPlaceholder}
              className="h-10 w-full pl-9 pr-3"
              autoComplete="off"
              aria-label={t.admin.mugCatalogSearchPlaceholder}
            />
          </div>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => setBulkReceiptOpen(true)}
          >
            <PackagePlus className="h-4 w-4" />
            {t.admin.mugCatalogReceiptOpen}
          </Button>
          <Button type="button" size="sm" className="shrink-0" onClick={() => setModal({ mode: "add" })}>
            <Plus className="h-4 w-4" />
            {t.admin.mugCatalogAdd}
          </Button>
        </div>
      </div>

      <ShopListFilterBar states={shop} className="mb-4" />

      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-20 text-gray-400">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      ) : (
        <>
          {items.length === 0 && (
            <p className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              —
            </p>
          )}
          {items.length > 0 && filteredItems.length === 0 && (
            <p className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              {search.trim() ? t.admin.mugCatalogSearchEmpty : t.shopListing.filterEmpty}
            </p>
          )}
          {filteredItems.length > 0 && (
            <>
              <div className="grid gap-3 lg:hidden">
                {filteredItems.map((r) => (
                  <article
                    key={`card-${r.id}-${r.updatedAt}`}
                    className={cn(
                      "rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:bg-amber-50/40",
                      savingId === null && "cursor-pointer",
                    )}
                    onClick={() => {
                      if (savingId !== null) return;
                      setModal({ mode: "edit", row: r });
                    }}
                  >
                    <div className="flex gap-3">
                      <div className="shrink-0">
                        {r.imagePublicUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={r.imagePublicUrl}
                            alt=""
                            className="h-14 w-14 object-cover rounded-lg border border-gray-200"
                          />
                        ) : (
                          <div className="h-14 w-14 rounded-lg bg-gray-100 border border-gray-200" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <p className="font-mono text-xs text-gray-900">{r.sku}</p>
                        <p className="text-xs text-gray-900 leading-snug">{r.nameRo}<ShopListBadge states={shop} itemId={r.itemId} /></p>
                        <p className="text-[10px] text-gray-400 leading-snug">{r.nameRu}</p>
                        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] tabular-nums sm:grid-cols-4">
                          <div>
                            <dt className="font-medium text-gray-500">
                              <span className="inline-flex items-center gap-1.5">
                                <Package className={catalogMetricIconCls} aria-hidden />
                                {t.admin.mugCatalogColStock}
                              </span>
                            </dt>
                            <dd className="text-gray-900">{r.stockQuantity}</dd>
                          </div>
                          <div>
                            <dt className="font-medium text-gray-500">
                              <span className="inline-flex items-center gap-1.5">
                                <CircleDollarSign className={catalogMetricIconCls} aria-hidden />
                                {t.admin.catalogStockAvgCost}
                              </span>
                            </dt>
                            <dd className="text-gray-900">
                              <CatalogUnitCost avgPurchaseCost={r.avgPurchaseCost} purchaseCost={r.purchaseCost} />
                            </dd>
                          </div>
                          <div>
                            <dt className="font-medium text-gray-500">
                              <span className="inline-flex items-center gap-1.5">
                                <Store className={catalogMetricIconCls} aria-hidden />
                                {t.admin.mugCatalogColSellPrice}
                              </span>
                            </dt>
                            <dd className="text-gray-900">
                              {sellPriceCell(r, t.stock.tierFrom)}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-medium text-gray-500">
                              <span className="inline-flex items-center gap-1.5">
                                <Handshake className={catalogMetricIconCls} aria-hidden />
                                {t.admin.mugCatalogColDealerPrice}
                              </span>
                            </dt>
                            <dd className="text-gray-900">
                              {r.dealerPrice == null
                                ? "—"
                                : formatAmountInput(r.dealerPrice)}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>
                    <div
                      className="mt-3 flex flex-col gap-3 border-t border-gray-100 pt-3 sm:flex-row sm:items-center sm:justify-between"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ActiveToggle
                        isActive={r.isActive}
                        busy={togglingId === r.id}
                        disabled={savingId !== null || (togglingId !== null && togglingId !== r.id)}
                        activeLabel={t.admin.mugCatalogBadgeActive}
                        inactiveLabel={t.admin.mugCatalogBadgeInactive}
                        onToggle={() => void toggleActive(r)}
                      />
                      <AdminTableIconActions
                        aria-label={t.admin.mugCatalogColActions}
                        className="flex-wrap justify-end sm:justify-start"
                      >
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={adminTableOutlineLabeledButtonClass}
                          title={t.admin.catalogStockReceiptBtn}
                          aria-label={t.admin.catalogStockReceiptBtn}
                          disabled={savingId !== null}
                          onClick={() => setReceiptRow(r)}
                        >
                          <PackagePlus className="h-3.5 w-3.5 shrink-0" />
                          <span>{t.admin.catalogStockReceiptBtn}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={adminTableOutlineLabeledButtonClass}
                          title={t.admin.mugCatalogCopy}
                          aria-label={t.admin.mugCatalogCopy}
                          disabled={savingId !== null}
                          onClick={() => void copyRow(r.id)}
                        >
                          {savingId === `copy:${r.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{t.admin.mugCatalogCopy}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={adminTableOutlineIconButtonClass}
                          title={t.admin.mugCatalogOpenEdit}
                          aria-label={t.admin.mugCatalogOpenEdit}
                          disabled={savingId !== null || deleteBusy}
                          onClick={() => setModal({ mode: "edit", row: r })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            adminTableOutlineIconButtonClass,
                            "border-red-100 text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700",
                          )}
                          title={t.admin.mugCatalogDelete}
                          aria-label={t.admin.mugCatalogDelete}
                          disabled={savingId !== null || deleteBusy}
                          onClick={() => setPendingDelete(r)}
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        </Button>
                      </AdminTableIconActions>
                    </div>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm lg:block">
                <table className="w-full min-w-[1248px] table-fixed border-collapse text-sm">
                  <colgroup>
                    <col className="w-[76px]" />
                    <col className="w-[132px]" />
                    <col />
                    <col className="w-[88px]" />
                    {/* Wide enough for the Russian "Себестоимость" header. */}
                    <col className="w-[160px]" />
                    <col className="w-[92px]" />
                    <col className="w-[92px]" />
                    <col className="w-[128px]" />
                    <col className="w-[300px]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
                      <th className="p-3">{t.admin.mugCatalogColPhoto}</th>
                      <th className="p-3">{t.admin.mugCatalogColSku}</th>
                      <th className="p-3">{t.admin.mugCatalogColNameRo}</th>
                      <th className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Package className={catalogMetricIconCls} aria-hidden />
                          {t.admin.mugCatalogColStock}
                        </span>
                      </th>
                      <th className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          <CircleDollarSign className={catalogMetricIconCls} aria-hidden />
                          {t.admin.catalogStockAvgCost}
                        </span>
                      </th>
                      <th className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Store className={catalogMetricIconCls} aria-hidden />
                          {t.admin.mugCatalogColSellPrice}
                        </span>
                      </th>
                      <th className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Handshake className={catalogMetricIconCls} aria-hidden />
                          {t.admin.mugCatalogColDealerPrice}
                        </span>
                      </th>
                      <th className="p-3 text-center">{t.admin.mugCatalogColActive}</th>
                      <th className="p-3 text-center text-gray-600">{t.admin.mugCatalogColActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((r) => (
                      <tr
                        key={`${r.id}-${r.updatedAt}`}
                        className={cn(
                          "border-b border-gray-100 align-middle transition-colors hover:bg-amber-50/40",
                          savingId === null && "cursor-pointer",
                        )}
                        onClick={() => {
                          if (savingId !== null) return;
                          setModal({ mode: "edit", row: r });
                        }}
                      >
                        <td className="p-2">
                          {r.imagePublicUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={r.imagePublicUrl}
                              alt=""
                              className="h-12 w-12 rounded-lg border border-gray-200 object-cover"
                            />
                          ) : (
                            <div className="h-12 w-12 rounded-lg border border-gray-200 bg-gray-100" />
                          )}
                        </td>
                        <td className="p-2 font-mono text-xs">{r.sku}</td>
                        <td className="p-2">
                          <p className="line-clamp-2 text-xs leading-snug text-gray-900">{r.nameRo}</p>
                          <p className="mt-0.5 line-clamp-1 text-[10px] text-gray-400">{r.nameRu}</p>
                          <ShopListBadge states={shop} itemId={r.itemId} block />
                        </td>
                        <td className="p-2 tabular-nums">{r.stockQuantity}</td>
                        <td className="p-2 tabular-nums text-xs">
                          <CatalogUnitCost avgPurchaseCost={r.avgPurchaseCost} purchaseCost={r.purchaseCost} />
                        </td>
                        <td className="p-2 tabular-nums text-xs">
                          {sellPriceCell(r, t.stock.tierFrom)}
                        </td>
                        <td className="p-2 tabular-nums text-xs">
                          {r.dealerPrice == null
                            ? "—"
                            : formatAmountInput(r.dealerPrice)}
                        </td>
                        <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <ActiveToggle
                            isActive={r.isActive}
                            busy={togglingId === r.id}
                            disabled={savingId !== null || (togglingId !== null && togglingId !== r.id)}
                            activeLabel={t.admin.mugCatalogBadgeActive}
                            inactiveLabel={t.admin.mugCatalogBadgeInactive}
                            onToggle={() => void toggleActive(r)}
                          />
                        </td>
                        <td className="p-2 align-middle text-center" onClick={(e) => e.stopPropagation()}>
                          <AdminTableIconActions aria-label={t.admin.mugCatalogColActions}>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className={adminTableOutlineLabeledButtonClass}
                              title={t.admin.catalogStockReceiptBtn}
                              aria-label={t.admin.catalogStockReceiptBtn}
                              disabled={savingId !== null}
                              onClick={() => setReceiptRow(r)}
                            >
                              <PackagePlus className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden sm:inline">{t.admin.catalogStockReceiptBtn}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className={adminTableOutlineLabeledButtonClass}
                              title={t.admin.mugCatalogCopy}
                              aria-label={t.admin.mugCatalogCopy}
                              disabled={savingId !== null}
                              onClick={() => void copyRow(r.id)}
                            >
                              {savingId === `copy:${r.id}` ? (
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                              ) : (
                                <Copy className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span className="hidden sm:inline">{t.admin.mugCatalogCopy}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className={adminTableOutlineIconButtonClass}
                              title={t.admin.mugCatalogOpenEdit}
                              aria-label={t.admin.mugCatalogOpenEdit}
                              disabled={savingId !== null || deleteBusy}
                              onClick={() => setModal({ mode: "edit", row: r })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className={cn(
                                adminTableOutlineIconButtonClass,
                                "border-red-100 text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700",
                              )}
                              title={t.admin.mugCatalogDelete}
                              aria-label={t.admin.mugCatalogDelete}
                              disabled={savingId !== null || deleteBusy}
                              onClick={() => setPendingDelete(r)}
                            >
                              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            </Button>
                          </AdminTableIconActions>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      <AdminConfirmDialog
        open={pendingDelete != null}
        title={t.admin.mugCatalogDeleteConfirmTitle}
        description={
          pendingDelete != null
            ? t.admin.mugCatalogDeleteConfirmDescription(
                pendingDelete.nameRu || pendingDelete.nameRo || pendingDelete.sku,
              )
            : ""
        }
        confirmLabel={t.admin.mugCatalogDelete}
        cancelLabel={t.admin.mugCatalogCancel}
        busy={deleteBusy}
        onClose={() => {
          if (!deleteBusy) setPendingDelete(null);
        }}
        onConfirm={() => {
          if (pendingDelete) void confirmDeleteRow(pendingDelete);
        }}
      />

      <AdminConfirmDialog
        open={blockedDelete != null}
        title={t.admin.mugCatalogDeleteBlockedTitle}
        description={t.admin.mugCatalogDeleteBlockedDescription}
        confirmLabel={t.admin.mugCatalogDeleteDeactivateInstead}
        cancelLabel={t.admin.mugCatalogCancel}
        confirmVariant="default"
        busy={togglingId != null}
        onClose={() => setBlockedDelete(null)}
        onConfirm={() => {
          if (blockedDelete) void deactivateBlockedRow(blockedDelete);
        }}
      />

      {modal ? (
        <MugCatalogEditModal
          key={modal.mode === "edit" ? modal.row.id : "add"}
          mode={modal.mode}
          initialRow={modal.mode === "edit" ? modal.row : null}
          t={t.admin}
          stockStrings={t.stock}
          busy={savingId !== null}
          uploadFile={uploadFile}
          onClose={() => !savingId && setModal(null)}
          onSave={async (payload, afterSave) => {
            setSavingId(modal.mode === "edit" ? modal.row.id : "new");
            setError(null);
            try {
              await persistPayload(payload, modal.mode, modal.mode === "edit" ? modal.row.id : undefined);
              const listed: boolean = await afterSave();
              shop.reload();
              if (!listed) return;
              setModal(null);
            } catch (e) {
              if (e instanceof Error && e.message === "sku_taken") {
                setError(t.admin.mugCatalogSkuTaken);
              } else {
                setError(e instanceof Error ? e.message : "save_failed");
              }
            } finally {
              setSavingId(null);
            }
          }}
        />
      ) : null}

      {bulkReceiptOpen ? (
        <CatalogBulkReceiptModal
          products={items.map(toStockProduct)}
          endpoints={STOCK_ENDPOINTS}
          onClose={() => setBulkReceiptOpen(false)}
          onSaved={load}
        />
      ) : null}

      {receiptRow ? (
        <CatalogItemReceiptModal
          key={receiptRow.id}
          product={toStockProduct(items.find((r) => r.id === receiptRow.id) ?? receiptRow)}
          endpoints={STOCK_ENDPOINTS}
          onClose={() => setReceiptRow(null)}
          onSaved={load}
        />
      ) : null}

    </main>
  );
}

type ModalPayload = Record<string, unknown>;

const Mug3DPreview = dynamic(
  () => import("@/app/mug/_components/Mug3DPreview").then((m) => m.Mug3DPreview),
  { ssr: false },
);

function MugCatalogEditModal({
  mode,
  initialRow,
  t,
  stockStrings,
  busy,
  uploadFile,
  onClose,
  onSave,
}: {
  mode: "add" | "edit";
  initialRow: Row | null;
  t: AdminMugCatalogStrings;
  stockStrings: TranslationDictionary["stock"];
  busy: boolean;
  uploadFile: (f: File) => Promise<string>;
  onClose: () => void;
  /** `afterSave` saves the «На сайте» section; false keeps the window open. */
  onSave: (payload: ModalPayload, afterSave: () => Promise<boolean>) => Promise<void>;
}) {
  useBodyScrollLock();
  const shopListingRef = useRef<ShopListingHandle>(null);
  /** Photos saved in the media section below (null = as loaded). */
  const [mediaPhotos, setMediaPhotos] = useState<number | null>(null);
  const [sku, setSku] = useState(initialRow?.sku ?? "");
  const [nameRo, setNameRo] = useState(initialRow?.nameRo ?? "");
  const [nameRu, setNameRu] = useState(initialRow?.nameRu ?? "");
  const [nameEn, setNameEn] = useState(initialRow?.nameEn ?? "");
  const [stock, setStock] = useState(initialRow?.stockQuantity ?? 0);
  const [sellStr, setSellStr] = useState(
    formatAmountInput(initialRow?.sellPrice ?? null),
  );
  // Run-size prices; while they exist «Розница» is their «от 1» row (read-only field).
  const [tierRows, setTierRows] = useState<TierDraft[]>(() => tiersToDrafts(initialRow?.priceTiers));
  const [tierError, setTierError] = useState<string | null>(null);
  const hasTierRows: boolean = tierRows.some((r) => r.minQty.trim() !== "" || r.priceMdl.trim() !== "");
  const tierSingleStr: string = tierRows.find((r) => r.minQty.trim() === "1")?.priceMdl ?? "";

  function changeTierRows(next: TierDraft[]): void {
    setTierError(null);
    const nextHas: boolean = next.some((r) => r.minQty.trim() !== "" || r.priceMdl.trim() !== "");
    if (!hasTierRows && next.length === 1 && next[0]!.minQty === "1" && next[0]!.priceMdl === "") {
      // First step starts at the current retail price.
      setTierRows([{ minQty: "1", priceMdl: sellStr }]);
      return;
    }
    if (hasTierRows && !nextHas && tierSingleStr) setSellStr(tierSingleStr);
    setTierRows(next);
  }

  const tierErrorText: Record<TierParseError, string> = {
    invalid: t.mugCatalogTiersErrorInvalid,
    duplicate_qty: t.mugCatalogTiersErrorDuplicate,
    need_single_piece: t.mugCatalogTiersErrorNeedSingle,
    too_many: t.mugCatalogTiersErrorTooMany,
  };
  const [dealerStr, setDealerStr] = useState(
    formatAmountInput(initialRow?.dealerPrice ?? null),
  );
  const [purchaseStr, setPurchaseStr] = useState(
    formatAmountInput(initialRow?.purchaseCost ?? null),
  );
  const [body, setBody] = useState(initialRow?.bodyColorHex ?? "#f5f5f0");
  const [handle, setHandle] = useState(initialRow?.handleColorHex ?? "#a8a29e");
  const [inner, setInner] = useState(
    () => initialRow?.innerColorHex ?? initialRow?.bodyColorHex ?? "#f5f5f0",
  );
  const [rim, setRim] = useState(
    () => initialRow?.rimColorHex ?? initialRow?.bodyColorHex ?? "#f5f5f0",
  );
  // Print parameters: kept as strings while typing so mid-edit values like "21." don't snap.
  const [widthCmStr, setWidthCmStr] = useState(
    String(initialRow?.printWidthCm ?? MUG_DEFAULT_PRINT.widthCm),
  );
  const [heightCmStr, setHeightCmStr] = useState(
    String(initialRow?.printHeightCm ?? MUG_DEFAULT_PRINT.heightCm),
  );
  const [dpi, setDpi] = useState<Dpi>(
    (initialRow?.printDpi ?? MUG_DEFAULT_PRINT.dpi) as Dpi,
  );
  const [has3dPreview, setHas3dPreview] = useState<boolean>(
    initialRow?.has3dPreview ?? true,
  );
  const [finish, setFinish] = useState<MugFinish>(
    initialRow?.finish ?? MUG_SURFACE_DEFAULTS.finish,
  );
  const [gradientOn, setGradientOn] = useState<boolean>(initialRow?.gradientColorHex != null);
  const [gradientColor, setGradientColor] = useState<string>(
    initialRow?.gradientColorHex ?? "#c0392b",
  );
  const [gradientHeightPct, setGradientHeightPct] = useState<number>(
    initialRow?.gradientHeightPct ?? MUG_SURFACE_DEFAULTS.gradientHeightPct,
  );
  const surface: MugSurface = useMemo(
    () => ({
      finish,
      gradientColorHex: gradientOn ? gradientColor : null,
      gradientHeightPct,
    }),
    [finish, gradientOn, gradientColor, gradientHeightPct],
  );
  // Shape sizes kept as strings while typing (like the print size fields).
  const [bodyHeightStr, setBodyHeightStr] = useState(
    String(initialRow?.bodyHeightCm ?? MUG_SHAPE_DEFAULTS.bodyHeightCm),
  );
  const [topDiameterStr, setTopDiameterStr] = useState(
    String(initialRow?.topDiameterCm ?? MUG_SHAPE_DEFAULTS.topDiameterCm),
  );
  const [bottomDiameterStr, setBottomDiameterStr] = useState(
    String(initialRow?.bottomDiameterCm ?? MUG_SHAPE_DEFAULTS.bottomDiameterCm),
  );
  const [handleStyle, setHandleStyle] = useState<MugHandleStyle>(
    initialRow?.handleStyle ?? MUG_SHAPE_DEFAULTS.handleStyle,
  );
  const [corkHeightStr, setCorkHeightStr] = useState(initialRow?.corkBaseHeightCm ? String(initialRow.corkBaseHeightCm) : "");
  const [baseRoundStr, setBaseRoundStr] = useState(initialRow?.baseRoundCm ? String(initialRow.baseRoundCm) : "");
  const [hasLid, setHasLid] = useState<boolean>(initialRow?.hasLid === true);
  const shape: MugShape = useMemo(() => {
    const num = (v: string) => Number.parseFloat(v.trim().replace(",", "."));
    return parseMugShape({
      bodyHeightCm: num(bodyHeightStr),
      topDiameterCm: num(topDiameterStr),
      bottomDiameterCm: num(bottomDiameterStr),
      handleStyle,
      corkBaseHeightCm: num(corkHeightStr),
      baseRoundCm: num(baseRoundStr),
      hasLid,
    });
  }, [bodyHeightStr, topDiameterStr, bottomDiameterStr, handleStyle, corkHeightStr, baseRoundStr, hasLid]);
  /** Presets and autofill leave cork, base rounding and lid as they are: neither knows about them. */
  function applyShapePreset(p: MugShape) {
    setBodyHeightStr(String(p.bodyHeightCm));
    setTopDiameterStr(String(p.topDiameterCm));
    setBottomDiameterStr(String(p.bottomDiameterCm));
    setHandleStyle(p.handleStyle);
  }
  const presetLabel: Record<MugShapePresetKey, string> = {
    std330: t.mugCatalogShapePresetStd330,
    tall450: t.mugCatalogShapePresetTall450,
    conical: t.mugCatalogShapePresetConical,
    enamel: t.mugCatalogShapePresetEnamel,
    tumbler: t.mugCatalogShapePresetTumbler,
  };
  const handleLabel: Record<MugHandleStyle, string> = {
    classic: t.mugCatalogHandleClassic,
    heart: t.mugCatalogHandleHeart,
    none: t.mugCatalogHandleNone,
  };
  const [autofillBusy, setAutofillBusy] = useState(false);
  const [autofillNotes, setAutofillNotes] = useState<MugAutofillNote[] | null>(null);
  const [autofillError, setAutofillError] = useState(false);
  const autofillNoteLabel: Record<MugAutofillNote, string> = {
    supplier_size: t.mugCatalogAutofillNoteSupplierSize,
    supplier_color: t.mugCatalogAutofillNoteSupplierColor,
    name_color: t.mugCatalogAutofillNoteNameColor,
    no_color: t.mugCatalogAutofillNoteNoColor,
    spoon: t.mugCatalogAutofillNoteSpoon,
    marble: t.mugCatalogAutofillNoteMarble,
    decor: t.mugCatalogAutofillNoteDecor,
  };
  /** Fills colours, finish and shape from the supplier catalog and the names; nothing is saved. */
  async function runAutofill() {
    setAutofillBusy(true);
    setAutofillError(false);
    try {
      const res = await fetch("/api/admin/mug-products/autofill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: initialRow?.id, sku, nameRo, nameRu, nameEn }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { fields: MugAutofillFields; notes: MugAutofillNote[] };
      const f = data.fields;
      setBody(f.bodyColorHex);
      setHandle(f.handleColorHex);
      setInner(f.innerColorHex ?? f.bodyColorHex);
      setRim(f.rimColorHex ?? f.bodyColorHex);
      setFinish(f.finish);
      setGradientOn(f.gradientColorHex != null);
      if (f.gradientColorHex) setGradientColor(f.gradientColorHex);
      setGradientHeightPct(f.gradientHeightPct);
      applyShapePreset(f);
      setHas3dPreview(true);
      setAutofillNotes(data.notes);
    } catch {
      setAutofillError(true);
      setAutofillNotes(null);
    } finally {
      setAutofillBusy(false);
    }
  }
  const finishLabel: Record<MugFinish, string> = {
    glossy: t.mugCatalogFinishGlossy,
    matte: t.mugCatalogFinishMatte,
    metallic: t.mugCatalogFinishMetallic,
    glitter: t.mugCatalogFinishGlitter,
    marble: t.mugCatalogFinishMarble,
  };
  const [printChoice, setPrintChoice] = useState<"sublimation" | "uv" | "uv_dtf" | "both">(() => {
    const m: string[] = initialRow?.printMethods ?? [];
    if (m.length === 0 || (m.length === 1 && m[0] === "sublimation")) return "sublimation";
    if (m.includes("sublimation")) return "both";
    return initialRow?.uvDtf ? "uv_dtf" : "uv";
  });
  const [active, setActive] = useState(initialRow?.isActive ?? true);
  const [notes, setNotes] = useState(initialRow?.internalNotes ?? "");
  const [preview, setPreview] = useState<string | null>(initialRow?.imagePublicUrl ?? null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  /**
   * Parse a per-tier MDL price from the catalog modal. Returns `null`
   * for empty/invalid input, otherwise a non-negative number rounded
   * to 2 decimals (so `1.5 lei` round-trips as `1.5`, `1,50 lei` as
   * `1.5`, and `1.234 lei` is rejected by the server-side Zod check
   * — kept defensive on the client too).
   */
  function parseOptionalPrice(s: string): number | null {
    return parseAmountMdl(s);
  }

  function parsePositiveCm(s: string, fallback: number): number {
    const n = Number.parseFloat(s.trim().replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : fallback;
  }

  const widthCmNum = parsePositiveCm(widthCmStr, MUG_DEFAULT_PRINT.widthCm);
  const heightCmNum = parsePositiveCm(heightCmStr, MUG_DEFAULT_PRINT.heightCm);
  /** Typed the other way round (9.6 × 21): the server refuses it, so the form says it first. */
  const printSizeTurned: boolean = heightCmNum > widthCmNum;
  const previewPxW = cmToPx(widthCmNum, dpi);
  const previewPxH = cmToPx(heightCmNum, dpi);

  const printMethods: string[] =
    printChoice === "sublimation" ? [] : printChoice === "both" ? ["uv", "sublimation"] : ["uv"];
  // «На сайте» preview: the prices as typed.
  const liveTiers = draftsToTiers(tierRows);
  const livePrices: number[] = (liveTiers.ok ? (liveTiers.tiers ?? []) : []).map((tier) => tier.priceMdl);
  const liveSingle: number | null = hasTierRows
    ? ((liveTiers.ok ? liveTiers.tiers?.find((tier) => tier.minQty === 1)?.priceMdl : null) ?? null)
    : parseOptionalPrice(sellStr);

  async function submit() {
    if (!sku.trim() || !nameRo.trim() || !nameRu.trim() || !nameEn.trim()) return;
    if (printSizeTurned) return;
    const parsedTiers = draftsToTiers(tierRows);
    if (!parsedTiers.ok) {
      setTierError(tierErrorText[parsedTiers.error]);
      return;
    }
    if (parsedTiers.tiers?.some((tier) => tier.priceMdl <= 0)) {
      setTierError(t.mugCatalogTiersErrorInvalid);
      return;
    }
    const tiers: GarmentPriceTier[] = parsedTiers.tiers ?? [];
    if (shopListingRef.current && !shopListingRef.current.ready()) return;
    let newImageKey: string | undefined;
    if (pendingFile) {
      newImageKey = await uploadFile(pendingFile);
    }
    const payload: ModalPayload = {
      sku: sku.trim(),
      nameRo: nameRo.trim(),
      nameRu: nameRu.trim(),
      nameEn: nameEn.trim(),
      stockQuantity: stock,
      sellPrice: tiers.find((tier) => tier.minQty === 1)?.priceMdl ?? parseOptionalPrice(sellStr),
      dealerPrice: parseOptionalPrice(dealerStr),
      purchaseCost: parseOptionalPrice(purchaseStr),
      bodyColorHex: body,
      handleColorHex: handle,
      innerColorHex: inner,
      rimColorHex: rim,
      printWidthCm: widthCmNum,
      printHeightCm: heightCmNum,
      printDpi: dpi,
      has3dPreview,
      ...surface,
      ...shape,
      corkBaseHeightCm: shape.corkBaseHeightCm ?? null,
      baseRoundCm: shape.baseRoundCm ?? null,
      hasLid: shape.hasLid === true,
      printMethods,
      uvDtf: printChoice === "uv_dtf",
      isActive: active,
      internalNotes: notes.trim() || null,
    };
    if (newImageKey !== undefined) {
      payload.imageUrl = newImageKey;
    }
    // Sent only when changed: the server keeps «Розница» = «от 1» either way.
    if (mode === "add" ? tiers.length > 0 : !sameTiers(initialRow?.priceTiers ?? [], tiers)) {
      payload.priceTiers = tiers;
    }
    await onSave(payload, async () => (await shopListingRef.current?.save()) ?? true);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex max-h-[min(92vh,920px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-2xl ring-1 ring-black/5"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 sm:px-6 sm:py-5">
          <h2 className="text-lg font-bold tracking-tight text-gray-900 sm:text-xl">
            {mode === "add" ? t.mugCatalogModalAddTitle : t.mugCatalogModalEditTitle}
          </h2>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            disabled={busy}
            className="shrink-0 rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            aria-label={t.mugCatalogCancel}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
            {/* Sticky so the 3D preview stays visible while editing colours / shape below. */}
            <aside className="shrink-0 lg:sticky lg:top-0 lg:self-start lg:w-[min(100%,280px)]">
              <p className="mb-2 text-xs font-medium text-gray-500">{t.mugCatalogColPhoto}</p>
              <PhotoDropzone
                disabled={busy}
                publicUrl={preview}
                dropLabel={t.mugCatalogPhotoDrop}
                variant="panel"
                onPickFile={(f) => {
                  setPendingFile(f);
                  setPreview(URL.createObjectURL(f));
                }}
              />
              {has3dPreview && (
                <div className="mt-4">
                  <p className="mb-2 text-xs font-medium text-gray-500">{t.mugCatalogPreview3d}</p>
                  <Mug3DPreview
                    canvasElement={null}
                    bodyColorHex={body}
                    handleColorHex={handle}
                    innerColorHex={inner}
                    rimColorHex={rim}
                    surface={surface}
                    shape={shape}
                    print={{ widthCm: widthCmNum, heightCm: heightCmNum }}
                  />
                </div>
              )}
            </aside>

            <div className="min-w-0 flex-1 space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-4">
                  <label className="text-xs font-medium text-gray-600">{t.mugCatalogColSku}</label>
                  <Input
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="mt-1 font-mono"
                    disabled={busy}
                    autoComplete="off"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                    <Package className={catalogMetricIconCls} aria-hidden />
                    {t.mugCatalogColStock}
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={stock}
                    onChange={(e) => setStock(Number.parseInt(e.target.value, 10) || 0)}
                    className="mt-1"
                    disabled={busy}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                    <CircleDollarSign className={catalogMetricIconCls} aria-hidden />
                    {t.mugCatalogFieldPurchaseCost}
                  </label>
                  <Input
                    value={purchaseStr}
                    onChange={(e) =>
                      setPurchaseStr(
                        sanitizeMoneyInput(e.target.value, {
                          maxIntegerDigits: 8,
                        }),
                      )
                    }
                    inputMode="decimal"
                    className="mt-1"
                    placeholder="—"
                    disabled={busy}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                    <Store className={catalogMetricIconCls} aria-hidden />
                    {t.mugCatalogColSellPrice}
                  </label>
                  <Input
                    value={hasTierRows ? tierSingleStr : sellStr}
                    onChange={(e) =>
                      setSellStr(
                        sanitizeMoneyInput(e.target.value, {
                          maxIntegerDigits: 8,
                        }),
                      )
                    }
                    inputMode="decimal"
                    className="mt-1"
                    placeholder="—"
                    readOnly={hasTierRows}
                    title={hasTierRows ? t.mugCatalogSellFromTiers : undefined}
                    aria-describedby={hasTierRows ? "mug-sell-from-tiers" : undefined}
                    disabled={busy || hasTierRows}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                    <Handshake className={catalogMetricIconCls} aria-hidden />
                    {t.mugCatalogColDealerPrice}
                  </label>
                  <Input
                    value={dealerStr}
                    onChange={(e) =>
                      setDealerStr(
                        sanitizeMoneyInput(e.target.value, {
                          maxIntegerDigits: 8,
                        }),
                      )
                    }
                    inputMode="decimal"
                    className="mt-1"
                    placeholder="—"
                    disabled={busy}
                  />
                </div>
              </div>

              {hasTierRows ? (
                <p id="mug-sell-from-tiers" className="-mt-3 text-[11px] text-gray-500">
                  {t.mugCatalogColSellPrice}: {t.mugCatalogSellFromTiers}
                </p>
              ) : null}

              <div className="rounded-lg border border-amber-100 bg-amber-50/40 p-3">
                <p className="mb-2 text-[11px] text-gray-500">{t.mugCatalogTiersHint}</p>
                <StockTierEditor
                  title={t.mugCatalogTiersTitle}
                  hex={undefined}
                  rows={tierRows}
                  disabled={busy}
                  strings={stockStrings}
                  emptyText={t.mugCatalogTiersEmpty}
                  onChange={changeTierRows}
                />
                {tierError ? (
                  <p role="alert" className="mt-2 text-xs font-medium text-red-600">
                    {tierError}
                  </p>
                ) : null}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-gray-700">{t.mugCatalogNamesSection}</p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div>
                    <label className="text-[11px] font-medium text-gray-500">{t.mugCatalogColNameRo}</label>
                    <Input value={nameRo} onChange={(e) => setNameRo(e.target.value)} className="mt-1" disabled={busy} />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-gray-500">{t.mugCatalogColNameRu}</label>
                    <Input value={nameRu} onChange={(e) => setNameRu(e.target.value)} className="mt-1" disabled={busy} />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-gray-500">{t.mugCatalogColNameEn}</label>
                    <Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="mt-1" disabled={busy} />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-violet-100 bg-violet-50/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-800">{t.mugCatalogAutofillTitle}</p>
                    <p className="mt-0.5 text-[11px] text-gray-500">{t.mugCatalogAutofillHint}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void runAutofill()}
                    disabled={busy || autofillBusy || !(nameRu.trim() || nameRo.trim() || nameEn.trim())}
                    className="shrink-0 gap-1.5"
                  >
                    {autofillBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <Wand2 className="h-4 w-4" aria-hidden />
                    )}
                    {t.mugCatalogAutofillButton}
                  </Button>
                </div>
                {autofillError && (
                  <p className="mt-2 text-[11px] text-red-600" role="alert">
                    {t.mugCatalogAutofillError}
                  </p>
                )}
                {autofillNotes && (
                  <div className="mt-2 text-[11px] text-gray-600" role="status">
                    <p className="font-medium text-gray-700">{t.mugCatalogAutofillDone}</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {autofillNotes.map((n) => (
                        <li key={n}>{autofillNoteLabel[n]}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div
                className={cn(
                  "rounded-xl border border-gray-100 bg-gray-50/60 p-4 transition-opacity",
                  !has3dPreview && "opacity-60",
                )}
                aria-disabled={!has3dPreview}
              >
                <p className="mb-1 text-xs font-semibold text-gray-800">{t.mugCatalogColorsSection}</p>
                {!has3dPreview && (
                  <p className="mb-3 text-[11px] text-gray-500">
                    {t.printDimensions.colorsDisabledHint}
                  </p>
                )}
                <div className={cn("grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4", has3dPreview && "mt-2") }>
                  {(
                    [
                      [body, setBody, t.mugCatalogColBody],
                      [handle, setHandle, t.mugCatalogColHandle],
                      [inner, setInner, t.mugCatalogColInner],
                      [rim, setRim, t.mugCatalogColRim],
                    ] as const
                  ).map(([val, setVal, label]) => (
                    <div key={label} className="flex flex-col gap-1.5">
                      <label className="text-[11px] font-medium text-gray-600">{label}</label>
                      <div className="flex items-center gap-2">
                        <Input
                          type="color"
                          value={val}
                          onChange={(e) => setVal(e.target.value)}
                          className="h-11 w-14 shrink-0 cursor-pointer rounded-md border border-gray-200 p-1"
                          disabled={busy || !has3dPreview}
                          aria-label={label}
                        />
                        <span className="font-mono text-[11px] text-gray-500 tabular-nums">{val}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className={cn(
                  "rounded-xl border border-gray-100 bg-gray-50/60 p-4 transition-opacity",
                  !has3dPreview && "opacity-60",
                )}
                aria-disabled={!has3dPreview}
              >
                <p className="mb-3 text-xs font-semibold text-gray-800">{t.mugCatalogSurfaceSection}</p>
                <label className="text-[11px] font-medium text-gray-600">{t.mugCatalogFinish}</label>
                <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label={t.mugCatalogFinish}>
                  {MUG_FINISHES.map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={finish === f}
                      disabled={busy || !has3dPreview}
                      onClick={() => setFinish(f)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        finish === f
                          ? "border-gold bg-gold text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
                      )}
                    >
                      {finishLabel[f]}
                    </button>
                  ))}
                </div>

                <label className="mt-4 flex items-center gap-2 text-[11px] font-medium text-gray-600">
                  <input
                    type="checkbox"
                    checked={gradientOn}
                    onChange={(e) => setGradientOn(e.target.checked)}
                    disabled={busy || !has3dPreview}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  {t.mugCatalogGradient}
                </label>
                <p className="mt-1 text-[11px] text-gray-500">{t.mugCatalogGradientHint}</p>
                {gradientOn && (
                  <div className="mt-3 flex flex-wrap items-end gap-4">
                    <div className="flex items-center gap-2">
                      <Input
                        type="color"
                        value={gradientColor}
                        onChange={(e) => setGradientColor(e.target.value)}
                        className="h-11 w-14 shrink-0 cursor-pointer rounded-md border border-gray-200 p-1"
                        disabled={busy || !has3dPreview}
                        aria-label={t.mugCatalogGradient}
                      />
                      <span className="font-mono text-[11px] text-gray-500 tabular-nums">{gradientColor}</span>
                    </div>
                    <div className="min-w-[180px] flex-1">
                      <label className="text-[11px] font-medium text-gray-600">
                        {t.mugCatalogGradientHeight}: {gradientHeightPct}%
                      </label>
                      <input
                        type="range"
                        min={MUG_GRADIENT_HEIGHT_MIN}
                        max={MUG_GRADIENT_HEIGHT_MAX}
                        step={1}
                        value={gradientHeightPct}
                        onChange={(e) => setGradientHeightPct(Number(e.target.value))}
                        disabled={busy || !has3dPreview}
                        className="mt-1 w-full accent-[#c9ad3f]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div
                className={cn(
                  "rounded-xl border border-gray-100 bg-gray-50/60 p-4 transition-opacity",
                  !has3dPreview && "opacity-60",
                )}
                aria-disabled={!has3dPreview}
              >
                <p className="mb-1 text-xs font-semibold text-gray-800">{t.mugCatalogShapeSection}</p>
                <p className="mb-3 text-[11px] text-gray-500">{t.mugCatalogShapeHint}</p>
                <div className="flex flex-wrap gap-2">
                  {MUG_SHAPE_PRESETS.map((p) => {
                    const on =
                      p.shape.bodyHeightCm === shape.bodyHeightCm &&
                      p.shape.topDiameterCm === shape.topDiameterCm &&
                      p.shape.bottomDiameterCm === shape.bottomDiameterCm &&
                      p.shape.handleStyle === shape.handleStyle;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        aria-pressed={on}
                        disabled={busy || !has3dPreview}
                        onClick={() => applyShapePreset(p.shape)}
                        className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        on
                          ? "border-gold bg-gold text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
                      )}
                      >
                        {presetLabel[p.key]}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      [bodyHeightStr, setBodyHeightStr, t.mugCatalogBodyHeight],
                      [topDiameterStr, setTopDiameterStr, t.mugCatalogTopDiameter],
                      [bottomDiameterStr, setBottomDiameterStr, t.mugCatalogBottomDiameter],
                    ] as const
                  ).map(([val, setVal, label]) => (
                    <div key={label}>
                      <label className="text-[11px] font-medium text-gray-600">{label}</label>
                      <Input
                        type="number"
                        step="0.1"
                        min={MUG_SHAPE_LIMITS.minCm}
                        max={MUG_SHAPE_LIMITS.maxCm}
                        value={val}
                        onChange={(e) => setVal(e.target.value)}
                        className="mt-1 tabular-nums"
                        disabled={busy || !has3dPreview}
                        inputMode="decimal"
                      />
                    </div>
                  ))}
                </div>
                <label className="mt-4 block text-[11px] font-medium text-gray-600">{t.mugCatalogHandle}</label>
                <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label={t.mugCatalogHandle}>
                  {MUG_HANDLE_STYLES.map((h) => (
                    <button
                      key={h}
                      type="button"
                      role="radio"
                      aria-checked={handleStyle === h}
                      disabled={busy || !has3dPreview}
                      onClick={() => setHandleStyle(h)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        handleStyle === h
                          ? "border-gold bg-gold text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
                      )}
                    >
                      {handleLabel[h]}
                    </button>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="mug-cork-height" className="text-[11px] font-medium text-gray-600">{t.mugCatalogCorkHeight}</label>
                    <Input
                      id="mug-cork-height"
                      type="number"
                      step="0.05"
                      min={0}
                      max={MUG_SHAPE_LIMITS.maxCm}
                      value={corkHeightStr}
                      onChange={(e) => setCorkHeightStr(e.target.value)}
                      className="mt-1 tabular-nums"
                      disabled={busy || !has3dPreview}
                      inputMode="decimal"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label htmlFor="mug-base-round" className="text-[11px] font-medium text-gray-600">{t.mugCatalogBaseRound}</label>
                    <Input
                      id="mug-base-round"
                      type="number"
                      step="0.1"
                      min={0}
                      max={MUG_SHAPE_LIMITS.maxCm}
                      value={baseRoundStr}
                      onChange={(e) => setBaseRoundStr(e.target.value)}
                      className="mt-1 tabular-nums"
                      disabled={busy || !has3dPreview}
                      inputMode="decimal"
                      placeholder="0"
                    />
                  </div>
                  <label className="flex items-center gap-2 self-end pb-2.5 text-xs font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={hasLid}
                      onChange={(e) => setHasLid(e.target.checked)}
                      disabled={busy || !has3dPreview}
                      className="h-4 w-4 accent-gold"
                    />
                    {t.mugCatalogHasLid}
                  </label>
                </div>
                <p className="mt-2 text-[11px] text-gray-500">{t.mugCatalogCorkHint}</p>
                <p className="mt-1 text-[11px] text-gray-500">{t.mugCatalogBaseRoundHint}</p>
              </div>

              <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-4">
                <p className="mb-3 text-xs font-semibold text-gray-800">
                  {t.printDimensions.sectionTitle}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-medium text-gray-600">
                      {t.printDimensions.widthCm}
                    </label>
                    <Input
                      type="number"
                      step="0.1"
                      min={0.1}
                      value={widthCmStr}
                      onChange={(e) => setWidthCmStr(e.target.value)}
                      className="mt-1 tabular-nums"
                      disabled={busy}
                      inputMode="decimal"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-medium text-gray-600">
                      {t.printDimensions.heightCm}
                    </label>
                    <Input
                      type="number"
                      step="0.1"
                      min={0.1}
                      value={heightCmStr}
                      onChange={(e) => setHeightCmStr(e.target.value)}
                      className="mt-1 tabular-nums"
                      disabled={busy}
                      inputMode="decimal"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-medium text-gray-600">
                      {t.printDimensions.dpi}
                    </label>
                    <MenuSelect<Dpi>
                      className="mt-1"
                      value={dpi}
                      onChange={setDpi}
                      disabled={busy}
                      ariaLabel={t.printDimensions.dpi}
                      options={DPI_PRESETS.map((p) => ({
                        value: p,
                        label: String(p),
                      }))}
                    />
                  </div>
                  {printSizeTurned && (
                    <div className="sm:col-span-12" role="alert" data-testid="mug-print-size-turned">
                      <p className="text-[11px] font-medium text-red-700">{t.mugCatalogPrintSizeTurned}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-1 h-7 px-2 text-xs"
                        disabled={busy}
                        onClick={() => {
                          setWidthCmStr(heightCmStr);
                          setHeightCmStr(widthCmStr);
                        }}
                      >
                        {t.mugCatalogPrintSizeSwap}
                      </Button>
                    </div>
                  )}
                  <div className="sm:col-span-12">
                    <p className="text-[11px] tabular-nums text-gray-500">
                      {t.printDimensions.pixelPreview(previewPxW, previewPxH)}
                    </p>
                  </div>
                  <div className="sm:col-span-12">
                    <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm text-gray-800">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                        checked={has3dPreview}
                        onChange={(e) => setHas3dPreview(e.target.checked)}
                        disabled={busy}
                      />
                      {t.printDimensions.has3dPreview}
                    </label>
                    <p className="mt-1 text-[11px] text-gray-500">
                      {t.printDimensions.has3dPreviewHint}
                    </p>
                  </div>
                  <div className="sm:col-span-12">
                    <label className="block text-xs font-medium text-gray-700">
                      {t.printDimensions.printMethod}
                      <MenuSelect<"sublimation" | "uv" | "uv_dtf" | "both">
                        className="mt-1 w-fit max-w-full"
                        buttonClassName="rounded-md border-gray-300 px-2 text-sm font-normal"
                        fitOptions
                        ariaLabel={t.printDimensions.printMethod}
                        value={printChoice}
                        onChange={setPrintChoice}
                        disabled={busy}
                        options={[
                          { value: "sublimation", label: t.printDimensions.printSublimation },
                          { value: "uv", label: t.printDimensions.printUv },
                          { value: "uv_dtf", label: t.printDimensions.printUvDtf },
                          { value: "both", label: t.printDimensions.printBoth },
                        ]}
                      />
                    </label>
                    <p className="mt-1 text-[11px] text-gray-500">{t.printDimensions.printMethodHint}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm text-gray-800">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    disabled={busy}
                  />
                  {t.mugCatalogColActive}
                </label>
                <div className="min-w-0">
                  <label className="text-xs font-medium text-gray-600">{t.mugCatalogInternalNotes}</label>
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" disabled={busy} />
                </div>
              </div>
            </div>
          </div>
          {initialRow?.itemId ? (
            <div className="mt-6">
              <StockItemMediaEditor
                itemId={initialRow.itemId}
                onSaved={(it) => setMediaPhotos(it.galleryImages.length + (it.imageUrl ? 1 : 0))}
              />
            </div>
          ) : null}
          <div className="mt-6">
            <ShopListingSection
              ref={shopListingRef}
              itemId={initialRow?.itemId ?? null}
              disabled={busy}
              live={{
                nameRo,
                nameRu,
                nameEn,
                isActive: active,
                ...(preview ? { hasPhoto: true, photoUrl: preview } : mediaPhotos != null ? { hasPhoto: mediaPhotos > 0 } : {}),
                printMethods,
                attributes: {
                  printWidthCm: widthCmNum,
                  printHeightCm: heightCmNum,
                  bodyColorHex: body,
                  innerColorHex: inner,
                  has3dPreview,
                  uvDtf: printChoice === "uv_dtf",
                  ...shape,
                },
                variants: [{ isActive: active, hasPrice: (liveSingle ?? 0) > 0, color: "", size: "" }],
                fromPrice: liveSingle,
                unitFrom: livePrices.length > 1 ? Math.min(...livePrices) : null,
              }}
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-gray-100 bg-gray-50/90 px-5 py-3 sm:px-6">
          {tierError ? <p className="mr-auto text-xs font-medium text-red-600">{tierError}</p> : null}
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t.mugCatalogCancel}
          </Button>
          <Button
            type="button"
            onClick={() => void submit()}
            disabled={busy || printSizeTurned || !sku.trim() || !nameRo.trim() || !nameRu.trim() || !nameEn.trim()}
            title={printSizeTurned ? t.mugCatalogPrintSizeTurned : undefined}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.mugCatalogSave}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ActiveToggle({
  isActive,
  busy,
  disabled,
  activeLabel,
  inactiveLabel,
  onToggle,
}: {
  isActive: boolean;
  busy: boolean;
  disabled: boolean;
  activeLabel: string;
  inactiveLabel: string;
  onToggle: () => void;
}) {
  const label = isActive ? activeLabel : inactiveLabel;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isActive}
      aria-label={label}
      title={label}
      disabled={disabled || busy}
      onClick={onToggle}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 outline-none ring-1 ring-inset focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2",
        isActive
          ? "bg-emerald-500 ring-emerald-600/30 hover:bg-emerald-600"
          : "bg-slate-300 ring-slate-400/40 hover:bg-slate-400",
        (disabled || busy) && "cursor-not-allowed opacity-60",
      )}
    >
      <span
        className={cn(
          "pointer-events-none inline-flex h-5 w-5 items-center justify-center rounded-full bg-white shadow ring-1 ring-black/5 transition-transform duration-200",
          isActive ? "translate-x-[22px]" : "translate-x-0.5",
        )}
      >
        {busy ? <Loader2 className="h-3 w-3 animate-spin text-gray-500" /> : null}
      </span>
    </button>
  );
}

function PhotoDropzone({
  disabled,
  publicUrl,
  dropLabel,
  onPickFile,
  variant = "default",
  className,
}: {
  disabled: boolean;
  publicUrl: string | null;
  dropLabel: string;
  onPickFile: (f: File) => void | Promise<void>;
  /** `panel` — taller drop area for wide modal sidebar */
  variant?: "default" | "panel";
  className?: string;
}) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(f: File | undefined) {
    if (!f || !f.type.startsWith("image/")) return;
    await onPickFile(f);
  }

  const isPanel = variant === "panel";

  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      className={cn(
        "relative flex cursor-pointer select-none flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-3 text-center text-xs text-gray-600 transition-colors",
        isPanel
          ? "min-h-[220px] py-5 lg:aspect-square lg:min-h-0 lg:max-h-[320px]"
          : "min-h-[100px] py-4",
        over ? "border-amber-400 bg-amber-50/60" : "border-gray-200 bg-gray-50/40 hover:border-gray-300",
        disabled && "pointer-events-none cursor-not-allowed opacity-50",
        className,
      )}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        if (disabled) return;
        const f = e.dataTransfer.files?.[0];
        void handleFile(f);
      }}
      onClick={() => !disabled && inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={disabled}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          await handleFile(f);
          e.target.value = "";
        }}
      />
      {publicUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={publicUrl}
          alt=""
          className={cn(
            "rounded-lg border border-gray-200 object-contain",
            isPanel ? "max-h-44 w-full max-w-[200px]" : "h-24 w-24 object-cover",
          )}
        />
      ) : (
        <div className={cn("rounded-lg bg-gray-200/80", isPanel ? "h-20 w-20" : "h-16 w-16")} />
      )}
      <span>{dropLabel}</span>
    </div>
  );
}
