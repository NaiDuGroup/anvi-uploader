import { NextResponse } from "next/server";
import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { readFileMeta } from "./fileMeta";
import {
  ARTWORK_SIZE_CODE,
  ArtworkSizeError,
  artworkProblem,
  lineArtworkRule,
  ruleSizeForFile,
  type ArtworkCheckOptions,
  type ArtworkProblem,
  type LineArtworkRule,
  type LineArtworkSource,
} from "./lineArtwork";

interface CheckedFile {
  fileName: string;
  fileUrl: string;
  paperType?: string | null;
}

/** The rule's view of a resolved new line (the same names as the stored columns). */
export function artworkSourceOfResolved(r: ResolvedAdminOrderLine): LineArtworkSource {
  return {
    productType: r.input.productType,
    uvLineData: r.uvExtras?.uvLineData,
    sublimationLineData: r.sublimationExtras?.sublimationLineData,
    businessCardLineData: r.businessCardExtras?.businessCardLineData,
    mugProductSnapshot: r.mugExtras?.mugProductSnapshot,
    notebookProductSnapshot: r.notebookExtras?.notebookProductSnapshot,
    penProductSnapshot: r.penExtras?.penProductSnapshot,
    setData: r.giftSetExtras?.setData,
  };
}

/** File headers read at once: a postcard «Пакет файлов» may hold hundreds of files. */
const HEADER_READS_AT_ONCE = 8;

async function assertFilesFit(rule: LineArtworkRule, files: readonly CheckedFile[], opts: ArtworkCheckOptions): Promise<void> {
  for (let i = 0; i < files.length; i += HEADER_READS_AT_ONCE) {
    const problems = await Promise.all(
      files.slice(i, i + HEADER_READS_AT_ONCE).map(async (f): Promise<ArtworkProblem | null> => {
        const size = ruleSizeForFile(rule, f.paperType);
        if (!size) return null;
        let meta;
        try {
          meta = await readFileMeta(f.fileUrl, f.fileName);
        } catch {
          return null; // a storage hiccup never blocks
        }
        const problem = artworkProblem(meta, size, rule, opts);
        return problem ? { ...problem, fileName: f.fileName } : null;
      }),
    );
    const first = problems.find((p): p is ArtworkProblem => p != null);
    if (first) throw new ArtworkSizeError(first);
  }
}

/**
 * Throws {@link ArtworkSizeError} for the first file that does not fit the
 * line's exact size. Reads file headers from storage: call it outside a
 * transaction. A missing file or a storage hiccup never blocks.
 */
export async function assertLineArtwork(
  source: LineArtworkSource | null | undefined,
  files: readonly CheckedFile[],
  opts: ArtworkCheckOptions = {},
): Promise<void> {
  const rule = lineArtworkRule(source);
  if (rule) await assertFilesFit(rule, files, opts);
}

/** A new order: every file of its lines with an exact size. */
export async function assertArtworkOfLines(resolved: readonly ResolvedAdminOrderLine[], opts: ArtworkCheckOptions = {}): Promise<void> {
  for (const r of resolved) await assertLineArtwork(artworkSourceOfResolved(r), r.input.files, opts);
}

/** «uv:<item>» of «uv:<item>:<size>». */
const itemPart = (key: string): string => key.split(":").slice(0, 2).join(":");

/** A stored line as the edit reads it. */
export interface StoredArtworkLine extends LineArtworkSource {
  id: string;
  files: readonly { id: string; paperType: string | null }[];
}

/**
 * An edited order: new files, and kept ones whose line got another item or
 * another size. A kept file on an untouched line passes whatever its size, so
 * an old order still saves.
 */
export async function assertArtworkOfEdit(
  order: { orderLines: readonly StoredArtworkLine[] },
  lines: readonly { orderLineId?: string | null; files: readonly object[] }[],
  resolved: readonly ResolvedAdminOrderLine[],
  opts: ArtworkCheckOptions = {},
): Promise<void> {
  for (let i = 0; i < resolved.length; i++) {
    const r = resolved[i]!;
    const rule = lineArtworkRule(artworkSourceOfResolved(r));
    if (!rule) continue;
    const line = lines[i]!;
    const before = line.orderLineId ? order.orderLines.find((l) => l.id === line.orderLineId) : undefined;
    const ruleBefore = before ? lineArtworkRule(before) : null;
    // Same item and size; or a UV line whose card size was fixed since, sent with the size the order had.
    const sent = r.input.uv?.zones?.[0];
    const untouched: boolean =
      ruleBefore != null &&
      (ruleBefore.key === rule.key ||
        (itemPart(ruleBefore.key) === itemPart(rule.key) &&
          sent?.widthCm === ruleBefore.size.widthCm &&
          sent?.heightCm === ruleBefore.size.heightCm));
    // `input.files` follows `line.files` one to one (`buildAdminOrderUpdateLineInputs`).
    const toCheck = r.input.files.filter((_, j) => {
      const fileId = (line.files[j] as { fileId?: string } | undefined)?.fileId;
      return !(untouched && fileId && before!.files.some((f) => f.id === fileId));
    });
    await assertFilesFit(rule, toCheck, opts);
  }
}

/** 422 with the sizes, for the message on the form. */
export function artworkResponse(problem: ArtworkProblem): NextResponse {
  return NextResponse.json({ error: ARTWORK_SIZE_CODE, code: ARTWORK_SIZE_CODE, artwork: problem }, { status: 422 });
}
