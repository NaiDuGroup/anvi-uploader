"use client";

import { fileMetaWarns, formatFileMeta, isThermosLayoutFile } from "@/lib/files/fileMetaFormat";
import { useFileMeta } from "@/lib/files/useFileMeta";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** «21×29,7 см · 300 dpi · 2480×3508 px · 4,1 МБ» under an uploaded file; nothing while loading. */
export function FileMetaLine({
  fileId,
  fileName,
  className,
  tone = "light",
  hideMissing = false,
  endpoint,
}: {
  fileId: string;
  /** Adds which end is the lid for a thermos print. */
  fileName?: string | null;
  className?: string;
  /** "dark" for dark headers (file viewer). */
  tone?: "light" | "dark";
  /** Where a «file deleted» badge is already shown. */
  hideMissing?: boolean;
  /** Meta endpoint; defaults to the staff one. The cabinet passes its own. */
  endpoint?: string;
}) {
  const { t, locale } = useLanguageStore();
  const meta = useFileMeta(fileId, endpoint);
  if (!meta || (hideMissing && meta.metaStatus === "missing")) return null;
  const facts = formatFileMeta(meta, t.fileMeta, locale);
  if (!facts) return null;
  // First: the rest of the line may be cut off.
  const text = isThermosLayoutFile(fileName) ? `${t.fileMeta.lidLeft} · ${facts}` : facts;
  const warn = fileMetaWarns(meta, t.fileMeta, locale);
  return (
    <span
      className={`${warn ? (tone === "dark" ? "text-amber-300" : "text-amber-700") : tone === "dark" ? "text-gray-300" : "text-gray-500"} tabular-nums ${className ?? ""}`}
      title={text}
    >
      {text}
    </span>
  );
}
