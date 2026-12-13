import { BUSINESS_CARD_BACK_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { dtfZoneIdFromPaperType } from "@/lib/dtf/dtfConstants";
import { naturalCompare } from "@/lib/largeFormat/lfCutFrames";
import { sublimationSideFromPaperType } from "@/lib/sublimation/sublimationConstants";
import { uvZoneIdFromPaperType } from "@/lib/uv/uvConstants";

interface SortableFile {
  id: string;
  fileName: string;
  paperType: string | null;
  orderLineId: string | null;
}

interface SortableLine {
  id: string;
  dtfLineData: unknown;
  uvLineData: unknown;
}

function zoneIds(lineData: unknown): unknown[] {
  const zones = (lineData as { zones?: unknown } | null)?.zones;
  return Array.isArray(zones) ? zones.map((z) => (z as { id?: unknown } | null)?.id) : [];
}

/**
 * Fixed file order for the board and «Весь заказ»: first by print place, as the
 * card lists it (DTF/UV zones, card and pillow front before back), then by name («2.png»
 * before «10.png»), the same as the cut frames. Without it Postgres returns
 * rows in any order, and a file moves after its row is updated (its size is
 * stored on first view). Files have no upload date; equal names fall back to the id.
 */
export function sortBoardFiles<T extends SortableFile>(files: readonly T[], lines: readonly SortableLine[]): T[] {
  const zonesByLine = new Map(lines.map((l) => [l.id, [...zoneIds(l.dtfLineData), ...zoneIds(l.uvLineData)]]));
  const place = (f: T): number => {
    if (f.paperType === BUSINESS_CARD_BACK_PAPER_TYPE || sublimationSideFromPaperType(f.paperType) === "back") return 1;
    const zoneId = dtfZoneIdFromPaperType(f.paperType) ?? uvZoneIdFromPaperType(f.paperType);
    if (!zoneId) return 0;
    const zones = zonesByLine.get(f.orderLineId ?? "") ?? [];
    const index = zones.indexOf(zoneId);
    return index === -1 ? zones.length : index;
  };
  return [...files].sort(
    (a, b) => place(a) - place(b) || naturalCompare(a.fileName, b.fileName) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
