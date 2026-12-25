import { NextRequest, NextResponse } from "next/server";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { isAccountant, isAdmin } from "@/lib/roles";
import { readLocalFile } from "@/lib/local-storage";
import { getPresignedDownloadUrl } from "@/lib/r2";
import { applySafeFileHeaders } from "@/lib/files/safeFileHeaders";
import { hasDotSegment } from "@/lib/uploads/keyPath";
import { PAPER_PHOTO_PREFIX } from "@/lib/purchasing/paperInvoiceCore";

const isLocalDev = process.env.R2_ACCOUNT_ID === "local-dev";


/**
 * Serve a file by its R2 storage key (admin-only).
 * Used when re-editing a mug layout to load the original source photos.
 */
export async function GET(request: NextRequest) {
  const user = await getBookkeepingSessionUser();
  if (!user || !(isAdmin(user.role) || isAccountant(user.role))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const key = request.nextUrl.searchParams.get("key");
  if (!key || hasDotSegment(key)) {
    return NextResponse.json({ error: "Invalid key" }, { status: 400 });
  }
  // The accountant sees bookkeeping files only: POS receipt photos (`receipts/<idno>/…`)
  // and paper supplier invoice photos (`paper-invoices/<idno>/…`).
  if (isAccountant(user.role) && !key.startsWith("receipts/") && !key.startsWith(PAPER_PHOTO_PREFIX)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const headers = new Headers({
    "Cache-Control": "private, max-age=3600, immutable",
  });
  applySafeFileHeaders(headers, { fileName: key, disposition: "inline", omitDisposition: true });

  if (isLocalDev) {
    const data = await readLocalFile(key);
    if (!data) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    headers.set("Content-Length", String(data.byteLength));
    return new NextResponse(new Uint8Array(data), { status: 200, headers });
  }

  try {
    const downloadUrl = await getPresignedDownloadUrl(key);
    const r2Res = await fetch(downloadUrl);
    if (!r2Res.ok || !r2Res.body) {
      return NextResponse.json({ error: "Storage error" }, { status: 502 });
    }
    const cl = r2Res.headers.get("content-length");
    if (cl) headers.set("Content-Length", cl);
    return new NextResponse(r2Res.body, { status: 200, headers });
  } catch (error) {
    console.error("GET /api/admin/file-by-key:", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
