"use client";

import { useId, useRef, useState } from "react";
import { PickedFileNotice } from "@/components/printClean/PickedFileNotice";
import type { PickedPrintMethod } from "@/lib/printClean/uploadCheck";
import { artworkQuality, imageThumb, readImageSize, readWhiteBackground, ShopUploadError, uploadArtwork, type ArtworkQuality } from "@/lib/storefront/upload";
import { withFileExtension } from "@/lib/storefront/fileExtension";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import { shapeFarFrom, whiteBoxShows } from "@/lib/storefront/artworkCheck";
import { pillowArtworkSize, pillowFileShrink } from "@/lib/pillow/pillowArtwork";
import { artworkProblem } from "@/lib/files/lineArtwork";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import { checkExactArtwork, type ExactArtworkCheck } from "@/lib/puzzle/puzzleArtwork";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";
import type { ShopFileRef } from "@/lib/storefront/types";
import { UploadIcon } from "./ShopIcons";
import { useShopLang } from "./ShopLangProvider";

export type ArtworkState =
  | { status: "uploading"; name: string; pct: number }
  /** `dpi`: written in the file (pillow: its own size, against the size it prints); null = none. */
  | { status: "done"; ref: ShopFileRef; px: { width: number; height: number } | null; whiteBg?: boolean; picture?: string | null; dpi?: number | null }
  /** `fit`: refused for its size (`exactCm`): the editor can make it fit. */
  | { status: "error"; name: string; message: string; fit?: boolean };

/** The picked file of an uploaded one: the box comes back with its notice after another step was open. */
const PICKED = new WeakMap<ShopFileRef, File>();

const PILLOW_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

/** Puzzle: the resolution of the picture at the print file it fills (turned when it lies the other way, never on a heart). */
function exactQuality(
  px: { width: number; height: number } | null,
  printCm: { widthCm: number; heightCm: number } | null,
  shape: PuzzleShape | null,
): ArtworkQuality | null {
  const c: ExactArtworkCheck | null = printCm ? checkExactArtwork(px, printCm, { shape }) : null;
  return c ? { dpi: c.dpi, low: c.lowRes } : null;
}

export const SHOP_ARTWORK_ACCEPT = "image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf,.tif,.tiff,.svg";

/**
 * «Încarcă fișierul tău»: uploads right away (so the cart only keeps the
 * key) and shows a print-quality hint for the chosen print size.
 */
export function ArtworkUpload({
  label,
  value,
  onChange,
  printCm,
  printLabel,
  bodyHex = null,
  lidEnd = false,
  pillow = false,
  pillowMaxNote = true,
  imagesOnly = false,
  exact = false,
  shape = null,
  mousePad = false,
  beforeUpload,
  withPicture = false,
  exactCm = null,
  onFit,
  printMethod = null,
}: {
  label: string;
  value: ArtworkState | null;
  onChange: (next: ArtworkState | null) => void;
  printCm: { widthCm: number; heightCm: number } | null;
  printLabel: string;
  /** Printed straight on a body of this colour: a white background of the file is pointed out on a coloured one. */
  bodyHex?: string | null;
  /**
   * Thermos: says which end of the file is the lid, and how an upright file (2.5 × 17) is taken. A file of quite
   * another shape than the long area is pointed out.
   */
  lidEnd?: boolean;
  /** Pillow: laid out on the sheets by itself — pictures only, printed whole in their own proportions (`pillowArtworkSize`). */
  pillow?: boolean;
  /** Pillow: «Макет — максимум 29×36 см…» in this box (false: the box of the back, said once by the front). */
  pillowMaxNote?: boolean;
  /** Pictures only (puzzles): no PDF; the size check stays the product's own. */
  imagesOnly?: boolean;
  /**
   * Puzzle: the print file has exactly `printCm` and the picture is turned to lie as it does
   * (`checkExactArtwork`, the same answer the «Пазлы» sheets use): its resolution at that size,
   * and what a picture of other proportions loses (edges cut or white fields) is said.
   */
  exact?: boolean;
  /** Puzzle cut out in a shape (the heart): the picture is never turned, as on the sheets. */
  shape?: PuzzleShape | null;
  /**
   * Mouse pad: with `exact` and `exactCm` — a photo that is not the print file's shape is not refused but opened in
   * the editor at once (`onFit`), where the customer frames it.
   */
  mousePad?: boolean;
  /** The page's anti-bot check (walk-in pages). */
  beforeUpload?: () => Promise<void>;
  /** The page shows the file later itself: `picture`, see-through where the file is (null: a PDF). */
  withPicture?: boolean;
  /**
   * An exact layout size (`lineArtwork.ts`): a file of another size or shape, or one whose size
   * cannot be read, is refused before it is uploaded — the server refuses it too.
   */
  exactCm?: { widthCm: number; heightCm: number } | null;
  /** «Подогнать»: opens the editor, where the picture is fitted to the print area (the refused file goes along). */
  onFit?: (file: File | null) => void;
  /** UV / film: hidden half-transparent places of the picked file are pointed out. */
  printMethod?: PickedPrintMethod | null;
}) {
  const { t, lang } = useShopLang();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const token = useRef(0);
  /** The file just refused for its size: «Ajustează în editor» takes it to the editor. */
  const refused = useRef<File | null>(null);
  const [picked, setPicked] = useState<File | null>(null);

  /** A file standing on its end (2.5 × 17): measured and described as such, never taken for a wrong shape. */
  const uprightCm = lidEnd && printCm ? { widthCm: printCm.heightCm, heightCm: printCm.widthCm } : null;
  const isUpright = (px: { width: number; height: number } | null): boolean => !!uprightCm && !!px && !shapeFarFrom(px, uprightCm);

  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    const my = ++token.current;
    // «IMG_0001» from a phone: the server and the workshop tell a file by its extension.
    const file: File = await withFileExtension(chosen);
    if (token.current !== my) return;
    if ((pillow || imagesOnly) && !PILLOW_TYPES.includes(file.type)) {
      onChange({ status: "error", name: file.name, message: t(pillow ? "pillowWrongType" : "imagesWrongType") });
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (exactCm && !pillow) {
      const meta = await readLocalFileMetaCached(file).catch(() => null);
      if (token.current !== my) return;
      // A PDF too big to read here is measured by the server.
      const bigPdf: boolean = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
      const problem = meta ? artworkProblem(meta, exactCm, {}, { strict: !bigPdf }) : null;
      if (problem) {
        const size: string = shopCmSizeText(exactCm.widthCm, exactCm.heightCm, lang);
        const message: string =
          problem.reason === "unreadable"
            ? t("fileExactUnreadable", { size })
            : problem.actual
              ? t("fileExactSize", { size, actual: shopCmSizeText(problem.actual.widthCm, problem.actual.heightCm, lang) })
              : t("fileExactShape", { size });
        refused.current = file;
        if (mousePad && onFit && problem.reason !== "unreadable") {
          if (inputRef.current) inputRef.current.value = "";
          onFit(file);
          return;
        }
        onChange({ status: "error", name: file.name, message, fit: problem.reason !== "unreadable" });
        if (inputRef.current) inputRef.current.value = "";
        return;
      }
    }
    setPicked(file);
    onChange({ status: "uploading", name: file.name, pct: 0 });
    const pxPromise = readImageSize(file);
    // Pillow / puzzle: a small copy of the picture, for the cart (its own photo, not the shop's sample).
    const thumbPromise = pillow || exact ? imageThumb(file) : Promise.resolve(null);
    const whitePromise = bodyHex ? readWhiteBackground(file) : Promise.resolve(false);
    const picturePromise = withPicture ? imageThumb(file, 900, true) : Promise.resolve(undefined);
    // Pillow: the dpi written in the file gives its own size («файл 40×40 см будет напечатан 29×29 см»).
    const dpiPromise = pillow ? readLocalFileMetaCached(file).then((m) => m.dpi, () => null) : Promise.resolve(null);
    try {
      await beforeUpload?.();
      const ref = await uploadArtwork(file, (pct) => {
        if (token.current === my) onChange({ status: "uploading", name: file.name, pct });
      });
      const [px, whiteBg, thumb, picture, dpi] = await Promise.all([pxPromise, whitePromise, thumbPromise, picturePromise, dpiPromise]);
      if (token.current !== my) return;
      const q = exact ? exactQuality(px, printCm, shape) : artworkQuality(px, pillow ? pillowArtworkSize(px) : isUpright(px) ? uprightCm : printCm);
      const doneRef: ShopFileRef = { ...ref, ...(q?.low ? { lowRes: true } : {}), ...(thumb ? { thumb } : {}) };
      PICKED.set(doneRef, file);
      onChange({ status: "done", ref: doneRef, px, ...(whiteBg ? { whiteBg } : {}), ...(picture !== undefined ? { picture } : {}), ...(dpi ? { dpi } : {}) });
    } catch (e) {
      if (token.current !== my) return;
      onChange({
        status: "error",
        name: file.name,
        message: e instanceof ShopUploadError && e.code === "too_big" ? t("uploadTooBig") : t("uploadFailed"),
      });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const upright: boolean = value?.status === "done" && isUpright(value.px);
  const pillowCm = pillow && value?.status === "done" ? pillowArtworkSize(value.px) : null;
  const shrink =
    pillow && value?.status === "done" && value.px ? pillowFileShrink({ pixelWidth: value.px.width, pixelHeight: value.px.height, dpi: value.dpi }) : null;
  const cmText = (c: { widthCm: number; heightCm: number }): string => shopCmSizeText(Math.round(c.widthCm * 10) / 10, Math.round(c.heightCm * 10) / 10, lang);
  const fit: ExactArtworkCheck | null = exact && printCm && value?.status === "done" ? checkExactArtwork(value.px, printCm, { shape }) : null;
  const quality: ArtworkQuality | null = value?.status === "done" ? (exact ? exactQuality(value.px, printCm, shape) : artworkQuality(value.px, pillowCm ?? (upright ? uprightCm : printCm))) : null;

  return (
    <div className="flex flex-col gap-2 rounded-[14px] border-[1.5px] border-(--line2) p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-(--muted)">
          <UploadIcon size={22} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <b>{label}</b>
          {value == null ? <span className="text-sm leading-snug text-(--muted)">{t(pillow ? "pillowImagesOnly" : mousePad ? "mousepadImagesOnly" : exact ? "puzzleImagesOnly" : imagesOnly ? "imagesOnlyText" : "uploadOwnText")}</span> : null}
          {pillow && pillowMaxNote ? (
            <span className="text-sm leading-snug text-(--muted)" data-artwork-pillow-max>
              {t("pillowMaxNote")}
            </span>
          ) : null}
          {lidEnd && value?.status !== "uploading" && !upright ? (
            <span className="text-sm leading-snug text-(--muted)" data-artwork-lid>
              {/* A PDF is not measured here: the rule for both ways it may lie. */}
              {t(value?.status === "done" && !value.px ? "fileLidBoth" : "fileLidLeft", { size: printLabel })}
            </span>
          ) : null}
          {upright ? (
            <span role="status" className="text-sm text-(--warn)" data-artwork-warning="upright">
              {t("fileLidTop")}
            </span>
          ) : null}
          {value?.status === "uploading" ? (
            <span className="text-sm text-(--muted)" aria-live="polite">
              <span className="block truncate">{value.name}</span>
              {t("uploading", { pct: value.pct })}
            </span>
          ) : null}
          {value?.status === "done" ? (
            <span className="truncate text-sm font-semibold text-(--ok)">✓ {value.ref.fileName}</span>
          ) : null}
          {value?.status === "error" ? (
            <span role="alert" className="text-sm text-(--err)" {...(value.fit !== undefined ? { "data-artwork-exact": "" } : {})}>
              {value.message}
            </span>
          ) : null}
          {value?.status === "error" && value.fit && onFit ? (
            <button
              type="button"
              onClick={() => onFit(refused.current)}
              data-artwork-fit
              className="inline-flex min-h-11 w-fit items-center rounded-[10px] bg-(--ink) px-4 text-sm font-bold text-white"
            >
              {t("fileFitInEditor")}
            </button>
          ) : null}
          {quality ? (
            <span className={`text-sm ${quality.low ? "text-(--warn)" : "text-(--muted)"}`}>
              {t(quality.low ? "fileLowRes" : "fileGoodRes", { size: pillowCm ? cmText(pillowCm) : fit?.turned && printCm ? shopCmSizeText(printCm.heightCm, printCm.widthCm, lang) : printLabel, dpi: quality.dpi })}
            </span>
          ) : null}
          {shrink?.shrunk ? (
            <span role="status" className="text-sm text-(--warn)" data-artwork-warning="pillow-shrunk">
              {t("pillowFileShrunk", { file: cmText(shrink.fileCm), print: cmText(shrink.printCm) })}
            </span>
          ) : null}
          {fit && fit.fit !== "exact" ? (
            <span role="status" className="text-sm text-(--warn)" data-artwork-warning={fit.fit === "cover" ? "cut" : "fields"}>
              {t(mousePad ? "mousepadFitCut" : fit.fit === "cover" ? "puzzleFitCut" : "puzzleFitFields", { pct: Math.max(1, Math.round(fit.crop * 100)) })}
            </span>
          ) : null}
          {value?.status === "done" && whiteBoxShows(value.whiteBg, bodyHex) ? (
            <span role="status" className="text-sm text-(--warn)" data-artwork-warning="white">
              {t("fileWhiteBackground")}
            </span>
          ) : null}
          {value?.status === "done" && lidEnd && !upright && shapeFarFrom(value.px, printCm) ? (
            <span role="status" className="text-sm text-(--warn)" data-artwork-warning="shape">
              {t("fileOtherShape", { size: printLabel })}
            </span>
          ) : null}
        </div>
      </div>
      {/* A file put on the order before (no picked copy here) is not looked at again. */}
      <PickedFileNotice
        locale={lang}
        method={printMethod}
        itemHex={bodyHex}
        file={value?.status === "uploading" ? picked : value?.status === "done" ? (PICKED.get(value.ref) ?? null) : null}
      />
      {value?.status === "uploading" ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-(--soft)" aria-hidden>
          <div className="h-full bg-(--gold) transition-[width]" style={{ width: `${value.pct}%` }} />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <label
          htmlFor={inputId}
          className="inline-flex min-h-11 cursor-pointer items-center rounded-[10px] bg-(--soft) px-4 text-sm font-bold focus-within:outline-2 focus-within:outline-(--ink)"
        >
          {value?.status === "done" ? t("uploadReplace") : t("uploadChoose")}
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept={pillow || imagesOnly ? PILLOW_TYPES.join(",") : SHOP_ARTWORK_ACCEPT}
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        {value && value.status !== "uploading" ? (
          <button
            type="button"
            onClick={() => {
              token.current++;
              onChange(null);
            }}
            className="min-h-11 rounded-[10px] px-3 text-sm font-semibold text-(--muted) underline"
          >
            {t("uploadRemove")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
