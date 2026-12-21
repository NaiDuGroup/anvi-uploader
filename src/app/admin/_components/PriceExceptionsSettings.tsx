"use client";

import { useState, type ReactElement } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/MenuSelect";
import type { TranslationDictionary } from "@/lib/i18n/types";
import {
  POSTCARD_PURPOSES,
  PRICE_EXCEPTION_MAX_MDL,
  type PostcardPurpose,
  type PriceException,
} from "@/lib/postcard/postcard";
import { AdminConfirmDialog } from "./AdminConfirmDialog";

/** A row as typed: prices are strings until saved (a dealer price may stay empty). */
export interface PriceExceptionDraft {
  key: string;
  item: PostcardPurpose;
  retailOne: string;
  retailTwo: string;
  dealerOne: string;
  dealerTwo: string;
}

let nextKey = 0;
const newKey = (): string => `pe${++nextKey}`;

const priceText = (n: number | null): string => (n == null ? "" : String(n));

export function priceExceptionDrafts(rows: readonly PriceException[]): PriceExceptionDraft[] {
  return rows.map((r) => ({
    key: newKey(),
    item: r.item,
    retailOne: priceText(r.retailOneMdl),
    retailTwo: priceText(r.retailTwoMdl),
    dealerOne: priceText(r.dealerOneMdl),
    dealerTwo: priceText(r.dealerTwoMdl),
  }));
}

/** «10,5» / «10.5» → 10.5; empty → null; anything else (0, negative, text) → NaN. */
function parsePrice(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return Number.NaN;
  const n = Number(t);
  return n > 0 && n <= PRICE_EXCEPTION_MAX_MDL ? n : Number.NaN;
}

/** The rows to save, or null when one of them is not valid (a retail price missing, a bad number). */
export function priceExceptionsFromDrafts(drafts: readonly PriceExceptionDraft[]): PriceException[] | null {
  const out: PriceException[] = [];
  for (const d of drafts) {
    const retailOneMdl = parsePrice(d.retailOne);
    const retailTwoMdl = parsePrice(d.retailTwo);
    const dealerOneMdl = parsePrice(d.dealerOne);
    const dealerTwoMdl = parsePrice(d.dealerTwo);
    if (retailOneMdl == null || retailTwoMdl == null || Number.isNaN(retailOneMdl) || Number.isNaN(retailTwoMdl)) return null;
    if (Number.isNaN(dealerOneMdl) || Number.isNaN(dealerTwoMdl)) return null;
    if (out.some((r) => r.item === d.item)) return null;
    out.push({ item: d.item, retailOneMdl, retailTwoMdl, dealerOneMdl, dealerTwoMdl });
  }
  return out;
}

function PriceField({
  label,
  value,
  placeholder,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  invalid: boolean;
  onChange: (v: string) => void;
}): ReactElement {
  return (
    <label className="block min-w-0 text-[11px] text-gray-600">
      {label}
      <Input
        className={invalid ? "mt-1 border-red-400" : "mt-1"}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
      />
    </label>
  );
}

/**
 * «Исключения из формулы» (production settings, super admin): which items are
 * sold at a price per piece instead of the sheet formula. Saved with the rest
 * of the production settings («Сохранить»).
 */
export function PriceExceptionsSettings({
  drafts,
  onChange,
  showErrors,
  t,
}: {
  drafts: PriceExceptionDraft[];
  onChange: (next: PriceExceptionDraft[]) => void;
  /** After a failed save: mark the fields that stop it. */
  showErrors: boolean;
  t: TranslationDictionary;
}): ReactElement {
  const pe = t.settings.priceExceptions;
  const purposes = t.admin.postcard.purposes;
  const [removing, setRemoving] = useState<PriceExceptionDraft | null>(null);
  const used = new Set(drafts.map((d) => d.item));
  const free = POSTCARD_PURPOSES.filter((p) => !used.has(p));
  const set = (key: string, patch: Partial<PriceExceptionDraft>) =>
    onChange(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const bad = (raw: string, required: boolean): boolean => {
    if (!showErrors) return false;
    const n = parsePrice(raw);
    return n == null ? required : Number.isNaN(n);
  };

  return (
    <div data-testid="price-exceptions">
      <h3 className="text-sm font-semibold text-gray-900">{pe.title}</h3>
      <p className="mt-1 max-w-3xl text-[11px] leading-snug text-gray-600">{pe.hint}</p>
      {drafts.length === 0 ? <p className="mt-3 text-xs text-gray-500">{pe.empty}</p> : null}
      <div className="mt-3 space-y-3">
        {drafts.map((d) => (
          <div
            key={d.key}
            className="grid items-end gap-2 rounded-lg border border-gray-100 bg-gray-50/60 p-2 sm:grid-cols-[minmax(150px,1.2fr)_repeat(4,minmax(90px,1fr))_auto]"
            data-testid="price-exception-row"
          >
            <label className="block min-w-0 text-[11px] text-gray-600">
              {pe.item}
              <MenuSelect<PostcardPurpose>
                className="mt-1 w-full"
                ariaLabel={pe.item}
                value={d.item}
                options={[d.item, ...free].map((p) => ({ value: p, label: purposes[p] }))}
                onChange={(item) => set(d.key, { item })}
              />
            </label>
            <PriceField label={pe.retailOne} value={d.retailOne} invalid={bad(d.retailOne, true)} onChange={(v) => set(d.key, { retailOne: v })} />
            <PriceField label={pe.retailTwo} value={d.retailTwo} invalid={bad(d.retailTwo, true)} onChange={(v) => set(d.key, { retailTwo: v })} />
            <PriceField
              label={pe.dealerOne}
              value={d.dealerOne}
              placeholder={pe.dealerEmpty}
              invalid={bad(d.dealerOne, false)}
              onChange={(v) => set(d.key, { dealerOne: v })}
            />
            <PriceField
              label={pe.dealerTwo}
              value={d.dealerTwo}
              placeholder={pe.dealerEmpty}
              invalid={bad(d.dealerTwo, false)}
              onChange={(v) => set(d.key, { dealerTwo: v })}
            />
            <Button type="button" variant="outline" size="sm" className="text-red-700" onClick={() => setRemoving(d)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {pe.remove}
            </Button>
          </div>
        ))}
      </div>
      {showErrors && priceExceptionsFromDrafts(drafts) == null ? (
        <p className="mt-2 text-xs font-medium text-red-700" role="alert">
          {pe.invalid}
        </p>
      ) : null}
      {free.length > 0 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => onChange([...drafts, { key: newKey(), item: free[0]!, retailOne: "", retailTwo: "", dealerOne: "", dealerTwo: "" }])}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          {pe.add}
        </Button>
      ) : null}
      <AdminConfirmDialog
        open={removing != null}
        title={removing ? pe.removeTitle(purposes[removing.item]) : ""}
        description={pe.removeText}
        confirmLabel={pe.remove}
        cancelLabel={t.common.cancel}
        onConfirm={() => {
          if (removing) onChange(drafts.filter((d) => d.key !== removing.key));
          setRemoving(null);
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}
