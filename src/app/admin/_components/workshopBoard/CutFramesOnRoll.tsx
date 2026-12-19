"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GroupTilePackPlacement } from "@/lib/largeFormat/groupTilePack";
import type { PreparedTile } from "@/lib/largeFormat/layoutTiles";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import type { TranslationDictionary } from "@/lib/i18n/types";

/**
 * «Резка по контуру» on the family roll layout («Собрать макет»): the ticked
 * cut lines are planned on cut frames (server plan, the same one the PDFs
 * use) and every frame becomes ONE tile of the roll layout — 370 mm × its
 * length, either way round as packing prefers. The roll PDF embeds each
 * frame's PRINT pdf; the CUT files stay per frame («Файлы реза»).
 */

type CutT = TranslationDictionary["workshopBoard"]["cutLayout"];

const CUT_FRAME_URL = "/api/workshop-board/cut-frame-pdf";
/** Tile id prefix of a cut frame on the roll layout. */
export const CUT_FRAME_TILE_PREFIX = "cutframe::";

export interface CutFrameOnRoll {
  index: number;
  label: string;
  lengthMm: number;
  orderNumber: number;
  /** Every order on the frame, in frame order. */
  orderNumbers: number[];
  /** Order lines with pieces on the frame (a downloaded roll layout moves them to «Печатается»). */
  orderLineIds: string[];
}

export interface CutFramesPlanState {
  /** Ticked cut lines the plan is for («,»-joined ids). */
  key: string;
  frameWidthMm: number;
  frameLengthMm: number;
  frames: CutFrameOnRoll[];
}

export function isCutLine(line: WorkshopBoardLine): boolean {
  return line.facts.kind === "lf" && !!line.facts.data.contourCut;
}

export async function postCutFrame<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(CUT_FRAME_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  // `message`: the server's Russian text (missing file, too many frames).
  if (!res.ok || !data) throw new Error(data?.message ?? data?.error ?? `HTTP ${res.status}`);
  return data;
}

export function clickDownload(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Cut frames of the ticked cut lines, as roll layout tiles. */
export function useCutFrameTiles(
  lines: readonly WorkshopBoardLine[],
  orderColorMap: ReadonlyMap<number, number>,
  c: CutT,
): {
  cutLineIds: string[];
  plan: CutFramesPlanState | null;
  ready: boolean;
  error: string | null;
  tiles: PreparedTile[];
} {
  const cutLineIds = useMemo(() => lines.filter(isCutLine).map((l) => l.orderLineId), [lines]);
  const key = cutLineIds.join(",");
  const [plan, setPlan] = useState<CutFramesPlanState | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    postCutFrame<{
      frameWidthMm: number;
      frameLengthMm: number;
      frames: Array<{
        index: number;
        label: string;
        lengthMm: number;
        groups: Array<{ orderNumber: number }>;
        placements: Array<{ orderLineId: string }>;
      }>;
    }>({ kind: "plan", orderLineIds: key.split(",") })
      .then((p) => {
        if (!alive) return;
        setPlan({
          key,
          frameWidthMm: p.frameWidthMm,
          frameLengthMm: p.frameLengthMm,
          frames: p.frames.map((f) => ({
            index: f.index,
            label: f.label,
            lengthMm: f.lengthMm,
            orderNumber: f.groups[0]?.orderNumber ?? 0,
            orderNumbers: [...new Set(f.groups.map((g) => g.orderNumber))],
            orderLineIds: [...new Set((f.placements ?? []).map((p) => p.orderLineId))],
          })),
        });
      })
      .catch((e: unknown) => {
        if (alive) setError({ key, message: e instanceof Error ? e.message : c.errPlan });
      });
    return () => {
      alive = false;
    };
  }, [key, c]);

  const current = key && plan?.key === key ? plan : null;
  const tiles = useMemo<PreparedTile[]>(
    () =>
      current
        ? current.frames.map((f) => ({
            id: `${CUT_FRAME_TILE_PREFIX}${f.index}`,
            label: c.frameTileLabel(f.label, current.frameWidthMm, f.lengthMm),
            widthCm: current.frameWidthMm / 10,
            heightCm: f.lengthMm / 10,
            allowRotate: true,
            // Frames lie on the roll in their number order (1…N).
            sequence: { key: CUT_FRAME_TILE_PREFIX, index: f.index },
            colorIdx: orderColorMap.get(f.orderNumber) ?? 0,
            borderCm: 0,
            galleryWrapCm: 0,
          }))
        : [],
    [current, orderColorMap, c],
  );
  return {
    cutLineIds,
    plan: current,
    ready: !key || current !== null,
    error: error && error.key === key ? error.message : null,
    tiles,
  };
}

/** «Файлы реза»: one CUT pdf per frame, with how the frame lies on the roll. */
export function CutFilesPanel({
  plan,
  cutLineIds,
  placements,
  c,
}: {
  plan: CutFramesPlanState;
  cutLineIds: readonly string[];
  placements: readonly GroupTilePackPlacement[];
  c: CutT;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rotatedById = useMemo(() => new Map(placements.map((p) => [p.tileId, p.rotated])), [placements]);

  async function downloadCut(frameIndex: number): Promise<void> {
    const { downloadUrl } = await postCutFrame<{ downloadUrl: string }>({
      kind: "cut",
      orderLineIds: cutLineIds,
      frameLengthMm: plan.frameLengthMm,
      frameIndex,
    });
    clickDownload(downloadUrl);
  }

  async function run(id: string, frames: readonly number[]): Promise<void> {
    setBusy(id);
    setError(null);
    try {
      for (const i of frames) {
        await downloadCut(i);
        if (frames.length > 1) await new Promise((r) => setTimeout(r, 400));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : c.errBuild);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3" data-testid="lf-layout-cut-files">
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-700">
          <Scissors className="h-3.5 w-3.5" aria-hidden />
          {c.cutFilesTitle(plan.frames.length)}
        </span>
        {plan.frames.length > 1 && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("all", plan.frames.map((f) => f.index))}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-sky-700 hover:bg-sky-100 disabled:opacity-40"
          >
            {busy === "all" ? <Loader2 className="inline h-3 w-3 animate-spin" aria-hidden /> : null} {c.downloadAllCut}
          </button>
        )}
      </div>
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {plan.frames.map((f) => {
          const turned = rotatedById.get(`${CUT_FRAME_TILE_PREFIX}${f.index}`) === true;
          return (
            <li key={f.index} className="flex items-start gap-2 rounded-lg bg-white px-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-gray-800">
                  {f.label} <span className="font-normal tabular-nums text-gray-500">{c.frameSize(plan.frameWidthMm, f.lengthMm)}</span>
                </p>
                {f.orderNumbers.length > 0 && (
                  <p className="text-[10px] text-gray-600" data-testid="lf-layout-cut-frame-orders">
                    {c.frameOrders(f.orderNumbers.map((n) => `#${n}`).join(", "))}
                  </p>
                )}
                <p className={turned ? "text-[10px] font-medium text-amber-700" : "text-[10px] text-gray-500"}>
                  {turned ? c.cutFileTurned : c.cutFileAsIs}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                type="button"
                className="h-6 shrink-0 px-1.5 text-[11px]"
                disabled={busy !== null}
                onClick={() => void run(`f${f.index}`, [f.index])}
              >
                {busy === `f${f.index}` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Download className="h-3 w-3" aria-hidden />}
                {c.cut}
              </Button>
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
