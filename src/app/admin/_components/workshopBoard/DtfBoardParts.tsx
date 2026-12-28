"use client";

import { BodyPortal } from "@/components/BodyPortal";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, RefreshCw, ScanLine, Stamp, X } from "lucide-react";
import { DtfZoneIcon } from "@/app/admin/_components/dtf/GarmentZoneSchema";
import { formatNumber } from "@/lib/dtf/dtfClientApi";
import { dtfGarmentTitle } from "@/lib/dtf/dtfGarmentTitle";
import { dtfSizesText } from "@/lib/dtf/dtfSizesText";
import { dtfClientLineHead, dtfClientLineOnShirt, dtfLineZonePlaceText, isDtfFilmOnly } from "@/lib/dtf/dtfClientItem";
import {
  collectDtfFilmTransfers,
  collectUvDtfFilmTransfers,
  filmLineChoices,
  FILM_GAP_MAX_MM,
  FILM_GAP_MIN_MM,
  hasUvDtfLines,
  parseFilmGapMm,
  pickFilmLines,
  filmLinesToMarkPrinting,
  type DtfFilmTransfers,
  type FilmLineChoice,
} from "@/lib/dtf/dtfFilmLayout";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { heldForLayoutCount } from "@/lib/workshopBoard/productionPick";
import type {
  DtfFilmSpec,
  DtfLineFacts,
  WorkshopBoardGroup,
  WorkshopBoardLine,
} from "@/lib/workshopBoard/types";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { markLinesPrinting } from "@/lib/workshopBoard/lineStatusClient";
import { useWorkshopBoardStore } from "@/stores/useWorkshopBoardStore";
import { Button } from "@/components/ui/button";
import { PrintCleanStrengthPicker, StoredFileCompare } from "@/components/printClean/PrintCleanParts";
import { DEFAULT_PRINT_CLEAN_STRENGTH, type PrintCleanStrength } from "@/lib/printClean/cleanAlpha";
import { printCleanDict } from "@/lib/i18n/printClean";

const DTF_FILM_URL = "/api/workshop-board/dtf-film";

function garmentText(facts: DtfLineFacts, t: TranslationDictionary, locale: string): string {
  if (facts.garmentSource === "client") {
    const head = dtfClientLineHead(
      { ...facts, zones: facts.transfers },
      t.dtf.clientItem,
    );
    // A film-only line says so in its own badge.
    return isDtfFilmOnly(facts) || !head ? t.dtf.workshop.clientGarment : `${t.dtf.workshop.clientGarment} · ${head}`;
  }
  if (!facts.garmentKind || !facts.garmentName) return t.dtf.workshop.clientGarment;
  return dtfGarmentTitle(
    { name: facts.garmentName, names: facts.garmentNames ?? undefined, colorName: facts.colorName ?? "" },
    t.dtf.garmentKinds[facts.garmentKind],
    locale,
  );
}

/** Board line summary: garment, size run and the transfers pressed on each piece. */
export function DtfBoardLineSummary({ facts }: { facts: DtfLineFacts }) {
  const { t, locale } = useLanguageStore();
  const film: boolean = isDtfFilmOnly(facts);
  const onShirt: boolean = dtfClientLineOnShirt(facts);
  return (
    <div className="space-y-1 text-[11px] text-gray-600">
      <div className="flex flex-wrap items-center gap-1.5">
        <Stamp className="h-3 w-3 shrink-0 text-fuchsia-600" aria-hidden />
        {facts.colorHex && (
          <span
            className="inline-block h-3 w-3 shrink-0 rounded-full border border-gray-300"
            style={{ backgroundColor: facts.colorHex }}
            aria-hidden
          />
        )}
        <span className="max-w-[14rem] truncate font-medium text-gray-800">
          {garmentText(facts, t, locale)}
        </span>
        <span className="text-gray-300" aria-hidden>·</span>
        <span className="inline-flex shrink-0 items-center rounded-md border border-fuchsia-200 bg-fuchsia-50 px-1.5 py-0.5 font-semibold leading-none text-fuchsia-800">
          {t.dtf.workshop.summary(facts.quantity, facts.transfers.length)}
        </span>
        {film && (
          <span
            className="inline-flex shrink-0 items-center rounded-md border border-red-300 bg-red-50 px-1.5 py-0.5 font-semibold leading-none text-red-700"
            data-testid="dtf-film-only-badge"
          >
            {t.dtf.clientItem.summaryFilm}
          </span>
        )}
      </div>
      {facts.garmentSource === "stock" && (
        <p className="tabular-nums text-gray-700">
          {dtfSizesText(facts.sizes, t.dtf.editor.pieces)}
        </p>
      )}
      <ul className="flex flex-wrap gap-1">
        {facts.transfers.map((tr) => (
          <li
            key={tr.zoneId}
            className={
              tr.fileId
                ? "inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-50 py-0.5 pl-0.5 pr-1.5"
                : "inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 py-0.5 pl-0.5 pr-1.5 text-amber-800"
            }
          >
            <DtfZoneIcon
              placement={tr.placement}
              placementNote={tr.placementNote}
              unplaced={tr.unplaced}
              neutral={!onShirt}
              film={film}
              className="h-8 w-8"
            />
            {!film && <>{dtfLineZonePlaceText(facts, tr, t.dtf.placements, t.dtf.clientItem.placeTbd)} · </>}
            {tr.customSize ? `${tr.widthCm}×${tr.heightCm}` : tr.presetLabel}
            {tr.noPress && !film && <span className="ml-1 font-semibold text-red-700">· {t.dtf.editor.noPress}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface SoftFile {
  fileId: string;
  fileName: string;
  /** Almost all half-transparent: printed as it came. */
  faint: boolean;
}

type CleanStrengths = Readonly<Record<string, PrintCleanStrength>>;

interface DtfFilmPreview {
  filmWidthCm: number;
  lengthCm: number;
  placedCount: number;
  unplaced: { tileId: string; reason: string }[];
  vectorPdfCount: number;
  gapMm: number;
  /** PDFs the download gives (a film over 5 m is split). */
  partCount: number;
  /** Transparent files with glow, shadow or brush strokes: their edges need a look. */
  softFiles: SoftFile[];
  previewDataUrl: string | null;
}

type FilmMethod = "dtf" | "uv_dtf";

async function postDtfFilm<T>(
  mode: "preview" | "pdf",
  film: DtfFilmTransfers,
  failedText: string,
  method: FilmMethod,
  gapMm: number | null,
  cleanStrength: CleanStrengths,
): Promise<T> {
  const res = await fetch(DTF_FILM_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode,
      method,
      orderNumbers: film.orderNumbers,
      transfers: film.transfers,
      ...(gapMm !== null ? { gapMm } : {}),
      cleanStrength,
    }),
  });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? failedText);
  return body;
}

const GAP_STORAGE_KEY = "workshop-film-gap-mm:";

function readStoredGap(method: FilmMethod): number | null {
  try {
    return parseFilmGapMm(localStorage.getItem(GAP_STORAGE_KEY + method) ?? "");
  } catch {
    return null;
  }
}

function storeGap(method: FilmMethod, gapMm: number | null): void {
  try {
    if (gapMm === null) localStorage.removeItem(GAP_STORAGE_KEY + method);
    else localStorage.setItem(GAP_STORAGE_KEY + method, String(gapMm));
  } catch {
    // Private mode: the gap is just not remembered.
  }
}

/** What the last nesting was run with. */
interface AppliedFilm {
  selectedKey: string;
  gapMm: number | null;
}

function selectionKey(selected: ReadonlySet<string>): string {
  return [...selected].sort().join("|");
}

function FilmLinePicker({
  choices,
  selected,
  onToggle,
  onSetAll,
}: {
  choices: readonly FilmLineChoice[];
  selected: ReadonlySet<string>;
  onToggle: (orderLineId: string) => void;
  onSetAll: (on: boolean) => void;
}) {
  const { t } = useLanguageStore();
  const copy = t.dtf.workshop;
  const count: number = choices.filter((c) => selected.has(c.orderLineId)).length;
  return (
    <div className="rounded-lg border border-gray-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-3 py-2">
        <p className="text-xs font-semibold text-gray-800">
          {copy.pickTitle}
          <span className="ml-1.5 font-normal text-gray-500">{copy.selectedCount(count, choices.length)}</span>
        </p>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => onSetAll(true)}
            className="rounded-md border border-gray-200 px-2 py-0.5 text-[11px] text-gray-600 hover:bg-gray-50"
          >
            {copy.selectAll}
          </button>
          <button
            type="button"
            onClick={() => onSetAll(false)}
            className="rounded-md border border-gray-200 px-2 py-0.5 text-[11px] text-gray-600 hover:bg-gray-50"
          >
            {copy.selectNone}
          </button>
        </div>
      </div>
      <ul className="max-h-52 divide-y divide-gray-100 overflow-y-auto">
        {choices.map((c) => {
          const on: boolean = selected.has(c.orderLineId);
          const printed: boolean = !c.defaultSelected;
          return (
            <li key={c.orderLineId}>
              <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => onToggle(c.orderLineId)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-fuchsia-600"
                />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-[11px] font-semibold text-gray-800">{c.label}</span>
                    <span
                      className={
                        printed
                          ? "rounded-full border border-orange-200 bg-orange-50 px-1.5 py-px text-[10px] font-medium text-orange-700"
                          : "rounded-full border border-amber-200 bg-amber-50 px-1.5 py-px text-[10px] font-medium text-amber-700"
                      }
                    >
                      {t.statuses[c.status as keyof typeof t.statuses] ?? c.status}
                    </span>
                  </span>
                  <span className="block truncate text-[11px] text-gray-600">
                    {c.phone}
                    {c.clientName ? ` · ${c.clientName}` : ""}
                  </span>
                  <span className="block text-[11px] tabular-nums text-gray-500">
                    {c.sizes.join(", ")} {c.sizes.length > 0 ? "см · " : ""}
                    {copy.pieces(c.quantity)}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-gray-100 px-3 py-1.5 text-[10px] text-gray-400">{copy.pickHint}</p>
    </div>
  );
}

/** «Проверьте края»: files whose soft edges get sharp, each with before / after and its own strength. */
function SoftFilesCheck({
  files,
  strengths,
  disabled,
  onChange,
}: {
  files: readonly SoftFile[];
  strengths: CleanStrengths;
  disabled: boolean;
  onChange: (fileId: string, next: PrintCleanStrength) => void;
}) {
  const { locale } = useLanguageStore();
  const copy = printCleanDict(locale);
  // One file opens by itself; with several the operator opens the ones they want.
  const [shown, setShown] = useState<Record<string, boolean>>({});
  return (
    <section className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60" data-testid="film-check-edges">
      <div className="px-3 py-2">
        <p className="text-xs font-semibold text-amber-900">{copy.checkEdges(files.length)}</p>
        <p className="mt-0.5 text-[11px] text-amber-900/80">{copy.checkEdgesHint}</p>
      </div>
      <ul className="divide-y divide-amber-100 border-t border-amber-100 bg-white">
        {files.map((f) => {
          const strength: PrintCleanStrength = strengths[f.fileId] ?? DEFAULT_PRINT_CLEAN_STRENGTH;
          const open: boolean = shown[f.fileId] ?? files.length === 1;
          return (
            <li key={f.fileId} className="space-y-2 px-3 py-2.5">
              <p className="text-[11px] font-medium text-gray-800 [overflow-wrap:anywhere]">{f.fileName}</p>
              {f.faint ? (
                <p className="text-[11px] text-amber-800">{copy.resultFaint}</p>
              ) : (
                <PrintCleanStrengthPicker value={strength} disabled={disabled} onChange={(next) => onChange(f.fileId, next)} />
              )}
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setShown((prev) => ({ ...prev, [f.fileId]: !open }))}
                className="text-[11px] font-medium text-blue-600 hover:underline"
              >
                {open ? copy.hidePictures : copy.showPictures}
              </button>
              {open && <StoredFileCompare fileId={f.fileId} strength={strength} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DtfFilmLayoutModal({
  group,
  onClose,
  method = "dtf",
  onLinesMoved,
}: {
  group: WorkshopBoardGroup;
  onClose: () => void;
  method?: FilmMethod;
  /** Some lines went to «Печатается» after the download (the board refreshes). */
  onLinesMoved?: () => void;
}) {
  useBodyScrollLock();
  const { t, locale } = useLanguageStore();
  const copy = t.dtf.workshop;
  const title: string = method === "uv_dtf" ? t.uv.workshop.filmLayoutTitle : copy.filmLayoutTitle;
  const uvDtf: boolean = method === "uv_dtf";

  // ─── What goes on the film ───────────────────────────────────────────────
  const choices: FilmLineChoice[] = useMemo(() => filmLineChoices(group.lines, method), [group.lines, method]);
  // «Нужен макет» lines are not offered for the film.
  const heldCount: number = heldForLayoutCount(group.lines);
  // Operator ticks on top of the defaults, so a board refresh keeps them and ticks new lines by status.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const selected: Set<string> = useMemo(
    () => new Set(choices.filter((c) => overrides[c.orderLineId] ?? c.defaultSelected).map((c) => c.orderLineId)),
    [choices, overrides],
  );
  const toggle = (id: string): void =>
    setOverrides((prev) => ({ ...prev, [id]: !selected.has(id) }));
  const setAll = (on: boolean): void =>
    setOverrides(Object.fromEntries(choices.map((c) => [c.orderLineId, on])));

  // ─── Gap between outlines ────────────────────────────────────────────────
  const settingsGapMm: number | null = uvDtf ? null : (group.meta.dtfFilm?.layoutGapMm ?? 3);
  const [initialGap] = useState<number | null>(() => readStoredGap(method) ?? settingsGapMm);
  const [gapText, setGapText] = useState<string>(initialGap === null ? "" : String(initialGap));
  const gapMm: number | null = parseFilmGapMm(gapText);
  const gapInvalid: boolean = gapText.trim() !== "" && gapMm === null;

  const [applied, setApplied] = useState<AppliedFilm>(() => ({
    selectedKey: selectionKey(selected),
    gapMm: initialGap,
  }));
  const appliedSelected: Set<string> = useMemo(
    () => new Set(applied.selectedKey === "" ? [] : applied.selectedKey.split("|")),
    [applied.selectedKey],
  );
  const film: DtfFilmTransfers = useMemo(() => {
    const lines = pickFilmLines(group.lines, appliedSelected);
    return uvDtf ? collectUvDtfFilmTransfers(lines) : collectDtfFilmTransfers(lines);
  }, [group.lines, appliedSelected, uvDtf]);
  // No remembered gap (UV-DTF): the server uses the settings and reports it back.
  const [settingsGapSeen, setSettingsGapSeen] = useState<number | null>(null);
  const appliedGapMm: number | null = applied.gapMm ?? settingsGapSeen;
  const dirty: boolean = selectionKey(selected) !== applied.selectedKey || gapMm !== appliedGapMm;

  const [preview, setPreview] = useState<DtfFilmPreview | null>(null);
  const [nesting, setNesting] = useState<boolean>(film.transfers.length > 0);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // The board re-renders on every refresh; nest again only when the transfers or the gap change.
  // Cleanup strength the operator chose per file; the same choice goes to the preview and the print file.
  const [cleanStrength, setCleanStrength] = useState<CleanStrengths>({});
  const filmKey: string = JSON.stringify([film, applied.gapMm, cleanStrength]);
  const filmRef = useRef<{ film: DtfFilmTransfers; gapMm: number | null; cleanStrength: CleanStrengths }>({
    film,
    gapMm: applied.gapMm,
    cleanStrength,
  });
  filmRef.current = { film, gapMm: applied.gapMm, cleanStrength };
  const previewFailedText = copy.previewFailed;

  useEffect(() => {
    const current = filmRef.current;
    if (current.film.transfers.length === 0) {
      setPreview(null);
      setNesting(false);
      return;
    }
    let cancelled = false;
    setNesting(true);
    setError(null);
    postDtfFilm<DtfFilmPreview>("preview", current.film, previewFailedText, method, current.gapMm, current.cleanStrength)
      .then((p) => {
        if (cancelled) return;
        setPreview(p);
        // No remembered gap: show the one the settings gave.
        if (current.gapMm === null) {
          setSettingsGapSeen(p.gapMm);
          setGapText((text) => (text.trim() === "" ? String(p.gapMm) : text));
        }
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : previewFailedText))
      .finally(() => !cancelled && setNesting(false));
    return () => {
      cancelled = true;
    };
  }, [filmKey, previewFailedText, method]);

  function relayout(): void {
    if (gapInvalid) return;
    storeGap(method, gapMm);
    setApplied({ selectedKey: selectionKey(selected), gapMm });
  }

  const tileCount: number = film.transfers.length + film.missingArtworkCount;
  // UV-DTF is a PNG for the UV printer: vector PDFs have to come as pictures.
  const vectorBlocked: boolean = uvDtf && (preview?.vectorPdfCount ?? 0) > 0;
  const canDownload: boolean =
    !dirty &&
    !nesting &&
    preview !== null &&
    preview.placedCount > 0 &&
    preview.unplaced.length === 0 &&
    film.missingArtworkCount === 0 &&
    !vectorBlocked;

  // The result of the last download — lines moved to «Печатается», orders that failed.
  const [moved, setMoved] = useState<{ lines: number; failedOrders: number } | null>(null);

  async function download(): Promise<void> {
    setBusy(true);
    setError(null);
    setMoved(null);
    // The waiting lines on this film, taken now (a refresh during the build must not change them).
    const toPrinting: WorkshopBoardLine[] = filmLinesToMarkPrinting(group.lines, appliedSelected, method);
    try {
      const { files } = await postDtfFilm<{ files: { downloadUrl: string }[] }>(
        "pdf",
        film,
        copy.downloadFailed,
        method,
        applied.gapMm,
        cleanStrength,
      );
      for (const [i, { downloadUrl }] of files.entries()) {
        // Give the browser time to start each download.
        if (i > 0) await new Promise((r) => setTimeout(r, 1500));
        const anchor = document.createElement("a");
        anchor.href = downloadUrl;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      }
      // Built and stored: like «Собрать», the ticked waiting lines go to «Печатается»
      // (owner: UV-DTF 2026-12-18, DTF 2026-12-19).
      if (toPrinting.length > 0) {
        // Keep the film's ticks as laid out: the moved lines must not untick themselves on the refresh
        // (a line already printing is unticked by default) and ask for a new layout.
        setOverrides((prev) => ({ ...prev, ...Object.fromEntries([...appliedSelected].map((id) => [id, true])) }));
        const r = await markLinesPrinting(toPrinting);
        setMoved({ lines: r.linesUpdated, failedOrders: r.failed });
        if (r.updated > 0) onLinesMoved?.();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.downloadFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BodyPortal>
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-xl sm:pb-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              {preview ? `${copy.filmWidth(preview.filmWidthCm)} · ` : ""}
              {copy.transfers(tileCount)}
              {preview ? ` · ${copy.filmLength(formatNumber(preview.lengthCm / 100, locale))}` : ""}
            </p>
            {preview && <p className="mt-0.5 text-[11px] text-gray-500">{copy.layoutNote(preview.gapMm)}</p>}
            {heldCount > 0 && (
              <p className="mt-0.5 text-[11px] text-gray-500" data-testid="dtf-film-held-for-layout">
                {t.layoutIssue.heldInLayout(heldCount)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {choices.length > 0 && (
          <div className="mb-3 space-y-2">
            <FilmLinePicker choices={choices} selected={selected} onToggle={toggle} onSetAll={setAll} />
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[11px] font-medium text-gray-700">
                {copy.gapLabel}
                <input
                  type="number"
                  inputMode="decimal"
                  min={FILM_GAP_MIN_MM}
                  max={FILM_GAP_MAX_MM}
                  step={0.5}
                  value={gapText}
                  placeholder={copy.gapDefault}
                  onChange={(e) => setGapText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && dirty && relayout()}
                  aria-invalid={gapInvalid}
                  className={
                    gapInvalid
                      ? "h-9 w-28 rounded-lg border border-red-300 px-2.5 text-sm tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-red-200"
                      : "h-9 w-28 rounded-lg border border-gray-300 px-2.5 text-sm tabular-nums text-gray-900 outline-none focus:border-fuchsia-400 focus:ring-2 focus:ring-fuchsia-100"
                  }
                />
              </label>
              <Button
                variant="outline"
                type="button"
                disabled={!dirty || gapInvalid || selected.size === 0}
                onClick={relayout}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                {copy.relayout}
              </Button>
            </div>
            {gapInvalid && <p className="text-[11px] text-red-600">{copy.gapInvalid}</p>}
            {selected.size === 0 && <p className="text-[11px] text-amber-700">{copy.nothingSelected}</p>}
            {dirty && !gapInvalid && selected.size > 0 && (
              <p className="text-[11px] text-fuchsia-700">{copy.relayoutFirst}</p>
            )}
          </div>
        )}

        {tileCount === 0 ? (
          <p className="text-xs text-gray-500">{copy.noTransfers}</p>
        ) : nesting ? (
          <p className="flex items-center gap-2 py-8 text-xs text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {copy.nesting}
          </p>
        ) : preview?.previewDataUrl ? (
          <div
            className={
              dirty
                ? "max-h-[45vh] overflow-y-auto rounded-lg border border-gray-200 bg-gray-100 p-2 opacity-50 sm:max-h-[50vh]"
                : "max-h-[45vh] overflow-y-auto rounded-lg border border-gray-200 bg-gray-100 p-2 sm:max-h-[50vh]"
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered data URL */}
            <img src={preview.previewDataUrl} alt={title} className="mx-auto block w-full max-w-sm" />
          </div>
        ) : null}

        {preview && preview.softFiles.length > 0 && tileCount > 0 && (
          <SoftFilesCheck
            files={preview.softFiles}
            strengths={cleanStrength}
            disabled={nesting || busy}
            onChange={(fileId, next) => setCleanStrength((prev) => ({ ...prev, [fileId]: next }))}
          />
        )}
        {film.missingArtworkCount > 0 && (
          <p className="mt-2 text-[11px] text-amber-700">{copy.missingArtwork(film.missingArtworkCount)}</p>
        )}
        {preview && preview.unplaced.length > 0 && (
          <p className="mt-2 text-[11px] text-red-600">{copy.unplaced(preview.unplaced.length)}</p>
        )}
        {preview && preview.vectorPdfCount > 0 && (
          <p className={uvDtf ? "mt-2 text-[11px] text-red-600" : "mt-2 text-[11px] text-amber-700"}>
            {uvDtf ? t.uv.workshop.vectorPdfBlocked(preview.vectorPdfCount) : copy.vectorPdfNote(preview.vectorPdfCount)}
          </p>
        )}
        {preview && preview.partCount > 1 && (
          <p className="mt-2 text-[11px] text-amber-700">{t.workshopBoard.layoutPartsNotice(preview.partCount)}</p>
        )}
        {error && <p className="mt-2 text-[11px] text-red-600">{error}</p>}
        {moved && (
          <div data-testid="uv-dtf-film-moved" className="mt-2 space-y-0.5 text-[11px]">
            {moved.lines > 0 && <p className="text-emerald-700">{t.uv.workshop.filmLinesPrinting(moved.lines)}</p>}
            {moved.failedOrders > 0 && <p className="text-red-600">{t.uv.workshop.filmStatusesFailed(moved.failedOrders)}</p>}
          </div>
        )}

        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            disabled={!canDownload || busy}
            onClick={() => void download()}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
            {busy ? copy.building : uvDtf ? t.uv.workshop.downloadPng : copy.download}
          </Button>
        </div>
      </div>
    </div>
    </BodyPortal>
  );
}

/** Group-header action that nests the ticked DTF lines of the board onto one film. */
export function DtfFilmLayoutButton({ group }: { group: WorkshopBoardGroup }) {
  const { t } = useLanguageStore();
  const [open, setOpen] = useState<boolean>(false);
  const fetchBoard = useWorkshopBoardStore((s) => s.fetch);
  const film: DtfFilmSpec | undefined = group.meta.dtfFilm;
  if (!film) return null;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        type="button"
        onClick={() => setOpen(true)}
        className="h-7 px-2 text-xs"
      >
        <ScanLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {t.dtf.workshop.filmLayout}
      </Button>
      {open && (
        <DtfFilmLayoutModal
          group={group}
          onClose={() => setOpen(false)}
          onLinesMoved={() => {
            fetchBoard(true).catch(() => {});
          }}
        />
      )}
    </>
  );
}

/**
 * UV section action: nests the UV-DTF stickers of the board onto the 30 cm film.
 * Only the button: the modal lives at the board root (`UvDtfFilmLayoutModal`),
 * so a board refresh that moves this button (one item ↔ several items shown)
 * never closes it or drops the operator's ticks (QA 2026-12-17).
 */
export function UvDtfFilmLayoutButton({ group, onOpen }: { group: WorkshopBoardGroup; onOpen: () => void }) {
  const { t } = useLanguageStore();
  if (!hasUvDtfLines(group.lines)) return null;
  return (
    <Button variant="outline" size="sm" type="button" onClick={onOpen} className="h-7 px-2 text-xs">
      <ScanLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {t.uv.workshop.filmLayout}
    </Button>
  );
}

/** «Раскладка UV-DTF»: every UV-DTF line of the film group; kept open across board refreshes. */
export function UvDtfFilmLayoutModal({
  group,
  onClose,
  onLinesMoved,
}: {
  group: WorkshopBoardGroup;
  onClose: () => void;
  onLinesMoved?: () => void;
}) {
  return <DtfFilmLayoutModal group={group} method="uv_dtf" onClose={onClose} onLinesMoved={onLinesMoved} />;
}
