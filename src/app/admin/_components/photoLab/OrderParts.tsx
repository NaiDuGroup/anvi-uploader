"use client";

import { useState } from "react";
import { Camera, Loader2, Play } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import {
  canStartWork,
  isWorkshopLine,
  labLineState,
  labPartOf,
  linePlaceOf,
  type LabPartLine,
  type LabPartState,
} from "@/lib/photoLab/linePlace";
import { cn } from "@/lib/utils";
import { labDay, labPost } from "./labUi";

type T = TranslationDictionary;
type PartsOrder = { id?: string; status: string; orderLines?: readonly LabPartLine[] };

const TONE: Record<LabPartState, string> = {
  problem: "text-red-700",
  not_handed: "text-gray-500",
  queued: "text-amber-700",
  sending: "text-amber-700",
  at_lab: "text-sky-700",
  received: "text-emerald-700",
};

function stateText(state: LabPartState, readyAt: string | null, t: T): string {
  const l = t.photoLab;
  switch (state) {
    case "not_handed":
      return l.notHanded;
    case "queued":
      return l.queued;
    case "sending":
      return l.sending;
    case "problem":
      return l.problem;
    case "at_lab":
      return readyAt ? l.until(labDay(readyAt)) : l.atLab;
    case "received":
      return l.received;
  }
}

/** The workshop's part in words; null when nothing is made there. */
function workshopText(order: PartsOrder, t: T): { text: string; tone: string } | null {
  const own = (order.orderLines ?? []).filter(isWorkshopLine);
  if (own.length === 0) return null;
  const l = t.photoLab;
  const done = own.filter((x) => x.productionStatus === "DONE").length;
  if (done === own.length) return { text: l.workshopDone, tone: "text-emerald-700" };
  if (!isWorkshopPhaseStatus(order.status)) return { text: l.workshopNotSent, tone: "text-gray-500" };
  const started = done > 0 || own.some((x) => x.productionStatus === "PRINTING");
  const text = started ? l.workshopPrinting : l.workshopWaiting;
  return { text: own.length > 1 && done > 0 ? `${text} ${done}/${own.length}` : text, tone: started ? "text-orange-700" : "text-amber-700" };
}

/** «Цех: печатается · Лаборатория: до 04.01» under the order status; nothing when all is made in the workshop. */
export function OrderPartsLine({ order, t }: { order: PartsOrder; t: T }) {
  const lines = order.orderLines ?? [];
  if (order.status === "DELIVERED" || lines.every(isWorkshopLine)) return null;
  const l = t.photoLab;
  const lab = labPartOf(lines);
  const studio = lines.filter((x) => linePlaceOf(x) === "studio");
  const studioDone = studio.every((x) => x.productionStatus === "DONE");
  const parts: { key: string; place: string; text: string; tone: string }[] = [];
  const own = workshopText(order, t);
  if (own) parts.push({ key: "workshop", place: l.place.workshop, ...own });
  if (lab) parts.push({ key: "lab", place: l.place.lab, text: stateText(lab.state, lab.readyAt, t), tone: TONE[lab.state] });
  if (studio.length > 0) {
    parts.push({ key: "studio", place: l.place.studio, text: studioDone ? l.studioDone : l.studioOpen, tone: studioDone ? "text-emerald-700" : "text-gray-500" });
  }
  return (
    <p data-testid="admin-order-parts" className="flex flex-wrap gap-x-1 text-[11px] font-medium leading-snug">
      {parts.map((p, i) => (
        <span key={p.key} className={cn("whitespace-nowrap", p.tone)}>
          {i > 0 ? <span className="mr-1 text-gray-300">·</span> : null}
          {p.place}: {p.text}
        </span>
      ))}
    </p>
  );
}

/** Badge of a line made outside the workshop, in place of the workshop's status badge. */
export function LinePlaceBadge({ line, t }: { line: LabPartLine; t: T }) {
  const place = linePlaceOf(line);
  if (place === "workshop") return null;
  const l = t.photoLab;
  const state = place === "lab" ? labLineState(line) : null;
  const done = line.productionStatus === "DONE";
  const text = state ? stateText(state, line.labShipment?.readyAt ?? null, t) : done ? l.studioDone : l.studioOpen;
  return (
    <span
      data-testid="admin-line-place"
      data-place={place}
      data-state={state ?? (done ? "done" : "open")}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-1.5 py-px text-[10px] font-semibold normal-case leading-none tracking-normal text-sky-800"
    >
      {place === "lab" ? <Camera className="h-2.5 w-2.5" aria-hidden /> : null}
      {l.place[place]}: {text}
    </span>
  );
}

/**
 * «Передать в работу»: workshop lines to the workshop, photos to the lab queue.
 * Shown for orders with something made outside the workshop; an all-workshop
 * order is sent from the status menu, as before.
 */
export function StartWorkButton({
  order,
  t,
  onDone,
  onError,
}: {
  order: PartsOrder & { id: string };
  t: T;
  onDone: () => void;
  onError: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  if ((order.orderLines ?? []).every(isWorkshopLine) || !canStartWork(order)) return null;
  const start = async (): Promise<void> => {
    setBusy(true);
    const res = await labPost(`/api/admin/orders/${order.id}/start-work`);
    if (!res.ok) onError(startErrorText(res, t));
    onDone();
    setBusy(false);
  };
  return (
    <button
      type="button"
      data-testid={`admin-start-work-${order.id}`}
      onClick={() => void start()}
      disabled={busy}
      title={t.photoLab.startWorkHint}
      className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-gold bg-white px-2.5 py-1.5 text-xs font-semibold text-gold-dark transition-colors hover:bg-amber-50 disabled:cursor-wait disabled:opacity-60"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
      {t.photoLab.startWork}
    </button>
  );
}

function startErrorText(res: { code: string | null; body: Record<string, unknown> | null }, t: T): string {
  const lines = Array.isArray(res.body?.lines) ? res.body.lines.filter((x): x is string => typeof x === "string") : [];
  if (res.code === "lines_need_layout") return t.layoutIssue.orderStatusBlocked(lines);
  return t.photoLab.error(res.code);
}
