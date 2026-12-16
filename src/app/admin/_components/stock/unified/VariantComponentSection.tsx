"use client";

import useSWR from "swr";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { parseAmountMdl, sanitizeMoneyInput } from "@/lib/money";
import { localizedStockName, type StockComponentOptionJson, type StockVariantJson } from "@/lib/stock/unified/adminTypes";
import { formatQuantity } from "@/lib/stock/unified/quantity";
import { assemblableQuantity, assembledUnitCost } from "@/lib/stock/unified/variantComponent";
import type { VariantDraft } from "@/lib/stock/unified/variantGrid";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { stockSwrFetcher } from "./stockApi";

const NONE = "";

function optionName(o: StockComponentOptionJson, locale: string): string {
  return [localizedStockName(o, locale), o.label].filter(Boolean).join(" · ");
}

/**
 * «Состав и вторая сторона» of a sublimation item, one row per variant: the
 * second stock item an order takes with it (pillow cover → insert), how many
 * finished pieces both balances make and what one costs, and the surcharge for
 * print on the second side. Saved with the variant. Notebooks
 * (`secondSideOnly`): just the back-cover surcharge.
 */
export function VariantComponentSection({
  drafts,
  saved,
  canLink,
  secondSideOnly = false,
  disabled,
  onPatch,
}: {
  drafts: readonly VariantDraft[];
  saved: readonly StockVariantJson[];
  /** Order lines of this item take a component (sublimation only, not mugs). */
  canLink: boolean;
  /** Notebooks: only «Печать на второй стороне» (the back cover), no «Состав». */
  secondSideOnly?: boolean;
  disabled: boolean;
  onPatch: (key: string, patch: Partial<VariantDraft>) => void;
}) {
  const { t, locale } = useLanguageStore();
  const p = t.pillows.stock;
  const nb = t.notebook.backSide;
  const { data } = useSWR<{ options: StockComponentOptionJson[] }>(
    secondSideOnly ? null : "/api/admin/stock/components",
    stockSwrFetcher,
  );
  const options: StockComponentOptionJson[] = data?.options ?? [];
  const money = (n: number | null): string =>
    n == null ? p.costUnknown : n.toLocaleString(locale, { maximumFractionDigits: 2 });

  return (
    <section className="mt-6 rounded-xl border border-gray-100 bg-gray-50/60 p-3 sm:p-4" data-testid="variant-components">
      <h3 className="text-sm font-semibold text-gray-800">{secondSideOnly ? nb.stockTitle : p.title}</h3>
      <p className="mt-0.5 text-[11px] text-gray-500">
        {secondSideOnly ? nb.stockHint : `${p.hint} ${p.secondSideHint}`}
      </p>
      <div className="mt-3 space-y-3">
        {drafts.map((d) => {
          const variant = saved.find((v) => v.id === d.id);
          const component = options.find((o) => o.id === d.componentVariantId);
          const perPiece: number = Math.max(1, Number.parseInt(d.componentQuantity ?? "", 10) || 1);
          const ownStock: number = variant?.stockQuantity ?? 0;
          const ownCost: number | null = variant?.avgCost ?? parseAmountMdl(d.purchaseCost);
          const cost = component ? assembledUnitCost(ownCost, component.unitCost, perPiece) : null;
          const componentCost: number | null =
            component?.unitCost == null ? null : Math.round(component.unitCost * perPiece * 100) / 100;
          const twoSided: boolean = parseAmountMdl(d.secondSidePrice ?? "") != null;
          return (
            <div key={d.key} className="rounded-lg border border-gray-200 bg-white p-3">
              <p className="mb-2 text-xs font-semibold text-gray-700">
                {d.label || d.sku} {d.label && <span className="font-mono font-normal text-gray-400">{d.sku}</span>}
              </p>
              <div
                className={cn(
                  "grid grid-cols-2 items-end gap-2",
                  secondSideOnly ? "sm:grid-cols-[9rem_9rem]" : "sm:grid-cols-[minmax(0,1fr)_5rem_9rem_9rem]",
                )}
              >
                {!secondSideOnly && (
                  <>
                    <div className="col-span-2 text-[11px] font-medium text-gray-500 sm:col-span-1">
                      {p.component}
                      <MenuSelect<string>
                        value={d.componentVariantId ?? NONE}
                        options={[
                          { value: NONE, label: p.componentNone },
                          ...options
                            .filter((o) => o.id !== d.id)
                            .map((o) => ({ value: o.id, label: optionName(o, locale), description: o.sku })),
                        ]}
                        onChange={(v) => onPatch(d.key, { componentVariantId: v || null })}
                        disabled={disabled || (!canLink && !d.componentVariantId)}
                        className="mt-1"
                        ariaLabel={p.component}
                        searchable
                        searchPlaceholder={p.componentSearch}
                      />
                    </div>
                    <label className="block text-[11px] font-medium text-gray-500">
                      {p.perPiece}
                      <Input
                        value={d.componentQuantity ?? "1"}
                        onChange={(e) => onPatch(d.key, { componentQuantity: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                        inputMode="numeric"
                        className="mt-1 h-9 tabular-nums"
                        disabled={disabled || !d.componentVariantId}
                      />
                    </label>
                  </>
                )}
                {(
                  [
                    ["secondSidePrice", p.secondSide],
                    ["secondSideDealerPrice", p.secondSideDealer],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block text-[11px] font-medium text-gray-500">
                    {label}
                    <Input
                      value={d[key] ?? ""}
                      onChange={(e) => onPatch(d.key, { [key]: sanitizeMoneyInput(e.target.value, { maxIntegerDigits: 8 }) })}
                      inputMode="decimal"
                      placeholder="—"
                      className="mt-1 h-9 tabular-nums"
                      disabled={disabled}
                    />
                  </label>
                ))}
              </div>
              {component && (
                <div className="mt-2 space-y-0.5 text-xs text-gray-700" data-testid="variant-assembled">
                  <p className="font-medium">
                    {p.canAssemble(
                      formatQuantity(assemblableQuantity(ownStock, component.stockQuantity, perPiece)),
                      formatQuantity(ownStock),
                      optionName(component, locale),
                      formatQuantity(component.stockQuantity),
                    )}
                  </p>
                  <p className={cost == null || cost.partial ? "text-amber-700" : undefined}>
                    {p.cost(money(ownCost), money(componentCost), money(cost?.total ?? null))}
                  </p>
                  {parseAmountMdl(d.dealerPrice) == null && <p className="text-amber-700">{p.dealerPending}</p>}
                </div>
              )}
              {twoSided && parseAmountMdl(d.secondSideDealerPrice ?? "") == null && (
                <p className="mt-0.5 text-xs text-amber-700">{p.dealerSecondSidePending}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
