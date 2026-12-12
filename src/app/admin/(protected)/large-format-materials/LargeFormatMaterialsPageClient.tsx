"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguageStore } from "@/stores/useLanguageStore";
import ProvisionalPriceToggle, {
  provisionalTotalInput,
} from "@/app/admin/_components/purchasing/ProvisionalPriceToggle";
import {
  ArrowLeft,
  ClipboardCheck,
  History,
  Loader2,
  PackageMinus,
  PackagePlus,
  Pencil,
  Plus,
  Ruler,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { AdminLargeFormatMaterialJson } from "@/lib/largeFormat/toAdminLargeFormatMaterialJson";
import type { LfSizePresetJson } from "@/lib/largeFormat/toLfSizePresetJson";
import {
  AdminTableIconActions,
  adminTableOutlineIconButtonClass,
  adminTableOutlineLabeledButtonClass,
} from "@/app/admin/_components/AdminTableIconActions";
import { AdminConfirmDialog } from "@/app/admin/_components/AdminConfirmDialog";
import { isUnclaimedEscape } from "@/lib/dialogStack";
import { DatePicker } from "@/app/admin/_components/DatePicker";
import { cn } from "@/lib/utils";
import { stockConsumptionKindLabel } from "@/lib/stockConsumptionUi";
import { useLargeFormatMaterials } from "@/lib/swr";
import { StockUnit } from "@/lib/stock/unified/kinds";
import type { StockVariantJson } from "@/lib/stock/unified/adminTypes";
import { materialStockVariantJson } from "@/app/admin/_components/stock/materialStockVariant";
import { StockInventoryModal } from "@/app/admin/_components/stock/unified/StockOperationModals";
import { StockHistoryModal } from "@/app/admin/_components/stock/unified/StockHistoryModal";
import {
  MaterialArchiveDialog,
  MaterialArchiveRowActions,
  MaterialArchivedBadge,
  setMaterialArchived,
  type MaterialArchiveAction,
} from "@/app/admin/_components/stock/MaterialArchiveDialog";
import { visibleMaterialRows } from "@/lib/stock/materialArchive";
import {
  lfSheetSizeCmLabel,
  LF_ROLL_WIDTH_MAX_METERS,
  LF_SHEET_DEFAULT_HEIGHT_CM,
  LF_SHEET_DEFAULT_MARGIN_MM,
  LF_SHEET_DEFAULT_WIDTH_CM,
} from "@/lib/largeFormat/lfSheet";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";

type Row = AdminLargeFormatMaterialJson;

type LfRollConsumptionMovementRow = {
  id: string;
  quantityLinearMeters: number;
  kind: string;
  orderId: string | null;
  orderNumber: number | null;
  materialCostMdl: number | null;
  materialSellPriceMdl: number | null;
  note: string | null;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
};

function formatLfRollModalDateOnly(isoDate: string, dateLoc: string): string {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? `${isoDate}T12:00:00` : isoDate;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(dateLoc, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function rowMatchesSearch(r: Row, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return r.name.toLowerCase().includes(s);
}

const LF_API = "/api/admin/large-format-materials";

function isSheetRow(r: Row): boolean {
  return r.materialForm === "sheet";
}

function fmt1(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? (Math.round(n * 10) / 10).toFixed(1) : "—";
}

export default function LargeFormatMaterialsPageClient() {
  const { t } = useLanguageStore();
  const locale = useLanguageStore((s) => s.locale);
  const lf = t.admin;
  const { items: rawItems, error: loadError, isLoading: loading, mutate } = useLargeFormatMaterials();
  const items = rawItems as Row[];
  const error = loadError ? (loadError instanceof Error ? loadError.message : lf.lfMaterialCatalogLoadErrorGeneric) : null;
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<null | { mode: "add" } | { mode: "edit"; row: Row }>(
    null,
  );
  const [receiptFor, setReceiptFor] = useState<Row | null>(null);
  /** Stocktake / movement history on the roll's unified stock variant. */
  const [stockOp, setStockOp] = useState<null | { op: "inventory" | "history"; row: Row }>(null);
  const [presetsFor, setPresetsFor] = useState<Row | null>(null);
  const [archiveAction, setArchiveAction] = useState<MaterialArchiveAction | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const [unarchiveBusyId, setUnarchiveBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(
    () => visibleMaterialRows(items, showArchive).filter((r) => rowMatchesSearch(r, search)),
    [items, search, showArchive],
  );

  const load = useCallback(async () => { await mutate(); }, [mutate]);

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
            {lf.stockSections.lfMaterials.title}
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
              placeholder={lf.lfMaterialCatalogSearchPlaceholder}
              className="h-10 w-full pl-9 pr-3"
              autoComplete="off"
              aria-label={lf.lfMaterialCatalogSearchPlaceholder}
            />
          </div>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={showArchive}
              onChange={(e) => setShowArchive(e.target.checked)}
              className="rounded border-gray-300"
            />
            {t.admin.materialArchive.showArchive}
          </label>
          <Button
            type="button"
            size="sm"
            className="shrink-0"
            onClick={() => setModal({ mode: "add" })}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {lf.lfMaterialCatalogAdd}
          </Button>
        </div>
      </div>

      {error ? (
        <p className="mb-4 text-sm text-red-600">{error}</p>
      ) : null}
      {actionError ? (
        <p className="mb-4 text-sm text-red-600" role="alert">{actionError}</p>
      ) : null}

      {!error && loading ? (
        <div className="flex justify-center py-20 text-gray-400">
          <Loader2 className="h-8 w-8 animate-spin" aria-hidden />
        </div>
      ) : !error && filtered.length === 0 ? (
        <p className="text-sm text-gray-600">{lf.lfMaterialCatalogSearchEmpty}</p>
      ) : !error ? (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full min-w-[1280px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColName}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColRollWidthM}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColPrintableWidthM}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColStockLm}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColAvgLm}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColPurchaseM2}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColEffectiveCostLm}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColFinalRetailLm}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColFinalDealerLm}</th>
                <th className="px-3 py-2.5">{lf.lfMaterialCatalogColActive}</th>
                <th className="px-3 py-2.5 text-right">{lf.lfMaterialCatalogColActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((r) => (
                <tr
                  key={r.id}
                  className={cn(
                    "border-b border-gray-100 align-middle transition-colors hover:bg-amber-50/40",
                    !r.isActive && "bg-gray-50/60 text-gray-400 opacity-70",
                  )}
                >
                  <td className="px-3 py-2.5 font-medium text-gray-900">
                    <span className="inline-flex items-center gap-1.5">
                      {r.name}
                      {isSheetRow(r) ? (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-800 ring-1 ring-sky-100">
                          {lf.lfSheet.formSheet}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  {isSheetRow(r) ? (
                    <>
                      {/* Sheet material: sheet size, margin, stock in sheets, cost per sheet. */}
                      <td className="px-3 py-2.5 tabular-nums text-gray-700">
                        <span className="block text-[10px] uppercase tracking-wide text-gray-400">{lf.lfSheet.colSheetSize}</span>
                        {r.sheetWidthCm != null && r.sheetHeightCm != null
                          ? `${lfSheetSizeCmLabel({ sheetWidthCm: r.sheetWidthCm, sheetHeightCm: r.sheetHeightCm })} см`
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-gray-700">
                        <span className="block text-[10px] uppercase tracking-wide text-gray-400">{lf.lfSheet.colMargin}</span>
                        {r.sheetMarginMm} мм
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-gray-800">
                        <span className="block text-[10px] uppercase tracking-wide text-gray-400">{lf.lfSheet.colStockSheets}</span>
                        {Number.isFinite(r.stockLinearMeters) ? Math.round(r.stockLinearMeters) : "—"}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-gray-800">
                        <span className="block text-[10px] uppercase tracking-wide text-gray-400">{lf.lfSheet.colAvgPerSheet}</span>
                        {fmt1(r.avgPurchaseCostPerLinearMeter)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-gray-400">—</td>
                    </>
                  ) : (
                    <>
                  <td className="px-3 py-2.5 tabular-nums text-gray-700">{r.rollWidthMeters}</td>
                  <td className="px-3 py-2.5 tabular-nums text-gray-700">
                    {r.printableWidthMeters ?? "—"}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-gray-800">
                    {Number.isFinite(r.stockLinearMeters) ? r.stockLinearMeters.toFixed(1) : "—"}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-gray-800">
                    {r.avgPurchaseCostPerLinearMeter != null
                      ? (Math.round(r.avgPurchaseCostPerLinearMeter * 10) / 10).toFixed(1)
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-gray-800">
                    {r.purchaseCostPerSqmMdl != null
                      ? (Math.round(r.purchaseCostPerSqmMdl * 10) / 10).toFixed(1)
                      : "—"}
                  </td>
                    </>
                  )}
                  <td className="px-3 py-2.5 tabular-nums text-gray-800">
                    {(() => {
                      // Sheet rows: cost per sheet is already in «Ср. закупка/лист»; per-metre cost is meaningless.
                      if (isSheetRow(r)) return <span className="text-gray-400">—</span>;
                      const eff =
                        r.avgPurchaseCostPerLinearMeter != null
                          ? r.avgPurchaseCostPerLinearMeter
                          : r.costPerLinearMeter;
                      return typeof eff === "number" && Number.isFinite(eff)
                        ? (Math.round(eff * 10) / 10).toFixed(1)
                        : "—";
                    })()}
                  </td>
                  {isSheetRow(r) ? (
                    <>
                      <td className="px-3 py-2.5 tabular-nums font-medium text-gray-900">
                        <span className="block text-[10px] font-normal uppercase tracking-wide text-gray-400">{lf.lfSheet.colPricePerSheet}</span>
                        <span className="inline-flex items-baseline gap-1">
                          {r.effectiveRetailPricePerSheet ?? "—"}
                          {r.retailPricePerSheet != null ? (
                            <span
                              className="rounded bg-amber-50 px-1 text-[10px] font-normal uppercase tracking-wide text-amber-900 ring-1 ring-amber-100"
                              title={lf.lfSheet.pricePerSheetHint}
                            >
                              {lf.lfMaterialCatalogManualPriceBadge}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums font-medium text-gray-900">
                        <span className="block text-[10px] font-normal uppercase tracking-wide text-gray-400">{lf.lfSheet.colPricePerSheet}</span>
                        <span className="inline-flex items-baseline gap-1">
                          {r.effectiveDealerPricePerSheet ?? "—"}
                          {r.dealerPricePerSheet != null ? (
                            <span
                              className="rounded bg-amber-50 px-1 text-[10px] font-normal uppercase tracking-wide text-amber-900 ring-1 ring-amber-100"
                              title={lf.lfSheet.pricePerSheetHint}
                            >
                              {lf.lfMaterialCatalogManualPriceBadge}
                            </span>
                          ) : null}
                        </span>
                      </td>
                    </>
                  ) : (
                    <>
                  <td className="px-3 py-2.5 tabular-nums font-medium text-gray-900">
                    <span className="inline-flex items-baseline gap-1">
                      {r.effectiveRetailPricePerLinearMeter}
                      {r.manualFinalRetailPricePerLinearMeter != null ? (
                        <span
                          className="rounded bg-amber-50 px-1 text-[10px] font-normal uppercase tracking-wide text-amber-900 ring-1 ring-amber-100"
                          title={lf.lfMaterialCatalogManualPriceHint}
                        >
                          {lf.lfMaterialCatalogManualPriceBadge}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums font-medium text-gray-900">
                    <span className="inline-flex items-baseline gap-1">
                      {r.effectiveDealerPricePerLinearMeter}
                      {r.manualFinalDealerPricePerLinearMeter != null ? (
                        <span
                          className="rounded bg-amber-50 px-1 text-[10px] font-normal uppercase tracking-wide text-amber-900 ring-1 ring-amber-100"
                          title={lf.lfMaterialCatalogManualPriceHint}
                        >
                          {lf.lfMaterialCatalogManualPriceBadge}
                        </span>
                      ) : null}
                    </span>
                  </td>
                    </>
                  )}
                  <td className="px-3 py-2.5">
                    {r.isActive ? (
                      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-100">
                        {lf.lfMaterialCatalogBadgeActive}
                      </span>
                    ) : (
                      <MaterialArchivedBadge />
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <AdminTableIconActions aria-label={lf.lfMaterialCatalogColActions}>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={adminTableOutlineLabeledButtonClass}
                        title={lf.lfMaterialCatalogReceiptBtn}
                        aria-label={lf.lfMaterialCatalogReceiptBtn}
                        onClick={() => setReceiptFor(r)}
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span className="hidden sm:inline">{lf.lfMaterialCatalogReceiptBtn}</span>
                      </Button>
                      {r.stockVariantId ? (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className={adminTableOutlineIconButtonClass}
                            title={t.stock.actionInventory}
                            aria-label={t.stock.actionInventory}
                            onClick={() => setStockOp({ op: "inventory", row: r })}
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className={adminTableOutlineIconButtonClass}
                            title={t.stock.actionHistory}
                            aria-label={t.stock.actionHistory}
                            onClick={() => setStockOp({ op: "history", row: r })}
                          >
                            <History className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        </>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={adminTableOutlineLabeledButtonClass}
                        title={lf.lfSizePresetsBtn}
                        aria-label={lf.lfSizePresetsBtn}
                        onClick={() => setPresetsFor(r)}
                      >
                        <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span className="hidden sm:inline">
                          {r.sizePresets && r.sizePresets.length > 0
                            ? lf.lfSizePresetsCountBadge(r.sizePresets.length)
                            : lf.lfSizePresetsBtn}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={adminTableOutlineIconButtonClass}
                        title={lf.lfMaterialCatalogModalEditTitle}
                        aria-label={lf.lfMaterialCatalogModalEditTitle}
                        onClick={() => setModal({ mode: "edit", row: r })}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                      <MaterialArchiveRowActions
                        archived={!r.isActive}
                        unarchiveBusy={unarchiveBusyId === r.id}
                        onArchive={() => setArchiveAction({ kind: "archive", id: r.id, name: r.name })}
                        onDeleteForever={() => setArchiveAction({ kind: "delete", id: r.id, name: r.name })}
                        onUnarchive={() => {
                          void (async () => {
                            setUnarchiveBusyId(r.id);
                            setActionError(null);
                            const err = await setMaterialArchived(LF_API, r.id, false, locale);
                            setUnarchiveBusyId(null);
                            if (err) setActionError(err);
                            else void load();
                          })();
                        }}
                      />
                    </AdminTableIconActions>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <MaterialArchiveDialog
        apiBase={LF_API}
        action={archiveAction}
        onClose={() => setArchiveAction(null)}
        onDone={() => {
          setArchiveAction(null);
          void load();
        }}
      />

      {receiptFor ? (
        <LfRollReceiptModal
          material={receiptFor}
          onClose={() => setReceiptFor(null)}
          onReceiptSaved={load}
        />
      ) : null}

      {stockOp ? <LfRollStockOpModal op={stockOp.op} row={stockOp.row} onClose={() => setStockOp(null)} onChanged={load} /> : null}

      {presetsFor ? (
        <LfSizePresetsModal
          material={presetsFor}
          onClose={() => setPresetsFor(null)}
          onChanged={load}
        />
      ) : null}

      {modal ? (
        <LfMaterialModal
          mode={modal.mode}
          initial={modal.mode === "edit" ? modal.row : null}
          onClose={() => setModal(null)}
          onSaved={async () => {
            setModal(null);
            await load();
          }}
          saving={saving}
          setSaving={setSaving}
        />
      ) : null}
    </main>
  );
}

/** Stocktake / history of a roll through the unified stock modals (its variant holds the balance). */
function LfRollStockOpModal({
  op,
  row,
  onClose,
  onChanged,
}: {
  op: "inventory" | "history";
  row: Row;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const variant: StockVariantJson | null = materialStockVariantJson({
    stockVariantId: row.stockVariantId,
    stockSku: row.stockSku,
    stockQuantity: row.stockLinearMeters,
    avgCost: row.avgPurchaseCostPerLinearMeter,
    purchaseCost: row.costPerLinearMeter,
    isActive: row.isActive,
  });
  if (!variant) return null;
  // Sheet materials count whole sheets; rolls, metres.
  const unit: StockUnit = isSheetRow(row) ? StockUnit.Sheets : StockUnit.Meters;
  return op === "inventory" ? (
    <StockInventoryModal
      variant={variant}
      itemName={row.name}
      unit={unit}
      onClose={onClose}
      onSaved={onChanged}
    />
  ) : (
    <StockHistoryModal
      variant={variant}
      itemName={row.name}
      unit={unit}
      onClose={onClose}
      onChanged={onChanged}
    />
  );
}

function LfRollReceiptModal({
  material,
  onClose,
  onReceiptSaved,
}: {
  material: Row;
  onClose: () => void;
  onReceiptSaved: () => Promise<void>;
}) {
  useBodyScrollLock();
  const { t, locale } = useLanguageStore();
  const lf = t.admin;
  /** Sheet material (VATMAN A1): whole sheets, average per sheet. */
  const sheet: boolean = isSheetRow(material);
  /** «+2 листа» / «−1.5 m»: sheets with plural forms, rolls in metres. */
  const qtyLabel = (q: number): string => (sheet ? lf.lfSheet.sheetsQty(q) : `${q} m`);
  const [qtyStr, setQtyStr] = useState("");
  const [totalStr, setTotalStr] = useState("");
  const [purchasedAt, setPurchasedAt] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [provisional, setProvisional] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<
    {
      id: string;
      quantityLinearMeters: number;
      totalCostMdl: number;
      purchasedAt: string;
      supplier: string | null;
      note: string | null;
      createdBy: { id: string; name: string } | null;
    }[]
  >([]);
  const [histLoading, setHistLoading] = useState(true);
  const [consumptionRows, setConsumptionRows] = useState<LfRollConsumptionMovementRow[]>(
    [],
  );
  const [consumeLoading, setConsumeLoading] = useState(true);

  const loadHist = useCallback(() => {
    setHistLoading(true);
    void fetch(`/api/admin/large-format-materials/${material.id}/receipts`)
      .then((r) => (r.ok ? r.json() : null))
      .then((raw: { items?: typeof history } | null) => {
        setHistory(raw?.items ?? []);
      })
      .catch(() => setHistory([]))
      .finally(() => setHistLoading(false));
  }, [material.id]);

  const loadConsume = useCallback(() => {
    setConsumeLoading(true);
    void fetch(`/api/admin/large-format-materials/${material.id}/stock-movements`)
      .then((r) => (r.ok ? r.json() : null))
      .then((raw: { items?: LfRollConsumptionMovementRow[] } | null) => {
        setConsumptionRows(raw?.items ?? []);
      })
      .catch(() => setConsumptionRows([]))
      .finally(() => setConsumeLoading(false));
  }, [material.id]);

  useEffect(() => {
    loadHist();
    loadConsume();
  }, [loadHist, loadConsume]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // An Esc already claimed by a confirm on top (AdminConfirmDialog) is not for this modal.
      if (isUnclaimedEscape(e) && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const lastUnitCost: number | null =
    material.avgPurchaseCostPerLinearMeter ?? material.costPerLinearMeter;
  const parsedQty: number = Number.parseFloat(qtyStr.replace(",", "."));
  const effectiveTotalStr: string = provisional
    ? provisionalTotalInput(Number.isFinite(parsedQty) ? parsedQty : null, lastUnitCost, true)
    : totalStr;

  async function submit(): Promise<void> {
    setError(null);
    const qty = parsedQty;
    const total = Number.parseInt(effectiveTotalStr.replace(/\s/g, ""), 10);
    if (!(qty > 0) || !Number.isFinite(qty) || (sheet && !Number.isInteger(qty))) {
      setError("qty");
      return;
    }
    if (!Number.isFinite(total) || total < 0) {
      setError("total");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/large-format-materials/${material.id}/receipt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(sheet ? { quantitySheets: qty } : { quantityLinearMeters: qty }),
          totalCostMdl: total,
          purchasedAt,
          supplier: supplier.trim() || null,
          note: note.trim() || null,
          isProvisional: provisional,
        }),
      });
      if (!res.ok) {
        setError("fail");
        return;
      }
      setQtyStr("");
      setTotalStr("");
      setProvisional(false);
      loadHist();
      loadConsume();
      await onReceiptSaved();
    } finally {
      setSaving(false);
    }
  }

  const dateLoc =
    locale === "ro" ? "ro-RO" : locale === "ru" ? "ru-RU" : "en-US";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button
        type="button"
        className="absolute inset-0 touch-none bg-black/45"
        aria-label={t.cabinet.orderFileClose}
        onClick={() => {
          if (!saving) onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lf-roll-receipt-modal-title"
        className="relative flex max-h-[min(92vh,760px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-2xl ring-1 ring-black/5"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-4 py-4 sm:px-5">
          <div className="min-w-0 pr-2">
            <h2
              id="lf-roll-receipt-modal-title"
              className="text-lg font-bold tracking-tight text-gray-900"
            >
              {sheet ? lf.lfSheet.receiptTitle : lf.lfRollReceiptModalTitle}
            </h2>
            <p className="mt-1 line-clamp-2 text-sm leading-snug text-gray-600">{material.name}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!saving) onClose();
            }}
            disabled={saving}
            className="shrink-0 rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 disabled:pointer-events-none disabled:opacity-50"
            aria-label={t.cabinet.orderFileClose}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 shadow-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-gray-600 sm:col-span-2">
                {sheet ? lf.lfSheet.receiptQtySheets : lf.lfRollReceiptQtyLm}
                <Input
                  className="mt-1 h-9 bg-white"
                  inputMode={sheet ? "numeric" : "decimal"}
                  value={qtyStr}
                  onChange={(e) => setQtyStr(e.target.value)}
                  disabled={saving}
                />
              </label>
              <label className="block text-xs font-medium text-gray-600">
                {lf.lfRollReceiptTotalMdl}
                {sheet ? (
                  <span className="ml-1 font-normal text-gray-400">({lf.lfSheet.receiptAvgHint})</span>
                ) : null}
                <Input
                  className="mt-1 h-9 bg-white"
                  inputMode="numeric"
                  value={effectiveTotalStr}
                  onChange={(e) => setTotalStr(e.target.value)}
                  disabled={saving || provisional}
                />
              </label>
              <label className="block text-xs font-medium text-gray-600">
                {lf.lfRollReceiptDate}
                <div className="mt-1">
                  <DatePicker
                    value={purchasedAt}
                    onChange={setPurchasedAt}
                    locale={locale}
                    t={t}
                    clearable={false}
                    disabled={saving}
                    ariaLabel={lf.lfRollReceiptDate}
                  />
                </div>
              </label>
              <label className="block text-xs font-medium text-gray-600 sm:col-span-2">
                {lf.lfRollReceiptSupplier}
                <Input
                  className="mt-1 h-9 bg-white"
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  disabled={saving}
                />
              </label>
              <label className="block text-xs font-medium text-gray-600 sm:col-span-2">
                {lf.lfRollReceiptNote}
                <Input
                  className="mt-1 h-9 bg-white"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={saving}
                />
              </label>
              <div className="sm:col-span-2">
                <ProvisionalPriceToggle
                  checked={provisional}
                  onChange={setProvisional}
                  unitCost={lastUnitCost}
                  disabled={saving}
                />
              </div>
            </div>
            {error ? (
              <p className="mt-3 text-sm text-red-600">{lf.lfRollReceiptFailed}</p>
            ) : null}
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <section
              className="flex flex-col rounded-xl border border-emerald-200/80 bg-gradient-to-b from-emerald-50/90 to-white p-4 shadow-sm"
              aria-label={lf.lfRollReceiptHistory}
            >
              <div className="mb-3 flex items-center gap-2 text-emerald-950">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200/80">
                  <PackagePlus className="h-4 w-4 shrink-0" aria-hidden />
                </span>
                <h3 className="text-sm font-semibold leading-tight">{lf.lfRollReceiptHistory}</h3>
              </div>
              {histLoading ? (
                <div className="flex flex-1 items-center justify-center py-8 text-gray-400">
                  <Loader2 className="h-7 w-7 animate-spin" aria-hidden />
                </div>
              ) : history.length === 0 ? (
                <p className="py-6 text-center text-xs text-gray-500">—</p>
              ) : (
                <ul className="max-h-52 space-y-2 overflow-y-auto pr-0.5">
                  {history.map((h) => (
                    <li
                      key={h.id}
                      className="rounded-lg border border-emerald-100/90 bg-white/90 px-3 py-2.5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold tabular-nums text-emerald-900">
                          +{qtyLabel(h.quantityLinearMeters)}
                        </span>
                        <time
                          className="text-[11px] font-medium text-gray-500"
                          dateTime={h.purchasedAt}
                        >
                          {formatLfRollModalDateOnly(h.purchasedAt, dateLoc)}
                        </time>
                      </div>
                      <p className="mt-1 text-xs font-medium text-gray-900">
                        {h.totalCostMdl} {t.admin.currency}
                      </p>
                      {h.createdBy ? (
                        <p className="mt-1 text-[11px] text-gray-500">{h.createdBy.name}</p>
                      ) : null}
                      {h.supplier ? (
                        <p className="mt-1 text-[11px] text-gray-600">{h.supplier}</p>
                      ) : null}
                      {h.note ? (
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-gray-500">
                          {h.note}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section
              className="flex flex-col rounded-xl border border-amber-200/80 bg-gradient-to-b from-amber-50/80 to-white p-4 shadow-sm"
              aria-label={sheet ? lf.lfSheet.consumptionHistory : lf.lfRollConsumptionHistory}
            >
              <div className="mb-3 flex items-center gap-2 text-amber-950">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-900 ring-1 ring-amber-200/80">
                  <PackageMinus className="h-4 w-4 shrink-0" aria-hidden />
                </span>
                <h3 className="text-sm font-semibold leading-tight">
                  {sheet ? lf.lfSheet.consumptionHistory : lf.lfRollConsumptionHistory}
                </h3>
              </div>
              {consumeLoading ? (
                <div className="flex flex-1 items-center justify-center py-8 text-gray-400">
                  <Loader2 className="h-7 w-7 animate-spin" aria-hidden />
                </div>
              ) : consumptionRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-gray-500">{lf.stockConsumptionEmpty}</p>
              ) : (
                <ul className="max-h-52 space-y-2 overflow-y-auto pr-0.5">
                  {consumptionRows.map((row) => {
                    const when = new Date(row.createdAt).toLocaleString(dateLoc, {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                    const qtyDisp =
                      row.quantityLinearMeters > 0
                        ? `+${qtyLabel(row.quantityLinearMeters)}`
                        : qtyLabel(row.quantityLinearMeters);
                    const outflow = row.quantityLinearMeters < 0;
                    return (
                      <li
                        key={row.id}
                        className={cn(
                          "rounded-lg border px-3 py-2.5 shadow-sm bg-white/90",
                          outflow ? "border-amber-100/90" : "border-gray-100",
                        )}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span
                            className={cn(
                              "text-sm font-semibold tabular-nums",
                              outflow ? "text-amber-900" : "text-gray-900",
                            )}
                          >
                            {qtyDisp}
                          </span>
                          <time className="text-[11px] font-medium text-gray-500">{when}</time>
                        </div>
                        <p className="mt-0.5 text-xs font-medium text-gray-800">
                          {stockConsumptionKindLabel(row.kind, lf, t.stock)}
                        </p>
                        {row.orderNumber != null && row.orderId ? (
                          <p className="mt-1">
                            <Link
                              href={`/admin/orders/${row.orderId}/edit`}
                              prefetch={false}
                              className="text-xs font-medium text-gold underline decoration-gold/30 hover:text-amber-900"
                            >
                              {lf.stockConsumptionOrderNumber(row.orderNumber)}
                            </Link>
                          </p>
                        ) : row.orderNumber != null ? (
                          <p className="mt-1 text-xs text-gray-700">
                            {lf.stockConsumptionOrderNumber(row.orderNumber)}
                          </p>
                        ) : null}
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-600">
                          <span>
                            {lf.stockConsumptionLabelMaterialCost}:{" "}
                            {row.materialCostMdl != null
                              ? `${row.materialCostMdl} ${t.admin.currency}`
                              : "—"}
                          </span>
                          <span>
                            {lf.stockConsumptionLabelMaterialSell}:{" "}
                            {row.materialSellPriceMdl != null
                              ? `${row.materialSellPriceMdl} ${t.admin.currency}`
                              : "—"}
                          </span>
                        </div>
                        {row.createdBy ? (
                          <p className="mt-1 text-[11px] text-gray-500">{row.createdBy.name}</p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-100 bg-gray-50/90 px-4 py-3 sm:px-5">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
            size="sm"
          >
            {lf.lfMaterialCatalogCancel}
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={saving} size="sm">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {lf.lfRollReceiptSave}
          </Button>
        </div>
      </div>
    </div>
  );
}

function LfMaterialModal({
  mode,
  initial,
  onClose,
  onSaved,
  saving,
  setSaving,
}: {
  mode: "add" | "edit";
  initial: Row | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  saving: boolean;
  setSaving: (v: boolean) => void;
}) {
  useBodyScrollLock();
  const { t } = useLanguageStore();
  const lf = t.admin;
  const [name, setName] = useState(initial?.name ?? "");
  const [rollW, setRollW] = useState(initial?.rollWidthMeters ?? "1.07");
  const [printableW, setPrintableW] = useState(initial?.printableWidthMeters ?? "");
  const [manualRetail, setManualRetail] = useState(
    initial?.manualFinalRetailPricePerLinearMeter != null
      ? String(initial.manualFinalRetailPricePerLinearMeter)
      : "",
  );
  const [manualDealer, setManualDealer] = useState(
    initial?.manualFinalDealerPricePerLinearMeter != null
      ? String(initial.manualFinalDealerPricePerLinearMeter)
      : "",
  );
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  /** Рулон (metres) | Лист (whole sheets, e.g. VATMAN A1 61×86). */
  const [form, setForm] = useState<"roll" | "sheet">(initial?.materialForm === "sheet" ? "sheet" : "roll");
  const [sheetW, setSheetW] = useState(String(initial?.sheetWidthCm ?? LF_SHEET_DEFAULT_WIDTH_CM));
  const [sheetH, setSheetH] = useState(String(initial?.sheetHeightCm ?? LF_SHEET_DEFAULT_HEIGHT_CM));
  const [marginMm, setMarginMm] = useState(String(initial?.sheetMarginMm ?? LF_SHEET_DEFAULT_MARGIN_MM));
  const [sheetRetail, setSheetRetail] = useState(
    initial?.retailPricePerSheet != null ? String(initial.retailPricePerSheet) : "",
  );
  const [sheetDealer, setSheetDealer] = useState(
    initial?.dealerPricePerSheet != null ? String(initial.dealerPricePerSheet) : "",
  );
  const isSheet = form === "sheet";
  const [err, setErr] = useState("");
  const [refInkPerSqm, setRefInkPerSqm] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/admin/print-economics-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (d: {
          inkMlPerSqmLargeFormatRoll?: number;
          inkMlPerSqm?: number;
          avgInkCostPerMlMdl?: number;
        } | null) => {
          if (
            cancelled ||
            !d ||
            (typeof d.inkMlPerSqmLargeFormatRoll !== "number" &&
              typeof d.inkMlPerSqm !== "number") ||
            typeof d.avgInkCostPerMlMdl !== "number"
          ) {
            return;
          }
          const norm =
            typeof d.inkMlPerSqmLargeFormatRoll === "number"
              ? d.inkMlPerSqmLargeFormatRoll
              : d.inkMlPerSqm ?? 0;
          setRefInkPerSqm(
            Math.round(norm * d.avgInkCostPerMlMdl * 100) / 100,
          );
        },
      );
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveCogsLm =
    initial != null
      ? initial.avgPurchaseCostPerLinearMeter ?? initial.costPerLinearMeter
      : null;

  async function submit(): Promise<void> {
    setErr("");
    const parseOptionalNonneg = (s: string): number | "invalid" | null => {
      const t = s.trim().replace(/\s/g, "");
      if (t === "") return null;
      const n = Number.parseInt(t, 10);
      if (!Number.isFinite(n) || n < 0) return "invalid";
      return n;
    };
    const mr = parseOptionalNonneg(manualRetail);
    const md = parseOptionalNonneg(manualDealer);
    if (mr === "invalid" || md === "invalid") {
      setErr("validation");
      return;
    }
    const parseCm = (v: string): number => Number.parseFloat(v.trim().replace(",", "."));
    const sr = parseOptionalNonneg(sheetRetail);
    const sd = parseOptionalNonneg(sheetDealer);
    const sw = parseCm(sheetW);
    const sh = parseCm(sheetH);
    const mm = Number.parseInt(marginMm.trim(), 10);
    if (isSheet) {
      if (!(sw > 0) || !(sh > 0)) {
        setErr(lf.lfSheet.sheetSizeRequired);
        return;
      }
      if (!Number.isInteger(mm) || mm < 0 || mm > 100 || sr === "invalid" || sd === "invalid") {
        setErr("validation");
        return;
      }
    } else {
      // VATMAN rows were saved as 61 / 55 «metres»: centimetres in the metres field.
      const w = parseCm(rollW);
      if (!(w > 0) || w > LF_ROLL_WIDTH_MAX_METERS) {
        setErr(lf.lfSheet.rollWidthInCmHint);
        return;
      }
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        materialForm: form,
        finalRetailPricePerLinearMeter: 0,
        finalDealerPricePerLinearMeter: 0,
        isActive,
      };
      if (isSheet) {
        payload.sheetWidthCm = sw;
        payload.sheetHeightCm = sh;
        payload.sheetMarginMm = mm;
        payload.retailPricePerSheet = sr;
        payload.dealerPricePerSheet = sd;
      } else {
        payload.rollWidthMeters = rollW.trim().replace(",", ".");
        payload.manualFinalRetailPricePerLinearMeter = mr;
        payload.manualFinalDealerPricePerLinearMeter = md;
        if (printableW.trim() !== "") {
          payload.printableWidthMeters = printableW.trim();
        } else if (mode === "edit") {
          payload.printableWidthMeters = null;
        }
      }
      const url =
        mode === "add"
          ? "/api/admin/large-format-materials"
          : `/api/admin/large-format-materials/${initial!.id}`;
      const res = await fetch(url, {
        method: mode === "add" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        // Server reasons are Russian sentences (roll width in cm, sheet size, roll ↔ sheet blocked).
        const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
        setErr(
          typeof body?.code === "string" && typeof body.error === "string" ? body.error : "Save failed",
        );
        return;
      }
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-gray-200 bg-white p-6 shadow-xl">
        <h2 className="text-lg font-semibold text-gray-900">
          {mode === "add" ? lf.lfMaterialCatalogModalAddTitle : lf.lfMaterialCatalogModalEditTitle}
        </h2>
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium text-gray-700">{lf.lfMaterialCatalogColName}</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-10" />
          <div>
            <span className="text-xs text-gray-600">{lf.lfSheet.formLabel}</span>
            <div className="mt-1 inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5" role="radiogroup">
              {(["roll", "sheet"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={form === f}
                  onClick={() => {
                    setForm(f);
                    setErr("");
                  }}
                  className={cn(
                    "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                    form === f ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:text-gray-800",
                  )}
                >
                  {f === "roll" ? lf.lfSheet.formRoll : lf.lfSheet.formSheet}
                </button>
              ))}
            </div>
            {mode === "edit" && (initial?.materialForm === "sheet" ? "sheet" : "roll") !== form ? (
              <p className="mt-1 text-[10px] leading-snug text-amber-800">{lf.lfSheet.formSwitchHint}</p>
            ) : null}
          </div>
          {isSheet ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-gray-600">{lf.lfSheet.sheetWidthCm}</label>
                  <Input value={sheetW} onChange={(e) => setSheetW(e.target.value)} className="h-9" inputMode="decimal" placeholder="61" />
                </div>
                <div>
                  <label className="text-xs text-gray-600">{lf.lfSheet.sheetHeightCm}</label>
                  <Input value={sheetH} onChange={(e) => setSheetH(e.target.value)} className="h-9" inputMode="decimal" placeholder="86" />
                </div>
                <div>
                  <label className="text-xs text-gray-600">{lf.lfSheet.marginMm}</label>
                  <Input value={marginMm} onChange={(e) => setMarginMm(e.target.value)} className="h-9" inputMode="numeric" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-600">{lf.lfSheet.retailPerSheet}</label>
                  <Input value={sheetRetail} onChange={(e) => setSheetRetail(e.target.value)} className="h-9" inputMode="numeric" placeholder="—" />
                </div>
                <div>
                  <label className="text-xs text-gray-600">{lf.lfSheet.dealerPerSheet}</label>
                  <Input value={sheetDealer} onChange={(e) => setSheetDealer(e.target.value)} className="h-9" inputMode="numeric" placeholder="—" />
                </div>
              </div>
              <p className="text-[10px] leading-relaxed text-gray-500">{lf.lfSheet.pricePerSheetHint}</p>
              <div className="rounded-lg border border-gray-100 bg-gray-50/90 p-3">
                <p className="text-xs font-semibold text-gray-800">{lf.lfSheet.colAvgPerSheet}</p>
                <p className="mt-1 text-sm tabular-nums text-gray-900">
                  {initial?.costPerSheet != null ? `${Math.round(initial.costPerSheet * 10000) / 10000} ${t.admin.currency} / ${lf.lfSheet.sheetsShort}` : "—"}
                </p>
              </div>
            </>
          ) : (
            <>
          <div>
            <label className="text-xs text-gray-600">{lf.lfMaterialCatalogColRollWidthM}</label>
            <Input value={rollW} onChange={(e) => setRollW(e.target.value)} className="h-9" />
            <p className="mt-1 text-[10px] text-gray-500">{lf.lfSheet.rollWidthInCmHint}</p>
          </div>
          <div>
            <label className="text-xs text-gray-600">{lf.lfMaterialCatalogColPrintableWidthM}</label>
            <Input
              value={printableW}
              onChange={(e) => setPrintableW(e.target.value)}
              className="h-9"
              placeholder=""
            />
            <p className="mt-1 text-[10px] text-gray-500">{lf.lfMaterialCatalogPrintableWidthHint}</p>
          </div>

          <div className="rounded-lg border border-gray-100 bg-gray-50/90 p-3">
            <p className="text-xs font-semibold text-gray-800">{lf.lfMaterialCatalogColEffectiveCostLm}</p>
            <p className="mt-1 text-sm tabular-nums text-gray-900">
              {effectiveCogsLm != null && Number.isFinite(Number(effectiveCogsLm))
                ? `${Math.round(Number(effectiveCogsLm) * 10000) / 10000} ${t.admin.currency} / m`
                : "—"}
            </p>
            <p className="mt-2 text-[10px] leading-relaxed text-gray-500">
              {lf.lfMaterialCatalogEffectiveCostHint}
            </p>
          </div>

          {refInkPerSqm != null ? (
            <p className="text-[10px] leading-relaxed text-gray-500">
              {lf.lfMaterialCatalogReferenceInkCostPerSqm}:{" "}
              <span className="font-medium text-gray-700">
                {refInkPerSqm.toLocaleString()} {t.admin.currency}/m²
              </span>
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-600">
                {lf.lfMaterialCatalogManualRetailLmOptional}
              </label>
              <Input
                value={manualRetail}
                onChange={(e) => setManualRetail(e.target.value)}
                className="h-9"
                inputMode="numeric"
                placeholder="—"
              />
            </div>
            <div>
              <label className="text-xs text-gray-600">
                {lf.lfMaterialCatalogManualDealerLmOptional}
              </label>
              <Input
                value={manualDealer}
                onChange={(e) => setManualDealer(e.target.value)}
                className="h-9"
                inputMode="numeric"
                placeholder="—"
              />
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-gray-500">{lf.lfMaterialCatalogManualPriceHint}</p>
            </>
          )}
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-gray-300"
              />
              {lf.lfMaterialCatalogColActive}
            </label>
          </div>
          {err ? <p className="text-sm text-red-600">{err}</p> : null}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {lf.lfMaterialCatalogCancel}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void submit()}
            disabled={saving || !name.trim()}
            className="gap-2"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {lf.lfMaterialCatalogSave}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface DraftPresetRow {
  /** Optional persisted id; absent on freshly added in-memory rows. */
  id?: string;
  /** Stable React key for new rows (uuid-ish). */
  localKey: string;
  widthCmStr: string;
  heightCmStr: string;
  retailStr: string;
  dealerStr: string;
  sortOrderStr: string;
  isActive: boolean;
  /** Server-side row this draft was built from (for dirty diff). */
  baseline?: LfSizePresetJson;
}

function snapshotToDraft(p: LfSizePresetJson): DraftPresetRow {
  return {
    id: p.id,
    localKey: p.id,
    widthCmStr: String(p.widthCm),
    heightCmStr: String(p.heightCm),
    retailStr: String(p.retailPriceMdl),
    dealerStr: String(p.dealerPriceMdl),
    sortOrderStr: String(p.sortOrder),
    isActive: p.isActive,
    baseline: p,
  };
}

function emptyDraft(): DraftPresetRow {
  return {
    localKey: `new-${Math.random().toString(36).slice(2)}-${Date.now()}`,
    widthCmStr: "",
    heightCmStr: "",
    retailStr: "",
    dealerStr: "",
    sortOrderStr: "0",
    isActive: true,
  };
}

function parseDraftToBody(d: DraftPresetRow): null | {
  widthCm: number;
  heightCm: number;
  retailPriceMdl: number;
  dealerPriceMdl: number;
  sortOrder: number;
  isActive: boolean;
} {
  const widthCm = Number.parseInt(d.widthCmStr.trim(), 10);
  const heightCm = Number.parseInt(d.heightCmStr.trim(), 10);
  const retail = Number.parseInt(d.retailStr.replace(/\s/g, ""), 10);
  const dealer = Number.parseInt(d.dealerStr.replace(/\s/g, ""), 10);
  const sortOrder = Number.parseInt(d.sortOrderStr.trim() || "0", 10);
  if (
    !Number.isFinite(widthCm) || widthCm <= 0 ||
    !Number.isFinite(heightCm) || heightCm <= 0 ||
    !Number.isFinite(retail) || retail < 0 ||
    !Number.isFinite(dealer) || dealer < 0 ||
    !Number.isFinite(sortOrder)
  ) {
    return null;
  }
  return {
    widthCm,
    heightCm,
    retailPriceMdl: retail,
    dealerPriceMdl: dealer,
    sortOrder,
    isActive: d.isActive,
  };
}

function draftDiffsFromBaseline(d: DraftPresetRow): boolean {
  if (!d.baseline) return true;
  const parsed = parseDraftToBody(d);
  if (!parsed) return true;
  const b = d.baseline;
  return (
    parsed.widthCm !== b.widthCm ||
    parsed.heightCm !== b.heightCm ||
    parsed.retailPriceMdl !== b.retailPriceMdl ||
    parsed.dealerPriceMdl !== b.dealerPriceMdl ||
    parsed.sortOrder !== b.sortOrder ||
    parsed.isActive !== b.isActive
  );
}

function LfSizePresetsModal({
  material,
  onClose,
  onChanged,
}: {
  material: Row;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  useBodyScrollLock();
  const { t } = useLanguageStore();
  const lf = t.admin;
  const [drafts, setDrafts] = useState<DraftPresetRow[]>(() =>
    (material.sizePresets ?? []).map(snapshotToDraft),
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DraftPresetRow | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // An Esc already claimed by a confirm on top (AdminConfirmDialog) is not for this modal.
      if (isUnclaimedEscape(e) && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  function patchDraft(key: string, patch: Partial<DraftPresetRow>): void {
    setDrafts((prev) => prev.map((d) => (d.localKey === key ? { ...d, ...patch } : d)));
  }

  async function deleteRow(d: DraftPresetRow): Promise<void> {
    setErr(null);
    if (!d.id) {
      setDrafts((prev) => prev.filter((r) => r.localKey !== d.localKey));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/large-format-materials/${material.id}/size-presets/${d.id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setErr(lf.lfSizePresetsSaveFailed);
        return;
      }
      setDrafts((prev) => prev.filter((r) => r.localKey !== d.localKey));
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function saveAll(): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      for (const d of drafts) {
        if (d.id && !draftDiffsFromBaseline(d)) continue;
        const body = parseDraftToBody(d);
        if (!body) {
          setErr(lf.lfSizePresetsSaveFailed);
          return;
        }
        const url = d.id
          ? `/api/admin/large-format-materials/${material.id}/size-presets/${d.id}`
          : `/api/admin/large-format-materials/${material.id}/size-presets`;
        const res = await fetch(url, {
          method: d.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          if (res.status === 409) {
            setErr(lf.lfSizePresetsDuplicateSizeError);
          } else {
            setErr(lf.lfSizePresetsSaveFailed);
          }
          return;
        }
        const json = (await res.json()) as { item?: LfSizePresetJson };
        if (json.item) {
          const saved = json.item;
          setDrafts((prev) =>
            prev.map((r) => (r.localKey === d.localKey ? snapshotToDraft(saved) : r)),
          );
        }
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-4"
      role="dialog"
      aria-modal
      aria-labelledby="lf-size-presets-title"
    >
      <div className="relative flex max-h-[min(92vh,720px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-4 py-4 sm:px-5">
          <div className="min-w-0 pr-2">
            <h2
              id="lf-size-presets-title"
              className="text-lg font-bold tracking-tight text-gray-900"
            >
              {lf.lfSizePresetsTitle}
            </h2>
            <p className="mt-1 line-clamp-2 text-sm leading-snug text-gray-600">{material.name}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!busy) onClose();
            }}
            disabled={busy}
            className="shrink-0 rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 disabled:pointer-events-none disabled:opacity-50"
            aria-label={t.cabinet.orderFileClose}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {drafts.length === 0 ? (
            <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              {lf.lfSizePresetsEmpty}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-100 shadow-sm">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
                  <tr>
                    <th className="px-2.5 py-2">{lf.lfSizePresetsWidthCm}</th>
                    <th className="px-2.5 py-2">{lf.lfSizePresetsHeightCm}</th>
                    <th className="px-2.5 py-2">{lf.lfSizePresetsRetail}</th>
                    <th className="px-2.5 py-2">{lf.lfSizePresetsDealer}</th>
                    <th className="px-2.5 py-2">{lf.lfSizePresetsSortOrder}</th>
                    <th className="px-2.5 py-2 text-center">{lf.lfSizePresetsActive}</th>
                    <th className="px-2.5 py-2 text-right">{lf.lfSizePresetsActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {drafts.map((d) => (
                    <tr key={d.localKey} className="align-middle">
                      <td className="px-2.5 py-1.5">
                        <Input
                          className="h-8 w-20 tabular-nums"
                          inputMode="numeric"
                          value={d.widthCmStr}
                          onChange={(e) => patchDraft(d.localKey, { widthCmStr: e.target.value })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <Input
                          className="h-8 w-20 tabular-nums"
                          inputMode="numeric"
                          value={d.heightCmStr}
                          onChange={(e) => patchDraft(d.localKey, { heightCmStr: e.target.value })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <Input
                          className="h-8 w-24 tabular-nums"
                          inputMode="numeric"
                          value={d.retailStr}
                          onChange={(e) => patchDraft(d.localKey, { retailStr: e.target.value })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <Input
                          className="h-8 w-24 tabular-nums"
                          inputMode="numeric"
                          value={d.dealerStr}
                          onChange={(e) => patchDraft(d.localKey, { dealerStr: e.target.value })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2.5 py-1.5">
                        <Input
                          className="h-8 w-16 tabular-nums"
                          inputMode="numeric"
                          value={d.sortOrderStr}
                          onChange={(e) => patchDraft(d.localKey, { sortOrderStr: e.target.value })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={d.isActive}
                          onChange={(e) => patchDraft(d.localKey, { isActive: e.target.checked })}
                          disabled={busy}
                          className="h-4 w-4 cursor-pointer rounded border-gray-300"
                          aria-label={lf.lfSizePresetsActive}
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            adminTableOutlineIconButtonClass,
                            "border-red-100 text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700",
                          )}
                          title={lf.lfMaterialCatalogDelete}
                          aria-label={lf.lfMaterialCatalogDelete}
                          onClick={() => {
                            if (d.id) {
                              setPendingDelete(d);
                            } else {
                              setDrafts((prev) => prev.filter((r) => r.localKey !== d.localKey));
                            }
                          }}
                          disabled={busy}
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDrafts((prev) => [...prev, emptyDraft()])}
              disabled={busy}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {lf.lfSizePresetsAdd}
            </Button>
          </div>

          {err ? <p className="mt-3 text-sm text-red-600">{err}</p> : null}
        </div>

        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-100 bg-gray-50/90 px-4 py-3 sm:px-5">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} size="sm">
            {lf.lfMaterialCatalogCancel}
          </Button>
          <Button type="button" onClick={() => void saveAll()} disabled={busy} size="sm">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {lf.lfMaterialCatalogSave}
          </Button>
        </div>

        <AdminConfirmDialog
          open={pendingDelete != null}
          title={lf.lfSizePresetsDeleteConfirmTitle}
          description={
            pendingDelete != null
              ? lf.lfSizePresetsDeleteConfirmBody(
                  `${pendingDelete.widthCmStr}×${pendingDelete.heightCmStr}`,
                )
              : ""
          }
          confirmLabel={lf.lfMaterialCatalogDelete}
          cancelLabel={lf.lfMaterialCatalogCancel}
          busy={busy}
          onClose={() => {
            if (!busy) setPendingDelete(null);
          }}
          onConfirm={() => {
            void (async () => {
              const d = pendingDelete;
              setPendingDelete(null);
              if (d) await deleteRow(d);
            })();
          }}
        />
      </div>
    </div>
  );
}
