"use client";

import { AlertTriangle } from "lucide-react";
import { artworkProblem, artworkProblemText, pictureDpiAt, type LineArtworkRule } from "@/lib/files/lineArtwork";
import { checkArtworkSizeForItem, type ArtworkSizeIssue } from "@/lib/files/artworkSizeCheck";
import type { PrintSizeCm } from "@/lib/files/declaredPrintSize";
import { formatFileMeta, sizeCm, wholeSheetFrame, type FileMetaJson } from "@/lib/files/fileMetaFormat";
import { DEFAULT_DPI } from "@/lib/printDimensions";
import { realSizeMarginsCm, wholeSheetPictureSize } from "@/lib/sheetProduct/wholeSheet";
import { useFileMeta } from "@/lib/files/useFileMeta";
import { useLocalFileMeta } from "@/lib/files/useLocalFileMeta";
import { useLanguageStore } from "@/stores/useLanguageStore";

/**
 * Under a file in an order form: what the file really is
 * («30×40 см · 300 dpi · 4,1 МБ», no pixels) and, when the line declares a
 * print size, whether the artwork matches it. A picked file is read in the
 * browser before upload; an attached one comes from the server.
 */
export function ArtworkSizeCheckLine({
  file,
  fileId,
  declared,
  className,
  metaEndpoint,
  itemSize,
  exact = false,
  card,
  realSize,
  strict = false,
  minDpi,
  mute = [],
}: {
  file?: File | null;
  fileId?: string | null;
  declared?: PrintSizeCm | null;
  className?: string;
  /** Where stored-file facts come from; the dealer wizard passes the cabinet endpoint. */
  metaEndpoint?: string;
  /**
   * UV on a client's item: the item's real size. A file made to the item size
   * (print placed on the material) is as good as one made to the print size.
   */
  itemSize?: PrintSizeCm | null;
  /** An exact layout size: the file must be `declared`, another size is refused (`lineArtwork.ts`). */
  exact?: boolean;
  /** Cards / flyers: `declared` is the trim, the file must carry this bleed. */
  card?: LineArtworkRule["card"];
  /** Whole-sheet postcards: a file whose real size is known prints at it; one a little smaller than the sheet fits. */
  realSize?: LineArtworkRule["realSize"];
  /** Customers: a file whose size cannot be read is refused too. */
  strict?: boolean;
  /** «Заменить файл» on a mug / notebook / pen (`replacementMinDpi`): fewer dpi are refused, under the usual 300 a note is shown. */
  minDpi?: number;
  /** Warnings that do not hold for this file (a photo that is framed before it is sent). */
  mute?: readonly ArtworkSizeIssue[];
}) {
  const { t, locale } = useLanguageStore();
  const local = useLocalFileMeta(file ?? null);
  const stored = useFileMeta(file ? null : (fileId ?? null), metaEndpoint);
  const meta: FileMetaJson | null | undefined = file ? local : stored;
  const text = t.fileMeta;

  if (meta === undefined) {
    return file ? <p className={`text-[11px] text-gray-400 ${className ?? ""}`}>{text.check.reading}</p> : null;
  }
  if (!meta || meta.metaStatus === "missing") return null;
  const refused = exact && declared ? artworkProblem(meta, declared, { card, realSize }, { strict, minDpi }) : null;
  // Staff and dealers: a file whose size cannot be read goes through, said so.
  const notChecked: boolean = exact && !!declared && !refused && meta.metaStatus !== "ok";

  // A whole-sheet file smaller than its sheet prints at its real size: say what stays white.
  const sheet = exact && realSize && !refused ? declared : null;
  const picture = sheet ? wholeSheetPictureSize(meta, sheet) : null;
  const page = sheet && !meta.pixelWidth && meta.widthMm && meta.heightMm ? { widthCm: meta.widthMm / 10, heightCm: meta.heightMm / 10 } : null;
  const printed = picture ?? page;
  const margins = sheet && printed ? realSizeMarginsCm(printed, sheet) : null;

  // Enough dots to pass, fewer than a full-quality print has (2 % off is rounding, as in `validateLayoutSize`).
  const fileDpi = minDpi && exact && declared && !refused && meta.pixelWidth && meta.pixelHeight ? pictureDpiAt(meta.pixelWidth, meta.pixelHeight, declared) : null;
  const lowDpi = fileDpi !== null && fileDpi < DEFAULT_DPI * 0.98 ? fileDpi : null;

  // The line and the resolution go by the size such a picture prints at, as for a stored file (`businessCardFileFrame`).
  const line = formatFileMeta(sheet && picture ? { ...meta, card: wholeSheetFrame(sheet) } : meta, text, locale);
  const { check, against } = checkArtworkSizeForItem(meta, picture ?? declared, itemSize);
  const declaredText = declared ? sizeCm(declared.widthCm * 10, declared.heightCm * 10, text, locale) : "";
  const itemText = itemSize ? sizeCm(itemSize.widthCm * 10, itemSize.heightCm * 10, text, locale) : "";
  const fileText =
    check?.fileWidthCm && check.fileHeightCm
      ? sizeCm(check.fileWidthCm * 10, check.fileHeightCm * 10, text, locale)
      : "";
  const message = (issue: ArtworkSizeIssue): string => {
    if (issue === "larger") return text.check.larger(fileText, declaredText);
    if (issue === "aspect") return text.check.aspect(declaredText);
    if (issue === "lowres") return text.check.lowres(check?.effectiveDpi ?? 0);
    return text.check.nodpi;
  };
  // Neither the print nor the item size: one warning instead of «larger» / «aspect» (UV is not blocked).
  // An exact size judges the size itself (above); only the resolution warning stays.
  // With a least dpi the refusal and the note below speak of the resolution.
  const issues = (check?.issues ?? []).filter((i) => !mute.includes(i)).filter((i) =>
    exact ? i === "lowres" && !minDpi : against !== "neither" || (i !== "larger" && i !== "aspect"),
  );

  return (
    <div className={`text-[11px] leading-tight ${className ?? ""}`}>
      {line && <p className="tabular-nums text-gray-500">{line}</p>}
      {refused && (
        // A picked file is refused; one already on the order stays until its line changes.
        <p
          data-testid="artwork-exact-size"
          className={`mt-0.5 flex items-start gap-1 ${file ? "font-semibold text-red-600" : "text-amber-700"}`}
        >
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {artworkProblemText(refused, text, locale)}
        </p>
      )}
      {lowDpi !== null && (
        <p data-testid="artwork-low-dpi" className="mt-0.5 flex items-start gap-1 text-amber-700">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {t.admin.layoutValidation.lowDpiNote(declaredText, lowDpi)}
        </p>
      )}
      {margins && (
        <p data-testid="artwork-real-size" className="mt-0.5 flex items-start gap-1 text-amber-700">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {text.check.realSize(
            margins.map((cm) => cm.toLocaleString(locale, { maximumFractionDigits: 1 })).join(" / "),
            declaredText,
          )}
        </p>
      )}
      {notChecked && declared && (
        <p data-testid="artwork-not-checked" className="mt-0.5 flex items-start gap-1 text-amber-700">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {text.check.notChecked(sizeCm(declared.widthCm * 10, declared.heightCm * 10, text, locale))}
        </p>
      )}
      {against === "neither" && !exact && (
        <p className="mt-0.5 flex items-start gap-1 text-amber-700">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {text.check.neither(declaredText, itemText)}
        </p>
      )}
      {issues.map((issue) => (
        <p
          key={issue}
          className={`mt-0.5 flex items-start gap-1 ${issue === "larger" ? "font-semibold text-red-600" : "text-amber-700"}`}
        >
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {message(issue)}
        </p>
      ))}
    </div>
  );
}
