import { PassThrough } from "node:stream";
import archiver from "archiver";
import { PolaroidSheets } from "@/lib/shop/polaroidSheet";
import { LabFileNamer, planLabLine, type LabBlock, type LabFilePlan, type LabLineRow } from "./labFiles";
import { NotConvertibleError, toLabJpeg } from "./labJpeg";

/**
 * The ZIP of one shipment, written while it is made: one picture in memory at a
 * time (plus the few read ahead), so hundreds of MB fit in the function. The
 * photos are JPGs already, so the ZIP does not compress them again.
 *
 * A file that cannot be read or converted never disappears silently: the
 * archive is not finished, every bad file of the shipment is found in the same
 * run, and the caller builds again without the lines they belong to.
 */

export interface ArchiveLine extends LabLineRow {
  id: string;
  orderNumber: number;
}

export type ReadPhoto = (key: string) => Promise<Buffer | null>;
/** Stores the bytes as they come; resolves with their count. */
export type StoreArchive = (bytes: AsyncIterable<Uint8Array>) => Promise<number>;

export class ArchiveTimeError extends Error {}
export class ArchiveTooBigError extends Error {}

/** ZIP without the 64-bit extension: every program opens it, Windows included. */
export const MAX_ARCHIVE_BYTES = 3_500_000_000;
export const MAX_ARCHIVE_FILES = 60_000;
/** Pictures read ahead of the ZIP. */
const READ_AHEAD = 4;

export type ArchiveResult =
  | { ok: true; bytes: number; files: number }
  | { ok: false; blocks: Map<string, LabBlock[]> };

export async function buildLabArchive(params: {
  root: string;
  /** Lines of one order next to each other. */
  lines: readonly ArchiveLine[];
  read: ReadPhoto;
  store: StoreArchive;
  /** Stop with {@link ArchiveTimeError} after this instant (ms). */
  deadline: number;
}): Promise<ArchiveResult> {
  const blocks = new Map<string, LabBlock[]>();
  const refuse = (lineId: string, code: LabBlock["code"], fileName: string): void => {
    const list = blocks.get(lineId) ?? [];
    const same = list.find((b) => b.code === code);
    if (same) same.fileNames.push(fileName);
    else list.push({ code, fileNames: [fileName] });
    blocks.set(lineId, list);
  };

  const jobs: { line: ArchiveLine; plan: LabFilePlan }[] = [];
  for (const line of params.lines) {
    const plan = planLabLine(line);
    if (plan.blocks.length > 0) blocks.set(line.id, plan.blocks);
    for (const file of plan.files) jobs.push({ line, plan: file });
  }

  const zip = archiver("zip", { store: true });
  const out = new PassThrough({ highWaterMark: 1024 * 1024 });
  zip.on("error", (e) => out.destroy(e));
  zip.pipe(out);
  const stored = params.store(out);
  // A failed upload must stop the loop below, not wait at its end.
  let storeError: unknown = null;
  stored.catch((e: unknown) => {
    storeError = e ?? new Error("store failed");
    out.destroy();
  });

  const namer = new LabFileNamer(params.root);
  let files = 0;
  let bytes = 0;
  const append = async (paths: readonly string[], jpeg: Buffer): Promise<void> => {
    if (blocks.size > 0) return;
    for (const name of paths) {
      files += 1;
      bytes += jpeg.length + 400;
      if (files > MAX_ARCHIVE_FILES || bytes > MAX_ARCHIVE_BYTES) throw new ArchiveTooBigError("archive too big");
      await new Promise<void>((resolve, reject) => {
        const done = (e?: unknown): void => {
          zip.off("entry", onEntry);
          out.off("close", onClose);
          if (e) reject(e);
          else resolve();
        };
        const onEntry = (): void => done();
        const onClose = (): void => done(storeError ?? new Error("archive stream closed"));
        zip.once("entry", onEntry);
        out.once("close", onClose);
        zip.append(jpeg, { name });
      });
    }
  };

  const load = async (plan: LabFilePlan): Promise<{ jpeg: Buffer } | { bad: "file_missing" | "not_convertible" }> => {
    const raw = await params.read(plan.file.fileUrl);
    if (!raw) return { bad: "file_missing" };
    try {
      return { jpeg: await toLabJpeg(raw) };
    } catch (e) {
      if (e instanceof NotConvertibleError) return { bad: "not_convertible" };
      throw e;
    }
  };

  try {
    /** Polaroid sheets of the current order, one set per folder. */
    let sheets = new Map<string, PolaroidSheets>();
    let sheetQueue: { paths: string[]; jpeg: Buffer }[] = [];
    const flush = async (): Promise<void> => {
      const ready = sheetQueue;
      sheetQueue = [];
      for (const s of ready) await append(s.paths, s.jpeg);
    };
    const ahead: ReturnType<typeof load>[] = [];
    for (let i = 0; i < jobs.length; i++) {
      if (Date.now() > params.deadline) throw new ArchiveTimeError("out of time");
      if (storeError) throw storeError;
      for (let k = i + ahead.length; k < Math.min(jobs.length, i + READ_AHEAD); k++) {
        const next = load(jobs[k]!.plan);
        next.catch(() => {});
        ahead.push(next);
      }
      const { line, plan } = jobs[i]!;
      const got = await ahead.shift()!;
      if ("bad" in got) {
        refuse(line.id, got.bad, plan.file.fileName);
      } else if (!plan.polaroid) {
        await append(namer.paths(plan.folder, line.orderNumber, plan.file.copies), got.jpeg);
      } else if (blocks.size === 0) {
        let set = sheets.get(plan.folder);
        if (!set) {
          set = new PolaroidSheets(plan.folder, (_path, jpeg, copies) => {
            sheetQueue.push({ paths: namer.paths(plan.folder, line.orderNumber, copies), jpeg });
          });
          sheets.set(plan.folder, set);
        }
        await set.add(got.jpeg, plan.polaroid, plan.file.copies);
        await flush();
      }
      // The odd polaroid of an order gets its own sheet: two customers never share one.
      if (jobs[i + 1]?.line.orderNumber !== line.orderNumber) {
        for (const set of sheets.values()) await set.finish();
        sheets = new Map();
        await flush();
      }
    }
    if (blocks.size > 0) {
      zip.abort();
      out.destroy(new Error("archive abandoned"));
      await stored.catch(() => {});
      return { ok: false, blocks };
    }
    await zip.finalize();
    return { ok: true, bytes: await stored, files };
  } catch (e) {
    zip.abort();
    out.destroy(e instanceof Error ? e : new Error(String(e)));
    await stored.catch(() => {});
    throw storeError ?? e;
  }
}

