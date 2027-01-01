import { isWalkInPhotoRecord, magnetAtPaperSize, orderedPhotosOfFiles, parkedPhotos, photoItemsOfFiles, photoMagnetsOfFiles, type PhotoMagnet } from "@/lib/shop/photoLineRecord";
import type { ShopPhotoFinish } from "@/lib/storefront/printPrices";

/**
 * Photos of a walk-in upload (`walkInLines`) in an order edit: one position
 * with many files stays one. Studio lines are split one file per line, and a
 * position of 120 photos would be over the limit of an order. Pure.
 */

interface StoredLine {
  id: string;
  productType: string;
  shopLineData: unknown;
  files: readonly { id: string; fileUrl: string; fileName: string; paperType: string | null }[];
}

interface EditFile {
  fileId?: string;
  paperType?: string;
  photoMagnet?: PhotoMagnet | null;
  photoFinish?: ShopPhotoFinish | null;
}

interface EditLine {
  orderLineId?: string | null;
  productType: string;
  files: readonly object[];
}

/** A stored position of photos from the walk-in page. */
export function isWalkInPhotoLine(line: { productType: string; shopLineData?: unknown }): boolean {
  return line.productType === "paper_print" && isWalkInPhotoRecord(line.shopLineData);
}

/**
 * The lines of an edit with the walk-in photos parted by what they are printed
 * as: those of another size or finish than before (or made magnets) are a position of
 * their own, the rest stay where they were. So does any other paper position
 * that already holds many files (its record may be gone): files given another
 * size together are one position, new files one each. `whole` = the lines
 * `expandToOneFilePerLine` must not take apart.
 */
export function walkInPhotoEditLines<L extends EditLine>(lines: readonly L[], stored: readonly StoredLine[]): { lines: L[]; whole: ReadonlySet<L> } {
  const manyFiles = new Map(stored.filter((l) => isWalkInPhotoLine(l) || (l.productType === "paper_print" && l.files.length > 1)).map((l) => [l.id, l]));
  const whole = new Set<L>();
  const out = lines.flatMap((line): L[] => {
    const before = line.orderLineId ? manyFiles.get(line.orderLineId) : undefined;
    if (!before || line.productType !== "paper_print" || line.files.length < 2) return [line];
    const magnets = photoMagnetsOfFiles(before.shopLineData, before.files);
    const items = orderedPhotosOfFiles(before.shopLineData, before.files);
    const byId = new Map(before.files.map((f, i) => [f.id, { paperType: f.paperType, magnet: magnets[i] ?? null, finish: items?.[i]?.finish ?? null }]));
    const groups = new Map<string, L["files"][number][]>();
    for (const [i, file] of line.files.entries()) {
      const f = file as EditFile;
      const was = f.fileId ? byId.get(f.fileId) : undefined;
      const paperType: string | null = f.paperType ?? was?.paperType ?? null;
      if (!items && !f.photoMagnet && !f.photoFinish) {
        const key: string = !was ? `new ${i}` : paperType === was.paperType ? "as stored" : `to ${paperType}`;
        groups.set(key, [...(groups.get(key) ?? []), file]);
        continue;
      }
      const magnet = f.photoMagnet !== undefined ? f.photoMagnet : magnetAtPaperSize(was?.magnet, paperType);
      const finish = f.photoFinish !== undefined ? f.photoFinish : (was?.finish ?? null);
      const key: string = [paperType, magnet ? "magnet" : "paper", magnet?.finish ?? finish, magnet?.card, magnet?.whole].join("|");
      groups.set(key, [...(groups.get(key) ?? []), file]);
    }
    return [...groups.values()].map((files, i) => {
      const part: L = { ...line, ...(i > 0 ? { orderLineId: undefined } : {}), files };
      whole.add(part);
      return part;
    });
  });
  return { lines: out, whole };
}

/** The walk-in photo position all these files came out of. */
export function movedPhotosLine<L extends StoredLine>(fileIds: readonly (string | undefined)[], stored: readonly L[]): L | undefined {
  const from = stored.find((l) => l.files.some((f) => f.id === fileIds[0]));
  return from && isWalkInPhotoLine(from) && fileIds.every((id) => from.files.some((f) => f.id === id)) ? from : undefined;
}

/**
 * The print record a new line starts from when all its files came out of one
 * walk-in photo position (given another size there): their finish goes with them.
 */
export function movedPhotosRecord(fileIds: readonly (string | undefined)[], stored: readonly StoredLine[]): unknown {
  const from = movedPhotosLine(fileIds, stored);
  if (!from) return undefined;
  const moved = fileIds.map((id) => from.files.find((f) => f.id === id)!);
  const record = from.shopLineData as { quote: object; printItems?: unknown };
  // Photos of a size off the list: matched by their own files, so the whole list goes along.
  const offList = parkedPhotos(record).filter((p) => moved.some((f) => f.fileUrl === p.fileKey));
  if (offList.length > 0) return { ...record, parked: offList };
  const all = photoItemsOfFiles(record, from.files) ?? [];
  const kept = moved.flatMap((f) => {
    const item = all[from.files.indexOf(f)];
    return item ? [{ f, item }] : [];
  });
  if (kept.length === 0) return undefined;
  return { ...record, quote: { ...record.quote, items: kept.map((k) => k.item) }, printItems: kept.map((k) => ({ fileName: k.f.fileName, fileKey: k.f.fileUrl })) };
}
