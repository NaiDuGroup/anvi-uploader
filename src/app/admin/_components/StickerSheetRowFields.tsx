"use client";

import type { ReactElement } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { AdminSheetPaperJson } from "@/lib/businessCard/toAdminSheetPaperJson";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import {
  STICKER_SHEET_FORMAT_SPECS,
  STICKER_SHEET_FORMATS,
  STICKER_MAX_QUANTITY,
  STICKER_MAX_SIDE_MM,
  STICKER_MIN_SIDE_MM,
  stickerArtAspectMismatch,
  stickerCornerRadiusMm,
  stickerCutModeOf,
  stickerDoesNotFitMessageRu,
  stickerFootprintMm,
  stickerPackSizes,
  stickerPackSizesRu,
  stickerRoundSheets,
  type StickerCutMode,
  type StickerCutModeChoice,
  type StickerMixedLayout,
  type StickerShape,
  type StickerSheetLayout,
  type StickerSheetSettings,
} from "@/lib/stickerSheet/stickerSheet";
import { parsePooledSizeCm, pooledSizeCmText, type PooledSize } from "@/app/admin/(protected)/orders/new/stickerPooledRow";
import { stickerPooledPages } from "@/lib/stickerSheet/stickerSheetFiles";
import {
  STICKER_PARTS_MAX_FILES,
  stickerArtAnalysisOfFile,
  stickerArtNeedsOutline,
  stickerResolvedCut,
  type StickerArtAnalysis,
} from "@/lib/stickerSheet/artParts";
import { stickerDraftSizeIssue, stickerDraftSizeMm, type StickerDraft } from "@/lib/stickerSheet/stickerSheetDraft";
import { StickerSheetPreview } from "@/components/orders/StickerSheetPreview";

export interface StickerSheetRowPricing {
  layout: BusinessCardSheetLayout;
  sheetsUsed: number;
  cardsPerSheet: number;
  pricePerSheetMdl: number;
  totalSellPriceMdl: number;
  /** Stickers ordered (pieces). */
  quantity: number;
}

/** «Пакет файлов» of a sticker row: the designs, each with its copies. */
export interface StickerPooledRowFiles {
  /** Shown name of each design (path tail). */
  names: string[];
  /** Full path / name (tooltip). */
  paths: string[];
  /** Fresh uploads (thumbnails, «Авто» analysis); null for stored / reused files. */
  files: (File | null)[];
  copies: number[];
  /** True = copies not read from a name (default 1): highlighted to check. */
  guessed: boolean[];
  /** One size stated in every name that has one (mm), or null. */
  sizeFromNames: { widthMm: number; heightMm: number } | null;
  /** Each file's own size (mm; null = the row size). */
  sizes: (PooledSize | null)[];
  onCopiesChange: (index: number, copies: number) => void;
  /** A file's own size typed in the table (null / the row size: it follows the row). */
  onSizeChange: (index: number, size: PooledSize | null) => void;
  /** «Всем один размер»: every file takes the row size. */
  onAllToRowSize: () => void;
  /** «Листов» (`StickerDraft.packBySheets`): each file's whole sheets of the format (A4+: A4 halves). */
  sheets: number[];
  /** True = the sheets were not read from a name (default 1): highlighted to check. */
  sheetsGuessed: boolean[];
  onSheetsChange: (index: number, sheets: number) => void;
  /** «Количество: штук / листов» of the pack. */
  onBySheetsChange: (bySheets: boolean) => void;
}

/** The fields of a draft the size does not depend on (to read a size from shape + sides). */
const defaultStickerDraftSize: StickerDraft = { shape: "rect", widthStr: "", heightStr: "", cut: true, format: "A3+", quantityMode: "pieces", cutMode: "auto" };

/** Rows of the pooled table shown before «показать все». */
const POOLED_COLLAPSED_ROWS = 10;

/** Analyses of fresh files, one per File and size: shared by «Авто» and the «нет прозрачного фона» check. */
const artAnalysisCache = new WeakMap<File, Map<string, Promise<StickerArtAnalysis | null>>>();

function cachedArtAnalysis(file: File, widthMm: number, heightMm: number): Promise<StickerArtAnalysis | null> {
  let bySize = artAnalysisCache.get(file);
  if (!bySize) {
    bySize = new Map();
    artAnalysisCache.set(file, bySize);
  }
  const key = `${widthMm}x${heightMm}`;
  let hit = bySize.get(key);
  if (!hit) {
    hit = stickerArtAnalysisOfFile(file, widthMm, heightMm);
    bySize.set(key, hit);
  }
  return hit;
}

/** A stable id of each File object (what the files of a row are, across re-renders). */
const fileIds = new WeakMap<File, number>();
let nextFileId = 1;

function fileId(file: File): number {
  let id = fileIds.get(file);
  if (id === undefined) {
    id = nextFileId++;
    fileIds.set(file, id);
  }
  return id;
}

/** The «нет прозрачного фона» check waits this long after the last change (typing a size). */
const CONTOUR_CHECK_DELAY_MS = 250;

/** A fresh file of the row with the size it is cut at (mm). */
interface StickerAnalysisItem {
  file: File;
  name: string;
  w: number;
  h: number;
}

/** Copies of one design: typed freely, an integer ≥ 1 is applied, the field snaps back on blur. */
function CopiesInput({ value, onChange, ariaLabel }: { value: number; onChange: (n: number) => void; ariaLabel: string }): ReactElement {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : String(value);
  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      value={shown}
      onFocus={() => {
        setText(String(value));
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^0-9]/g, "").slice(0, 5);
        setText(raw);
        const n = Number.parseInt(raw, 10);
        if (Number.isInteger(n) && n >= 1) onChange(n);
      }}
      className="h-7 w-16 px-1.5 text-right text-xs tabular-nums"
    />
  );
}

/** A design's size in cm («10×9», a circle «6,5»): typed freely, applied when valid on blur / Enter. */
function SizeInput({
  value,
  circle,
  onChange,
  ariaLabel,
  title,
  invalidText,
  own,
}: {
  value: PooledSize | null;
  circle: boolean;
  onChange: (size: PooledSize) => void;
  ariaLabel: string;
  title: string;
  invalidText: string;
  /** The file has its own size (not the row's): shown bold. */
  own: boolean;
}): ReactElement {
  const shownValue = value ? pooledSizeCmText(value, circle) : "";
  const [text, setText] = useState(shownValue);
  const [focused, setFocused] = useState(false);
  const [bad, setBad] = useState(false);
  const commit = () => {
    const parsed = parsePooledSizeCm(text);
    if (!parsed) {
      setBad(text.trim() !== "" && text.trim() !== shownValue);
      return;
    }
    setBad(false);
    onChange(circle ? { widthMm: parsed.widthMm, heightMm: parsed.widthMm } : parsed);
  };
  return (
    <span className="flex flex-col items-end">
      <Input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        title={title}
        value={focused ? text : shownValue}
        onFocus={() => {
          setText(shownValue);
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        onChange={(e) => setText(e.target.value.replace(/[^0-9.,x×х*\s]/gi, "").slice(0, 12))}
        className={cn("h-7 w-[4.5rem] px-1.5 text-right text-xs tabular-nums", own && "font-semibold text-amber-950")}
      />
      {bad ? <span className="text-[10px] text-amber-800">{invalidText}</span> : null}
    </span>
  );
}

function PooledTable({
  pooled,
  t,
  rowSize,
  shape,
  bySheets = null,
}: {
  pooled: StickerPooledRowFiles;
  t: TranslationDictionary;
  /** The row size (mm) files without their own size take; null while it is not valid. */
  rowSize: PooledSize | null;
  shape: StickerShape;
  /** «Листов»: each file's sheets and stickers per sheet (by index; null while the layout is unknown). */
  bySheets?: { perSheet: (index: number) => number | null } | null;
}): ReactElement {
  const s = t.admin.stickerSheet;
  const [showAll, setShowAll] = useState(false);
  // Pixel size of each shown thumbnail (its proportions vs the design's size).
  const [px, setPx] = useState<Record<string, { w: number; h: number }>>({});
  const count = pooled.names.length;
  const shownCount = showAll ? count : Math.min(count, POOLED_COLLAPSED_ROWS);
  const files = pooled.files;
  // Thumbnails of the shown rows only (raster images; a PDF / TIFF gets an icon).
  const thumbs = useMemo(() => {
    const out: (string | null)[] = [];
    for (let i = 0; i < shownCount; i++) {
      const f = files[i];
      out.push(f && /^image\/(png|jpeg|webp|gif)$/i.test(f.type) ? URL.createObjectURL(f) : null);
    }
    return out;
  }, [files, shownCount]);
  useEffect(
    () => () => {
      for (const u of thumbs) if (u) URL.revokeObjectURL(u);
    },
    [thumbs],
  );
  return (
    <div className="space-y-1" data-testid="sticker-pooled-table">
      <table className="w-full table-fixed text-xs">
        <thead>
          <tr className="text-left text-[10px] font-medium text-gray-500">
            <th className="w-9 py-0.5" />
            <th className="py-0.5">{s.pooledColFile}</th>
            <th className="w-[4.75rem] py-0.5 text-right">{s.pooledColSize}</th>
            <th className={cn("py-0.5 text-right", bySheets ? "w-[5.5rem]" : "w-[4.25rem]")}>{bySheets ? s.pooledColSheets : s.pooledColCopies}</th>
          </tr>
        </thead>
        <tbody>
          {pooled.names.slice(0, shownCount).map((name, i) => {
            const guessed = bySheets ? pooled.sheetsGuessed[i] === true : pooled.guessed[i] === true;
            const sheetsOf = pooled.sheets[i] ?? 1;
            const perSheet = bySheets ? bySheets.perSheet(i) : null;
            const own = pooled.sizes[i] ?? null;
            const size = own ?? rowSize;
            const fp = size ? stickerFootprintMm(shape, size.widthMm, size.heightMm) : null;
            const thumb = thumbs[i] ?? null;
            const p = thumb ? px[thumb] : undefined;
            const aspectOff = p != null && fp != null && stickerArtAspectMismatch(p.w, p.h, fp.widthMm, fp.heightMm);
            return (
              <tr key={`${i}-${pooled.paths[i] ?? name}`} className={cn("border-t border-gray-100", guessed && "bg-amber-50")}>
                <td className="py-0.5">
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local object URL
                    <img
                      src={thumb}
                      alt=""
                      className="h-7 w-7 rounded border border-gray-200 object-contain"
                      loading="lazy"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0 && !px[thumb]) {
                          setPx((prev) => ({ ...prev, [thumb]: { w: img.naturalWidth, h: img.naturalHeight } }));
                        }
                      }}
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded border border-gray-200 bg-white text-gray-400">
                      <FileText className="h-4 w-4" aria-hidden />
                    </span>
                  )}
                </td>
                <td className="min-w-0 py-0.5 pr-1" title={pooled.paths[i] ?? name}>
                  <span className="block truncate font-medium text-gray-800">{name.split("/").pop()}</span>
                  {name.includes("/") ? (
                    <span className="block truncate text-[10px] text-gray-500">{name.split("/").slice(0, -1).join("/")}</span>
                  ) : null}
                  {guessed ? (
                    <span className="block text-[10px] font-medium text-amber-800">{bySheets ? s.pooledCheckSheets : s.pooledCheckCopies}</span>
                  ) : null}
                  {aspectOff ? (
                    <span className="block text-[10px] font-medium text-amber-800" data-testid="sticker-pooled-aspect">
                      {s.pooledAspect}
                    </span>
                  ) : null}
                </td>
                <td className="py-0.5 pr-1 text-right" data-testid="sticker-pooled-size">
                  <div className="flex justify-end">
                    <SizeInput
                      value={fp}
                      circle={shape === "circle"}
                      own={own != null}
                      ariaLabel={`${s.pooledColSize}: ${name}`}
                      title={s.pooledSizeTitle}
                      invalidText={s.pooledSizeInvalid}
                      onChange={(v) => pooled.onSizeChange(i, v)}
                    />
                  </div>
                </td>
                <td className="py-0.5 text-right">
                  {bySheets ? (
                    <div className="flex flex-col items-end" data-testid="sticker-pooled-sheets">
                      <CopiesInput
                        value={sheetsOf}
                        ariaLabel={`${s.pooledColSheets}: ${name}`}
                        onChange={(n) => pooled.onSheetsChange(i, n)}
                      />
                      <span className="whitespace-nowrap text-[10px] tabular-nums text-gray-600" data-testid="sticker-pooled-sheet-pieces">
                        {perSheet != null && perSheet > 0 ? s.pooledSheetsPieces(sheetsOf, sheetsOf * perSheet) : "—"}
                      </span>
                    </div>
                  ) : (
                    <div className="flex justify-end">
                      <CopiesInput
                        value={pooled.copies[i] ?? 1}
                        ariaLabel={`${s.pooledColCopies}: ${name}`}
                        onChange={(n) => pooled.onCopiesChange(i, n)}
                      />
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {count > POOLED_COLLAPSED_ROWS ? (
        <button
          type="button"
          className="text-[11px] font-medium text-amber-800 underline-offset-2 hover:underline"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? s.filesCollapse : s.filesShowAll(count)}
        </button>
      ) : null}
    </div>
  );
}

function Toggle<T extends string | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  /** Value, label and an optional tooltip. */
  options: readonly (readonly [T, string, string?])[];
  onChange: (v: T) => void;
}): ReactElement {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([v, label, title]) => (
        <button
          key={String(v)}
          type="button"
          title={title}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "rounded-md border px-2 py-1 text-xs font-medium transition-colors",
            value === v
              ? "border-gold bg-amber-50 text-amber-950"
              : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * «Наклейки на листе» options of a wizard row: shape, size, cut, sheet format
 * and how the run is counted (pieces / sheets — the row's quantity field), the
 * stickers per sheet, the price and a to-scale sheet preview with the camera marks.
 */
export function StickerSheetRowFields({
  draft,
  copiesStr,
  paper,
  pricing,
  layout,
  settings,
  artworkFile,
  pooled = null,
  mixed = null,
  onChange,
  onAutoCut,
  t,
  hideStock = false,
  dealerView = false,
  manualTotalMdl = null,
}: {
  draft: StickerDraft;
  copiesStr: string;
  paper: AdminSheetPaperJson | null;
  /** Null while the row is not priceable (size / run missing, does not fit). */
  pricing: StickerSheetRowPricing | null;
  /** Grid for the current size even before a run is typed (`skippedCells`: kept clear of the marks; `pagePlacements`: every sticker on the A3 page). */
  layout:
    | (BusinessCardSheetLayout & {
        skippedCells?: readonly number[];
        pagePlacements?: StickerSheetLayout["pagePlacements"];
        kaymaMm?: number;
      })
    | null;
  settings: StickerSheetSettings;
  /** Fresh upload: drawn into every sticker of the preview. */
  artworkFile?: File | null;
  /** «Пакет файлов»: the designs with their copies (the run is their sum, in pieces). */
  pooled?: StickerPooledRowFiles | null;
  /** «Пакет файлов» of different sizes: its layout (design ids = their index in `pooled`). */
  mixed?: StickerMixedLayout | null;
  onChange: (patch: { sticker?: StickerDraft; copiesStr?: string }) => void;
  /** «Резка» · «Авто»: what the artwork analysis found (applied without marking the row as edited). */
  onAutoCut?: (resolved: StickerCutMode, parts: number) => void;
  t: TranslationDictionary;
  hideStock?: boolean;
  dealerView?: boolean;
  /** Staff «ручная цена» typed in the row's price field (null = calculated). */
  manualTotalMdl?: number | null;
}): ReactElement {
  const s = t.admin.stickerSheet;
  const cur = t.admin.currency;
  const artUrl = useMemo(
    () => (artworkFile && artworkFile.type.startsWith("image/") ? URL.createObjectURL(artworkFile) : null),
    [artworkFile],
  );
  useEffect(() => () => {
    if (artUrl) URL.revokeObjectURL(artUrl);
  }, [artUrl]);
  // Pixel size of a fresh upload: its proportions vs the ordered size (stretched when > 3 % off).
  const [artPx, setArtPx] = useState<{ url: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!artUrl) return;
    const img = new Image();
    img.onload = () => setArtPx({ url: artUrl, w: img.naturalWidth, h: img.naturalHeight });
    img.src = artUrl;
  }, [artUrl]);

  // «Резка» · «Авто»: what the fresh artwork(s) hold at the ordered size (a ready sheet, separate parts).
  const sizeMm = stickerDraftSizeMm(draft);
  const autoCut = draft.shape === "contour" && draft.cut && draft.cutMode === "auto";
  const sizeW = sizeMm?.widthMm ?? 0;
  const sizeH = sizeMm?.heightMm ?? 0;
  // Each fresh file at its own size (a pack of mixed sizes), else the row size.
  const { shape: draftShape, widthStr: draftW, heightStr: draftH } = draft;
  const analysisItems = useMemo(() => {
    const row = stickerDraftSizeMm({ ...defaultStickerDraftSize, shape: draftShape, widthStr: draftW, heightStr: draftH });
    const rw = row?.widthMm ?? 0;
    const rh = row?.heightMm ?? 0;
    if (pooled) {
      const out: StickerAnalysisItem[] = [];
      pooled.files.forEach((f, i) => {
        if (!f || out.length >= STICKER_PARTS_MAX_FILES) return;
        const own = pooled.sizes[i];
        const name = (pooled.names[i] ?? f.name).split("/").pop() || f.name;
        out.push({ file: f, name, w: own?.widthMm ?? rw, h: own?.heightMm ?? rh });
      });
      return out;
    }
    return artworkFile ? [{ file: artworkFile, name: artworkFile.name, w: rw, h: rh }] : [];
  }, [pooled, artworkFile, draftShape, draftW, draftH]);
  // The same files at the same sizes give the same key (the pack's object is rebuilt on every edit).
  const analysisKey = useMemo(() => analysisItems.map((it) => `${fileId(it.file)}:${it.w}x${it.h}`).join("|"), [analysisItems]);
  const onAutoCutRef = useRef(onAutoCut);
  useEffect(() => {
    onAutoCutRef.current = onAutoCut;
  });
  useEffect(() => {
    if (!autoCut || sizeW <= 0 || sizeH <= 0 || analysisItems.length === 0) return;
    let cancelled = false;
    void (async () => {
      const arts: StickerArtAnalysis[] = [];
      for (const it of analysisItems) {
        if (cancelled) return;
        if (!(it.w > 0 && it.h > 0)) continue;
        const a = await cachedArtAnalysis(it.file, it.w, it.h);
        if (a) arts.push(a);
        // One file is enough to decide «одним контуром».
        if (a && stickerArtNeedsOutline(a)) break;
      }
      if (cancelled || arts.length === 0) return;
      const r = stickerResolvedCut(arts);
      onAutoCutRef.current?.(r.mode, r.parts);
    })();
    return () => {
      cancelled = true;
    };
  }, [autoCut, sizeW, sizeH, analysisItems]);

  // «По контуру» + cut, any «Как резать»: fresh files with no transparent background and no white one
  // to key out are cut as the rounded rectangle, not along the picture — every file is checked.
  const contourCut = draft.shape === "contour" && draft.cut;
  const [contourCheck, setContourCheck] = useState<{ key: string; analysed: number; bad: StickerAnalysisItem[] } | null>(null);
  useEffect(() => {
    if (!contourCut || analysisItems.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const bad: StickerAnalysisItem[] = [];
        let analysed = 0;
        for (const it of analysisItems) {
          if (!(it.w > 0 && it.h > 0)) continue;
          const a = await cachedArtAnalysis(it.file, it.w, it.h);
          if (cancelled) return;
          if (!a) continue;
          analysed++;
          if (a.cutFallback) bad.push(it);
        }
        setContourCheck({ key: analysisKey, analysed, bad });
      })();
    }, CONTOUR_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [contourCut, analysisItems, analysisKey]);
  const noAlpha = contourCut && contourCheck?.key === analysisKey && contourCheck.bad.length > 0 ? contourCheck : null;

  // Pooled preview: the designs on the first page (files in order, copies consecutive; mixed sizes: their layout).
  const pooledCellUrls = useMemo(() => {
    if (!pooled || !layout) return null;
    const perPage = layout.pagePlacements?.length || layout.cardsPerSheet;
    const firstPage = mixed
      ? (mixed.pages[0] ?? []).map((p) => p.fileId)
      : (stickerPooledPages(
          pooled.copies.map((c, i) => ({ id: String(i), copies: c })),
          perPage,
          1,
        )[0] ?? []);
    const urls = new Map<number, string>();
    const out: (string | null)[] = firstPage.map((id) => {
      const i = Number(id);
      const f = pooled.files[i];
      if (!f || !/^image\/(png|jpeg|webp|gif)$/i.test(f.type)) return null;
      let u = urls.get(i);
      if (!u) {
        u = URL.createObjectURL(f);
        urls.set(i, u);
      }
      return u;
    });
    return { cells: out, urls: [...urls.values()], filled: firstPage.length };
  }, [pooled, layout, mixed]);
  useEffect(
    () => () => {
      for (const u of pooledCellUrls?.urls ?? []) URL.revokeObjectURL(u);
    },
    [pooledCellUrls],
  );

  if (!paper) {
    return <p className="max-w-md py-0.5 text-xs text-amber-800">{s.noPaper}</p>;
  }

  const set = (patch: Partial<StickerDraft>) => onChange({ sticker: { ...draft, ...patch } });
  const perSheet = layout?.cardsPerSheet ?? 0;
  const typed = Number.parseInt(copiesStr, 10);

  const switchMode = (mode: StickerDraft["quantityMode"]) => {
    if (mode === draft.quantityMode) return;
    let nextCopies = copiesStr;
    if (Number.isInteger(typed) && typed > 0 && perSheet > 0) {
      nextCopies =
        mode === "sheets"
          ? String(stickerRoundSheets(Math.ceil(typed / perSheet), draft.format))
          : String(stickerRoundSheets(typed, draft.format) * perSheet);
    }
    onChange({ sticker: { ...draft, quantityMode: mode }, copiesStr: nextCopies });
  };

  const cutModes: readonly (readonly [StickerCutModeChoice, string, string?])[] = [
    ["auto", s.cutModeAuto],
    ["shape", s.cutModeShape],
    ["outline", s.cutModeOutline],
    ["each", s.cutModeEach, s.cutModeEachHint],
  ];
  const cutsEach = draft.cutMode === "each" || (draft.cutMode === "auto" && draft.cutModeResolved === "each");
  // «Листов» pack: each file's sheets × its own count per sheet (from the pack's layout).
  const bySheets = pooled != null && draft.packBySheets === true;
  const designSheets = bySheets ? (mixed?.designSheets ?? null) : null;
  const packCopies = pooled
    ? pooled.names.map((_, i) => {
        if (!bySheets) return Math.max(1, pooled.copies[i] ?? 1);
        const sheets = pooled.sheets[i] ?? 1;
        const per = designSheets?.[i]?.perSheet ?? 0;
        return per > 0 ? sheets * per : sheets;
      })
    : [];
  const pooledPieces = packCopies.reduce((sum, c) => sum + c, 0);
  // Sheets of the format the files ask for (A4+: A4 halves, before pairing).
  const packSheets = bySheets && pooled ? pooled.sheets.reduce((sum, n) => sum + Math.max(1, n ?? 1), 0) : 0;
  const applyNamesSize = () => {
    const sz = pooled?.sizeFromNames;
    if (!sz) return;
    const fmt = (mm: number) => String(Math.round(mm * 10) / 10);
    const shape: StickerShape = draft.shape === "circle" && Math.abs(sz.widthMm - sz.heightMm) > 0.05 ? "rect" : draft.shape;
    set({ shape, widthStr: fmt(sz.widthMm), heightStr: fmt(sz.heightMm) });
  };
  const namesSizeDiffers =
    pooled?.sizeFromNames != null &&
    (!sizeMm ||
      Math.abs(sizeMm.widthMm - pooled.sizeFromNames.widthMm) > 0.05 ||
      Math.abs(sizeMm.heightMm - pooled.sizeFromNames.heightMm) > 0.05);

  // A pack of different sizes: the row's fields are the default of the files without their own size.
  const mixedSizesText =
    mixed && pooled && sizeMm
      ? stickerPackSizesRu(
          draft.shape,
          stickerPackSizes(
            draft.shape,
            packCopies.map((c, i) => ({
              widthMm: pooled.sizes[i]?.widthMm ?? sizeMm.widthMm,
              heightMm: pooled.sizes[i]?.heightMm ?? sizeMm.heightMm,
              copies: c,
            })),
          ),
        )
      : null;

  const shapes: readonly (readonly [StickerShape, string])[] = [
    ["circle", s.shapeCircle],
    ["rect", s.shapeRect],
    ["rounded", s.shapeRounded],
    ["contour", s.shapeContour],
  ];
  const shownTotalMdl = manualTotalMdl ?? pricing?.totalSellPriceMdl ?? null;
  const perPiece =
    pricing && pricing.quantity > 0 && shownTotalMdl != null
      ? Math.round((shownTotalMdl / pricing.quantity) * 100) / 100
      : null;
  const typedPieces =
    Number.isInteger(typed) && typed > 0
      ? draft.quantityMode === "sheets"
        ? stickerRoundSheets(typed, draft.format) * perSheet
        : typed
      : 0;
  // A4+ goes in pairs: the sheets as typed / counted before rounding up to even («листов» pack: Σ files' sheets).
  const rawSheets = bySheets
    ? packSheets
    : Number.isInteger(typed) && typed > 0 && perSheet > 0
      ? draft.quantityMode === "sheets"
        ? typed
        : Math.ceil(typed / perSheet)
      : 0;
  const tooManyPieces = typedPieces > STICKER_MAX_QUANTITY;
  const stockShort =
    pricing != null && paper.stockSheets < pricing.sheetsUsed * STICKER_SHEET_FORMAT_SPECS[draft.format].paperShare;
  const sizeIssue = stickerDraftSizeIssue(draft);
  const typedW = Number.parseFloat(draft.widthStr.replace(",", "."));
  const typedH = draft.shape === "circle" ? typedW : Number.parseFloat(draft.heightStr.replace(",", "."));
  const artAspectOff =
    artPx != null &&
    artPx.url === artUrl &&
    Number.isFinite(typedW) &&
    Number.isFinite(typedH) &&
    stickerArtAspectMismatch(artPx.w, artPx.h, typedW, typedH);
  // «Нет прозрачного фона»: the knife's corner radius (with the kayma of «одним контуром»), the files named.
  const noAlphaKaymaMm = stickerCutModeOf({
    shape: draft.shape,
    cut: draft.cut,
    cutModeChoice: draft.cutMode,
    cutModeResolved: draft.cutModeResolved ?? undefined,
    kaymaMm: settings.kaymaMm,
  }).kaymaMm;
  const noAlphaTotal = pooled ? pooled.names.length : 1;
  // Every file of the row checked and none can be cut along the picture: one click to «Прямоугольник».
  const noAlphaAll = noAlpha != null && noAlpha.analysed === noAlphaTotal && noAlpha.bad.length === noAlphaTotal;
  const noAlphaRadii = noAlpha ? noAlpha.bad.map((it) => Math.round(stickerCornerRadiusMm(it.w, it.h) + noAlphaKaymaMm)) : [];
  const noAlphaRadius =
    noAlphaRadii.length === 0
      ? ""
      : Math.min(...noAlphaRadii) === Math.max(...noAlphaRadii)
        ? String(noAlphaRadii[0])
        : `${Math.min(...noAlphaRadii)}–${Math.max(...noAlphaRadii)}`;
  const doesNotFitText =
    Number.isFinite(typedW) && Number.isFinite(typedH)
      ? stickerDoesNotFitMessageRu({
          format: draft.format,
          widthMm: typedW,
          heightMm: typedH,
          cut: draft.cut,
          marginMm: settings.marginMm,
        })
      : s.doesNotFit;

  return (
    <div className="max-w-md space-y-2 py-0.5 text-sm">
      <div>
        <label className="mb-1 block text-[11px] font-medium text-gray-600">{s.shapeLabel}</label>
        <Toggle value={draft.shape} options={shapes} onChange={(shape) => set({ shape })} />
      </div>
      <div className="flex items-end gap-1.5">
        <div className="min-w-0 flex-1">
          <label className="mb-1 block text-[11px] font-medium text-gray-600">
            {draft.shape === "circle" ? (mixed ? s.diameterDefaultMm : s.diameterMm) : mixed ? s.widthDefaultMm : s.widthMm}
          </label>
          <Input
            type="text"
            inputMode="decimal"
            value={draft.widthStr}
            onChange={(e) => set({ widthStr: e.target.value.replace(/[^0-9.,]/g, "") })}
            className="h-8 px-2 text-xs"
          />
        </div>
        {draft.shape !== "circle" ? (
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-[11px] font-medium text-gray-600">{mixed ? s.heightDefaultMm : s.heightMm}</label>
            <Input
              type="text"
              inputMode="decimal"
              value={draft.heightStr}
              onChange={(e) => set({ heightStr: e.target.value.replace(/[^0-9.,]/g, "") })}
              className="h-8 px-2 text-xs"
            />
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-gray-600">{s.cutLabel}</label>
          <Toggle
            value={draft.cut}
            options={[
              [true, s.cutYes],
              [false, s.cutNo],
            ]}
            onChange={(cut) => set({ cut })}
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-gray-600">{s.formatLabel}</label>
          <Toggle
            value={draft.format}
            options={STICKER_SHEET_FORMATS.map((f) => [f, `${f} ${STICKER_SHEET_FORMAT_SPECS[f].widthCm * 10}×${STICKER_SHEET_FORMAT_SPECS[f].heightCm * 10}`] as const)}
            onChange={(format) => set({ format })}
          />
        </div>
      </div>
      {draft.shape === "contour" && draft.cut ? (
        <div data-testid="sticker-cut-mode">
          <label className="mb-1 block text-[11px] font-medium text-gray-600">{s.cutModeLabel}</label>
          <Toggle value={draft.cutMode} options={cutModes} onChange={(cutMode) => set({ cutMode })} />
          {draft.cutMode === "auto" && draft.cutModeParts != null ? (
            <p className="mt-1 text-[11px] font-medium text-gray-700">
              {s.cutModeAutoParts(draft.cutModeParts, draft.cutModeResolved ?? "shape")}
            </p>
          ) : null}
          <p className="mt-1 text-[10px] leading-snug text-gray-500">{cutsEach ? s.cutModeEachHint : s.cutModeHint(settings.kaymaMm)}</p>
        </div>
      ) : null}
      {noAlpha ? (
        <div className="space-y-1 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-950" data-testid="sticker-contour-no-alpha">
          <p className="font-medium leading-snug">
            {s.contourNoAlpha(
              noAlpha.bad.length,
              noAlphaTotal,
              noAlpha.bad.map((it) => it.name),
              noAlphaRadius,
            )}
          </p>
          {noAlphaAll ? (
            <button
              type="button"
              onClick={() => set({ shape: "rect" })}
              className="rounded-md border border-amber-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:border-amber-300"
              data-testid="sticker-contour-no-alpha-rect"
            >
              {s.contourNoAlphaToRect}
            </button>
          ) : null}
        </div>
      ) : null}
      {pooled ? (
        <div className="space-y-1.5 rounded-lg border border-gray-100 p-2">
          <p className="text-[11px] font-semibold text-gray-800">{s.pooledTotal(pooled.names.length, pooledPieces)}</p>
          <div data-testid="sticker-pooled-mode">
            <label className="mb-1 block text-[11px] font-medium text-gray-600">{s.quantityLabel}</label>
            <Toggle
              value={bySheets ? "sheets" : "pieces"}
              options={[
                ["pieces", s.modePieces],
                ["sheets", s.modeSheets],
              ]}
              onChange={(mode) => pooled.onBySheetsChange(mode === "sheets")}
            />
            {bySheets ? <p className="mt-1 text-[10px] leading-snug text-gray-500">{s.pooledBySheetsHint}</p> : null}
          </div>
          {pooled.sizeFromNames && namesSizeDiffers ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-700">
              <span>{s.pooledSizeFromNames(pooled.sizeFromNames.widthMm, pooled.sizeFromNames.heightMm)}</span>
              <button
                type="button"
                onClick={applyNamesSize}
                className="rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:border-gray-300"
              >
                {s.pooledApplySize}
              </button>
            </div>
          ) : null}
          {mixedSizesText ? (
            <div className="space-y-0.5 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-950" data-testid="sticker-mixed-sizes">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{s.mixedSizes(mixedSizesText)}</span>
                <button
                  type="button"
                  onClick={pooled.onAllToRowSize}
                  className="rounded-md border border-amber-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:border-amber-300"
                  data-testid="sticker-mixed-one-size"
                >
                  {s.allOneSize}
                </button>
              </div>
              <p className="text-[10px] leading-snug text-amber-900">{bySheets ? s.mixedSizesHintBySheets : s.mixedSizesHint}</p>
            </div>
          ) : null}
          <PooledTable
            pooled={pooled}
            t={t}
            rowSize={sizeMm}
            shape={draft.shape}
            bySheets={bySheets ? { perSheet: (i) => designSheets?.[i]?.perSheet ?? null } : null}
          />
          {bySheets && packSheets > 0 ? (
            <div className="space-y-0.5 text-[11px]" data-testid="sticker-pooled-sheets-total">
              <p className="font-semibold text-gray-800">{s.pooledSheetsTotal(packSheets, draft.format)}</p>
              {draft.format === "A4+" && packSheets % 2 === 1 ? (
                <p className="text-[10px] font-medium text-amber-800" data-testid="sticker-pooled-sheets-odd">
                  {s.pooledSheetsOdd}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-gray-600">{s.quantityLabel}</label>
          <Toggle
            value={draft.quantityMode}
            options={[
              ["pieces", s.modePieces],
              ["sheets", s.modeSheets],
            ]}
            onChange={switchMode}
          />
        </div>
      )}

      <div className="flex gap-2 rounded-lg border border-gray-100 bg-gray-50/80 p-2 text-[11px] leading-relaxed text-gray-800">
        {layout ? (
          <div className="flex shrink-0 flex-col items-center gap-0.5">
            <StickerSheetPreview
              data={{
                shape: draft.shape,
                format: draft.format,
                cut: draft.cut,
                sheetWidthCm: layout.sheetWidthCm,
                sheetHeightCm: layout.sheetHeightCm,
                pagePlacements: mixed ? (mixed.pages[0] ?? []) : layout.pagePlacements,
                ...(layout.kaymaMm ? { kaymaMm: layout.kaymaMm } : {}),
                ...(cutsEach && draft.shape === "contour" && draft.cut ? { cutMode: "each" as const } : {}),
                ...(pooled ? { pooled: true } : {}),
                marginMm: settings.marginMm,
                columns: layout.columns,
                rows: layout.rows,
                slotWidthCm: layout.slotWidthCm,
                slotHeightCm: layout.slotHeightCm,
                gapCm: layout.gapCm,
                marginXCm: layout.marginXCm,
                marginYCm: layout.marginYCm,
                skippedCells: mixed ? undefined : layout.skippedCells,
                rotated: layout.rotated,
              }}
              imageUrl={pooled ? null : artUrl}
              cellArt={
                pooledCellUrls
                  ? (i) =>
                      i < pooledCellUrls.filled ? { imageUrl: pooledCellUrls.cells[i] ?? null, cutPathD: null } : null
                  : undefined
              }
              maxHeightPx={150}
              className="shrink-0"
            />
            {draft.format === "A4+" ? (
              <span className="text-[10px] text-gray-500">{s.a4PairCaption}</span>
            ) : null}
            {mixed && mixed.pages.length > 1 ? (
              <span className="text-[10px] text-gray-500">{s.pageOf(1, mixed.pages.length)}</span>
            ) : null}
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-0.5">
          {layout && tooManyPieces ? (
            <p className="font-medium text-amber-800">{s.tooManyPieces(STICKER_MAX_QUANTITY)}</p>
          ) : layout && mixed && bySheets ? (
            <p className="font-medium" data-testid="sticker-mixed-summary">
              {s.pooledSheetsTotal(pricing?.sheetsUsed ?? mixed.sheets, draft.format)}
            </p>
          ) : layout && mixed ? (
            <p className="font-medium" data-testid="sticker-mixed-summary">
              {s.mixedSheetsSummary(pricing?.sheetsUsed ?? mixed.sheets)}
            </p>
          ) : layout ? (
            <p className="font-medium">
              {s.perSheetSummary(layout.cardsPerSheet, pricing?.sheetsUsed ?? 0)}
            </p>
          ) : (
            <p className="font-medium text-amber-800">
              {sizeIssue === "missing"
                ? s.sizeMissing
                : sizeIssue === "out_of_range"
                  ? s.sizeOutOfRange(STICKER_MIN_SIDE_MM, STICKER_MAX_SIDE_MM)
                  : doesNotFitText}
            </p>
          )}
          {pricing ? (
            <>
              {draft.format === "A4+" && rawSheets > 0 ? (
                <p className={cn(rawSheets !== pricing.sheetsUsed ? "font-medium text-amber-800" : "text-gray-600")}>
                  {s.a4PairNote(rawSheets, pricing.sheetsUsed)}
                </p>
              ) : null}
              <p className="text-gray-600">{s.piecesSummary(pricing.quantity)}</p>
              <p className="tabular-nums">{s.perSheetPrice(pricing.pricePerSheetMdl, draft.format)}</p>
              <p className="font-semibold tabular-nums">
                {t.admin.newOrderPage.lfTotal}: {shownTotalMdl} {cur}
                {perPiece != null ? (
                  <span className="ml-1 font-normal text-gray-600">· ≈ {perPiece.toFixed(2)} {cur}/шт</span>
                ) : null}
              </p>
              {manualTotalMdl != null && !dealerView ? (
                <p className="text-[10px] font-medium text-amber-800">
                  {t.admin.sheetManualPriceNote(pricing.totalSellPriceMdl)}
                </p>
              ) : null}
              {!hideStock ? (
                <p className={cn("text-[10px]", stockShort ? "font-medium text-red-700" : "text-gray-500")}>
                  {t.admin.sheetPaperCatalogColStockSheets}: {paper.stockSheets.toFixed(0)} A3+
                </p>
              ) : null}
            </>
          ) : null}
          {artAspectOff ? (
            <p className="font-medium text-amber-800" data-testid="sticker-aspect-mismatch">{s.aspectMismatch}</p>
          ) : null}
          <p className="text-[10px] text-gray-500">{s.marginsHint(settings.marginMm, settings.gapMm)}</p>
          {!dealerView && manualTotalMdl == null ? (
            <p className="text-[10px] text-gray-500">{s.manualPriceHint}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
