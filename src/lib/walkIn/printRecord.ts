import { walkInPrintRecord } from "@/lib/shop/photoLineRecord";
import { photoSizeText, shopPhotoSize } from "@/lib/storefront/printPrices";
import { normalizeWalkInFile, walkInPrice, walkInQuoteItem, type WalkInPrintFile } from "./printPrice";

/**
 * A priced walk-in upload as the order stores it: one position per file with
 * its price per copy and its print record (`OrderLine.shopLineData`, the one
 * of anvi.md: both sides, glossy / matte, magnet, polaroid, and the photo lab
 * as the line's place). Pure.
 */
export interface WalkInOrderLine<F> {
  file: F;
  /** Null: the list has no price for the file. */
  record: Record<string, unknown> | null;
  /** Lei per copy (`OrderLine.manualUnitPriceMdl`): the wizard shows it and the price follows an edit. */
  unitPriceMdl: number | null;
}

export interface WalkInOrderPrice<F> {
  lines: WalkInOrderLine<F>[];
  /** Price of the order; null when any file has none. */
  total: number | null;
  /** What was chosen for files without a price and has no place on the order otherwise. */
  note: string | null;
}

export function walkInOrderPrice<F extends WalkInPrintFile & { fileUrl: string }>(raw: readonly F[]): WalkInOrderPrice<F> {
  const files: F[] = raw.map(normalizeWalkInFile);
  const price = walkInPrice(files);
  const lines = files.map((file, i): WalkInOrderLine<F> => {
    const total: number | null = price.items[i]!;
    const q = total === null ? null : walkInQuoteItem(file);
    if (total === null || !q) return { file, record: null, unitPriceMdl: null };
    return {
      file,
      record: walkInPrintRecord(q.mode === "doc" ? { kind: "print", mode: "doc", items: [q.item] } : { kind: "print", mode: "photo", items: [q.item] }, [file], [total]),
      unitPriceMdl: Math.round((total / file.copies) * 100) / 100,
    };
  });
  return { lines, total: price.total, note: choiceNote(lines.filter((l) => !l.record).map((l) => l.file)) };
}

/** Names in one group of the note; more are counted. */
const NOTE_NAMES = 5;

/** «Двусторонняя печать: raport.docx», «Фото · матовая: https://…» — for the staff. */
export function choiceNote(files: readonly WalkInPrintFile[]): string | null {
  const groups = new Map<string, string[]>();
  for (const f of files) {
    const what: string | null = choiceText(f);
    if (what) groups.set(what, [...(groups.get(what) ?? []), f.fileName.slice(0, 80)]);
  }
  if (groups.size === 0) return null;
  return [...groups]
    .map(([what, names]) => `${what}: ${names.slice(0, NOTE_NAMES).join(", ")}${names.length > NOTE_NAMES ? ` и ещё ${names.length - NOTE_NAMES}` : ""}`)
    .join("\n");
}

function choiceText({ print }: WalkInPrintFile): string | null {
  if (!print) return null;
  if (print.kind === "doc") return print.sides === "two" ? "Двусторонняя печать" : null;
  const size = print.size ? shopPhotoSize(print.size) : null;
  return [print.magnet ? "Фотомагнит" : "Фото", size ? photoSizeText(size) : null, print.finish === "matte" ? "матовая" : "глянцевая", print.whole ? "целиком, с полями" : null]
    .filter(Boolean)
    .join(" · ");
}
