import type { BoardSectionKey, WorkshopBoardData, WorkshopBoardSection } from "./types";

/** One section of the board as it is now, without the page's filters; null when it has no lines. Throws when the board cannot be read. */
export async function fetchBoardSection(key: BoardSectionKey): Promise<WorkshopBoardSection | null> {
  const res = await fetch("/api/orders/workshop-board", { credentials: "include", cache: "no-store" });
  if (!res.ok) throw new Error(`Board reload failed: HTTP ${res.status}`);
  const data = (await res.json()) as WorkshopBoardData;
  return data.sections.find((s) => s.key === key) ?? null;
}
