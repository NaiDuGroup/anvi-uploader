import { isPhotoFile } from "@/lib/photoCrop/browser";
import { paperNamePart } from "@/lib/photoCrop/paper";
import { SHOP_PHOTO_SIZES } from "@/lib/storefront/printPrices";

/** Rules of the walk-in paper upload (print.anvi.md). Pure. */

export type PrintColor = "bw" | "color";

/** Photo sizes of the format list, stored like a typed size (`other:10x15`). One that is an A format (21×30 = A4) is there already. */
export const PHOTO_PAPERS: readonly `other:${string}`[] = SHOP_PHOTO_SIZES.filter((s) => !s.cards && !s.alias).map((s) => `other:${s.widthCm}x${s.heightCm}` as const);

/** «10×15», «A4»; null for a custom size without its numbers. */
export function paperText(paperType: string): string | null {
  return paperType === "other" ? null : paperNamePart(paperType).replace("x", "×");
}

interface ColorFile {
  file: { name: string; type?: string };
  linkUrl?: string;
  /** Chosen by hand for this file. */
  color?: PrintColor;
}

/** Pictures start in colour, documents and links in black and white. */
export function presetColor(f: ColorFile): PrintColor {
  const picture: boolean = !f.linkUrl && (isPhotoFile(f.file) || /svg/i.test(f.file.type ?? "") || /\.svg$/i.test(f.file.name));
  return picture ? "color" : "bw";
}

/** `shared`: chosen by hand for all the files; null = nobody chose, every file starts as its kind does. */
export function fileColor(f: ColorFile, shared: PrintColor | null, mode: "same" | "perFile"): PrintColor {
  return (mode === "same" ? (shared ?? f.color) : (f.color ?? shared)) ?? presetColor(f);
}

export interface SummaryGroup {
  paperType: string;
  color: PrintColor;
  copies: number;
  names: string[];
}

/** The order before it is sent: files printed the same way together, in the order they were added. */
export function uploadSummary(files: readonly { file: { name: string }; linkUrl?: string; paperType: string; color: PrintColor; copies: number }[]): SummaryGroup[] {
  const groups = new Map<string, SummaryGroup>();
  for (const { file, linkUrl, paperType, color, copies } of files) {
    const key: string = [paperType, color, copies].join("|");
    const group = groups.get(key) ?? { paperType, color, copies, names: [] };
    group.names.push(linkUrl ?? file.name);
    groups.set(key, group);
  }
  return [...groups.values()];
}
