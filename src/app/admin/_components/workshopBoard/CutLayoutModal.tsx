"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, RefreshCw, Scissors, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { analyticContourPath, pathToSvgD, placePath } from "@/lib/largeFormat/contourGeometry";
import { framesWordRu } from "@/lib/largeFormat/lfContourCut";
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import { heldForLayoutCount, lfPlannerLines } from "@/lib/workshopBoard/productionPick";
import type { WorkshopBoardGroup } from "@/lib/workshopBoard/types";

const CUT_FRAME_URL = "/api/workshop-board/cut-frame-pdf";
const FRAME_LENGTH_MIN_MM = 200;
const FRAME_LENGTH_MAX_MM = 5000;

interface PlanLine {
  id: string;
  orderNumber: number;
  widthMm: number;
  heightMm: number;
  cut: LfContourCutInput;
}

interface PlanFrame {
  index: number;
  label: string;
  groups: Array<{ orderNumber: number; xMm: number; yMm: number; widthMm: number; heightMm: number }>;
  placements: Array<{ orderLineId: string; xMm: number; yMm: number; widthMm: number; heightMm: number; rotated: boolean }>;
}

interface CutPlan {
  frameWidthMm: number;
  frameLengthMm: number;
  keepOutMm: number;
  unplacedCount: number;
  lines: PlanLine[];
  frames: PlanFrame[];
}

async function postCutFrame<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(CUT_FRAME_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(cutErrorRu(data?.error));
  return data;
}

function cutErrorRu(code: string | undefined): string {
  switch (code) {
    case "line_needs_layout":
      return "Одна из позиций ждёт новый макет — уберите её из раскладки.";
    case "line_not_contour_cut":
      return "В раскладке резки только позиции с резкой по контуру.";
    case "line_not_found":
      return "Позиция не найдена — обновите доску.";
    case "frame_not_found":
      return "Рамка не найдена — пересчитайте раскладку.";
    default:
      return code && code.length < 200 ? `Не удалось собрать файл: ${code}` : "Не удалось собрать файл.";
  }
}

function clickDownload(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** SVG preview of one frame: keep-out, marks, order boxes and the cut contours. */
function FramePreview({ plan, frame, lines }: { plan: CutPlan; frame: PlanFrame; lines: Map<string, PlanLine> }) {
  const W = plan.frameWidthMm;
  const H = plan.frameLengthMm;
  const k = plan.keepOutMm;
  const d = useMemo(() => {
    const parts: string[] = [];
    for (const p of frame.placements) {
      const line = lines.get(p.orderLineId);
      if (!line) continue;
      const local = analyticContourPath(line.widthMm, line.heightMm, line.cut, "cut");
      parts.push(pathToSvgD(placePath(local, { xMm: p.xMm, yMm: p.yMm, rotated: p.rotated, artworkHeightMm: line.heightMm })));
    }
    return parts.join("");
  }, [frame, lines]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Рамка ${frame.label}`}>
      <rect x={0} y={0} width={W} height={H} fill="#fff" stroke="#9ca3af" strokeWidth={1} />
      <rect x={k} y={k} width={W - 2 * k} height={H - 2 * k} fill="none" stroke="#e5e7eb" strokeWidth={1} strokeDasharray="6 4" />
      {[
        [10, 10],
        [W - 10, 10],
        [10, H - 10],
        [W - 10, H - 10],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x! - 4.5} y={y! - 4.5} width={9} height={9} fill="#ffff00" />
          <circle cx={x} cy={y} r={2.5} fill="#1d1d1b" />
        </g>
      ))}
      {frame.groups.map((g, i) => (
        <g key={i}>
          <rect x={g.xMm} y={g.yMm} width={g.widthMm} height={g.heightMm} fill="none" stroke="#9ca3af" strokeWidth={0.8} />
          <text x={g.xMm} y={Math.max(8, g.yMm - 1.5)} fontSize={9} fill="#374151">
            #{g.orderNumber}
          </text>
        </g>
      ))}
      <path d={d} fill="#fde2e4" stroke="#e30613" strokeWidth={1} />
      <text x={W / 2} y={H - 8} fontSize={10} textAnchor="middle" fontWeight={700} fill="#111827">
        {frame.label}
      </text>
    </svg>
  );
}

/**
 * «Раскладка резки»: ORACAL MATT / GLOSS stickers with contour cut on 370 mm
 * frames for the Purcell (CameraCut). The plan comes from the server (the
 * same one the PDFs use); every frame gives a PRINT and a CUT pdf.
 */
export function CutLayoutModal({ group, onClose }: { group: WorkshopBoardGroup; onClose: () => void }) {
  useBodyScrollLock(true);
  const lines = useMemo(() => lfPlannerLines(group.lines).filter((l) => l.facts.kind === "lf" && l.facts.data.contourCut), [group.lines]);
  const held = heldForLayoutCount(group.lines);
  const lineIds = useMemo(() => lines.map((l) => l.orderLineId), [lines]);

  const [plan, setPlan] = useState<CutPlan | null>(null);
  const [lengthText, setLengthText] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const lengthMm = Number.parseInt(lengthText, 10);
  const lengthInvalid =
    lengthText.trim() !== "" && (!Number.isFinite(lengthMm) || lengthMm < FRAME_LENGTH_MIN_MM || lengthMm > FRAME_LENGTH_MAX_MM);
  const dirty = plan !== null && lengthText.trim() !== "" && !lengthInvalid && lengthMm !== plan.frameLengthMm;

  const loadPlan = useCallback(
    async (frameLengthMm?: number) => {
      if (lineIds.length === 0) return;
      setLoading(true);
      setError(null);
      try {
        const p = await postCutFrame<CutPlan>({ kind: "plan", orderLineIds: lineIds, ...(frameLengthMm ? { frameLengthMm } : {}) });
        setPlan(p);
        setLengthText(String(p.frameLengthMm));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось рассчитать раскладку.");
      } finally {
        setLoading(false);
      }
    },
    [lineIds],
  );

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  const lineMap = useMemo(() => new Map((plan?.lines ?? []).map((l) => [l.id, l])), [plan]);
  const pieces = plan?.frames.reduce((s, f) => s + f.placements.length, 0) ?? 0;

  async function downloadOne(frameIndex: number, kind: "print" | "cut"): Promise<void> {
    if (!plan) return;
    const { downloadUrl } = await postCutFrame<{ downloadUrl: string }>({
      kind,
      orderLineIds: lineIds,
      frameLengthMm: plan.frameLengthMm,
      frameIndex,
    });
    clickDownload(downloadUrl);
  }

  async function onDownload(frameIndex: number, kind: "print" | "cut"): Promise<void> {
    setBusy(`${frameIndex}:${kind}`);
    setError(null);
    try {
      await downloadOne(frameIndex, kind);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось собрать файл.");
    } finally {
      setBusy(null);
    }
  }

  async function onDownloadAll(): Promise<void> {
    if (!plan) return;
    const jobs = plan.frames.flatMap((f) => [
      [f.index, "print"],
      [f.index, "cut"],
    ]) as Array<[number, "print" | "cut"]>;
    setBusy("all");
    setError(null);
    setProgress({ done: 0, total: jobs.length });
    try {
      for (let i = 0; i < jobs.length; i++) {
        const [idx, kind] = jobs[i]!;
        await downloadOne(idx, kind);
        setProgress({ done: i + 1, total: jobs.length });
        // Let the browser start the download before the next one.
        await new Promise((r) => setTimeout(r, 400));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось собрать файл.");
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const title = "Раскладка резки";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-xl sm:pb-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="cut-layout-modal"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
              <Scissors className="h-4 w-4" aria-hidden />
              {title} · {group.label}
            </h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              {plan
                ? `${plan.frames.length} ${framesWordRu(plan.frames.length)} ${plan.frameWidthMm}×${plan.frameLengthMm} мм · ${pieces} шт. · печать ${
                    Math.round(plan.frames.length * plan.frameWidthMm) / 1000
                  } м`
                : `${lines.length} поз.`}
            </p>
            <p className="mt-0.5 text-[11px] text-gray-500">
              Поля 20 мм, зазор 3 мм. Файл «Печать» — на принтер, «Рез» — в Illustrator (CameraCut режет по красному контуру).
            </p>
            {held > 0 && <p className="mt-0.5 text-[11px] text-gray-500">Ждут макет: {held} поз. — не в раскладке.</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-gray-700">
            Длина рамки, мм
            <input
              type="number"
              inputMode="numeric"
              min={FRAME_LENGTH_MIN_MM}
              max={FRAME_LENGTH_MAX_MM}
              step={10}
              value={lengthText}
              onChange={(e) => setLengthText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && dirty && void loadPlan(lengthMm)}
              aria-invalid={lengthInvalid}
              className={
                lengthInvalid
                  ? "h-9 w-28 rounded-lg border border-red-300 px-2.5 text-sm tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-red-200"
                  : "h-9 w-28 rounded-lg border border-gray-300 px-2.5 text-sm tabular-nums text-gray-900 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              }
            />
          </label>
          <Button variant="outline" type="button" disabled={!dirty || loading || busy !== null} onClick={() => void loadPlan(lengthMm)}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Пересчитать
          </Button>
          <div className="ml-auto">
            <Button
              type="button"
              disabled={!plan || plan.frames.length === 0 || dirty || busy !== null}
              onClick={() => void onDownloadAll()}
              data-testid="cut-layout-download-all"
            >
              {busy === "all" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              {progress ? `Скачиваю ${progress.done}/${progress.total}` : "Скачать все"}
            </Button>
          </div>
        </div>
        {lengthInvalid && (
          <p className="mb-2 text-[11px] text-red-600">
            Длина от {FRAME_LENGTH_MIN_MM} до {FRAME_LENGTH_MAX_MM} мм.
          </p>
        )}
        {dirty && <p className="mb-2 text-[11px] text-sky-700">Нажмите «Пересчитать», чтобы скачать с новой длиной.</p>}
        {plan && plan.unplacedCount > 0 && (
          <p className="mb-2 text-[11px] text-red-600">Не помещаются в рамку: {plan.unplacedCount} шт.</p>
        )}
        {plan?.lines.some((l) => l.cut.shape === "traced") && (
          <p className="mb-2 text-[11px] text-gray-500">
            Контур «по форме» строится по прозрачности файла при скачивании «Рез»; на превью — прямоугольник.
          </p>
        )}
        {error && <p className="mb-2 text-[11px] text-red-600">{error}</p>}

        {lines.length === 0 ? (
          <p className="text-xs text-gray-500">Нет позиций для резки.</p>
        ) : loading && !plan ? (
          <p className="flex items-center gap-2 py-8 text-xs text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Считаю раскладку…
          </p>
        ) : plan ? (
          <div className={dirty || loading ? "grid grid-cols-2 gap-3 opacity-50 sm:grid-cols-4" : "grid grid-cols-2 gap-3 sm:grid-cols-4"}>
            {plan.frames.map((f) => (
              <div key={f.index} className="rounded-lg border border-gray-200 bg-gray-50 p-2" data-testid="cut-layout-frame">
                <div className="mb-1 flex items-center justify-between text-[11px] text-gray-600">
                  <span className="font-semibold text-gray-900">{f.label}</span>
                  <span>{f.placements.length} шт.</span>
                </div>
                <FramePreview plan={plan} frame={f} lines={lineMap} />
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    className="h-7 px-1 text-xs"
                    disabled={dirty || busy !== null}
                    onClick={() => void onDownload(f.index, "print")}
                  >
                    {busy === `${f.index}:print` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    Печать
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    className="h-7 px-1 text-xs"
                    disabled={dirty || busy !== null}
                    onClick={() => void onDownload(f.index, "cut")}
                  >
                    {busy === `${f.index}:cut` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    Рез
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
