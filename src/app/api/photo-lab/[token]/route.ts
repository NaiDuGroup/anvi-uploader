import { NextRequest, NextResponse } from "next/server";
import { readLocalFile } from "@/lib/local-storage";
import { prisma } from "@/lib/prisma";
import { getPresignedDownloadUrl, isLocalObjectStorage } from "@/lib/r2";

/**
 * The lab's download link: a random token, no login. Valid once the e-mail was
 * sent and until it expires; anything else is a plain 404, so a guessed token
 * learns nothing.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
  const gone = () =>
    new NextResponse("Linkul nu mai este valabil. Scrieți-ne și vă trimitem unul nou.", {
      status: 404,
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  if (!/^[\w-]{43}$/.test(token)) return gone();
  const s = await prisma.photoLabShipment.findUnique({
    where: { linkToken: token },
    select: { archiveKey: true, linkExpiresAt: true, emailAt: true, folderName: true },
  });
  if (!s?.archiveKey || !s.emailAt || !s.linkExpiresAt || s.linkExpiresAt <= new Date()) return gone();
  const contentDisposition = `attachment; filename="${s.folderName}.zip"`;
  if (isLocalObjectStorage()) {
    const bytes = await readLocalFile(s.archiveKey);
    if (!bytes) return gone();
    return new NextResponse(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "application/zip", "Content-Disposition": contentDisposition } });
  }
  const url = await getPresignedDownloadUrl(s.archiveKey, "uploads", { contentType: "application/zip", contentDisposition });
  return NextResponse.redirect(url, { status: 302, headers });
}
