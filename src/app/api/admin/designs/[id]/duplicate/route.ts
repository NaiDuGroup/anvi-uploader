import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { toDesignDetailJson } from "@/lib/design/designJson";
import { persistDesignPhotos } from "@/lib/design/designPhotosServer";
import type { DesignDoc } from "@/lib/design/doc";
import { withDesignProduct } from "@/lib/design/designProduct";

/**
 * Duplicate a design — the core personalisation move: copy a finished layout,
 * then change the name/dedication text. The copy starts as a draft with no
 * render, so the editor regenerates artifacts on first save.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const source = await prisma.design.findFirst({
      where: { id, deletedAt: null },
    });
    if (!source) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Photos still under the expiring `uploads/` (older designs): keep a permanent copy.
    const doc = (await persistDesignPhotos(source.doc as unknown as DesignDoc)).doc;

    const created = await prisma.design.create({
      data: {
        title: `${source.title} (копия)`,
        status: "draft",
        targetType: source.targetType,
        stockVariantId: source.stockVariantId,
        widthCm: new Prisma.Decimal(source.widthCm),
        heightCm: new Prisma.Decimal(source.heightCm),
        dpi: source.dpi,
        canvasWidthPx: source.canvasWidthPx,
        canvasHeightPx: source.canvasHeightPx,
        doc: doc as unknown as Prisma.InputJsonValue,
        docVersion: source.docVersion,
        tags: source.tags,
        isTemplate: false,
        createdBy: user.id,
        updatedBy: user.id,
      },
    });

    return NextResponse.json({ item: toDesignDetailJson(await withDesignProduct(prisma, created)) });
  } catch (e) {
    console.error("POST /api/admin/designs/[id]/duplicate:", e);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
