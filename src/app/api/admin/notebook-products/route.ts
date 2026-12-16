import { uvPrintNormsSchema } from "@/lib/uv/uvPrintNorms";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canManageNotebookCatalog } from "@/lib/roles";
import { toAdminNotebookProductJson } from "@/lib/notebook/toAdminNotebookProductJson";
import { normalizeNotebookCatalogCreateBody } from "@/lib/notebook/notebookCatalogHexNormalize";
import { createNotebookCatalogItem } from "@/lib/notebook/notebookCatalogWrite";
import { NOTEBOOK_ATTRIBUTE_DEFAULTS, listNotebookVariants } from "@/lib/notebook/notebookVariant";
import { DPI_PRESETS, PRINT_DIMENSION_LIMITS } from "@/lib/printDimensions";
import { notebookPaperKindZod } from "@/lib/notebook/notebookPaperKind";
import { mdlPriceSchema } from "@/lib/validations";
import { notebookLookPartialSchema, pickNotebookLook } from "@/lib/notebook/notebookLook";

function prismaErrorCode(e: unknown): string | undefined {
  if (typeof e === "object" && e !== null && "code" in e) {
    const c = (e as { code?: unknown }).code;
    return typeof c === "string" ? c : undefined;
  }
  return undefined;
}

function prismaErrorDebugPayload(e: unknown): {
  prismaCode?: string;
  prismaMessage?: string;
  prismaMeta?: unknown;
} {
  if (typeof e !== "object" || e === null) return {};
  const o = e as { code?: unknown; message?: unknown; meta?: unknown };
  return {
    prismaCode: typeof o.code === "string" ? o.code : undefined,
    prismaMessage: typeof o.message === "string" ? o.message : undefined,
    prismaMeta: o.meta,
  };
}

const SCHEMA_DRIFT_HINT =
  "Stop the dev server, run `npm run db:prepare` from the project root (needs PostgreSQL + valid DATABASE_URL), then `npm run dev` again.";

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

const printCm = z
  .number()
  .min(PRINT_DIMENSION_LIMITS.minCm)
  .max(PRINT_DIMENSION_LIMITS.maxCm);
const printDpi = z.number().int().refine(
  (v): v is (typeof DPI_PRESETS)[number] =>
    (DPI_PRESETS as readonly number[]).includes(v),
  { message: `printDpi must be one of ${DPI_PRESETS.join(", ")}` },
);

const createBody = z.object({
  sku: z.string().min(1).max(64).regex(/^[A-Za-z0-9._-]+$/),
  nameRo: z.string().min(1).max(200),
  nameRu: z.string().min(1).max(200),
  nameEn: z.string().min(1).max(200),
  stockQuantity: z.number().int().min(0).max(999_999).optional(),
  sellPrice: mdlPriceSchema.nullable().optional(),
  dealerPrice: mdlPriceSchema.nullable().optional(),
  secondSidePrice: mdlPriceSchema.nullable().optional(),
  secondSideDealerPrice: mdlPriceSchema.nullable().optional(),
  purchaseCost: mdlPriceSchema.nullable().optional(),
  imageUrl: z.string().max(2000).nullable().optional(),
  coverColorHex: hex.optional(),
  strapColorHex: hex.optional(),
  bookmarkColorHex: hex.optional(),
  paperKind: notebookPaperKindZod.optional(),
  printWidthCm: printCm.optional(),
  printHeightCm: printCm.optional(),
  printDpi: printDpi.optional(),
  has3dPreview: z.boolean().optional(),
  uvPrintNorms: uvPrintNormsSchema.optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  internalNotes: z.string().max(2000).nullable().optional(),
}).extend(notebookLookPartialSchema.shape);

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user || !canManageNotebookCatalog(user.role)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Notebooks = variants of the unified «Блокноты» category (one variant per item).
    const rows = await listNotebookVariants(prisma);
    const items = rows.map(toAdminNotebookProductJson);
    return NextResponse.json({ items });
  } catch (e) {
    const code = prismaErrorCode(e);
    console.error("GET /api/admin/notebook-products:", e);
    if (code === "P2022" || code === "P2021") {
      const debug =
        process.env.NODE_ENV === "development" ? prismaErrorDebugPayload(e) : {};
      return NextResponse.json(
        { error: "database_schema_outdated", hint: SCHEMA_DRIFT_HINT, ...debug },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user || !canManageNotebookCatalog(user.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const raw = (await request.json()) as Record<string, unknown>;
    const body = createBody.parse(normalizeNotebookCatalogCreateBody(raw));

    const d = NOTEBOOK_ATTRIBUTE_DEFAULTS;
    const created = await prisma.$transaction((tx) =>
      createNotebookCatalogItem(
        tx,
        {
          sku: body.sku,
          nameRo: body.nameRo,
          nameRu: body.nameRu,
          nameEn: body.nameEn,
          stockQuantity: body.stockQuantity ?? 0,
          sellPrice: body.sellPrice ?? null,
          dealerPrice: body.dealerPrice ?? null,
          secondSidePrice: body.secondSidePrice ?? null,
          secondSideDealerPrice: body.secondSideDealerPrice ?? null,
          purchaseCost: body.purchaseCost ?? null,
          imageUrl: body.imageUrl ?? null,
          coverColorHex: body.coverColorHex ?? d.coverColorHex,
          strapColorHex: body.strapColorHex ?? d.strapColorHex,
          bookmarkColorHex: body.bookmarkColorHex ?? d.bookmarkColorHex,
          paperKind: body.paperKind ?? d.paperKind,
          printWidthCm: body.printWidthCm ?? d.printWidthCm,
          printHeightCm: body.printHeightCm ?? d.printHeightCm,
          printDpi: body.printDpi ?? d.printDpi,
          has3dPreview: body.has3dPreview ?? d.has3dPreview,
          uvPrintNorms: body.uvPrintNorms,
          isActive: body.isActive ?? true,
          sortOrder: body.sortOrder ?? 0,
          internalNotes: body.internalNotes ?? null,
          ...pickNotebookLook(body),
        },
        user.id,
      ),
    );

    return NextResponse.json({ item: toAdminNotebookProductJson(created) });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: e.flatten() },
        { status: 400 },
      );
    }
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      (e as { code?: string }).code === "P2002"
    ) {
      return NextResponse.json({ error: "sku_taken" }, { status: 409 });
    }
    console.error("POST /api/admin/notebook-products:", e);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
