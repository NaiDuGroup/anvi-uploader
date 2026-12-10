/**
 * One-off (2026-12): Design Studio designs / templates whose photos still sit
 * under the expiring `uploads/` prefix (180 days, R2 rule) get a permanent copy
 * under `designs/photos/…` (same bucket) and their `designs.doc` points at it —
 * the same thing `persistDesignPhotos` does on every save. Photos already gone
 * keep their old key (the editor shows them as missing, as before). The old
 * `uploads/` objects are not deleted. Soft-deleted designs are skipped.
 *
 * Default is a DRY RUN: it lists what it would copy and only reads storage
 * (HEAD) to tell present from missing photos. Nothing is written without --apply.
 *
 * Usage:
 *   npx tsx scripts/backfill-design-photos.ts                   # dry run, .env (local DB + local storage)
 *   npx tsx scripts/backfill-design-photos.ts --prod            # dry run against PROD_DATABASE_URL (.env.local)
 *                                                              #   + R2 credentials from .env.vercel.production
 *   npx tsx scripts/backfill-design-photos.ts --prod --apply    # copy + update the documents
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

  const { PrismaClient } = await import("@prisma/client");
  const { expiringDesignPhotoKeys, designPhotoKeyFor } = await import("../src/lib/design/designPhotos");
  const { persistDesignPhotos } = await import("../src/lib/design/designPhotosServer");
  const { getObjectMeta, isLocalObjectStorage } = await import("../src/lib/r2");
  const { readLocalFile } = await import("../src/lib/local-storage");
  const exists = async (key: string): Promise<boolean> =>
    isLocalObjectStorage() ? (await readLocalFile(key)) != null : (await getObjectMeta(key)) != null;

  const prisma = new PrismaClient();
  const totals = { designs: 0, withPhotos: 0, keys: 0, present: 0, alreadyCopied: 0, missing: 0, updated: 0 };
  try {
    const rows = await prisma.design.findMany({
      where: { deletedAt: null },
      select: { id: true, title: true, isTemplate: true, doc: true },
      orderBy: { createdAt: "asc" },
    });
    totals.designs = rows.length;
    for (const row of rows) {
      const doc = row.doc as { elements?: unknown } | null;
      const keys: string[] = expiringDesignPhotoKeys(doc as never);
      if (keys.length === 0) continue;
      totals.withPhotos++;
      totals.keys += keys.length;
      const label = `${row.id} ${row.isTemplate ? "[template] " : ""}«${row.title}»`;
      if (!apply) {
        for (const key of keys) {
          const copied = await exists(designPhotoKeyFor(key));
          const present = copied || (await exists(key));
          if (copied) totals.alreadyCopied++;
          else if (present) totals.present++;
          else totals.missing++;
          console.log(`${copied ? "copied " : present ? "would  " : "missing"} ${label} ${key}`);
        }
        continue;
      }
      const { doc: next, moves } = await persistDesignPhotos(doc as never);
      for (const m of moves) {
        if (m.status === "copied") totals.present++;
        else if (m.status === "reused") totals.alreadyCopied++;
        else totals.missing++;
        console.log(`${m.status.padEnd(7)} ${label} ${m.from}${m.to ? ` → ${m.to}` : ""}`);
      }
      if (next !== doc) {
        await prisma.design.update({ where: { id: row.id }, data: { doc: next as never } });
        totals.updated++;
      }
    }
    console.log(apply ? "APPLIED" : "DRY RUN (nothing written; add --apply)", totals);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
