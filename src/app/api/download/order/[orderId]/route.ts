import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getPresignedDownloadUrl } from "@/lib/r2";
import { readLocalFile } from "@/lib/local-storage";
import { orderZipPaths, POLAROID_ORIGINALS_FOLDER, polaroidFiles } from "@/lib/shop/photoLabZip";
import { PolaroidSheets } from "@/lib/shop/polaroidSheet";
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
  // Polaroids go to the lab two on a 15×10 sheet, one set of sheets per folder.
  const polaroids = polaroidFiles(order.files, order.orderLines);
  const sheets = new Map<string, PolaroidSheets>();

  /** A file's bytes: a polaroid also onto its sheet; one that cannot be opened goes as any other photo. */
  const add = async (i: number, data: Buffer): Promise<void> => {
    const file = order.files[i]!;
    const polaroid = polaroids[i];
    let path = paths[i]!;
    if (polaroid) {
      const set = sheets.get(polaroid.folder) ?? new PolaroidSheets(polaroid.folder, (p, jpeg) => archive.append(jpeg, { name: `${orderLabel}/${p}` }));
      sheets.set(polaroid.folder, set);
      try {
        await set.add(data, polaroid.look, file.copies);
        path = `${POLAROID_ORIGINALS_FOLDER}/${path.replace(/\//g, "_")}`;
      } catch (err) {
        console.error(`No polaroid sheet for ${file.id}:`, err);
      }
    }
    archive.append(data, { name: `${orderLabel}/${path}` });
  };

  for (const [i, file] of order.files.entries()) {
    const name = `${orderLabel}/${paths[i]!}`;

    if (isLocalDev) {
      const localData = await readLocalFile(file.fileUrl);
      if (localData) {
        await add(i, localData);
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
      await add(i, Buffer.from(arrayBuffer));
    } catch (err) {
      console.error(`Failed to add file ${file.fileName} to ZIP:`, err);
    }
  }

  for (const set of sheets.values()) await set.finish();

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
