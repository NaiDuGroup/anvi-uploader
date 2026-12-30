import { photoItemsOfFiles, photoSizeOfPaperType } from "@/lib/shop/photoLineRecord";
import { polaroidLook, shopPhotoSize, type PolaroidLook, type ShopPhotoFinish } from "@/lib/storefront/printPrices";

/**
 * What the lab gets for a line: the folder of every file (size + paper, magnets
 * and polaroid sheets apart) or why it cannot be sent. The lab's rules:
 * «10x15 gleanet», «10x15 mat», one subfolder per order, a file per copy.
 * Names hold only the order number: a customer's file name may be a person's
 * name or phone. Pure (unit-tested).
 */
const FINISH_RO: Record<ShopPhotoFinish, string> = { glossy: "gleanet", matte: "mat" };

export interface LabFileRow {
  id: string;
  fileUrl: string;
  fileName: string;
  copies: number;
  paperType: string | null;
}

export interface LabLineRow {
  shopLineData: unknown;
  labFinish: string | null;
  files: readonly LabFileRow[];
}

export type LabBlockCode =
  | "no_files"
  /** The size is not one the lab prints. */
  | "unknown_format"
  /** Glossy or matte is not known. */
  | "unknown_paper"
  /** An external link instead of a file. */
  | "external_link"
  | "bad_copies"
  /** Found while the archive was built. */
  | "file_missing"
  | "not_convertible";

export interface LabBlock {
  code: LabBlockCode;
  fileNames: string[];
}

export interface LabFilePlan {
  file: LabFileRow;
  folder: string;
  /** Polaroids: two on a 15×10 sheet; the photo itself is not sent. */
  polaroid: PolaroidLook | null;
}

export interface LabLinePlan {
  files: LabFilePlan[];
  blocks: LabBlock[];
}

export function isLabFinish(v: unknown): v is ShopPhotoFinish {
  return v === "glossy" || v === "matte";
}

/** «10x15 gleanet», «Magnet 10x15 mat», «Polaroid 10x15 mat», «Magnet polaroid 10x15 mat». */
export function labFolder(size: string, finish: ShopPhotoFinish, magnet: boolean): string {
  const paper = FINISH_RO[finish];
  if (size === "polaroid") return `${magnet ? "Magnet polaroid" : "Polaroid"} 10x15 ${paper}`;
  const s = shopPhotoSize(size)!;
  return `${magnet ? "Magnet " : ""}${s.widthCm}x${s.heightCm} ${paper}`;
}

export function planLabLine(line: LabLineRow): LabLinePlan {
  const items = photoItemsOfFiles(line.shopLineData, line.files);
  const files: LabFilePlan[] = [];
  const blocks = new Map<LabBlockCode, string[]>();
  const block = (code: LabBlockCode, name: string): void => void blocks.set(code, [...(blocks.get(code) ?? []), name]);
  line.files.forEach((file, i) => {
    const size = photoSizeOfPaperType(file.paperType);
    const item = items?.[i] ?? null;
    const finish = item?.finish ?? (isLabFinish(line.labFinish) ? line.labFinish : null);
    if (/^https?:\/\//i.test(file.fileUrl)) return block("external_link", file.fileName);
    if (!size) return block("unknown_format", file.fileName);
    if (!finish) return block("unknown_paper", file.fileName);
    if (!Number.isInteger(file.copies) || file.copies < 1) return block("bad_copies", file.fileName);
    files.push({
      file,
      folder: labFolder(size, finish, item?.magnet === true),
      polaroid: size === "polaroid" ? polaroidLook("polaroid", item) : null,
    });
  });
  if (line.files.length === 0) blocks.set("no_files", []);
  return { files, blocks: [...blocks].map(([code, fileNames]) => ({ code, fileNames })) };
}

export interface LabGroup {
  folder: string;
  /** Photos ordered (copies); a polaroid counts as a photo, not a sheet. */
  photos: number;
}

/** Photos per folder, folders by name. */
export function labGroups(plans: readonly LabFilePlan[]): LabGroup[] {
  const m = new Map<string, number>();
  for (const p of plans) m.set(p.folder, (m.get(p.folder) ?? 0) + p.file.copies);
  return [...m].map(([folder, photos]) => ({ folder, photos })).sort((a, b) => compareFolders(a.folder, b.folder));
}

export function mergeLabGroups(lists: readonly (readonly LabGroup[])[]): LabGroup[] {
  const m = new Map<string, number>();
  for (const g of lists.flat()) m.set(g.folder, (m.get(g.folder) ?? 0) + g.photos);
  return [...m].map(([folder, photos]) => ({ folder, photos })).sort((a, b) => compareFolders(a.folder, b.folder));
}

export function compareFolders(a: string, b: string): number {
  return a.localeCompare(b, "ro", { numeric: true });
}

/** What of a line decides its prints; a change after sending is a warning. */
export function labFingerprintSource(line: LabLineRow): string {
  const items = photoItemsOfFiles(line.shopLineData, line.files);
  return JSON.stringify(
    line.files
      .map((f, i) => {
        const it = items?.[i];
        return [f.fileUrl, f.copies, f.paperType, it?.finish ?? line.labFinish, it?.magnet === true, it?.card ?? null, it?.whole ?? null];
      })
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
  );
}

/**
 * Names inside one order's subfolder: «12545-001.jpg», copies «12545-001_1.jpg»,
 * «12545-001_2.jpg». One namer per archive, so two lines of an order never clash.
 */
export class LabFileNamer {
  private readonly counters = new Map<string, number>();

  constructor(private readonly root: string) {}

  /** Paths of every copy of one photo or sheet. */
  paths(folder: string, orderNumber: number, copies: number): string[] {
    const dir = `${this.root}/${folder}/${orderNumber}`;
    const n = (this.counters.get(dir) ?? 0) + 1;
    this.counters.set(dir, n);
    const base = `${dir}/${orderNumber}-${String(n).padStart(3, "0")}`;
    return copies === 1 ? [`${base}.jpg`] : Array.from({ length: copies }, (_, i) => `${base}_${i + 1}.jpg`);
  }
}
