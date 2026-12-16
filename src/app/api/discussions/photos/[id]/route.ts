import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomerSessionUser, getSessionUser } from "@/lib/auth";
import { CABINET_VISIBLE_ORDER_WHERE } from "@/lib/cabinetOrderScope";
import { getPresignedDownloadUrl } from "@/lib/r2";
import { readLocalFile } from "@/lib/local-storage";
import { contentDispositionValue, FILE_SANDBOX_CSP } from "@/lib/files/safeFileHeaders";
import { discussionPhotoExt } from "@/lib/discussions/photos";

const isLocalDev = process.env.R2_ACCOUNT_ID === "local-dev";

/**
 * One chat photo. Staff: any photo of a live order. A cabinet client: only
 * photos of the client chat of their own order — never staff-thread photos
 * (answered as 404, like a photo that does not exist).
 * `?download=1` asks the browser to save it. In production this redirects to a
 * short-lived signed URL with the served type forced from our own record.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const staff = await getSessionUser();
  let allowed: { storageKey: string; fileName: string; mime: string } | null = null;
  if (staff) {
    allowed = await prisma.messageAttachment.findFirst({
      where: { id, order: { deletedAt: null } },
      select: { storageKey: true, fileName: true, mime: true },
    });
  } else {
    const customer = await getCustomerSessionUser();
    if (!customer) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    allowed = await prisma.messageAttachment.findFirst({
      where: {
        id,
        channel: "client",
        clientMessageId: { not: null },
        order: { clientId: customer.studioCustomerId!, ...CABINET_VISIBLE_ORDER_WHERE },
      },
      select: { storageKey: true, fileName: true, mime: true },
    });
  }
  if (!allowed) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Type from our own whitelist, never from what the uploader declared to storage.
  const mime = discussionPhotoExt(allowed.mime) ? allowed.mime : "application/octet-stream";
  const download = request.nextUrl.searchParams.get("download") === "1";
  const disposition = contentDispositionValue(download ? "attachment" : "inline", allowed.fileName);

  if (isLocalDev) {
    const data = await readLocalFile(allowed.storageKey);
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(data.byteLength),
        "Content-Disposition": disposition,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": FILE_SANDBOX_CSP,
        "Cache-Control": "private, max-age=3000",
      },
    });
  }

  try {
    const url = await getPresignedDownloadUrl(allowed.storageKey, "uploads", {
      contentType: mime,
      contentDisposition: disposition,
    });
    const res = NextResponse.redirect(url, 302);
    // The signed URL lives 1 h; browsers may reuse this redirect a bit less.
    res.headers.set("Cache-Control", "private, max-age=3000");
    return res;
  } catch (error) {
    console.error("discussion photo url failed:", error);
    return NextResponse.json({ error: "Failed to serve photo" }, { status: 500 });
  }
}
