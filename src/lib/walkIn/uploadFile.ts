"use client";

import { ensureTurnstilePass, turnstileRejected } from "@/lib/turnstile/client";
import { UploadFailure, type StoredUpload } from "./uploadQueue";

/** No byte moved for so long: the connection is dead, though the browser has not noticed. */
const STALL_MS = 60_000;

/**
 * One try to store a file of the walk-in form: a new link (an old one expires),
 * then the file. Throws `UploadFailure`; the queue decides what is next.
 */
export async function uploadWalkInFile(file: File, { signal, onProgress }: { signal: AbortSignal; onProgress: (part: number) => void }): Promise<StoredUpload> {
  const type: string = file.type || "application/octet-stream";
  // Anti-bot check (no-op unless TURNSTILE_PROTECT_UPLOADER=1).
  await ensureTurnstilePass();
  const res = await fetch("/api/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, contentType: type, fileSize: file.size }),
    signal: eitherSignal(signal),
  });
  if (!res.ok) throw await linkFailure(res);
  const { uploadUrl, fileKey, contentType } = (await res.json()) as { uploadUrl: string; fileKey: string; contentType?: string };
  // The server may sign a safer type than the browser reported.
  await put(uploadUrl, file, contentType || type, signal, onProgress);
  return { fileName: file.name, fileUrl: fileKey };
}

/** The queue's signal, or the time a short request may take. */
function eitherSignal(signal: AbortSignal): AbortSignal {
  const c = new AbortController();
  const stop = (): void => c.abort();
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });
  setTimeout(stop, STALL_MS);
  return c.signal;
}

async function linkFailure(res: Response): Promise<UploadFailure> {
  if (res.status === 413) return new UploadFailure("tooLarge");
  if (res.status === 429) return new UploadFailure("limited", (Number(res.headers.get("Retry-After")) || 0) * 1000);
  const body = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
  if (res.status === 403 && (body?.code === "turnstile_failed" || body?.error === "turnstile_failed")) {
    turnstileRejected();
    return new UploadFailure("retry");
  }
  return new UploadFailure(res.status >= 500 || res.status === 408 ? "retry" : "refused");
}

function put(url: string, file: File, type: string, signal: AbortSignal, onProgress: (part: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout>;
    const alive = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => xhr.abort(), STALL_MS);
    };
    const stop = (): void => xhr.abort();
    const end = (ok: boolean): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      if (ok) resolve();
      // Whatever storage says, a new link is the cure: an expired one is a 403 there.
      else reject(new UploadFailure("retry"));
    };
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", type);
    xhr.upload.onprogress = (e) => {
      alive();
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => end(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => end(false);
    xhr.onabort = () => end(false);
    signal.addEventListener("abort", stop);
    alive();
    if (signal.aborted) return end(false);
    xhr.send(file);
  });
}
