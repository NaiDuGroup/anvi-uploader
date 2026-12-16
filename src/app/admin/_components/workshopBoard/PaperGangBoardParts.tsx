"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Layers, Loader2, Scissors, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import {
  canDownloadSheetLayout,
  defaultPickedLineIds,
  isLineAlreadyPrinted,
  lineIdsFromKey,
  pickedLineIdsKey,
} from "@/lib/workshopBoard/productionPick";
import type { WorkshopBoardGroup, WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { lineStatusEditable, shownLineStatus, useLineStatus } from "./LineStatusControls";

const GANG_URL = "/api/workshop-board/paper-gang-layout";
const SHEET_URL = "/api/workshop-board/sheet-product-layout";

interface GangFile {
  key: string;
  format: string;
  sides: "one" | "two";
  orderLineIds: string[];
  sheets: number;
  pages: number;
  purcellLineIds: string[];
  fileName: string;
}

interface GangPlan {
  paperName: string | null;
  files: GangFile[];
  problems: Array<{ orderLineId: string; code: string; message: string }>;
  lines: Array<{ orderLineId: string; sheets: number; perSheet: number; perSheetChanged: boolean; purcell: boolean }>;
}

function clickDownload(url: string, fileName: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.message ?? json?.error ?? `HTTP ${res.status}`);
  return json;
}

/** Lines the modal offers: real lines, not waiting for a new file. */
export function paperGangChoices(lines: readonly WorkshopBoardLine[]): WorkshopBoardLine[] {
  return lines.filter((l) => !isLegacyBoardLine(l.orderLineId) && canDownloadSheetLayout(l) && l.facts.kind === "sheet_product");
}

/** «Общий макет» on a postcard paper card. */
export function PaperGangLayoutButton({ group }: { group: WorkshopBoardGroup }) {
  const { t } = useLanguageStore();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        type="button"
        onClick={() => setOpen(true)}
        data-testid="paper-gang-open"
        className="h-7 px-2 text-xs"
      >
        <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {t.workshopBoard.paperGang.cta}
      </Button>
      {open ? <PaperGangModal group={group} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PaperGangModal({ group, onClose }: { group: WorkshopBoardGroup; onClose: () => void }) {
  useBodyScrollLock();
  const { t } = useLanguageStore();
  const g = t.workshopBoard.paperGang;
  const { setLineStatus } = useLineStatus();
  const choices = useMemo(() => paperGangChoices(group.lines), [group.lines]);
  const defaults = useMemo(() => defaultPickedLineIds(choices), [choices]);
  // Ticks on top of the defaults, so a board refresh keeps them.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const selected = useMemo(
    () => new Set(choices.filter((c) => overrides[c.orderLineId] ?? defaults.has(c.orderLineId)).map((c) => c.orderLineId)),
    [choices, overrides, defaults],
  );
  const key = pickedLineIdsKey(choices, selected);

  const [plan, setPlan] = useState<GangPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  useEffect(() => {
    const ids = lineIdsFromKey(key);
    if (ids.length === 0) {
      setPlan(null);
      return;
    }
    let alive = true;
    setPlanning(true);
    setError(null);
    const timer = setTimeout(() => {
      postJson<GangPlan>(GANG_URL, { mode: "plan", orderLineIds: ids })
        .then((p) => alive && setPlan(p))
        .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : g.failed))
        .finally(() => alive && setPlanning(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, g.failed]);

  const byId = new Map(group.lines.map((l) => [l.orderLineId, l]));
  const planLine = new Map((plan?.lines ?? []).map((l) => [l.orderLineId, l]));

  async function download(file: GangFile): Promise<void> {
    setBusyKey(file.key);
    setError(null);
    try {
      const res = await postJson<{ downloadUrl: string; fileName: string; orderLineIds: string[] }>(GANG_URL, {
        mode: "pdf",
        orderLineIds: lineIdsFromKey(key),
        fileKey: file.key,
      });
      clickDownload(res.downloadUrl, res.fileName);
      setDone((prev) => new Set(prev).add(file.key));
      // Keep these lines ticked: once «Печатается» they would drop out of the defaults and the file off the list.
      setOverrides((prev) => ({ ...prev, ...Object.fromEntries(res.orderLineIds.map((id) => [id, true])) }));
      // As the per-line «Скачать макет»: a waiting line moves to «Печатается».
      for (const id of res.orderLineIds) {
        const line = byId.get(id);
        if (line && lineStatusEditable(line) && shownLineStatus(line) === "WAITING") await setLineStatus(line, "PRINTING");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : g.failed);
    } finally {
      setBusyKey(null);
    }
  }

  async function downloadCut(orderLineId: string): Promise<void> {
    setBusyKey(`cut:${orderLineId}`);
    setError(null);
    try {
      const res = await postJson<{ downloadUrl: string; fileName: string }>(SHEET_URL, { orderLineId, kind: "cut" });
      clickDownload(res.downloadUrl, res.fileName);
    } catch (e) {
      setError(e instanceof Error ? e.message : g.failed);
    } finally {
      setBusyKey(null);
    }
  }

  const label = (l: WorkshopBoardLine) => `#${l.orderNumber}.${l.lineIndex}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div
        className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-xl sm:pb-4"
        role="dialog"
        aria-modal="true"
        aria-label={g.title}
        data-testid="paper-gang-modal"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">{g.title}</h2>
            <p className="mt-0.5 text-[11px] text-gray-500">{g.subtitle(group.label)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50"
            aria-label={g.close}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="rounded-lg border border-gray-200">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-3 py-2">
            <p className="text-xs font-semibold text-gray-800">
              {g.pickTitle}
              <span className="ml-1.5 font-normal text-gray-500">{g.selectedCount(selected.size, choices.length)}</span>
            </p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setOverrides(Object.fromEntries(choices.map((c) => [c.orderLineId, true])))}
                className="rounded-md border border-gray-200 px-2 py-0.5 text-[11px] text-gray-600 hover:bg-gray-50"
              >
                {g.selectAll}
              </button>
              <button
                type="button"
                onClick={() => setOverrides(Object.fromEntries(choices.map((c) => [c.orderLineId, false])))}
                className="rounded-md border border-gray-200 px-2 py-0.5 text-[11px] text-gray-600 hover:bg-gray-50"
              >
                {g.selectNone}
              </button>
            </div>
          </div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-gray-50 text-left text-[10px] uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="w-8 px-2 py-1" />
                  <th className="px-2 py-1">{g.colLine}</th>
                  <th className="px-2 py-1">{g.colClient}</th>
                  <th className="px-2 py-1">{g.colSize}</th>
                  <th className="px-2 py-1 text-right">{g.colQty}</th>
                  <th className="px-2 py-1 text-center">{g.colSides}</th>
                  <th className="px-2 py-1 text-right">{g.colSheets}</th>
                  <th className="px-2 py-1">{g.colCut}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {choices.map((l) => {
                  if (l.facts.kind !== "sheet_product") return null;
                  const d = l.facts.data;
                  const pc = d.postcard;
                  const on = selected.has(l.orderLineId);
                  const purcell = pc?.purcell;
                  const sheets = planLine.get(l.orderLineId)?.sheets ?? purcell?.sheets ?? d.sheetsUsed;
                  const whole = pc?.wholeSheet === true;
                  return (
                    <tr
                      key={l.orderLineId}
                      className={on ? "bg-white" : "bg-gray-50/60 text-gray-500"}
                      data-testid={`paper-gang-row-${l.orderLineId}`}
                    >
                      <td className="px-2 py-1">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => setOverrides((prev) => ({ ...prev, [l.orderLineId]: !on }))}
                          className="h-4 w-4 accent-rose-600"
                          aria-label={label(l)}
                        />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 font-mono font-semibold text-gray-800">
                        {label(l)}
                        {isLineAlreadyPrinted(l) ? (
                          <span className="ml-1 rounded-full border border-orange-200 bg-orange-50 px-1 py-px font-sans text-[9px] font-medium text-orange-700">
                            {t.statuses[boardLineStatus(l.status, l.lineStatus) as keyof typeof t.statuses] ?? l.status}
                          </span>
                        ) : null}
                      </td>
                      <td className="max-w-[10rem] truncate px-2 py-1" title={l.clientName ?? l.phone}>
                        {l.clientName ?? l.phone}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 tabular-nums">
                        {whole
                          ? g.wholeSheet
                          : `${String(d.cardTrimWidthCm).replace(".", ",")}×${String(d.cardTrimHeightCm).replace(".", ",")}`}
                        {pc?.format ? <span className="ml-1 text-gray-400">{pc.format}</span> : null}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums">{d.quantity}</td>
                      <td className="px-2 py-1 text-center">{d.sides === "two" ? g.sidesTwo : g.sidesOne}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{sheets}</td>
                      <td className="whitespace-nowrap px-2 py-1">
                        {purcell ? (
                          <span className="inline-flex items-center gap-0.5 font-medium text-rose-700">
                            <Scissors className="h-3 w-3" aria-hidden />
                            {g.cutPurcell}
                          </span>
                        ) : (
                          g.cutGuillotine
                        )}
                        {purcell?.perSheetChanged ? (
                          <span className="block text-[10px] text-amber-800">{g.perSheetChanged(purcell.perSheet, purcell.sheets)}</span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-gray-100 px-3 py-1.5 text-[10px] text-gray-400">{g.pickHint}</p>
        </div>

        <div className="mt-3">
          <p className="mb-1.5 text-xs font-semibold text-gray-800">{g.filesTitle}</p>
          {planning && !plan ? (
            <p className="flex items-center gap-1.5 text-[11px] text-gray-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              {g.planning}
            </p>
          ) : !plan || plan.files.length === 0 ? (
            <p className="text-[11px] text-gray-500">{g.noFiles}</p>
          ) : (
            <ul className="space-y-1.5" data-testid="paper-gang-files">
              {plan.files.map((f) => (
                <li key={f.key} className="rounded-lg border border-gray-200 px-3 py-2" data-testid={`paper-gang-file-${f.key}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-900">
                        {g.fileSummary(f.format, f.sides, f.orderLineIds.length, f.sheets, f.pages)}
                      </p>
                      <p className="truncate font-mono text-[10px] text-gray-500" title={f.fileName}>
                        {f.fileName}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      disabled={busyKey !== null || planning}
                      onClick={() => void download(f)}
                      className="h-7 px-2 text-xs"
                      data-testid={`paper-gang-download-${f.key}`}
                    >
                      {busyKey === f.key ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : (
                        <Download className="h-3.5 w-3.5" aria-hidden />
                      )}
                      {busyKey === f.key ? g.building : g.download}
                    </Button>
                  </div>
                  {done.has(f.key) ? <p className="mt-1 text-[11px] text-emerald-700">{g.downloaded}</p> : null}
                  {f.purcellLineIds.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-rose-800">
                      <span>{g.purcellCutNote}</span>
                      {f.purcellLineIds.map((id) => {
                        const l = byId.get(id);
                        return (
                          <Button
                            key={id}
                            variant="outline"
                            size="sm"
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void downloadCut(id)}
                            className="h-6 px-1.5 text-[11px]"
                            title={t.workshopBoard.purcellCutTitle}
                          >
                            {busyKey === `cut:${id}` ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Scissors className="h-3 w-3" aria-hidden />}
                            {g.cutButton(l ? label(l) : "")}
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {plan && plan.problems.length > 0 ? (
            <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
              <p className="font-semibold">{g.problemsTitle}</p>
              <ul>
                {plan.problems.map((p) => {
                  const l = byId.get(p.orderLineId);
                  return (
                    <li key={p.orderLineId}>
                      {l ? label(l) : p.orderLineId}: {p.message}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {error ? <p className="mt-2 text-[11px] text-red-600">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * «Печать» / «Рез» of a Purcell postcard line (replaces «Скачать макет»):
 * PRINT = every sheet on the A4 / A3 cut plane with the CameraCut marks,
 * CUT = the card contours. A PRINT download moves a waiting line to «Печатается».
 */
export function PostcardPurcellButtons({
  line,
  held,
  onPrinted,
}: {
  line: WorkshopBoardLine;
  held: boolean;
  onPrinted: () => Promise<void>;
}) {
  const { t } = useLanguageStore();
  const s = t.admin.stickerSheet;
  const w = t.workshopBoard;
  const [busy, setBusy] = useState<"print" | "cut" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const purcell = line.facts.kind === "sheet_product" ? line.facts.data.postcard?.purcell : undefined;

  async function download(kind: "print" | "cut"): Promise<void> {
    setBusy(kind);
    setError(null);
    try {
      const res = await postJson<{ downloadUrl: string; fileName: string }>(SHEET_URL, { orderLineId: line.orderLineId, kind });
      clickDownload(res.downloadUrl, res.fileName);
      if (kind === "print") await onPrinted();
    } catch (e) {
      setError(e instanceof Error ? e.message : s.downloadFailed);
    } finally {
      setBusy(null);
    }
  }

  const blocked = line.files.length === 0 ? s.noFile : held ? t.layoutIssue.sheetDownloadHeld : null;
  const btn = (kind: "print" | "cut", text: string, title: string) => (
    <span title={blocked ?? title} className="inline-flex">
      <Button
        variant="outline"
        size="sm"
        type="button"
        disabled={busy !== null || blocked != null}
        title={blocked ?? title}
        data-testid={`postcard-purcell-${kind}-${line.orderLineId}`}
        onClick={() => void download(kind)}
        className="h-7 px-2 text-xs disabled:pointer-events-none"
      >
        {busy === kind ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
        {busy === kind ? s.building : text}
      </Button>
    </span>
  );
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {btn("print", s.downloadPrint, w.purcellPrintTitle)}
        {btn("cut", s.downloadCut, w.purcellCutTitle)}
      </div>
      {purcell?.perSheetChanged ? (
        <p className="mt-1 text-[10px] text-amber-800">{w.purcellPerSheetChanged(purcell.perSheet, purcell.sheets)}</p>
      ) : null}
      {blocked ? <p className="mt-1 text-[11px] text-amber-800">{blocked}</p> : null}
      {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
    </>
  );
}
