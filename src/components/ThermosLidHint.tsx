"use client";

import { thermosLidText } from "@/lib/files/fileMetaFormat";
import { useFileMeta } from "@/lib/files/useFileMeta";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

/**
 * «Крышка слева» / «Верх файла — к крышке» for a file printed on a thermos,
 * whoever made it; nothing for other files. A line of its own that wraps: the
 * workshop must see it in the narrowest column. The facts are the ones
 * `FileMetaLine` already asked for (one request per page, no extra query).
 */
export function ThermosLidHint({
  fileId,
  link = false,
  thermos = false,
  fileName,
  className,
}: {
  fileId: string;
  /** A link, not a stored file: never measured. */
  link?: boolean;
  /** The line is known to be a thermos (links; stored files say it themselves). */
  thermos?: boolean;
  /** Named, where the file itself is not listed. */
  fileName?: string;
  className?: string;
}) {
  const { t } = useLanguageStore();
  const meta = useFileMeta(link ? null : fileId);
  if (link ? !thermos : !meta?.thermos) return null;
  const text = thermosLidText(meta, t.fileMeta);
  if (!text) return null;
  return (
    <span
      data-testid="thermos-lid-hint"
      className={cn("block w-fit max-w-full rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold leading-snug text-indigo-900 [overflow-wrap:anywhere]", className)}
    >
      {fileName ? `${fileName}: ${text}` : text}
    </span>
  );
}
