"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { BodyPortal } from "@/components/BodyPortal";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { printCleanDict } from "@/lib/i18n/printClean";
import { checkRequest, startCheckWorker } from "@/lib/printClean/pickedFileCheck";
import {
  boxRegion,
  MARK_DOUBTFUL,
  MARK_REMOVED,
  MAX_PLACES,
  PRINT_VIEWS,
  wholeRegion,
  type CheckAnswer,
  type CheckRequest,
  type PickedFileCheck,
  type PickedPrintMethod,
  type PictureRegion,
  type PrintView,
} from "@/lib/printClean/uploadCheck";
import { cn } from "@/lib/utils";

type Background = "chess" | "white" | "black" | "item";

/** Smallest box on the screen, or a speck could be neither seen nor pressed. */
const MIN_BOX_PX = 18;

const rgb = (c: readonly number[]): string => `rgb(${c.join(" ")})`;

/** Grey squares: white haze and dark lettering both show on them. */
const CHESS: CSSProperties = { background: "repeating-conic-gradient(#8b929d 0% 25%, #a3a9b3 0% 50%) 50% / 20px 20px" };

function backgroundStyle(bg: Background, itemHex: string | null): CSSProperties {
  if (bg === "chess") return CHESS;
  return { background: bg === "white" ? "#fff" : bg === "black" ? "#111" : (itemHex ?? "#fff") };
}

function Choice({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium leading-tight transition-colors sm:min-h-9",
        on ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
      )}
    >
      {children}
    </button>
  );
}

/** The picked file as on the screen, as it would print and after the cleanup, with the found places marked. */
export function PickedFileDialog({
  file,
  check,
  method,
  itemHex,
  locale,
  onClose,
}: {
  file: File;
  check: PickedFileCheck;
  method: PickedPrintMethod;
  itemHex: string | null;
  locale: string;
  onClose: () => void;
}) {
  useBodyScrollLock();
  const copy = printCleanDict(locale).upload;
  const closeLabel = printCleanDict(locale).close;
  const loadingText = printCleanDict(locale).loading;
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const drawId = useRef(0);
  const [ready, setReady] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<PrintView>("raw");
  const [bg, setBg] = useState<Background>(itemHex ? "item" : "chess");
  const [marks, setMarks] = useState(true);
  /** null = the whole artwork. */
  const [place, setPlace] = useState<number | null>(null);
  const [stage, setStage] = useState<{ width: number; height: number } | null>(null);

  useDialogFocus(cardRef, { initialFocus: "[data-picked-close]" });
  // Opens over the replace-file window too: Esc is taken before that one sees it.
  useEscapeToClose(onClose, { topMost: true });

  // The pixels live in a worker of this window and go with it.
  useEffect(() => {
    const worker = startCheckWorker();
    workerRef.current = worker;
    let alive = true;
    const fail = (): void => {
      if (alive) setFailed(true);
    };
    if (!worker) {
      const timer = window.setTimeout(fail, 0);
      return () => window.clearTimeout(timer);
    }
    worker.onerror = fail;
    worker.onmessage = (e: MessageEvent<CheckAnswer>) => {
      const answer = e.data;
      if (answer.type === "failed") return fail();
      if (answer.type === "checked") return setReady(true);
      const canvas = canvasRef.current;
      if (!canvas || answer.id !== drawId.current) return;
      canvas.width = answer.width;
      canvas.height = answer.height;
      canvas.getContext("2d")?.putImageData(new ImageData(answer.pixels, answer.width, answer.height), 0, 0);
      setDrawn(true);
    };
    checkRequest(file, true).then((request) => alive && worker.postMessage(request), fail);
    return () => {
      alive = false;
      worker.terminate();
    };
  }, [file]);

  const shown = !failed;
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setStage({ width: el.clientWidth, height: el.clientHeight }));
    obs.observe(el);
    return () => obs.disconnect();
  }, [shown]);

  const box = place === null ? null : (check.boxes[place] ?? null);
  const region: PictureRegion | null =
    stage && stage.width > 0 && stage.height > 0
      ? box
        ? boxRegion(box, check, stage.width / stage.height)
        : wholeRegion(check.width, check.height, stage.width / stage.height)
      : null;
  const { x, y, width: rw, height: rh } = region ?? { x: 0, y: 0, width: 0, height: 0 };

  useEffect(() => {
    if (!ready || !stage || rw === 0) return;
    const dots = Math.min(2, window.devicePixelRatio || 1);
    const request: CheckRequest = {
      type: "draw",
      id: ++drawId.current,
      view,
      region: { x, y, width: rw, height: rh },
      width: Math.round(stage.width * dots),
      height: Math.round(stage.height * dots),
      marks,
    };
    workerRef.current?.postMessage(request);
  }, [ready, stage, view, marks, x, y, rw, rh]);

  const total = check.boxes.length;
  const step = (by: number): void => setPlace((now) => (now === null ? (by > 0 ? 0 : total - 1) : (now + by + total) % total));
  const hasRemoved = check.boxes.some((b) => b.kind === "removed");
  const hasDoubtful = check.boxes.some((b) => b.kind === "doubtful");
  const viewHint = view === "screen" ? copy.screenHint : view === "raw" ? copy.rawHint : `${copy.cleanHint[method]} ${copy.lookYourself}`;
  const boxNote = box ? `${box.kind === "removed" ? copy.placeRemoved : copy.placeDoubtful}${box.stray ? ` ${copy.placeStray}` : ""}` : null;

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
        <div
          ref={cardRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-testid="picked-file-dialog"
          className="max-h-[96dvh] w-full max-w-3xl space-y-3 overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-gray-900 shadow-xl sm:max-h-[92vh] sm:rounded-xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold">
                {copy.title}
              </h2>
              <p className="mt-0.5 truncate text-xs text-gray-500" title={file.name}>
                {file.name}
              </p>
            </div>
            <button
              type="button"
              data-picked-close
              onClick={onClose}
              aria-label={closeLabel}
              className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>

          {failed ? (
            <p role="alert" className="py-6 text-sm text-gray-700">
              {copy.failed}
            </p>
          ) : (
            <>
              <div>
                <div role="group" aria-label={copy.viewsLabel} className="grid grid-cols-3 gap-1">
                  {PRINT_VIEWS.map((v) => (
                    <Choice key={v} on={view === v} onClick={() => setView(v)} testId={`picked-view-${v}`}>
                      {copy.views[v]}
                    </Choice>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-gray-600">{viewHint}</p>
              </div>

              <div
                ref={stageRef}
                className="relative h-[42dvh] min-h-56 w-full overflow-hidden rounded-lg border border-gray-200 sm:h-[46vh]"
                style={backgroundStyle(bg, itemHex)}
              >
                <canvas
                  ref={canvasRef}
                  role="img"
                  aria-label={`${file.name}. ${copy.views[view]}`}
                  data-testid="picked-canvas"
                  data-drawn={drawn}
                  className="absolute inset-0 h-full w-full"
                />
                {marks && region && drawn
                  ? check.boxes.map((b, i) => {
                      if (place !== null && place !== i) return null;
                      // Gone after the cleanup: nothing is left there to mark.
                      if (view === "clean" && b.kind === "removed") return null;
                      const w = Math.max(MIN_BOX_PX, (b.width / region.width) * stage!.width + 6);
                      const h = Math.max(MIN_BOX_PX, (b.height / region.height) * stage!.height + 6);
                      const cx = ((b.x + b.width / 2 - region.x) / region.width) * stage!.width;
                      const cy = ((b.y + b.height / 2 - region.y) / region.height) * stage!.height;
                      return (
                        // The arrows under the picture do the same from the keyboard.
                        <button
                          key={i}
                          type="button"
                          tabIndex={-1}
                          aria-hidden
                          data-testid="picked-box"
                          onClick={() => setPlace(i)}
                          className={cn("absolute rounded-sm border-2 shadow-[0_0_0_1px_#fff]", b.kind === "doubtful" && "border-dashed")}
                          style={{
                            left: cx - w / 2,
                            top: cy - h / 2,
                            width: w,
                            height: h,
                            borderColor: rgb(b.kind === "removed" ? MARK_REMOVED : MARK_DOUBTFUL),
                          }}
                        />
                      );
                    })
                  : null}
                {!drawn ? (
                  <p className="absolute inset-0 flex items-center justify-center gap-2 bg-white/80 text-xs text-gray-600">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    {loadingText}
                  </p>
                ) : null}
              </div>

              {total > 0 ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => step(-1)}
                      aria-label={copy.previous}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50 sm:h-9 sm:w-9"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden />
                    </button>
                    <span className="min-w-28 px-1 text-center text-xs font-semibold tabular-nums" aria-live="polite" data-testid="picked-place">
                      {place === null ? (total < MAX_PLACES ? copy.found(total) : copy.foundMany(total)) : copy.place(place + 1, total)}
                    </span>
                    <button
                      type="button"
                      data-testid="picked-next"
                      onClick={() => step(1)}
                      aria-label={copy.next}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50 sm:h-9 sm:w-9"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                  {place !== null ? (
                    <Choice on={false} onClick={() => setPlace(null)} testId="picked-whole">
                      {copy.whole}
                    </Choice>
                  ) : null}
                  {boxNote ? <p className="basis-full text-xs text-gray-700 sm:basis-auto">{boxNote}</p> : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-gray-100 pt-3">
                <div role="group" aria-label={copy.backgroundLabel} className="flex flex-wrap items-center gap-1">
                  {(itemHex ? (["item", "chess", "white", "black"] as const) : (["chess", "white", "black"] as const)).map((b) => (
                    <Choice key={b} on={bg === b} onClick={() => setBg(b)}>
                      <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-gray-400" style={backgroundStyle(b, itemHex)} aria-hidden />
                      {copy.backgrounds[b]}
                    </Choice>
                  ))}
                </div>
                <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-xs text-gray-800">
                  <input type="checkbox" className="h-4 w-4 rounded border-gray-300" checked={marks} onChange={(e) => setMarks(e.target.checked)} />
                  {copy.marks}
                </label>
              </div>
              {marks ? (
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                  {([["removed", hasRemoved, MARK_REMOVED, copy.legendRemoved], ["doubtful", hasDoubtful, MARK_DOUBTFUL, copy.legendDoubtful]] as const)
                    .filter(([, has]) => has)
                    .map(([kind, , colour, text]) => (
                      <li key={kind} className="inline-flex items-center gap-1.5">
                        <span
                          className={cn("h-3.5 w-3.5 rounded-sm border-2", kind === "doubtful" && "border-dashed")}
                          style={{ borderColor: rgb(colour), backgroundColor: `rgb(${colour.join(" ")} / 0.3)` }}
                          aria-hidden
                        />
                        {text}
                      </li>
                    ))}
                </ul>
              ) : null}
            </>
          )}
        </div>
      </div>
    </BodyPortal>
  );
}
