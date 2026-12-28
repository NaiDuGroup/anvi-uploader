import { photoPaperType, SHOP_PHOTO_SIZES, type ShopPhotoItem } from "@/lib/storefront/printPrices";
import { currentPhotoPaperType, photoItemsOfFiles } from "./photoLineRecord";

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

const SIZE_BY_PAPER_TYPE: ReadonlyMap<string, string> = new Map(
  SHOP_PHOTO_SIZES.map((s) => [
    photoPaperType(s.id),
    `${s.id === "polaroid" ? "polaroid " : ""}${s.widthCm}x${s.heightCm}`,
  ]),
);

/** «10x15», «polaroid 7.5x10»; the size on the `File` row, which a staff edit keeps up to date. */
function sizeWord(stored: string | null): string {
  const paperType = currentPhotoPaperType(stored);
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
