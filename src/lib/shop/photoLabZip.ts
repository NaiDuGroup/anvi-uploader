import { isMagnetItem, isShopPrintQuote, printItemPaperType, SHOP_PHOTO_SIZES, type ShopPhotoItem } from "@/lib/storefront/printPrices";

/**
 * File paths inside the order ZIP (`/api/download/order/<id>`).
 *
 * Photo lines (`shopLineData` of kind «print», mode «photo») go to an outside
 * photo lab as folders, so their files are sorted by what the lab prints:
 * «Foto 10x15 lucios/», «Foto polaroid 7.5x10 mat/», «Magnet 10x15 mat/»
 * (Latin letters only), with the copies in the name: «2buc_name.jpg». Files
 * of every other line stay in the root under their own names, as before.
 * Pure (unit-tested).
 */

export interface ZipFileRow {
  orderLineId: string;
  fileUrl: string;
  fileName: string;
  copies: number;
  paperType: string | null;
}

export interface ZipLineRow {
  id: string;
  shopLineData: unknown;
}

const FINISH_WORD: Record<ShopPhotoItem["finish"], string> = { glossy: "lucios", matte: "mat" };
/** Folder of a photo whose finish / magnet the order data does not say (a file the staff added or swapped). */
const UNKNOWN_FOLDER = "De verificat";

/** Polaroid files of orders before 2026-12-28 (the size on the site was a guess): the same card. */
const OLD_POLAROID_PAPER_TYPE = "other:8.8x10.7";
const POLAROID_PAPER_TYPE: string = printItemPaperType("photo", { size: "polaroid", finish: "glossy", copies: 1 });

function currentPaperType(paperType: string | null): string | null {
  return paperType === OLD_POLAROID_PAPER_TYPE ? POLAROID_PAPER_TYPE : paperType;
}

const SIZE_BY_PAPER_TYPE: ReadonlyMap<string, string> = new Map(
  SHOP_PHOTO_SIZES.map((s) => [
    printItemPaperType("photo", { size: s.id, finish: "glossy", copies: 1 }),
    `${s.id === "polaroid" ? "polaroid " : ""}${s.widthCm}x${s.heightCm}`,
  ]),
);

/** «10x15», «polaroid 7.5x10»; the size on the `File` row, which a staff edit keeps up to date. */
function sizeWord(stored: string | null): string {
  const paperType = currentPaperType(stored);
  if (!paperType) return "";
  const known = SIZE_BY_PAPER_TYPE.get(paperType);
  if (known) return known;
  return paperType.replace(/^other:/, "").replace(/[^\w.-]+/g, " ").trim();
}

/** «Foto 10x15 lucios», «Magnet 10x15 mat»; `item` null = not known. */
export function photoLabFolder(item: Pick<ShopPhotoItem, "finish" | "magnet"> | null, paperType: string | null): string {
  const parts = item ? [item.magnet ? "Magnet" : "Foto", sizeWord(paperType), FINISH_WORD[item.finish]] : [UNKNOWN_FOLDER, sizeWord(paperType)];
  return parts.filter(Boolean).join(" ");
}

/**
 * The photo item each file of a line was ordered as: by the stored key, then
 * by the name (a file replaced under the same name), then by the size when
 * everything left of that size is of one kind and finish. Null = not known.
 * Undefined for a line that is not a photo line.
 */
function photoItemsOfFiles(shopLineData: unknown, files: readonly ZipFileRow[]): (ShopPhotoItem | null)[] | undefined {
  if (shopLineData == null || typeof shopLineData !== "object") return undefined;
  const d = shopLineData as { kind?: unknown; quote?: unknown; printItems?: unknown };
  if (d.kind !== "print" || !isShopPrintQuote(d.quote) || d.quote.mode !== "photo") return undefined;
  const records: unknown[] = Array.isArray(d.printItems) ? d.printItems : [];
  const free = d.quote.items.map((item, i) => {
    const r = (records[i] ?? {}) as { fileKey?: unknown; fileName?: unknown };
    return { item, fileKey: r.fileKey, fileName: r.fileName };
  });
  const out: (ShopPhotoItem | null)[] = files.map(() => null);
  const take = (pick: (f: ZipFileRow) => number): void => {
    files.forEach((f, i) => {
      if (out[i]) return;
      const k = pick(f);
      if (k >= 0) out[i] = free.splice(k, 1)[0]!.item;
    });
  };
  take((f) => free.findIndex((r) => r.fileKey === f.fileUrl));
  take((f) => free.findIndex((r) => r.fileName === f.fileName));
  take((f) => {
    const same = free.filter((r) => printItemPaperType("photo", r.item) === currentPaperType(f.paperType));
    const kinds = new Set(same.map((r) => `${isMagnetItem(r.item)}|${r.item.finish}`));
    return kinds.size === 1 ? free.indexOf(same[0]!) : -1;
  });
  return out;
}

/** A file name with no path in it that Windows, macOS and a ZIP all accept. */
export function safeZipFileName(name: string): string {
  const clean = name
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, "_")
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "");
  if (!clean) return "file";
  if (clean.length <= 150) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : "";
  return clean.slice(0, 150 - ext.length) + ext;
}

function withSuffix(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)}_${n}${name.slice(dot)}` : `${name}_${n}`;
}

/** Path of every file inside the order's folder of the ZIP, in the order of `files`. */
export function orderZipPaths(files: readonly ZipFileRow[], lines: readonly ZipLineRow[]): string[] {
  const paths: string[] = new Array<string>(files.length);
  const photo = new Set<number>();
  /** Lower-cased: Windows and macOS see «A.jpg» and «a.jpg» as one file. */
  const used = new Set<string>();
  for (const line of lines) {
    const own = files.flatMap((f, i) => (f.orderLineId === line.id ? [i] : []));
    const items = photoItemsOfFiles(line.shopLineData, own.map((i) => files[i]!));
    if (!items) continue;
    own.forEach((i, k) => {
      const f = files[i]!;
      const folder = photoLabFolder(items[k]!, f.paperType);
      const base = `${f.copies > 1 ? `${f.copies}buc_` : ""}${safeZipFileName(f.fileName)}`;
      let path = `${folder}/${base}`;
      for (let n = 1; used.has(path.toLowerCase()); n++) path = `${folder}/${withSuffix(base, n)}`;
      used.add(path.toLowerCase());
      paths[i] = path;
      photo.add(i);
    });
  }
  // Every other file: its own name, repeats numbered — unchanged.
  const usedNames = new Map<string, number>();
  files.forEach((f, i) => {
    if (photo.has(i)) return;
    const count = usedNames.get(f.fileName) ?? 0;
    usedNames.set(f.fileName, count + 1);
    paths[i] = count > 0 ? withSuffix(f.fileName, count) : f.fileName;
  });
  return paths;
}
