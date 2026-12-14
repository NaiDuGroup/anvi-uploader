import { THERMOS_CATEGORY_CODE } from "@/lib/orderTypeHint/orderTypeHint";
import { isThermosUvLine } from "@/lib/uv/thermosLine";
import { uvZoneFilePaperType } from "@/lib/uv/uvConstants";
import { checkArtworkSize } from "./artworkSizeCheck";
import { sizeFromStrings, type PrintSizeCm } from "./declaredPrintSize";
import type { FileMetaJson, FileMetaText } from "./fileMetaFormat";

/**
 * Our thermoses take one print size (the stock card's, 17 × 2.5 cm), so a file
 * of another size or other proportions is refused, not just warned about —
 * the same rule in the order wizard, the replace dialogs and on the server.
 * Only the main print of a stock thermos: extra zones, a client's own thermos
 * and every other product keep the ordinary size line. Pure.
 */

/** Error code of a refused file (HTTP 422, with the sizes in `artwork`). */
export const THERMOS_ARTWORK_SIZE_CODE = "thermos_artwork_size";

export interface ThermosArtworkRule {
  /** Size of the main print. */
  size: PrintSizeCm;
  /** `File.paperType` tags of the line's other zones: their files are not checked. */
  otherZoneTags: string[];
}

export interface ThermosArtworkProblem {
  fileName?: string;
  needed: PrintSizeCm;
  /** The file's own print size; null when it has none (no dpi: only the proportions are wrong). */
  actual: PrintSizeCm | null;
}

/** The rule of a priced / stored UV line (`uvLineData`); null when the line has none. */
export function thermosArtworkRule(uvLineData: unknown): ThermosArtworkRule | null {
  if (!isThermosUvLine(uvLineData)) return null;
  const { source, zones } = uvLineData as { source?: unknown; zones?: { id: string; widthCm: number; heightCm: number }[] };
  const main = Array.isArray(zones) ? zones[0] : undefined;
  if (source !== "stock" || !main || !(main.widthCm > 0) || !(main.heightCm > 0)) return null;
  return {
    size: { widthCm: main.widthCm, heightCm: main.heightCm },
    otherZoneTags: zones!.slice(1).map((z) => uvZoneFilePaperType(z.id)),
  };
}

/** The same rule while the line is being filled in: the card's fixed size, else the typed one. */
export function thermosDraftArtworkRule(
  draft: { source: string; variantId: string | null; zones: readonly { id: string; widthStr: string; heightStr: string }[] } | null | undefined,
  items: readonly { id: string; categoryCode: string; printArea: PrintSizeCm | null }[],
): ThermosArtworkRule | null {
  const main = draft?.zones[0];
  if (!draft || draft.source !== "stock" || !main) return null;
  const item = items.find((i) => i.id === draft.variantId);
  if (item?.categoryCode !== THERMOS_CATEGORY_CODE) return null;
  const size = item.printArea ?? sizeFromStrings(main.widthStr, main.heightStr);
  return size ? { size, otherZoneTags: draft.zones.slice(1).map((z) => uvZoneFilePaperType(z.id)) } : null;
}

/** A file without a tag, or with the tag of a zone that is gone, prints in the main zone. */
export function thermosRuleCoversFile(rule: ThermosArtworkRule, paperType: string | null | undefined): boolean {
  return !paperType || !rule.otherZoneTags.includes(paperType);
}

/** What is wrong with the file; null = it fits, or its size cannot be told. A file turned 90° fits. */
export function thermosArtworkProblem(
  meta: FileMetaJson | null | undefined,
  needed: PrintSizeCm,
): ThermosArtworkProblem | null {
  const check = checkArtworkSize(meta, needed);
  if (!check?.issues.some((i) => i === "larger" || i === "aspect")) return null;
  const { fileWidthCm, fileHeightCm } = check;
  return { needed, actual: fileWidthCm && fileHeightCm ? { widthCm: fileWidthCm, heightCm: fileHeightCm } : null };
}

/** «Нужен макет 17 × 2,5 см, а этот — 10 × 5 см». */
export function thermosArtworkText(problem: ThermosArtworkProblem, text: FileMetaText, locale: string): string {
  const num = (n: number): string => n.toLocaleString(locale, { maximumFractionDigits: 2 });
  const cm = (s: PrintSizeCm): string => `${num(s.widthCm)} × ${num(s.heightCm)} ${text.cm}`;
  return problem.actual
    ? text.check.exactSize(cm(problem.needed), cm(problem.actual))
    : text.check.exactProportions(cm(problem.needed));
}

/** The browser's side of the server's refusal. */
export class ThermosArtworkError extends Error {
  readonly code = THERMOS_ARTWORK_SIZE_CODE;
  constructor(readonly problem: ThermosArtworkProblem) {
    super(THERMOS_ARTWORK_SIZE_CODE);
    this.name = "ThermosArtworkError";
  }
}

/** Reads the refusal out of an API answer (`{ code, artwork }`); null for any other answer. */
export function thermosArtworkProblemOf(body: unknown): ThermosArtworkProblem | null {
  const b = body as { code?: unknown; artwork?: ThermosArtworkProblem } | null | undefined;
  return b?.code === THERMOS_ARTWORK_SIZE_CODE && b.artwork?.needed ? b.artwork : null;
}

/** «file.pdf: Нужен макет …» for a failed submit; null for another error. */
export function thermosArtworkErrorText(error: unknown, text: FileMetaText, locale: string): string | null {
  const problem = error instanceof ThermosArtworkError ? error.problem : thermosArtworkProblemOf((error as { body?: unknown } | null)?.body);
  if (!problem) return null;
  const line = thermosArtworkText(problem, text, locale);
  return problem.fileName ? `${problem.fileName}: ${line}` : line;
}
