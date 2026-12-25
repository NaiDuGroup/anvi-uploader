import { NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import { getPresignedUploadUrl, isLocalObjectStorage } from "@/lib/r2";
import { IDNO_PATTERN } from "@/lib/settlements/http";
import { buildPaperPhotoKey, PAPER_MAX_PHOTO_BYTES, paperPhotoContentType } from "@/lib/purchasing/paperInvoiceCore";
import { errorResponse, handlePaperError, requirePaperWriter } from "@/lib/purchasing/paperInvoiceHttp";

export const runtime = "nodejs";

const bodySchema = z.object({
  idno: z.string().trim().regex(IDNO_PATTERN),
  fileName: z.string().trim().min(1).max(200),
  contentType: z.string().trim().max(100).nullish(),
  size: z.number().int().positive().nullish(),
});

/**
 * Presigned upload for one paper-invoice photo / scan → `{ uploadUrl, fileKey, contentType }`.
 * The browser PUTs the file there (no function body limit) and sends `fileKey` in `photoKeys`.
 * Keys live under `paper-invoices/<idno>/` in the uploads bucket: never lifecycle-expired.
 */
export async function POST(request: Request) {
  const g = await requirePaperWriter();
  if ("response" in g) return g.response;
  try {
    const body = bodySchema.parse(await request.json().catch(() => null));
    const type = paperPhotoContentType(body.fileName, body.contentType);
    if (!type) return errorResponse("photo_type", 415);
    if (body.size != null && body.size > PAPER_MAX_PHOTO_BYTES) return errorResponse("photo_size", 413);
    const key = buildPaperPhotoKey(body.idno, body.fileName, type, Date.now(), nanoid(8));
    if (isLocalObjectStorage()) {
      const host = request.headers.get("host") ?? "localhost:3000";
      const protocol = request.headers.get("x-forwarded-proto") ?? "http";
      return NextResponse.json({
        uploadUrl: `${protocol}://${host}/api/upload-url?key=${encodeURIComponent(key)}`,
        fileKey: key,
        contentType: type,
      });
    }
    const uploadUrl = await getPresignedUploadUrl(key, type, "uploads", body.size ? { contentLength: body.size } : undefined);
    return NextResponse.json({ uploadUrl, fileKey: key, contentType: type });
  } catch (error) {
    return handlePaperError(error, "POST /api/admin/purchase-invoices/paper/photos");
  }
}
