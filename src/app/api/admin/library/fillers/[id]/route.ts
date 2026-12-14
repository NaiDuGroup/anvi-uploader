import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireLibraryManager } from "@/lib/library/libraryAuth";
import { updateFillerDesign } from "@/lib/lfFillers/fillerService";
import {
  LF_FILLER_KINDS,
  LF_FILLER_LIMIT_MAX,
  LF_FILLER_SHELF_MAX,
  LF_FILLER_SIDE_MAX_CM,
  LF_FILLER_SIDE_MIN_CM,
  LF_FILLER_TITLE_MAX,
} from "@/lib/lfFillers/fillerTypes";

export const runtime = "nodejs";

const side = z
  .number()
  .min(LF_FILLER_SIDE_MIN_CM)
  .max(LF_FILLER_SIDE_MAX_CM)
  .transform((v) => Math.round(v * 10) / 10);
const count = z.number().int().min(0).max(LF_FILLER_SHELF_MAX);

const patchSchema = z.object({
  title: z.string().trim().min(1).max(LF_FILLER_TITLE_MAX).optional(),
  materialKind: z.enum(LF_FILLER_KINDS).optional(),
  widthCm: side.optional(),
  heightCm: side.optional(),
  stockLimit: z.number().int().min(1).max(LF_FILLER_LIMIT_MAX).optional(),
  onShelf: z.object({ from: count, to: count }).optional(),
  archived: z.boolean().optional(),
});

/** Edit, archive or restore a design, correct the count on the shelf. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireLibraryManager();
  if (denied) return denied;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные", code: "invalid" }, { status: 400 });
  try {
    const res = await updateFillerDesign(id, parsed.data);
    if (!res.ok) return NextResponse.json({ error: res.error, code: res.error, item: res.design }, { status: res.status });
    return NextResponse.json({ item: res.design });
  } catch (error) {
    console.error("PATCH /api/admin/library/fillers/[id]:", error);
    return NextResponse.json({ error: "Не удалось сохранить", code: "failed" }, { status: 500 });
  }
}
