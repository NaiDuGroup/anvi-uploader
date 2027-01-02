"use client";

import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import type { PreparedTile } from "@/lib/largeFormat/layoutTiles";
import { eyeletMarksTurn, eyeletSteps, lfEyeletMarkPoints } from "@/lib/largeFormat/lfEyeletMarks";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";

/**
 * Banners of the layout whose print says nothing about their eyelets or field:
 * ordered without hem (no white field), eyelets without a field to caption, or
 * eyelets that cannot be marked because the file lies the other way.
 */
export function BannerEyeletsPanel({
  lines,
  tiles,
  placements,
  turnedByTileId,
}: {
  lines: readonly WorkshopBoardLine[];
  tiles: readonly PreparedTile[];
  placements: ReadonlyArray<{ tileId: string; rotated: boolean }>;
  turnedByTileId: ReadonlyMap<string, boolean>;
}) {
  const { t, locale } = useLanguageStore();
  const wb = t.workshopBoard;
  const num = (s: string): string => (locale === "en" ? s : s.replace(/\./g, ","));
  const rotatedById = new Map(placements.map((p) => [p.tileId, p.rotated]));

  const rows = lines.flatMap((line) => {
    if (line.facts.kind !== "lf") return [];
    const mine = tiles.filter((tile) => tile.id.startsWith(`${line.orderLineId}::`));
    const marks = mine[0]?.eyeletMarks;
    const points = marks ? lfEyeletMarkPoints(marks) : null;
    const unmarked =
      !!marks &&
      (!points ||
        mine.some((tile) => {
          const turned = turnedByTileId.get(tile.id);
          const rotated = rotatedById.get(tile.id);
          return turned !== undefined && rotated !== undefined && eyeletMarksTurn(marks, turned, rotated) === null;
        }));
    const noFold = line.facts.data.noFold === true;
    if (!noFold && !unmarked && !(marks && mine[0]!.borderCm === 0)) return [];
    const step = marks && points ? eyeletSteps(points, marks) : null;
    const texts = [
      noFold ? wb.layoutNoHem : "",
      marks ? wb.layoutEyelets(marks.countPerPiece) : "",
      step?.horizontal ? wb.layoutEyeletStepH(num(step.horizontal)) : "",
      step?.vertical ? wb.layoutEyeletStepV(num(step.vertical)) : "",
    ].filter(Boolean);
    return [{ id: line.orderLineId, ref: formatOrderLineItemRef(line.orderNumber, line.lineIndex, line.totalLines), texts, unmarked }];
  });
  if (rows.length === 0) return null;

  return (
    <ul
      className="space-y-1 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-[12px] text-gray-700"
      data-testid="lf-layout-eyelets"
    >
      {rows.map((row) => (
        <li key={row.id} className="leading-snug">
          <span className="font-semibold">{row.ref}</span>
          {" · "}
          {row.texts.join(" · ")}
          {row.unmarked && <p className="font-medium text-amber-700">{wb.layoutEyeletsUnmarked}</p>}
        </li>
      ))}
    </ul>
  );
}
