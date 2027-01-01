import { isPhotoFile } from "@/lib/photoCrop/browser";
import { paperNamePart } from "@/lib/photoCrop/paper";

/** Rules of the walk-in paper upload (print.anvi.md). Pure. */

export type PrintColor = "bw" | "color";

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

/** `shared`: chosen by hand for all the files; null = nobody chose, every file starts as its kind does. A file's own choice counts only among different ones. */
export function fileColor(f: ColorFile, shared: PrintColor | null, mode: "same" | "perFile"): PrintColor {
  return (mode === "same" ? shared : (f.color ?? shared)) ?? presetColor(f);
}

export interface SummaryGroup {
  /** What is printed, in words. */
  label: string;
  copies: number;
  names: string[];
  /** Lei of the group; null = the studio names the price. */
  total: number | null;
}

/** The order before it is sent: files printed the same way together, in the order they were added. */
export function uploadSummary(files: readonly { name: string; label: string; copies: number; total: number | null }[]): SummaryGroup[] {
  const groups = new Map<string, SummaryGroup>();
  for (const { name, label, copies, total } of files) {
    const key: string = [label, copies, total === null].join("|");
    const group = groups.get(key) ?? { label, copies, names: [], total: total === null ? null : 0 };
    group.names.push(name);
    if (total !== null) group.total = group.total! + total;
    groups.set(key, group);
  }
  return [...groups.values()];
}
