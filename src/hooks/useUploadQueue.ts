"use client";

import { useEffect, useState } from "react";
import { UploadQueue } from "@/lib/walkIn/uploadQueue";
import { uploadWalkInFile } from "@/lib/walkIn/uploadFile";

/** The background upload of a form (`UploadQueue`) with the browser's network and clock; stopped when the form goes. */
export function useUploadQueue(): UploadQueue {
  const [queue] = useState(
    () =>
      new UploadQueue({
        upload: uploadWalkInFile,
        sleep: (ms, signal) =>
          new Promise((resolve) => {
            const end = (): void => {
              clearTimeout(timer);
              signal.removeEventListener("abort", end);
              resolve();
            };
            const timer = setTimeout(end, ms);
            signal.addEventListener("abort", end);
          }),
        now: () => Date.now(),
        online: () => navigator.onLine,
        whenOnline: (cb) => {
          window.addEventListener("online", cb);
          return () => window.removeEventListener("online", cb);
        },
      }),
  );
  useEffect(() => () => queue.dispose(), [queue]);
  return queue;
}
