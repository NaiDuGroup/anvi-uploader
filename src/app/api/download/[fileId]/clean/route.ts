import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { applySafeFileHeaders } from "@/lib/files/safeFileHeaders";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { DEFAULT_PRINT_CLEAN_STRENGTH, PRINT_CLEAN_STRENGTHS } from "@/lib/printClean/cleanAlpha";
import { cleanRaster, compareCleanPictures, encodeCleanPng } from "@/lib/printClean/cleanRaster";
import { canHaveTransparency, cleanCopyName } from "@/lib/printClean/printCleanFile";

export const runtime = "nodejs";
export const maxDuration = 120;

const querySchema = z.object({
  strength: z.enum(PRINT_CLEAN_STRENGTHS).default(DEFAULT_PRINT_CLEAN_STRENGTH),
  /** "file" → the clean PNG; "compare" → before / after pictures and what was found. */
  view: z.enum(["file", "compare"]).default("file"),
});

const CHUNK_BYTES = 256 * 1024;

/** Streamed: Vercel refuses a buffered answer over 4.5 MB. */
function streamOf(bytes: Buffer): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(new Uint8Array(bytes.subarray(offset, offset + CHUNK_BYTES)));
      offset += CHUNK_BYTES;
    },
  });
}

/**
 * The file as the printer should get it: invisible haze removed, every dot
 * printed or empty (`src/lib/printClean`). Same access as `GET /api/download/[fileId]`,
 * which keeps giving the original.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { strength, view } = parsed.data;

  const { fileId } = await params;
  const file = await prisma.file.findUnique({ where: { id: fileId }, select: { fileName: true, fileUrl: true } });
  if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
  // A link to another site is never fetched from the server.
  if (/^https?:\/\//i.test(file.fileUrl) || !canHaveTransparency(file.fileName)) {
    return NextResponse.json({ error: "print_clean_not_transparent" }, { status: 422 });
  }

  const buffer = await readOrderFileBuffer(file.fileUrl);
  if (!buffer || buffer.byteLength === 0) {
    return NextResponse.json({ error: "Failed to fetch file from storage" }, { status: 502 });
  }
  try {
    const result = await cleanRaster(buffer, strength);
    if (result.kind === "not_transparent") {
      return NextResponse.json({ error: "print_clean_not_transparent" }, { status: 422 });
    }
    if (view === "compare") {
      const pictures = await compareCleanPictures(buffer, result);
      return NextResponse.json({ ...pictures, report: result.report }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const png = await encodeCleanPng(result);
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    applySafeFileHeaders(headers, { fileName: cleanCopyName(file.fileName), disposition: "attachment" });
    return new NextResponse(streamOf(png), { status: 200, headers });
  } catch (error) {
    console.error("GET /api/download/[fileId]/clean:", fileId, error);
    return NextResponse.json({ error: "print_clean_failed" }, { status: 422 });
  }
}
