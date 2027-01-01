import { isWalkInPrintRecord, photoRecordQuote, walkInPrintRecord, withoutRecordPrices, type PhotoRecordFile } from "@/lib/shop/photoLineRecord";
import { isShopPrintQuote, photoSizeText, shopPhotoSize } from "@/lib/storefront/printPrices";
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

/** `studioPrices`: the list is not for this customer (a dealer); the records say what is printed, and no price is set. */
export function walkInOrderPrice<F extends WalkInPrintFile & { fileUrl: string }>(raw: readonly F[], { studioPrices = false } = {}): WalkInOrderPrice<F> {
  const files: F[] = raw.map(normalizeWalkInFile);
  const price = walkInPrice(files);
  const lines = files.map((file, i): WalkInOrderLine<F> => {
    const total: number | null = price.items[i]!;
    const q = total === null ? null : walkInQuoteItem(file);
    if (total === null || !q) return { file, record: null, unitPriceMdl: null };
    const record = walkInPrintRecord(q.mode === "doc" ? { kind: "print", mode: "doc", items: [q.item] } : { kind: "print", mode: "photo", items: [q.item] }, [file], [total]);
    if (studioPrices) return { file, record: withoutRecordPrices(record), unitPriceMdl: null };
    return {
      file,
      record,
      unitPriceMdl: Math.round((total / file.copies) * 100) / 100,
    };
  });
  return { lines, total: studioPrices ? null : price.total, note: choiceNote(lines.filter((l) => !l.record).map((l) => l.file)) };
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

/**
 * What a walk-in record said and the files cannot say, when a staff edit drops
 * the record (A4 duplex → A5, 10×15 matte → a typed size): for the notes.
 */
export function lostChoiceNote(stored: unknown, files: readonly PhotoRecordFile[], next: Record<string, unknown> | null | undefined): string | null {
  if (next !== null || files.length === 0 || !isWalkInPrintRecord(stored)) return null;
  const { quote, printItems } = stored as { quote?: unknown; printItems?: { fileName?: unknown }[] };
  if (!isShopPrintQuote(quote)) return null;
  const same: boolean = quote.items.length === files.length;
  const nameOf = (i: number): string => (same ? files[i]!.fileName : String(printItems?.[i]?.fileName ?? files[0]!.fileName));
  const base = { copies: 1, color: "color" as const };
  if (quote.mode === "doc") return choiceNote(quote.items.map((d, i) => ({ ...base, fileName: nameOf(i), print: { kind: "doc", sides: d.sides } })));
  // On a sheet of a document there is no finish.
  if (!same) return null;
  return choiceNote(
    photoRecordQuote(stored)!.items.flatMap((p, i) =>
      files[i]!.paperType?.startsWith("other") ? [{ ...base, fileName: nameOf(i), print: { kind: "photo" as const, size: null, finish: p.finish } }] : [],
    ),
  );
}

/** The notes with the lines of `add` they do not have yet. */
export function notesWith(notes: string | null, add: readonly (string | null)[]): string | null {
  const have = new Set((notes ?? "").split("\n"));
  const more = [...new Set(add.flatMap((n) => n?.split("\n") ?? []))].filter((l) => !have.has(l));
  return more.length > 0 ? [notes, ...more].filter(Boolean).join("\n") : notes;
}
