import { NextResponse } from "next/server";
import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { readFileMeta } from "./fileMeta";
import type { PrintSizeCm } from "./declaredPrintSize";
import {
  THERMOS_ARTWORK_SIZE_CODE,
  ThermosArtworkError,
  thermosArtworkProblem,
  thermosArtworkRule,
  thermosRuleCoversFile,
  type ThermosArtworkProblem,
  type ThermosArtworkRule,
} from "./thermosArtwork";

interface CheckedFile {
  fileName: string;
  fileUrl: string;
  paperType?: string | null;
}

/**
 * Throws {@link ThermosArtworkError} for the first file that does not fit the
 * thermos print. Reads file headers from storage, so call it outside a
 * transaction. A link, an unreadable file or a storage hiccup never blocks.
 */
export async function assertThermosArtwork(uvLineData: unknown, files: readonly CheckedFile[]): Promise<void> {
  const rule = thermosArtworkRule(uvLineData);
  if (rule) await assertFilesFit(rule, files);
}

async function assertFilesFit(rule: ThermosArtworkRule, files: readonly CheckedFile[]): Promise<void> {
  for (const f of files) {
    if (!thermosRuleCoversFile(rule, f.paperType)) continue;
    let meta;
    try {
      meta = await readFileMeta(f.fileUrl, f.fileName);
    } catch {
      continue;
    }
    const problem = thermosArtworkProblem(meta, rule.size);
    if (problem) throw new ThermosArtworkError({ ...problem, fileName: f.fileName });
  }
}

/** A new order: every file of its thermos lines. */
export async function assertThermosArtworkOfLines(resolved: readonly ResolvedAdminOrderLine[]): Promise<void> {
  for (const r of resolved) await assertThermosArtwork(r.uvExtras?.uvLineData, r.input.files);
}

const sameSize = (a: { widthCm?: number; heightCm?: number } | null | undefined, b: PrintSizeCm): boolean =>
  a != null && a.widthCm === b.widthCm && a.heightCm === b.heightCm;
const itemIdOf = (uvLineData: unknown): string | undefined => (uvLineData as { item?: { itemId?: string } | null } | null)?.item?.itemId;

/**
 * An edited order: new files, and kept ones whose line got another thermos or
 * another size. A kept file on an untouched line passes whatever its size, so
 * an old order still saves — also when the card's size was fixed since (the
 * editor then sends the size the order had).
 */
export async function assertThermosArtworkOfEdit(
  order: { orderLines: readonly { id: string; uvLineData: unknown; files: readonly { id: string; paperType: string | null }[] }[] },
  lines: readonly { orderLineId?: string | null; files: readonly object[] }[],
  resolved: readonly ResolvedAdminOrderLine[],
): Promise<void> {
  for (let i = 0; i < resolved.length; i++) {
    const r = resolved[i]!;
    const uvLineData: unknown = r.uvExtras?.uvLineData;
    const rule = thermosArtworkRule(uvLineData);
    if (!rule) continue;
    const line = lines[i]!;
    const before = line.orderLineId ? order.orderLines.find((l) => l.id === line.orderLineId) : undefined;
    const ruleBefore = before ? thermosArtworkRule(before.uvLineData) : null;
    const untouched: boolean =
      ruleBefore != null &&
      itemIdOf(before!.uvLineData) === itemIdOf(uvLineData) &&
      (sameSize(rule.size, ruleBefore.size) || sameSize(r.input.uv?.zones[0], ruleBefore.size));
    // `input.files` follows `line.files` one to one (`buildAdminOrderUpdateLineInputs`).
    const toCheck = r.input.files.filter((_, j) => {
      const fileId = (line.files[j] as { fileId?: string } | undefined)?.fileId;
      const kept = untouched && fileId ? before!.files.find((f) => f.id === fileId) : undefined;
      return !(kept && thermosRuleCoversFile(ruleBefore!, kept.paperType));
    });
    await assertFilesFit(rule, toCheck);
  }
}

/** 422 with the sizes, for the message on the form. */
export function thermosArtworkResponse(problem: ThermosArtworkProblem): NextResponse {
  return NextResponse.json({ error: THERMOS_ARTWORK_SIZE_CODE, code: THERMOS_ARTWORK_SIZE_CODE, artwork: problem }, { status: 422 });
}
