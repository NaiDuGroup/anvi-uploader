import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireLibraryManager, requireLibraryStaff } from "@/lib/library/libraryAuth";
import { createFillerDesign, serializeFillerDesign } from "@/lib/lfFillers/fillerService";
import {
  LF_FILLER_KINDS,
  LF_FILLER_LIMIT_DEFAULT,
  LF_FILLER_LIMIT_MAX,
  LF_FILLER_SIDE_MAX_CM,
  LF_FILLER_SIDE_MIN_CM,
  LF_FILLER_TITLE_MAX,
  isLfFillerKind,
} from "@/lib/lfFillers/fillerTypes";

export const runtime = "nodejs";
export const maxDuration = 60;

/** «Для остатков»: own artwork for empty spots of roll layouts. `kind`, `archived=1`. */
export async function GET(request: NextRequest) {
  const { denied } = await requireLibraryStaff();
  if (denied) return denied;
  const sp = request.nextUrl.searchParams;
  const kind = sp.get("kind");
  const rows = await prisma.lfFillerDesign.findMany({
    where: {
      archivedAt: sp.get("archived") === "1" ? { not: null } : null,
      ...(isLfFillerKind(kind) ? { materialKind: kind } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 500,
  });
  return NextResponse.json({ items: rows.map(serializeFillerDesign) }, { headers: { "Cache-Control": "no-store" } });
}

const side = z
  .number()
  .min(LF_FILLER_SIDE_MIN_CM)
  .max(LF_FILLER_SIDE_MAX_CM)
  .transform((v) => Math.round(v * 10) / 10);

const createSchema = z.object({
  fileKey: z.string().min(1).max(1000),
  fileName: z.string().min(1).max(500),
  title: z.string().trim().min(1).max(LF_FILLER_TITLE_MAX),
  materialKind: z.enum(LF_FILLER_KINDS),
  widthCm: side,
  heightCm: side,
  stockLimit: z.number().int().min(1).max(LF_FILLER_LIMIT_MAX).default(LF_FILLER_LIMIT_DEFAULT),
});

/** New design from a fresh upload (`uploads/…`), copied where files are kept for good. */
export async function POST(request: NextRequest) {
  const { user, denied } = await requireLibraryManager();
  if (denied) return denied;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Неверные данные", code: "invalid" }, { status: 400 });
  try {
    const res = await createFillerDesign({ ...parsed.data, actorId: user.id });
    if (!res.ok) return NextResponse.json({ error: res.error, code: res.error }, { status: res.status });
    return NextResponse.json({ item: res.design }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/library/fillers:", error);
    return NextResponse.json({ error: "Не удалось сохранить", code: "failed" }, { status: 500 });
  }
}
