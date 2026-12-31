import type { AdminOrderUpdateLineInput } from "@/lib/validations";
import { ORDER_CHANGED_CODE, type OrderChangedBody } from "@/lib/orderEditCodes";

/** A save refused because somebody edited the order meanwhile (`orderEditGuard.ts`): the form asks what to do. */
export class OrderChangedSaveError extends Error {
  constructor(readonly body: OrderChangedBody) {
    super(ORDER_CHANGED_CODE);
    this.name = "OrderChangedSaveError";
  }
}

export function orderChangedSaveError(body: unknown): OrderChangedSaveError | null {
  const b = body as Partial<OrderChangedBody> | null;
  if (b?.code !== ORDER_CHANGED_CODE) return null;
  return new OrderChangedSaveError({ ...b, changedBy: b.changedBy ?? { who: "unknown" }, changedAt: b.changedAt ?? null } as OrderChangedBody);
}

/** A stored file as the order had it when the form opened. */
export interface LoadedOrderFile {
  id: string;
  fileName: string;
  fileUrl?: string | null;
  copies: number;
  color: string;
  paperType: string | null;
  pageCount?: number | null;
  stickerWidthMm?: number | null;
  stickerHeightMm?: number | null;
}

/**
 * «Save my version» after somebody replaced or removed a file: the order no
 * longer has the row the form names by id, so the file is sent as a new one
 * with the same stored key. `currentFileIds`: the files the order has now.
 */
export function restoreGoneFiles(
  lines: readonly AdminOrderUpdateLineInput[],
  loaded: ReadonlyMap<string, LoadedOrderFile>,
  currentFileIds: ReadonlySet<string>,
): AdminOrderUpdateLineInput[] {
  return lines.map((line) => ({
    ...line,
    files: line.files.map((spec) => {
      if (!("fileId" in spec) || currentFileIds.has(spec.fileId)) return spec;
      const was = loaded.get(spec.fileId);
      if (!was?.fileUrl) return spec;
      const { fileId: _gone, ...set } = spec;
      void _gone;
      const ownSize =
        was.stickerWidthMm != null && was.stickerHeightMm != null
          ? { widthMm: was.stickerWidthMm, heightMm: was.stickerHeightMm }
          : undefined;
      return {
        ...set,
        fileName: was.fileName,
        fileUrl: was.fileUrl,
        copies: spec.copies ?? was.copies,
        color: spec.color ?? (was.color === "color" ? "color" : "bw"),
        paperType: spec.paperType ?? was.paperType ?? undefined,
        pageCount: (spec.pageCount !== undefined ? spec.pageCount : was.pageCount) ?? undefined,
        stickerSize: spec.stickerSize !== undefined ? spec.stickerSize : ownSize,
      };
    }),
  }));
}
