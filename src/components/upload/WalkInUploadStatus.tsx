"use client";

import { CheckCircle, RotateCw } from "lucide-react";
import { useEffect, useSyncExternalStore, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import type { UploadQueue, UploadSnapshot } from "@/lib/walkIn/uploadQueue";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** Names listed of the files that did not load. */
const LISTED = 5;

const useUploads = (queue: UploadQueue): UploadSnapshot => useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);

/** How far the upload of the form's files is, and what to do about those that did not load. */
export function WalkInUploadStatus({ queue, photosOnly }: { queue: UploadQueue; photosOnly: boolean }): ReactElement | null {
  const { t } = useLanguageStore();
  const u = t.walkInPrint.uploading;
  const { total, done, progress, failed, busy, waiting } = useUploads(queue);
  if (total === 0) return null;
  const names = (kinds: readonly string[]): string[] => failed.filter((f) => kinds.includes(f.kind)).map((f) => f.name);
  const notLoaded = names(["retry", "limited", "refused"]);
  const tooLarge = names(["tooLarge"]);
  const unprepared = names(["prepare"]);
  const listed = (all: readonly string[]): string => [all.slice(0, LISTED).join(", "), all.length > LISTED ? u.more(all.length - LISTED) : ""].filter(Boolean).join(" ");
  const box = "break-words rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700";
  return (
    <div className="space-y-2">
      {busy ? (
        <div className="space-y-1.5" data-testid="upload-progress">
          <p className="text-sm tabular-nums text-gray-700">{u.progress(done, total, photosOnly)}</p>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={u.progress(done, total, photosOnly)} className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
            <div className="h-full rounded-full bg-gold transition-all duration-300" style={{ width: `${progress * 100}%` }} />
          </div>
          {waiting && (
            <p role="status" className="text-xs leading-relaxed text-amber-700" data-testid="upload-waiting">
              {waiting.why === "offline" ? u.offline : u.limit}
            </p>
          )}
        </div>
      ) : failed.length === 0 && done === total ? (
        <p className="flex items-center gap-1.5 text-sm text-gray-600" data-testid="upload-all-loaded">
          <CheckCircle className="h-4 w-4 shrink-0 text-green-500" /> {u.ready(total, photosOnly)}
        </p>
      ) : null}
      {tooLarge.length > 0 && (
        <p role="alert" className={box} data-testid="upload-too-large">
          {t.upload.errorFileTooLarge} {listed(tooLarge)}
        </p>
      )}
      {unprepared.length > 0 && (
        <p role="alert" className={box} data-testid="upload-prepare-error">
          {t.photoCrop.prepareFailed(listed(unprepared))}
        </p>
      )}
      {!busy && notLoaded.length > 0 && (
        <div role="alert" className={box} data-testid="upload-not-loaded">
          <p className="font-medium">{u.notLoaded(notLoaded.length, total)}</p>
          <p className="mt-1">{listed(notLoaded)}</p>
          <p className="mt-1" data-testid="upload-not-loaded-hint">{done > 0 ? `${u.othersStored} ${u.notLoadedHint}` : u.notLoadedHint}</p>
        </div>
      )}
      {!busy && failed.length > 0 && (
        <Button type="button" variant="outline" className="h-10 w-full" onClick={() => queue.retry()} data-testid="upload-retry">
          <RotateCw className="h-4 w-4" /> {u.retry}
        </Button>
      )}
    </div>
  );
}

/** The browser asks before the page is left while files are on their way or the order is being sent. */
export function LeaveWarning({ queue, sending }: { queue: UploadQueue; sending: boolean }): null {
  const { busy } = useUploads(queue);
  const on: boolean = busy || sending;
  useEffect(() => {
    if (!on) return;
    const ask = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [on]);
  return null;
}
