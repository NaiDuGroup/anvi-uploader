"use client";

import { StockItemMediaEditor } from "@/app/admin/_components/stock/unified/StockItemMediaEditor";
import { ShopListBadge, ShopListFilterBar, useShopListingStates } from "@/app/admin/_components/stock/unified/ShopListingState";
import { ShopListingSection, type ShopListingHandle } from "@/app/admin/_components/stock/unified/ShopListingSection";
import { UvPrintNormsFields } from "@/app/admin/_components/uv/UvPrintNormsFields";
import { DEFAULT_UV_PRINT_NORMS, type UvPrintNorms } from "@/lib/uv/uvPrintNorms";

import { useCallback, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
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
  type Dpi,
} from "@/lib/printDimensions";
import {
  formatAmountInput,
  parseAmountMdl,
  sanitizeMoneyInput,
} from "@/lib/money";
import { usePenProducts } from "@/lib/swr/usePenProducts";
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
  purchaseCost: number | null;
  avgPurchaseCost: number | null;
  imageUrl: string | null;
  imagePublicUrl: string | null;
  bodyColorHex: string;
  clipColorHex: string;
  printWidthCm: number;
  printHeightCm: number;
  printDpi: number;
  has3dPreview: boolean;
  uvPrintNorms?: UvPrintNorms;
  isActive: boolean;
  sortOrder: number;
  internalNotes: string | null;
  /** Unified stock item id (photos / description). */
  itemId?: string;
  updatedAt: string;
};

type AdminPenCatalogStrings = Pick<
  TranslationDictionary["admin"],
  | "printDimensions"
  | "stockSections"
  | "penCatalogAdd"
  | "penCatalogSearchPlaceholder"
  | "penCatalogSearchEmpty"
  | "penCatalogEmpty"
  | "penCatalogBadgeActive"
  | "penCatalogBadgeInactive"
  | "penCatalogColSku"
  | "penCatalogColNameRo"
  | "penCatalogColNameRu"
  | "penCatalogColNameEn"
  | "penCatalogNamesSection"
  | "penCatalogColPhoto"
  | "penCatalogColStock"
  | "penCatalogPhotoDrop"
  | "penCatalogSkuTaken"
  | "penCatalogColBody"
  | "penCatalogColClip"
  | "penCatalogColorsSection"
  | "penCatalogColActive"
  | "penCatalogColSellPrice"
  | "penCatalogFieldPurchaseCost"
  | "penCatalogColDealerPrice"
  | "penCatalogOpenEdit"
  | "penCatalogDelete"
  | "penCatalogDeleteConfirmTitle"
  | "penCatalogDeleteConfirmDescription"
  | "penCatalogDeleteBlockedTitle"
  | "penCatalogDeleteBlockedDescription"
  | "penCatalogDeleteDeactivateInstead"
  | "penCatalogDeleteFailed"
  | "penCatalogCopy"
  | "penCatalogReceiptOpen"
  | "catalogStockReceiptBtn"
  | "penCatalogColActions"
  | "penCatalogModalAddTitle"
  | "penCatalogModalEditTitle"
  | "penCatalogCancel"
  | "penCatalogInternalNotes"
  | "penCatalogSave"
>;

const catalogMetricIconCls = "h-3.5 w-3.5 shrink-0 text-gray-500";



function moneyCell(value: number | null): string {
  return value == null ? "—" : formatAmountInput(value);
}

const STOCK_ENDPOINTS: CatalogStockEndpoints = catalogStockEndpoints(CatalogStockKind.Pen);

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

export default function PenCatalogPageClient() {
  const { t } = useLanguageStore();
  const { products, isLoading, mutate } = usePenProducts();
  const [localItems, setLocalItems] = useState<Row[] | null>(null);
  const items = localItems ?? (products as Row[]);
  const setItems = useCallback((updater: (prev: Row[]) => Row[]) => {
    setLocalItems((prev) => updater(prev ?? (products as Row[])));
  }, [products]);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { mode: "add" } | { mode: "edit"; row: Row }>(null);
  const [search, setSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const [blockedDelete, setBlockedDelete] = useState<Row | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [bulkReceiptOpen, setBulkReceiptOpen] = useState<boolean>(false);
  const [receiptRow, setReceiptRow] = useState<Row | null>(null);

  const shop = useShopListingStates("pens");
  const filteredItems = items.filter((r) => rowMatchesSearch(r, search) && shop.matches(r.itemId));

  async function uploadFile(file: File): Promise<string> {
    const urlRes = await fetch("/api/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || "image/jpeg",
        fileSize: file.size,
        scope: "penCatalog",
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
    const url = mode === "add" ? "/api/admin/pen-products" : `/api/admin/pen-products/${id}`;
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
      if (errJson.error === "database_schema_outdated" && errJson.hint) {
        throw new Error(errJson.hint);
      }
      if (errJson.error === "prisma_client_stale" && errJson.hint) {
        throw new Error(errJson.hint);
      }
      if (errJson.error === "prisma_validation_failed" && errJson.hint) {
        throw new Error(errJson.hint);
      }
      if (errJson.prismaMessage) throw new Error(errJson.prismaMessage);
      throw new Error("save_failed");
    }
    const created = (mode === "add" ? errJson : errJson) as { product?: Row };
    if (!created.product) throw new Error("no_product");
    return created.product;
  }

  async function toggleActive(row: Row) {
    setTogglingId(row.id);
    setError(null);
    try {
      const updated = await persistPayload({ isActive: !row.isActive }, "edit", row.id);
      setItems((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "toggle_failed");
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmDeleteRow(row: Row) {
    setDeleteBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/pen-products/${row.id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        movements?: number;
        orderRefs?: number;
      };
      if (!res.ok) {
        if (json.error === "has_operations") {
          setPendingDelete(null);
          setBlockedDelete(row);
          return;
        }
        throw new Error(json.error || "delete_failed");
      }
      setItems((prev) => prev.filter((r) => r.id !== row.id));
      setPendingDelete(null);
    } catch (e) {
      setError(
        e instanceof Error && e.message !== "delete_failed"
          ? e.message
          : t.admin.penCatalogDeleteFailed,
      );
      setPendingDelete(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function reloadList() {
    await mutate();
    setLocalItems(null);
  }

  async function copyRow(sourceId: string) {
    setSavingId(`copy:${sourceId}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/pen-products/${sourceId}/duplicate`, {
        method: "POST",
      });
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(errJson.error ?? "copy_failed");
      }
      await reloadList();
    } catch (e) {
      setError(e instanceof Error ? e.message : "copy_failed");
    } finally {
      setSavingId(null);
    }
  }

  async function deactivateBlockedRow(row: Row) {
    setBlockedDelete(null);
    setTogglingId(row.id);
    setError(null);
    try {
      const updated = await persistPayload({ isActive: false }, "edit", row.id);
      setItems((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "toggle_failed");
    } finally {
      setTogglingId(null);
    }
  }

  const rowActions = (r: Row, showLabels: boolean) => (
    <PenRowActions
      row={r}
      savingId={savingId}
      deleteBusy={deleteBusy}
      showLabels={showLabels}
      t={t.admin}
      onReceipt={() => setReceiptRow(r)}
      onCopy={() => void copyRow(r.id)}
      onEdit={() => setModal({ mode: "edit", row: r })}
      onDelete={() => setPendingDelete(r)}
    />
  );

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
            {t.admin.stockSections.pens.title}
          </h1>
          <div className="relative w-full min-w-0 sm:w-72 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              aria-hidden
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.admin.penCatalogSearchPlaceholder}
              className="h-10 w-full pl-9 pr-3"
              autoComplete="off"
              aria-label={t.admin.penCatalogSearchPlaceholder}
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
            {t.admin.penCatalogReceiptOpen}
          </Button>
          <Button type="button" size="sm" className="shrink-0" onClick={() => setModal({ mode: "add" })}>
            <Plus className="h-4 w-4" />
            {t.admin.penCatalogAdd}
          </Button>
        </div>
      </div>

      <ShopListFilterBar states={shop} className="mb-4" />

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      {isLoading ? (
        <div className="flex justify-center py-20 text-gray-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      ) : (
        <>
          {items.length === 0 && (
            <p className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              {t.admin.penCatalogEmpty}
            </p>
          )}
          {items.length > 0 && filteredItems.length === 0 && (
            <p className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              {search.trim() ? t.admin.penCatalogSearchEmpty : t.shopListing.filterEmpty}
            </p>
          )}
          {filteredItems.length > 0 && (
            <>
              <div className="grid gap-3 lg:hidden">
                {filteredItems.map((r) => (
                  <article
                    key={`card-${r.id}-${r.updatedAt}`}
                    className={cn(
                      "rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:bg-rose-50/40",
                      savingId === null && "cursor-pointer",
                    )}
                    onClick={() => {
                      if (savingId !== null) return;
                      setModal({ mode: "edit", row: r });
                    }}
                  >
                    <div className="flex gap-3">
                      <PenPhoto row={r} />
                      <div className="min-w-0 flex-1 space-y-2">
                        <p className="font-mono text-xs text-gray-900">{r.sku}</p>
                        <p className="text-xs leading-snug text-gray-900">{r.nameRo}<ShopListBadge states={shop} itemId={r.itemId} /></p>
                        <p className="text-[10px] leading-snug text-gray-400">{r.nameRu}</p>
                        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] tabular-nums sm:grid-cols-4">
                          <Metric
                            icon={<Package className={catalogMetricIconCls} aria-hidden />}
                            label={t.admin.penCatalogColStock}
                            value={String(r.stockQuantity)}
                          />
                          <Metric
                            icon={<CircleDollarSign className={catalogMetricIconCls} aria-hidden />}
                            label={t.admin.catalogStockAvgCost}
                            value={<CatalogUnitCost avgPurchaseCost={r.avgPurchaseCost} purchaseCost={r.purchaseCost} />}
                          />
                          <Metric
                            icon={<Store className={catalogMetricIconCls} aria-hidden />}
                            label={t.admin.penCatalogColSellPrice}
                            value={moneyCell(r.sellPrice)}
                          />
                          <Metric
                            icon={<Handshake className={catalogMetricIconCls} aria-hidden />}
                            label={t.admin.penCatalogColDealerPrice}
                            value={moneyCell(r.dealerPrice)}
                          />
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
                        activeLabel={t.admin.penCatalogBadgeActive}
                        inactiveLabel={t.admin.penCatalogBadgeInactive}
                        onToggle={() => void toggleActive(r)}
                      />
                      {rowActions(r, true)}
                    </div>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm lg:block">
                <table className="w-full min-w-[1232px] table-fixed border-collapse text-sm">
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
                      <th className="p-3">{t.admin.penCatalogColPhoto}</th>
                      <th className="p-3">{t.admin.penCatalogColSku}</th>
                      <th className="p-3">{t.admin.penCatalogColNameRo}</th>
                      <th className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Package className={catalogMetricIconCls} aria-hidden />
                          {t.admin.penCatalogColStock}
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
                          {t.admin.penCatalogColSellPrice}
                        </span>
                      </th>
                      <th className="p-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Handshake className={catalogMetricIconCls} aria-hidden />
                          {t.admin.penCatalogColDealerPrice}
                        </span>
                      </th>
                      <th className="p-3 text-center">{t.admin.penCatalogColActive}</th>
                      <th className="p-3 text-center text-gray-600">{t.admin.penCatalogColActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredItems.map((r) => (
                      <tr
                        key={`${r.id}-${r.updatedAt}`}
                        className={cn(
                          "border-b border-gray-100 align-middle transition-colors hover:bg-rose-50/40",
                          savingId === null && "cursor-pointer",
                        )}
                        onClick={() => {
                          if (savingId !== null) return;
                          setModal({ mode: "edit", row: r });
                        }}
                      >
                        <td className="p-2">
                          <PenPhoto row={r} size="sm" />
                        </td>
                        <td className="p-2 font-mono text-xs">{r.sku}</td>
                        <td className="p-2">
                          <p className="line-clamp-2 text-xs leading-snug text-gray-900">{r.nameRo}</p>
                          <p className="mt-0.5 line-clamp-1 text-[10px] text-gray-400">{r.nameRu}</p>
                          <ShopListBadge states={shop} itemId={r.itemId} block />
                        </td>
                        <td className="p-2 tabular-nums">{r.stockQuantity}</td>
                        <td className="p-2 text-xs tabular-nums">
                          <CatalogUnitCost avgPurchaseCost={r.avgPurchaseCost} purchaseCost={r.purchaseCost} />
                        </td>
                        <td className="p-2 text-xs tabular-nums">{moneyCell(r.sellPrice)}</td>
                        <td className="p-2 text-xs tabular-nums">{moneyCell(r.dealerPrice)}</td>
                        <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <ActiveToggle
                            isActive={r.isActive}
                            busy={togglingId === r.id}
                            disabled={savingId !== null || (togglingId !== null && togglingId !== r.id)}
                            activeLabel={t.admin.penCatalogBadgeActive}
                            inactiveLabel={t.admin.penCatalogBadgeInactive}
                            onToggle={() => void toggleActive(r)}
                          />
                        </td>
                        <td className="p-2 align-middle text-center" onClick={(e) => e.stopPropagation()}>
                          {rowActions(r, false)}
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
        title={t.admin.penCatalogDeleteConfirmTitle}
        description={
          pendingDelete != null
            ? t.admin.penCatalogDeleteConfirmDescription(
                pendingDelete.nameRu || pendingDelete.nameRo || pendingDelete.sku,
              )
            : ""
        }
        confirmLabel={t.admin.penCatalogDelete}
        cancelLabel={t.admin.penCatalogCancel}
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
        title={t.admin.penCatalogDeleteBlockedTitle}
        description={t.admin.penCatalogDeleteBlockedDescription}
        confirmLabel={t.admin.penCatalogDeleteDeactivateInstead}
        cancelLabel={t.admin.penCatalogCancel}
        confirmVariant="default"
        busy={togglingId != null}
        onClose={() => setBlockedDelete(null)}
        onConfirm={() => {
          if (blockedDelete) void deactivateBlockedRow(blockedDelete);
        }}
      />

      {bulkReceiptOpen ? (
        <CatalogBulkReceiptModal
          products={items.map(toStockProduct)}
          endpoints={STOCK_ENDPOINTS}
          onClose={() => setBulkReceiptOpen(false)}
          onSaved={reloadList}
        />
      ) : null}

      {receiptRow ? (
        <CatalogItemReceiptModal
          key={receiptRow.id}
          product={toStockProduct(items.find((r) => r.id === receiptRow.id) ?? receiptRow)}
          endpoints={STOCK_ENDPOINTS}
          onClose={() => setReceiptRow(null)}
          onSaved={reloadList}
        />
      ) : null}


      {modal ? (
        <PenCatalogEditModal
          key={modal.mode === "edit" ? modal.row.id : "add"}
          mode={modal.mode}
          initialRow={modal.mode === "edit" ? modal.row : null}
          t={t.admin}
          busy={savingId !== null}
          uploadFile={uploadFile}
          onClose={() => !savingId && setModal(null)}
          onSave={async (payload, afterSave) => {
            setSavingId(modal.mode === "edit" ? modal.row.id : "new");
            setError(null);
            try {
              const updated = await persistPayload(payload, modal.mode, modal.mode === "edit" ? modal.row.id : undefined);
              const listed: boolean = await afterSave();
              shop.reload();
              if (modal.mode === "add") {
                setItems((prev) => [updated, ...prev]);
              } else {
                setItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
              }
              if (!listed) return;
              setModal(null);
            } catch (e) {
              if (e instanceof Error && e.message === "sku_taken") {
                setError(t.admin.penCatalogSkuTaken);
              } else {
                setError(e instanceof Error ? e.message : "save_failed");
              }
            } finally {
              setSavingId(null);
            }
          }}
        />
      ) : null}
    </main>
  );
}

type ModalPayload = Record<string, unknown>;

function PenCatalogEditModal({
  mode,
  initialRow,
  t,
  busy,
  uploadFile,
  onClose,
  onSave,
}: {
  mode: "add" | "edit";
  initialRow: Row | null;
  t: AdminPenCatalogStrings;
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
  const [dealerStr, setDealerStr] = useState(
    formatAmountInput(initialRow?.dealerPrice ?? null),
  );
  const [purchaseStr, setPurchaseStr] = useState(
    formatAmountInput(initialRow?.purchaseCost ?? null),
  );
  const [body, setBody] = useState(initialRow?.bodyColorHex ?? "#1f1f1f");
  const [clip, setClip] = useState(initialRow?.clipColorHex ?? "#c0c0c0");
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
    initialRow?.has3dPreview ?? false,
  );
  const [uvNorms, setUvNorms] = useState<UvPrintNorms>(initialRow?.uvPrintNorms ?? DEFAULT_UV_PRINT_NORMS);
  const [active, setActive] = useState<boolean>(initialRow?.isActive ?? true);
  const [notes, setNotes] = useState(initialRow?.internalNotes ?? "");
  const [preview, setPreview] = useState<string | null>(
    initialRow?.imagePublicUrl ?? null,
  );
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  async function handleSave() {
    const widthCm = Number.parseFloat(widthCmStr);
    const heightCm = Number.parseFloat(heightCmStr);
    const sellPrice = parseAmountMdl(sellStr);
    const dealerPrice = parseAmountMdl(dealerStr);
    const purchaseCost = parseAmountMdl(purchaseStr);

    if (shopListingRef.current && !shopListingRef.current.ready()) return;
    let imageUrl = initialRow?.imageUrl ?? null;
    if (pendingFile) {
      imageUrl = await uploadFile(pendingFile);
    }

    const payload: ModalPayload = {
      sku,
      nameRo,
      nameRu,
      nameEn,
      stockQuantity: stock,
      sellPrice,
      dealerPrice,
      purchaseCost,
      imageUrl,
      bodyColorHex: body,
      clipColorHex: clip,
      printWidthCm: widthCm,
      printHeightCm: heightCm,
      printDpi: dpi,
      has3dPreview,
      uvPrintNorms: uvNorms,
      isActive: active,
      internalNotes: notes.trim() || null,
    };

    await onSave(payload, async () => (await shopListingRef.current?.save()) ?? true);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 touch-none bg-black/50" onClick={() => !busy && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex max-h-[min(92vh,920px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-2xl ring-1 ring-black/5"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-4 sm:px-6 sm:py-5">
          <h2 className="text-lg font-bold tracking-tight text-gray-900 sm:text-xl">
            {mode === "add" ? t.penCatalogModalAddTitle : t.penCatalogModalEditTitle}
          </h2>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            disabled={busy}
            className="shrink-0 rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            aria-label={t.penCatalogCancel}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
            <aside className="shrink-0 lg:w-[min(100%,280px)]">
              <p className="mb-2 text-xs font-medium text-gray-500">{t.penCatalogColPhoto}</p>
              <PhotoDropzone
                disabled={busy}
                publicUrl={preview}
                dropLabel={t.penCatalogPhotoDrop}
                variant="panel"
                onPickFile={(f) => {
                  setPendingFile(f);
                  setPreview(URL.createObjectURL(f));
                }}
              />
            </aside>

            <div className="min-w-0 flex-1 space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-4">
                  <label className="text-xs font-medium text-gray-600">{t.penCatalogColSku}</label>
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
                    {t.penCatalogColStock}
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
                    {t.penCatalogFieldPurchaseCost}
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
                    {t.penCatalogColSellPrice}
                  </label>
                  <Input
                    value={sellStr}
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
                    disabled={busy}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600">
                    <Handshake className={catalogMetricIconCls} aria-hidden />
                    {t.penCatalogColDealerPrice}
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

              <div>
                <p className="mb-2 text-xs font-semibold text-gray-700">{t.penCatalogNamesSection}</p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div>
                    <label className="text-[11px] font-medium text-gray-500">{t.penCatalogColNameRo}</label>
                    <Input value={nameRo} onChange={(e) => setNameRo(e.target.value)} className="mt-1" disabled={busy} />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-gray-500">{t.penCatalogColNameRu}</label>
                    <Input value={nameRu} onChange={(e) => setNameRu(e.target.value)} className="mt-1" disabled={busy} />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-gray-500">{t.penCatalogColNameEn}</label>
                    <Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="mt-1" disabled={busy} />
                  </div>
                </div>
              </div>

              <div
                className={cn(
                  "rounded-xl border border-gray-100 bg-gray-50/60 p-4 transition-opacity",
                  !has3dPreview && "opacity-60",
                )}
                aria-disabled={!has3dPreview}
              >
                <p className="mb-1 text-xs font-semibold text-gray-800">{t.penCatalogColorsSection}</p>
                {!has3dPreview && (
                  <p className="mb-3 text-[11px] text-gray-500">
                    {t.printDimensions.colorsDisabledHint}
                  </p>
                )}
                <div className={cn("grid grid-cols-2 gap-x-4 gap-y-3", has3dPreview && "mt-2")}>
                  {(
                    [
                      [body, setBody, t.penCatalogColBody],
                      [clip, setClip, t.penCatalogColClip],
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
                      {t.printDimensions.printDpi}
                    </label>
                    <MenuSelect
                      ariaLabel={t.printDimensions.printDpi}
                      value={dpi}
                      onChange={setDpi}
                      options={DPI_PRESETS.map((d) => ({ value: d, label: String(d) }))}
                      disabled={busy}
                      className="mt-1"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-medium text-gray-600">
                      {t.printDimensions.pixelLabel}
                    </label>
                    <Input
                      value={`${Math.round(Number.parseFloat(widthCmStr) * dpi / 2.54)} × ${Math.round(Number.parseFloat(heightCmStr) * dpi / 2.54)}`}
                      disabled
                      className="mt-1 tabular-nums text-gray-500"
                      readOnly
                    />
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="has3d"
                    checked={has3dPreview}
                    onChange={(e) => setHas3dPreview(e.target.checked)}
                    disabled={busy}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <label htmlFor="has3d" className="text-[11px] font-medium text-gray-600">
                    {t.printDimensions.has3dPreviewLabel}
                  </label>
                </div>
                <div className="mt-3">
                  <UvPrintNormsFields value={uvNorms} onChange={setUvNorms} disabled={busy} />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="active"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  disabled={busy}
                  className="h-4 w-4 rounded border-gray-300"
                />
                <label htmlFor="active" className="text-xs font-medium text-gray-600">
                  {t.penCatalogColActive}
                </label>
              </div>

              <div>
                <label className="text-xs font-medium text-gray-600">{t.penCatalogInternalNotes}</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  disabled={busy}
                />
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
                attributes: {
                  printWidthCm: Number.parseFloat(widthCmStr.replace(",", ".")),
                  printHeightCm: Number.parseFloat(heightCmStr.replace(",", ".")),
                },
                sellPrice: parseAmountMdl(sellStr),
              }}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-gray-100 px-5 py-4 sm:px-6">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            {t.penCatalogCancel}
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t.penCatalogSave}
          </Button>
        </div>
      </div>
    </div>
  );
}

function PenPhoto({ row, size = "md" }: { row: Row; size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-12 w-12" : "h-14 w-14";
  if (row.imagePublicUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={row.imagePublicUrl}
        alt=""
        // `contain`: a pen is long and thin, so cropping it to a square leaves
        // an unreadable coloured sliver.
        className={cn(
          box,
          "shrink-0 rounded-lg border border-gray-200 bg-gray-50 object-contain p-0.5",
        )}
      />
    );
  }
  return (
    <div
      className={cn(box, "shrink-0 rounded-lg border border-gray-200")}
      style={{ backgroundColor: row.bodyColorHex }}
    />
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
}) {
  return (
    <div>
      <dt className="font-medium text-gray-500">
        <span className="inline-flex items-center gap-1.5">
          {icon}
          {label}
        </span>
      </dt>
      <dd className="text-gray-900">{value}</dd>
    </div>
  );
}

function PenRowActions({
  row,
  savingId,
  deleteBusy,
  showLabels,
  t,
  onReceipt,
  onCopy,
  onEdit,
  onDelete,
}: {
  row: Row;
  savingId: string | null;
  deleteBusy: boolean;
  showLabels: boolean;
  t: AdminPenCatalogStrings;
  onReceipt: () => void;
  onCopy: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <AdminTableIconActions
      aria-label={t.penCatalogColActions}
      className={showLabels ? "flex-wrap justify-end sm:justify-start" : undefined}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={adminTableOutlineLabeledButtonClass}
        title={t.catalogStockReceiptBtn}
        aria-label={t.catalogStockReceiptBtn}
        disabled={savingId !== null}
        onClick={onReceipt}
      >
        <PackagePlus className="h-3.5 w-3.5 shrink-0" />
        {showLabels ? <span>{t.catalogStockReceiptBtn}</span> : <span className="hidden sm:inline">{t.catalogStockReceiptBtn}</span>}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={adminTableOutlineLabeledButtonClass}
        title={t.penCatalogCopy}
        aria-label={t.penCatalogCopy}
        disabled={savingId !== null}
        onClick={onCopy}
      >
        {savingId === `copy:${row.id}` ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : (
          <Copy className="h-3.5 w-3.5 shrink-0" />
        )}
        {showLabels ? <span>{t.penCatalogCopy}</span> : <span className="hidden sm:inline">{t.penCatalogCopy}</span>}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={adminTableOutlineIconButtonClass}
        title={t.penCatalogOpenEdit}
        aria-label={t.penCatalogOpenEdit}
        disabled={savingId !== null || deleteBusy}
        onClick={onEdit}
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
        title={t.penCatalogDelete}
        aria-label={t.penCatalogDelete}
        disabled={savingId !== null || deleteBusy}
        onClick={onDelete}
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </Button>
    </AdminTableIconActions>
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
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 outline-none ring-1 ring-inset focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2",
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
