/**
 * «Открытки и карточки» · «Пакет файлов»: the files of the pack against its
 * finished size BEFORE anything is uploaded — the very rule the server refuses
 * an order with (`lineArtwork.ts` → `businessCardArtworkCheck.ts`), for every
 * front and every back in use, so all bad files are listed at once. Files that
 * cannot be opened at all are found here too. Pure.
 */
import { artworkProblem, lineArtworkRule, type ArtworkProblem } from "@/lib/files/lineArtwork";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import type { CardPackDraft, CardPackFile } from "./postcardPackDraft";
import { POSTCARD_BLEED_CM } from "./postcard";

/** What is known of a file once it was looked at. */
export interface PackFileFact {
  meta: FileMetaJson | null;
  /** The file is not a picture / PDF, or is cut off. */
  broken: boolean;
}

export type PackFileProblem = { file: CardPackFile } & (
  | { kind: "broken" }
  /** A PDF whose pages could not be told apart into designs: only the first would print. */
  | { kind: "pages"; pages: number }
  /** Other proportions, or a PDF page of another size (`actual`). */
  | { kind: "shape"; needed: ArtworkProblem["needed"]; actual: ArtworkProblem["actual"] }
  /** The right shape, too few pixels: `dpi` it would print at. */
  | { kind: "small"; needed: ArtworkProblem["needed"]; dpi: number }
);

/** Files the cards use: an unused back is not sent, so it is not checked. */
export function cardPackUsedFiles(d: CardPackDraft): CardPackFile[] {
  const used = new Set(d.cards.flatMap((c) => (c.back == null ? [c.front] : [c.front, c.back])));
  return d.files.filter((f) => used.has(f.key));
}

interface SizeCm {
  widthCm: number;
  heightCm: number;
}

/**
 * `factOf` undefined = the file is still being read (`pending`). `soldTrim` =
 * the size of the stored line: while it stays, files already on the order pass,
 * as on the server (`assertArtworkOfEdit`).
 */
export function checkCardPackFiles(
  d: CardPackDraft,
  trim: SizeCm | null,
  factOf: (f: CardPackFile) => PackFileFact | undefined,
  soldTrim: SizeCm | null = null,
): { problems: PackFileProblem[]; pending: number; total: number } {
  const rule = trim
    ? lineArtworkRule({
        productType: "postcard",
        businessCardLineData: { cardTrimWidthCm: trim.widthCm, cardTrimHeightCm: trim.heightCm, bleedCm: POSTCARD_BLEED_CM },
      })
    : null;
  const sameSize =
    trim != null &&
    soldTrim != null &&
    Math.abs(trim.widthCm - soldTrim.widthCm) < 0.001 &&
    Math.abs(trim.heightCm - soldTrim.heightCm) < 0.001;
  const used = cardPackUsedFiles(d);
  const files = used.filter((f) => !(f.existing && sameSize));
  const problems: PackFileProblem[] = [];
  let pending = 0;
  for (const file of used) {
    const pages = factOf(file)?.meta?.pageCount ?? 1;
    if (pages > 1) problems.push({ file, kind: "pages", pages });
  }
  const refused = new Set(problems.map((p) => p.file));
  for (const file of files) {
    const fact = factOf(file);
    if (!fact) {
      pending += 1;
      continue;
    }
    if (refused.has(file)) continue;
    if (fact.broken) {
      problems.push({ file, kind: "broken" });
      continue;
    }
    const p = rule ? artworkProblem(fact.meta, rule.size, rule) : null;
    if (!p) continue;
    const { pixelWidth: w, pixelHeight: h } = fact.meta!;
    // A picture has no size of its own: «size» on it means too few pixels.
    if (p.reason === "size" && !p.actual && w && h) {
      const [long, short] = [Math.max(p.needed.widthCm, p.needed.heightCm), Math.min(p.needed.widthCm, p.needed.heightCm)];
      const dpi = Math.floor(Math.min((Math.max(w, h) / long) * 2.54, (Math.min(w, h) / short) * 2.54));
      problems.push({ file, kind: "small", needed: p.needed, dpi });
    } else problems.push({ file, kind: "shape", needed: p.needed, actual: p.actual });
  }
  return { problems, pending, total: files.length };
}

/** JPEG: a start of image, a frame and an end of image after the pixels; PNG: whole chunks up to IEND. False = cut off or not a picture. */
export function isWholeImage(b: Uint8Array): boolean {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let p = 8; p + 12 <= b.length; ) {
      const len = v.getUint32(p);
      if (v.getUint32(p + 4) === 0x49454e44) return true;
      p += 12 + len;
    }
    return false;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return false;
  // To the start of the pixels (the EXIF preview has an end mark of its own).
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xff && b[p + 1] !== 0xda) {
    if (b[p + 1] === 0xff) p += 1;
    else if (b[p + 1] === 0x01 || (b[p + 1]! >= 0xd0 && b[p + 1]! <= 0xd8)) p += 2;
    else p += 2 + ((b[p + 2]! << 8) | b[p + 3]!);
  }
  if (b[p] !== 0xff || b[p + 1] !== 0xda) return false;
  for (let i = b.length - 2; i > p; i--) if (b[i] === 0xff && b[i + 1] === 0xd9) return true;
  return false;
}
