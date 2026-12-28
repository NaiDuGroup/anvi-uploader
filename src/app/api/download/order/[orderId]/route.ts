import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getPresignedDownloadUrl } from "@/lib/r2";
import { readLocalFile } from "@/lib/local-storage";
import { orderZipPaths } from "@/lib/shop/photoLabZip";
import archiver from "archiver";
import { PassThrough } from "stream";

const isLocalDev = process.env.R2_ACCOUNT_ID === "local-dev";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { orderId } = await params;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { files: true, orderLines: { select: { id: true, shopLineData: true }, orderBy: { sortOrder: "asc" } } },
  });

  if (!order || order.deletedAt || order.files.length === 0) {
    return NextResponse.json({ error: "Order not found or has no files" }, { status: 404 });
  }

  const passthrough = new PassThrough();
  const archive = archiver("zip", { zlib: { level: 5 } });
  archive.pipe(passthrough);

  const orderLabel = `#${String(order.orderNumber).padStart(4, "0")}`;
  // Photos sorted into folders for the photo lab; all other files by their own names.
  const paths = orderZipPaths(order.files, order.orderLines);

  for (const [i, file] of order.files.entries()) {
    const name = `${orderLabel}/${paths[i]!}`;

    if (isLocalDev) {
      const localData = await readLocalFile(file.fileUrl);
      if (localData) {
        archive.append(localData, { name });
      } else {
        archive.append(Buffer.from(`[local-dev placeholder] ${file.fileName}\n`), { name });
      }
      continue;
    }

    try {
      const downloadUrl = await getPresignedDownloadUrl(file.fileUrl);
      const r2Response = await fetch(downloadUrl);
      if (!r2Response.ok || !r2Response.body) continue;

      const arrayBuffer = await r2Response.arrayBuffer();
      archive.append(Buffer.from(arrayBuffer), { name });
    } catch (err) {
      console.error(`Failed to add file ${file.fileName} to ZIP:`, err);
    }
  }

  archive.finalize();

  const readableStream = new ReadableStream({
    start(controller) {
      passthrough.on("data", (chunk: Buffer) => controller.enqueue(chunk));
      passthrough.on("end", () => controller.close());
      passthrough.on("error", (err) => controller.error(err));
    },
  });

  const zipFileName = `${orderLabel}.zip`;

  return new NextResponse(readableStream, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipFileName}"; filename*=UTF-8''${encodeURIComponent(zipFileName)}`,
    },
  });
}
