"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, Sparkles, Undo2, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  SuggestionSource,
  type LineSuggestion,
  type PostLineBody,
  type PurchaseLineDto,
} from "@/lib/purchasing/dto";
import {
  AUTO_POST_CONFIRMATIONS,
  isPostableKind,
  purchaseUnitAllowsFractions,
  PurchaseLineStatus,
  stockQuantityFromInvoice,
  StockTargetKind,
  targetStockUnit,
  type PurchaseStockUnit,
  type StockTargetOption,
} from "@/lib/purchasing/types";
import {
  choiceForTarget,
  defaultWarehouseChoice,
  findTarget,
  optionsForChoice,
  parseChoice,
  warehouseChoices,
} from "@/lib/purchasing/targetChoices";
import { isKilogramUnit, sheetsPerKilogram } from "@/lib/purchasing/suggestMapping";
import {
  formatDate,
  formatMdl,
  formatQty,
  optionLabel,
  stockUnitLabel,
  targetDisplayName,
} from "./purchaseUi";

type Props = {
  line: PurchaseLineDto;
  /** Active picker options. */
  targets: readonly StockTargetOption[];
  /** `targets` plus deactivated unified variants still referenced (for names). */
  knownTargets: readonly StockTargetOption[];
  costsIncludeVat: boolean;
  busy: boolean;
  onSubmit: (lineId: string, body: PostLineBody) => Promise<void>;
  /** Re-open a posted (unified stock) or ignored line. */
  onUnpost: (lineId: string) => Promise<void>;
};

/** `choice` is the «Склад» select value: a legacy kind or `stock_variant:<categoryId>`. */
type Draft = { choice: string; targetId: string; factor: string };

function draftFromSuggestion(
  s: LineSuggestion | undefined,
  known: readonly StockTargetOption[],
  locale: string,
): Draft {
  if (!s) return { choice: defaultWarehouseChoice(known, locale), targetId: "", factor: "1" };
  return {
    choice: choiceForTarget(s.kind, s.targetId, known),
    targetId: s.targetId ?? "",
    factor: String(s.unitsPerInvoiceUnit),
  };
}

export default function PurchaseLineRow({
  line,
  targets,
  knownTargets,
  costsIncludeVat,
  busy,
  onSubmit,
  onUnpost,
}: Props) {
  const { t, locale } = useLanguageStore();
  const p = t.purchases;
  const [draft, setDraft] = useState<Draft>(() =>
    draftFromSuggestion(line.suggestions[0], knownTargets, locale),
  );
  const [linkReceiptId, setLinkReceiptId] = useState<string | null>(() => {
    const only = line.linkCandidates?.receipts.length === 1 ? line.linkCandidates.receipts[0] : undefined;
    const top: LineSuggestion | undefined = line.suggestions[0];
    const expected: number =
      top && isPostableKind(top.kind)
        ? stockQuantityFromInvoice(
            top.kind,
            line.quantity,
            top.unitsPerInvoiceUnit,
            targetStockUnit(top.kind, findTarget(knownTargets, top.kind, top.targetId)),
          )
        : line.quantity;
    return only && Math.abs(only.quantity - expected) < 0.001 ? only.id : null;
  });

  const done: boolean =
    line.status === PurchaseLineStatus.Posted || line.status === PurchaseLineStatus.Ignored;
  const draftKind: StockTargetKind = parseChoice(draft.choice)?.kind ?? StockTargetKind.Ignore;
  const selected: StockTargetOption | undefined = findTarget(knownTargets, draftKind, draft.targetId);
  const listed: StockTargetOption[] = optionsForChoice(targets, draft.choice);
  // A deactivated variant from a remembered rule stays selectable for this line.
  const kindTargets: StockTargetOption[] =
    selected && !listed.includes(selected) && optionsForChoice([selected], draft.choice).length > 0
      ? [selected, ...listed]
      : listed;
  const choices = useMemo(
    () => warehouseChoices(targets, locale, (k) => p.kinds[k]),
    [targets, locale, p.kinds],
  );
  const factor: number = Number(draft.factor.replace(",", "."));
  const postable: boolean = isPostableKind(draftKind);
  const stockUnit: PurchaseStockUnit | null = isPostableKind(draftKind)
    ? targetStockUnit(draftKind, selected ?? kindTargets[0])
    : null;
  const stockQuantity: number = isPostableKind(draftKind)
    ? stockQuantityFromInvoice(draftKind, line.quantity, factor, stockUnit)
    : 0;
  const wholeUnitsOk: boolean =
    draftKind !== StockTargetKind.StockVariant ||
    stockUnit === null ||
    purchaseUnitAllowsFractions(stockUnit) ||
    Number.isInteger(stockQuantity);
  const valid: boolean = !postable || (draft.targetId !== "" && factor > 0 && wholeUnitsOk);
  const cost: number = costsIncludeVat ? line.total : line.totalExVat;
  const unit: string = stockUnitLabel(stockUnit, t);
  const candidates = line.linkCandidates;
  const linkable: boolean =
    candidates !== null && candidates.kind === draftKind && candidates.targetId === draft.targetId;
  const linkedReceipt = linkable
    ? candidates?.receipts.find((r) => r.id === linkReceiptId)
    : undefined;

  const setChoice = (choice: string): void => {
    const kind: StockTargetKind | undefined = parseChoice(choice)?.kind;
    if (!kind) return;
    let suggested: number = 1;
    if (kind === StockTargetKind.StockVariant) {
      const first: StockTargetOption | undefined = optionsForChoice(targets, choice)[0];
      suggested =
        (targetStockUnit(kind, first) === "sheets"
          ? sheetsPerKilogram(line.name, line.unit, first?.sheetPaper)
          : null) ?? line.suggestedUnifiedFactors[targetStockUnit(kind, first)];
    } else if (isPostableKind(kind)) {
      suggested = line.suggestedFactors[kind];
    }
    setDraft({ choice, targetId: "", factor: String(suggested) });
  };

  /** Paper billed per kg: the sheets-per-kg factor follows the chosen paper's weight and size. */
  const setTarget = (targetId: string): void => {
    const option: StockTargetOption | undefined = findTarget(kindTargets, draftKind, targetId);
    const perKg: number | null =
      option && targetStockUnit(option.kind, option) === "sheets"
        ? sheetsPerKilogram(line.name, line.unit, option.sheetPaper)
        : null;
    setDraft({ ...draft, targetId, factor: perKg !== null ? String(perKg) : draft.factor });
  };

  const canUnpost: boolean =
    line.status === PurchaseLineStatus.Ignored ||
    (line.status === PurchaseLineStatus.Posted && line.posted?.kind === StockTargetKind.StockVariant);

  const submit = (body: PostLineBody): void => {
    void onSubmit(line.id, body);
  };

  return (
    <li
      className={cn(
        "rounded-2xl border bg-white p-4 shadow-sm",
        done ? "border-gray-100 opacity-80" : "border-gray-200",
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-gray-900">{line.name}</p>
        <p className="text-sm tabular-nums text-gray-700">
          {formatQty(line.quantity, locale)} {line.unit ?? ""} ×{" "}
          {line.unitPriceExVat != null ? formatMdl(line.unitPriceExVat, locale) : "—"} ={" "}
          <span className="font-semibold">{formatMdl(line.totalExVat, locale)}</span> {p.exVat}
          <span className="text-gray-500">
            {" "}
            / {formatMdl(line.total, locale)} {p.withVat}
          </span>
        </p>
      </div>

      {line.posted && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-emerald-800 md:flex-nowrap">
          <Check className="h-4 w-4" aria-hidden />
          {line.status === PurchaseLineStatus.Ignored
            ? p.ignoredNote
            : p.postedTo(
                targetDisplayName(
                  line.posted.kind,
                  line.posted.targetId,
                  line.posted.targetName,
                  t,
                  locale,
                  knownTargets,
                ),
                formatQty(line.posted.quantity, locale),
                stockUnitLabel(line.posted.stockUnit, t),
                formatMdl(line.posted.costMdl, locale),
              )}
          <span className="text-xs text-gray-500">
            ({line.posted.auto ? p.postedAuto : p.postedManual})
          </span>
          {canUnpost && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-9 text-gray-600 md:h-7"
              disabled={busy}
              onClick={() => void onUnpost(line.id)}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Undo2 className="h-3.5 w-3.5" aria-hidden />
              )}
              {p.unpost}
            </Button>
          )}
        </p>
      )}

      {!done && (
        <>
          {line.suggestions.length > 0 && (
            <div className="mt-3 flex flex-col gap-2 md:flex-row md:flex-wrap">
              {line.suggestions.map((s) => {
                const left: number = Math.max(0, AUTO_POST_CONFIRMATIONS - s.confirmedCount);
                const active: boolean = s.kind === draftKind && (s.targetId ?? "") === draft.targetId;
                return (
                  <button
                    key={`${s.source}:${s.kind}:${s.targetId ?? ""}`}
                    type="button"
                    onClick={() => setDraft(draftFromSuggestion(s, knownTargets, locale))}
                    className={cn(
                      "flex min-h-10 w-full items-start gap-2 rounded-xl px-3 py-2 text-left text-xs ring-1 md:inline-flex md:min-h-0 md:w-auto md:items-center md:gap-1.5 md:rounded-full md:py-1 md:text-center",
                      active
                        ? "bg-amber-50 text-amber-900 ring-amber-300"
                        : "bg-gray-50 text-gray-700 ring-gray-200 hover:bg-gray-100",
                    )}
                  >
                    {s.source === SuggestionSource.Mapping ? (
                      <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 md:mt-0" aria-hidden />
                    ) : (
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 md:mt-0" aria-hidden />
                    )}
                    {/* Phone: name on its own line, reason below in small gray; md+: `contents` keeps the one-line pill. */}
                    <span className="min-w-0 flex-1 md:contents">
                      <span className="block break-words font-medium md:inline md:font-normal">
                        {s.kind === StockTargetKind.Ignore
                          ? p.kinds.ignore
                          : targetDisplayName(s.kind, s.targetId, s.targetName, t, locale, knownTargets)}
                      </span>
                      {s.source === SuggestionSource.Mapping && (
                        <span className="mt-0.5 block text-[11px] text-gray-500 md:mt-0 md:inline md:text-xs">
                          <span className="hidden md:inline">· </span>
                          {p.rememberedRule(s.confirmedCount)} ·{" "}
                          {left === 0 ? p.autoReady : p.autoAfter(left)}
                        </span>
                      )}
                      {s.source === SuggestionSource.Similarity && (
                        <span className="mt-0.5 block text-[11px] text-gray-500 md:mt-0 md:inline md:text-xs md:text-gray-400">
                          <span className="hidden md:inline">· </span>
                          {p.similarity}
                        </span>
                      )}
                    </span>
                    {s.priceDrift && (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 md:mt-0" aria-label={p.priceDrift} />
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {line.suggestions.some((s) => s.priceDrift) && (
            <p className="mt-2 text-xs text-red-700">{p.priceDrift}</p>
          )}

          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,12rem)]">
            <label className="text-xs text-gray-600">
              {p.kindLabel}
              <MenuSelect<string>
                className="mt-1"
                buttonClassName="rounded-md border-gray-300 px-2 text-sm text-gray-900 shadow-none"
                ariaLabel={p.kindLabel}
                value={draft.choice}
                ignoreReselect
                onChange={setChoice}
                options={choices}
              />
            </label>
            {postable && (
              <>
                <label className="text-xs text-gray-600">
                  {p.itemLabel}
                  <MenuSelect<string>
                    className="mt-1"
                    buttonClassName="rounded-md border-gray-300 px-2 text-sm text-gray-900 shadow-none"
                    ariaLabel={p.itemLabel}
                    value={draft.targetId}
                    placeholder={p.itemPlaceholder}
                    ignoreReselect
                    searchable
                    searchPlaceholder={t.productPicker.searchPlaceholder}
                    onChange={setTarget}
                    options={[
                      { value: "", label: p.itemPlaceholder },
                      ...kindTargets.map((o) => ({ value: o.id, label: optionLabel(o, t, locale) })),
                    ]}
                  />
                </label>
                <label className="text-xs text-gray-600">
                  {p.factorLabel(unit, isKilogramUnit(line.unit) ? p.kilogramUnit : (line.unit ?? ""))}
                  <Input
                    className="mt-1"
                    inputMode="decimal"
                    value={draft.factor}
                    onChange={(e) => setDraft({ ...draft, factor: e.target.value })}
                  />
                </label>
              </>
            )}
          </div>

          {linkable && candidates && (
            <fieldset className="mt-3 rounded-lg bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-sky-200">
              <legend className="sr-only">{p.linkHint}</legend>
              <p className="mb-2 text-xs">{p.linkHint}</p>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`link-${line.id}`}
                  checked={linkedReceipt === undefined}
                  onChange={() => setLinkReceiptId(null)}
                />
                {p.linkNew}
              </label>
              {candidates.receipts.map((r) => (
                <label key={r.id} className="mt-1 flex items-center gap-2">
                  <input
                    type="radio"
                    name={`link-${line.id}`}
                    checked={linkReceiptId === r.id}
                    onChange={() => setLinkReceiptId(r.id)}
                  />
                  {p.linkExisting(
                    formatDate(r.purchasedAt, locale),
                    formatQty(r.quantity, locale),
                    unit,
                    formatMdl(r.totalCostMdl, locale),
                  )}
                  {r.isProvisional && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      {p.provisionalTag}
                    </span>
                  )}
                </label>
              ))}
            </fieldset>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-600">
              {postable && valid && linkedReceipt
                ? p.linkPreview(formatMdl(cost - linkedReceipt.totalCostMdl, locale))
                : postable && valid
                  ? p.preview(formatQty(stockQuantity, locale), unit, formatMdl(cost, locale))
                  : postable && !wholeUnitsOk
                    ? <span className="text-amber-700">{p.errorWholeUnits}</span>
                    : ""}
            </p>
            <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  submit({ kind: StockTargetKind.Ignore, targetId: null, unitsPerInvoiceUnit: 1 })
                }
              >
                {p.ignore}
              </Button>
              <Button
                disabled={busy || !valid}
                onClick={() =>
                  submit({
                    kind: draftKind,
                    targetId: postable ? draft.targetId : null,
                    unitsPerInvoiceUnit: postable ? factor : 1,
                    linkReceiptId: linkedReceipt?.id ?? null,
                  })
                }
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {postable ? p.post : p.ignore}
              </Button>
            </div>
          </div>
        </>
      )}
    </li>
  );
}
