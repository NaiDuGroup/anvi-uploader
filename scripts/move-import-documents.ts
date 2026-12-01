/**
 * One-off (2026-12-01): copy import documents that still exist in the main
 * («uploads», print-uploads) bucket under `imports/<id>/` to the catalog bucket
 * under `private/imports/<id>/` and point `import_documents.file_key` at the copy.
 * Documents whose file is already gone are left alone (the page shows
 * «файл утерян — загрузите заново»). The old objects are not deleted.
 *
 * Run only after the code that reads `private/imports/` from the catalog bucket is deployed.
 *
 * Usage (the catalog bucket must be named explicitly — `.env.vercel.production` has it empty):
 *   R2_CATALOG_BUCKET_NAME=anvi-catalog npx tsx scripts/move-import-documents.ts                  # dry run, .env
 *   R2_CATALOG_BUCKET_NAME=anvi-catalog npx tsx scripts/move-import-documents.ts --prod --apply   # DB = PROD_DATABASE_URL
 *     from .env.local, R2 credentials from .env.vercel.production
 */
import { readFileSync } from "node:fs";
import { config, parse } from "dotenv";

async function main(): Promise<void> {
  const argv: string[] = process.argv.slice(2);
  const apply: boolean = argv.includes("--apply");
  const prod: boolean = argv.includes("--prod");
  config({ path: ".env", quiet: true });
  if (prod) {
    const local: Record<string, string> = parse(readFileSync(".env.local"));
    if (!local.PROD_DATABASE_URL) throw new Error("PROD_DATABASE_URL is missing in .env.local");
    process.env.DATABASE_URL = local.PROD_DATABASE_URL;
    const vercel: Record<string, string> = parse(readFileSync(".env.vercel.production"));
    for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME"]) {
      if (!vercel[k]) throw new Error(`${k} is missing in .env.vercel.production`);
      process.env[k] = vercel[k];
    }
  }
  if (!process.env.R2_CATALOG_BUCKET_NAME) throw new Error("Set R2_CATALOG_BUCKET_NAME (the live catalog bucket)");

  const { PrismaClient } = await import("@prisma/client");
  const { importDocumentBucket, moveLegacyImportDocument } = await import("../src/lib/imports/importStorage");
  const prisma = new PrismaClient();
  try {
    const docs = await prisma.importDocument.findMany({ orderBy: { createdAt: "asc" } });
    for (const d of docs) {
      if (importDocumentBucket(d.fileKey) === "catalog") {
        console.log(`ok      ${d.fileKey}`);
        continue;
      }
      if (!apply) {
        console.log(`would   ${d.fileKey}`);
        continue;
      }
      const newKey: string | null = await moveLegacyImportDocument(d.importId, d);
      if (!newKey) {
        console.log(`missing ${d.fileKey}`);
        continue;
      }
      await prisma.importDocument.update({ where: { id: d.id }, data: { fileKey: newKey } });
      console.log(`moved   ${d.fileKey} → ${process.env.R2_CATALOG_BUCKET_NAME}/${newKey}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
