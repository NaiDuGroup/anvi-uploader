/**
 * Per-file copies of a line with several artworks that print different
 * amounts (a «Резка по контуру» run: A × 70, B × 40, D × 10) — shown on the
 * board card and in «Весь заказ» as «A.png ×70 · B.png ×40 · D.png ×10».
 * Null when the line has one file, or every file prints once («Пакет файлов»).
 */
export function lineFileCopiesSummary(
  files: readonly { fileName: string; copies: number }[],
): { fileName: string; copies: number }[] | null {
  if (files.length < 2) return null;
  if (!files.some((f) => f.copies > 1)) return null;
  return files.map((f) => ({ fileName: f.fileName, copies: f.copies }));
}

/** The summary as one line of text («A.png ×70 · B.png ×40»). */
export function lineFileCopiesText(files: readonly { fileName: string; copies: number }[]): string | null {
  const parts = lineFileCopiesSummary(files);
  return parts ? parts.map((f) => `${f.fileName} ×${f.copies}`).join(" · ") : null;
}
