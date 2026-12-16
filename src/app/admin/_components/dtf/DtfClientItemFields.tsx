"use client";

import {
  DTF_CLIENT_ITEM_KINDS,
  DTF_CLIENT_MODES,
  DTF_MAX_CLIENT_ITEM_NOTE,
  DTF_MAX_PLACEMENT_NOTE,
  type DtfClientItemKind,
  type DtfClientMode,
} from "@/lib/dtf/dtfConstants";
import {
  unplacedDtfZone,
  withDtfClientItemKind,
  withDtfClientMode,
  type DtfDraft,
  type DtfZoneDraft,
} from "@/lib/dtf/dtfDraft";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";

const chipClass = (on: boolean): string =>
  cn(
    "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500",
    on
      ? "border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900"
      : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50",
  );

const textInputClass =
  "h-8 min-w-0 rounded-lg border border-gray-200 bg-white px-2 text-[13px] shadow-sm placeholder:text-gray-400 focus:border-gray-300 focus:outline-none";

/**
 * Client's garment line, first block: «Что делаем» (press on the item / film
 * only) and, when pressing, «Что за изделие» (optional, no price effect).
 */
export function DtfClientModeFields({
  value,
  onChange,
  t,
}: {
  value: DtfDraft;
  onChange: (next: DtfDraft) => void;
  t: TranslationDictionary;
}) {
  const c = t.dtf.clientItem;
  const mode: DtfClientMode = value.clientMode ?? "apply";
  const kind: DtfClientItemKind | undefined = value.clientItemKind;

  function pickKind(next: DtfClientItemKind): void {
    const previous: readonly string[] = (kind && c.placeSuggestions[kind]) ?? [];
    onChange(withDtfClientItemKind(value, next === kind ? undefined : next, previous));
  }

  return (
    <div className="flex flex-col gap-2" data-testid="dtf-client-item">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{c.mode}</span>
        <div className="grid grid-cols-2 gap-1.5 sm:max-w-md" role="radiogroup" aria-label={c.mode}>
          {DTF_CLIENT_MODES.map((m) => {
            const on: boolean = mode === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                data-testid={`dtf-client-mode-${m}`}
                onClick={() => onChange(withDtfClientMode(value, m))}
                className={cn(
                  "flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500",
                  on
                    ? "border-fuchsia-500 bg-fuchsia-50 ring-1 ring-fuchsia-500"
                    : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50",
                )}
              >
                <span className={cn("text-[13px] font-semibold", on ? "text-fuchsia-900" : "text-gray-900")}>
                  {c.modes[m].title}
                </span>
                <span className="text-[11px] leading-tight text-gray-500">{c.modes[m].subtitle}</span>
              </button>
            );
          })}
        </div>
        {mode === "film" && <p className="text-[11px] text-amber-700">{c.filmHint}</p>}
      </div>

      {mode === "apply" && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{c.kind}</span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={c.kind}>
            {DTF_CLIENT_ITEM_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                data-testid={`dtf-client-kind-${k}`}
                className={chipClass(kind === k)}
                onClick={() => pickKind(k)}
              >
                {c.kinds[k]}
              </button>
            ))}
            {kind === "other" && (
              <input
                aria-label={c.kindNote}
                placeholder={c.kindNotePlaceholder}
                maxLength={DTF_MAX_CLIENT_ITEM_NOTE}
                className={cn(textInputClass, "w-48")}
                value={value.clientItemNote ?? ""}
                onChange={(ev) => onChange({ ...value, clientItemNote: ev.target.value })}
              />
            )}
          </div>
          {!kind && <p className="text-[11px] text-gray-400">{c.kindHint}</p>}
        </div>
      )}
    </div>
  );
}

/** Note of a zone as the place field shows it ("" when no place). */
function zoneNote(zone: DtfZoneDraft): string {
  return !zone.unplaced && zone.placement === "other" ? (zone.placementNote ?? "") : "";
}

/** Zone with a typed / suggested place; empty = «место по согласованию». */
export function withZonePlaceNote(zone: DtfZoneDraft, note: string): DtfZoneDraft {
  if (note.trim() === "") return unplacedDtfZone(zone);
  const next: DtfZoneDraft = { ...zone, placement: "other", placementNote: note };
  delete next.unplaced;
  return next;
}

/**
 * Place on a client's item that is not a top: the item's usual places as
 * chips plus a free text. Nothing picked = «место по согласованию».
 */
export function DtfClientPlaceField({
  zone,
  kind,
  onChange,
  t,
}: {
  zone: DtfZoneDraft;
  kind: DtfClientItemKind | undefined;
  onChange: (next: DtfZoneDraft) => void;
  t: TranslationDictionary;
}) {
  const c = t.dtf.clientItem;
  const note: string = zoneNote(zone);
  const suggestions: readonly string[] = (kind && c.placeSuggestions[kind]) ?? [];
  return (
    <div className="flex min-w-0 basis-full flex-wrap items-center gap-1" role="group" aria-label={c.place}>
      {suggestions.map((s) => {
        const on: boolean = note.trim().toLowerCase() === s.toLowerCase();
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            className={chipClass(on)}
            onClick={() => onChange(withZonePlaceNote(zone, on ? "" : s))}
          >
            {s}
          </button>
        );
      })}
      <input
        aria-label={c.place}
        placeholder={c.ownPlace}
        maxLength={DTF_MAX_PLACEMENT_NOTE}
        className={cn(textInputClass, "flex-1 basis-48")}
        value={suggestions.some((s) => s.toLowerCase() === note.trim().toLowerCase()) ? "" : note}
        onChange={(ev) => onChange(withZonePlaceNote(zone, ev.target.value))}
      />
    </div>
  );
}
