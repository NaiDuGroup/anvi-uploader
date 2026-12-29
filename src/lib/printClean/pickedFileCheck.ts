/** Checks picked files in a worker, one after another. Nothing leaves the device. */
import { readRasterFileDpi } from "@/lib/files/readRasterDpi";
import { canCheckPicked, MAX_CHECK_PIXELS, type CheckAnswer, type CheckRequest, type PickedFileCheck } from "./uploadCheck";

const TIMEOUT_MS = 60_000;

/** Null where the browser cannot do it: the file then goes without a check. */
export function startCheckWorker(): Worker | null {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") return null;
  try {
    return new Worker(new URL("./uploadCheck.worker.ts", import.meta.url));
  } catch {
    return null;
  }
}

export async function checkRequest(file: File, keep: boolean): Promise<CheckRequest> {
  const phone = window.matchMedia("(pointer: coarse)").matches;
  return { type: "check", file, dpi: await readRasterFileDpi(file), maxPixels: MAX_CHECK_PIXELS[phone ? "phone" : "computer"], keep };
}

async function runCheck(file: File): Promise<PickedFileCheck | null> {
  const worker = startCheckWorker();
  if (!worker) return null;
  try {
    const request = await checkRequest(file, false);
    return await new Promise<PickedFileCheck | null>((resolve) => {
      const timer = window.setTimeout(() => resolve(null), TIMEOUT_MS);
      const done = (check: PickedFileCheck | null): void => {
        window.clearTimeout(timer);
        resolve(check);
      };
      worker.onmessage = (e: MessageEvent<CheckAnswer>) => done(e.data.type === "checked" ? e.data.check : null);
      worker.onerror = () => done(null);
      worker.postMessage(request);
    });
  } catch {
    return null;
  } finally {
    worker.terminate();
  }
}

interface Job {
  file: File;
  /** Notices still on the page that wait for it. */
  waiting: Set<(check: PickedFileCheck | null) => void>;
}

const results = new WeakMap<File, PickedFileCheck | null>();
const jobs = new Map<File, Job>();
let running = false;

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (let job = jobs.values().next().value; job; job = jobs.values().next().value) {
      // Removed from the order while it waited: not read at all.
      if (job.waiting.size > 0) {
        const check = await runCheck(job.file);
        results.set(job.file, check);
        jobs.delete(job.file);
        for (const tell of job.waiting) tell(check);
      } else {
        jobs.delete(job.file);
      }
    }
  } finally {
    running = false;
  }
}

/** `undefined` until the file was checked; null = it could not be. */
export function checkedPickedFile(file: File): PickedFileCheck | null | undefined {
  return results.get(file);
}

/** Queues the file; returns «no longer needed». `tell` comes once. */
export function watchPickedFile(file: File, tell: (check: PickedFileCheck | null) => void): () => void {
  if (results.has(file) || !canCheckPicked(file)) return () => {};
  const job: Job = jobs.get(file) ?? { file, waiting: new Set() };
  jobs.set(file, job);
  job.waiting.add(tell);
  void pump();
  return () => {
    job.waiting.delete(tell);
  };
}
