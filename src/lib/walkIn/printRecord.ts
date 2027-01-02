import { isWalkInPrintRecord, OFF_LIST_RECORD_KIND, photoRecordQuote, walkInPrintRecord, withoutRecordPrices, type PhotoRecordFile } from "@/lib/shop/photoLineRecord";
import { isShopPrintQuote, photoSizeText, shopPhotoSize } from "@/lib/storefront/printPrices";
import { normalizeWalkInFile, walkInLines, walkInPrice, walkInQuoteItem, type WalkInPrintFile } from "./printPrice";

/**
 * A priced walk-in upload as the order stores it: photos of one size, finish
 * and look in one position, every other file in its own (`walkInLines`), with
 * the price per copy and the print record (`OrderLine.shopLineData`, the one
 * of anvi.md: both sides, glossy / matte, magnet, polaroid, and the photo lab
 * as the line's place). Pure.
 */
export interface WalkInOrderLine<F> {
  files: F[];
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
  const all: F[] = raw.map(normalizeWalkInFile);
  const price = walkInPrice(all);
  const lines = walkInLines(all).map((at): WalkInOrderLine<F> => {
    const files: F[] = at.map((i) => all[i]!);
    const totals: (number | null)[] = at.map((i) => price.items[i]!);
    const record = totals.includes(null) ? null : recordOf(files, totals as number[]);
    if (!record) return { files, record: null, unitPriceMdl: null };
    if (studioPrices) return { files, record: withoutRecordPrices(record), unitPriceMdl: null };
    const sum = (v: readonly number[]): number => v.reduce((n, x) => n + x, 0);
    return { files, record, unitPriceMdl: Math.round((sum(totals as number[]) / sum(files.map((f) => f.copies))) * 100) / 100 };
  });
  return { lines, total: studioPrices ? null : price.total, note: choiceNote(lines.filter((l) => !l.record).flatMap((l) => l.files)) };
}

function recordOf<F extends WalkInPrintFile & { fileUrl: string }>(files: readonly F[], totals: readonly number[]): Record<string, unknown> | null {
  const items = files.map(walkInQuoteItem);
  const docs = items.flatMap((q) => (q?.mode === "doc" ? [q.item] : []));
  const photos = items.flatMap((q) => (q?.mode === "photo" ? [q.item] : []));
  if (docs.length === files.length) return walkInPrintRecord({ kind: "print", mode: "doc", items: docs }, files, totals);
  return photos.length === files.length ? walkInPrintRecord({ kind: "print", mode: "photo", items: photos }, files, totals) : null;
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
  if ((next !== null && next?.kind !== OFF_LIST_RECORD_KIND) || files.length === 0 || !isWalkInPrintRecord(stored)) return null;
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
