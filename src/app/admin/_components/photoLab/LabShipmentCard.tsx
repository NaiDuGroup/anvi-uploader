"use client";

import { useState } from "react";
import { AlertTriangle, Check, Download, Loader2, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chisinauInstant } from "@/lib/photoLab/labDates";
import type { LabOrderOpenLines, LabShipment, LabShipmentLine } from "@/lib/photoLab/labPageData";
import { mergeLabGroups } from "@/lib/photoLab/labFiles";
import { dayKeyOf } from "@/lib/shop/report/period";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { labDateTime, labDay } from "./labUi";

type Act = (key: string, url: string, body?: unknown) => Promise<boolean>;

const LINK = "inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline disabled:cursor-wait disabled:opacity-60";
const hash = (n: number): string => `#${String(n).padStart(4, "0")}`;

function sizeText(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** What «Получено» does to the orders: which become ready, which still wait. */
export function receiveEffect(lineIds: readonly string[], orders: readonly LabOrderOpenLines[]): { ready: number[]; notified: number[]; waiting: number[] } {
  const got = new Set(lineIds);
  const mine = orders.filter((o) => o.openLineIds.some((id) => got.has(id)));
  const finished = mine.filter((o) => o.openLineIds.every((id) => got.has(id)));
  // An order with workshop lines becomes «Готово» of the workshop: the staff hand it over as before.
  const ready = finished.filter((o) => o.photosOnly);
  return {
    ready: ready.map((o) => o.orderNumber),
    notified: ready.filter((o) => o.notifiesCustomer).map((o) => o.orderNumber),
    waiting: mine.filter((o) => !finished.includes(o)).map((o) => o.orderNumber),
  };
}

export function LabShipmentCard({ shipment: s, orders, busy, act }: { shipment: LabShipment; orders: readonly LabOrderOpenLines[]; busy: boolean; act: Act }) {
  const { t, locale } = useLanguageStore();
  const l = t.photoLab;
  const [receiving, setReceiving] = useState<LabShipmentLine[] | null>(null);
  const [editDate, setEditDate] = useState<string | null>(null);
  const url = `/api/admin/photo-lab/shipments/${s.id}`;
  const atLab = s.lines.filter((x) => x.status === "SENT" && x.lineId);
  const went = s.lines.filter((x) => x.status !== "BLOCKED" && x.status !== "RETURNED");
  const groups = mergeLabGroups((s.status === "SENT" ? went : s.lines.filter((x) => x.status !== "BLOCKED")).map((x) => x.groups));
  const done = s.status === "SENT" && atLab.length === 0;
  const [open, setOpen] = useState(!done);

  const receive = async (): Promise<void> => {
    const list = receiving ?? [];
    const whole = list.length === atLab.length;
    await (whole
      ? act(s.id, url, { action: "receive" })
      : act(s.id, "/api/admin/photo-lab/lines", { action: "receive", lineIds: list.flatMap((x) => (x.lineId ? [x.lineId] : [])) }));
    setReceiving(null);
  };
  const effect = receiveEffect((receiving ?? []).flatMap((x) => (x.lineId ? [x.lineId] : [])), orders);
  const list = (n: number[]): string => n.map(hash).join(", ");

  return (
    <article data-testid={`photo-lab-shipment-${s.id}`} data-status={s.status} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold text-gray-900">
            {s.folderName}
            <StatusPill s={s} done={done} />
          </h3>
          {s.sentAt ? <p className="text-sm text-gray-500">{l.sentAt(labDateTime(s.sentAt, locale), s.createdByName ?? "—")}</p> : null}
          <p className="mt-1 text-sm text-gray-700">{groups.map((g) => `${g.folder}: ${g.photos}`).join(" · ")}</p>
        </div>
        {s.status === "SENT" && atLab.length > 0 ? (
          <Button type="button" data-testid={`photo-lab-receive-${s.id}`} className="min-h-11 max-sm:w-full" disabled={busy} onClick={() => setReceiving(atLab)}>
            <PackageCheck className="h-4 w-4" aria-hidden />
            {l.receiveAll}
          </Button>
        ) : null}
        {s.canRetry ? (
          <Button type="button" data-testid={`photo-lab-retry-${s.id}`} className="min-h-11 max-sm:w-full" disabled={busy} onClick={() => void act(s.id, url, { action: "retry" })}>
            {l.retry}
          </Button>
        ) : null}
      </div>

      {s.status === "BUILDING" ? <p className="mt-2 text-sm text-gray-600">{l.buildingHint}</p> : null}
      {s.status === "FAILED" ? (
        <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {l.failReason(s.failCode)}
        </p>
      ) : null}

      {s.status === "SENT" ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600">
          {!done && s.readyAt ? (
            editDate === null ? (
              <span>
                {l.expected}: <b className="text-gray-900">{labDateTime(s.readyAt, locale)}</b>{" "}
                <button type="button" className={cn(LINK, "ml-1")} onClick={() => setEditDate(dayKeyOf(new Date(s.readyAt!)))}>
                  {l.changeDate}
                </button>
              </span>
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  aria-label={l.expected}
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="h-9 rounded-md border border-gray-300 px-2 text-sm"
                />
                <button
                  type="button"
                  className={LINK}
                  disabled={busy || !editDate}
                  onClick={() => {
                    void act(s.id, url, { action: "ready_at", readyAt: chisinauInstant(editDate, 12 * 60).toISOString() });
                    setEditDate(null);
                  }}
                >
                  {l.save}
                </button>
                <button type="button" className={LINK} onClick={() => setEditDate(null)}>
                  {l.cancel}
                </button>
              </span>
            )
          ) : null}
          <span className={s.emailStatus === "failed" ? "font-medium text-red-700" : ""}>
            {s.emailStatus === "failed" ? l.emailFailed : s.emailStatus === "logged" ? l.emailLogged(s.emailTo ?? "") : l.emailSent(s.emailTo ?? "")}
          </span>
          {s.emailCopies.length > 0 && s.emailStatus !== "failed" ? (
            <span data-testid="photo-lab-copies-sent" className="min-w-0 break-words">
              {l.emailCopies(s.emailCopies.join(", "))}
            </span>
          ) : null}
          {s.archiveFiles != null && s.archiveBytes != null ? <span>{l.filesInArchive(s.archiveFiles, sizeText(s.archiveBytes))}</span> : null}
          <span>{s.downloadPath && s.linkExpiresAt ? l.linkUntil(labDay(s.linkExpiresAt)) : l.linkExpired}</span>
        </div>
      ) : null}
      {s.status === "SENT" ? (
        <div className="mt-1 flex flex-wrap gap-x-4">
          {s.downloadPath ? (
            <a href={s.downloadPath} className={LINK}>
              <Download className="h-4 w-4" aria-hidden />
              {l.download}
            </a>
          ) : null}
          {!done ? (
            <button type="button" className={LINK} disabled={busy} onClick={() => void act(s.id, url, { action: "resend_email" })}>
              {l.resendEmail}
            </button>
          ) : null}
        </div>
      ) : null}

      <details className="mt-2" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="min-h-9 cursor-pointer py-1.5 text-sm font-medium text-gray-700">{l.ordersCount(new Set(s.lines.map((x) => x.orderNumber)).size)}</summary>
        <ul className="divide-y divide-gray-100 border-t border-gray-100">
          {s.lines.map((x) => (
            <li key={x.itemId} data-testid="photo-lab-shipment-line" data-status={x.status} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
              <div className="min-w-0">
                <a href={`/admin/orders?search=${x.orderNumber}`} className="font-semibold text-blue-700 hover:underline">
                  {hash(x.orderNumber)}
                </a>
                <span className={cn("ml-2 text-xs", x.status === "RECEIVED" ? "text-emerald-700" : x.status === "BLOCKED" ? "text-red-700" : "text-gray-500")}>
                  {l.lineStatus[x.status]}
                </span>
                <p className="text-gray-600">{x.groups.map((g) => `${g.folder}: ${g.photos}`).join(" · ")}</p>
                {x.warnings
                  .filter((w) => w !== "requeued")
                  .map((w) => (
                    <p key={w} data-testid="photo-lab-warning" className="mt-0.5 flex items-start gap-1 text-xs font-medium text-red-700">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                      {l.warning[w]}
                    </p>
                  ))}
              </div>
              {x.lineId && s.status === "SENT" && (x.status === "SENT" || x.status === "RECEIVED") ? (
                <div className="flex flex-wrap gap-x-4">
                  {x.status === "SENT" ? (
                    <button type="button" className={LINK} disabled={busy} onClick={() => setReceiving([x])}>
                      {l.receiveLine}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={LINK}
                    title={l.requeueHint}
                    disabled={busy}
                    onClick={() => void act(x.itemId, "/api/admin/photo-lab/lines", { action: "requeue", lineIds: [x.lineId] })}
                  >
                    {l.requeue}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </details>

      <AdminConfirmDialog
        open={receiving !== null}
        title={l.confirmReceiveTitle}
        description={l.confirmReceiveText((receiving ?? []).reduce((n, x) => n + x.photos, 0))}
        confirmLabel={l.confirmReceive}
        cancelLabel={l.cancel}
        confirmVariant="default"
        tone="positive"
        initialFocus="cancel"
        busy={busy}
        onConfirm={() => void receive()}
        onClose={() => setReceiving(null)}
      >
        <div data-testid="photo-lab-receive-effect" className="mt-2 space-y-1 text-sm text-gray-700">
          {effect.ready.length > 0 ? <p>{l.confirmReady(list(effect.ready))}</p> : null}
          {effect.notified.length > 0 ? <p>{l.confirmNotify(list(effect.notified))}</p> : null}
          {effect.waiting.length > 0 ? <p>{l.confirmStillWait(list(effect.waiting))}</p> : null}
        </div>
      </AdminConfirmDialog>
    </article>
  );
}

function StatusPill({ s, done }: { s: LabShipment; done: boolean }) {
  const { t } = useLanguageStore();
  const l = t.photoLab;
  const [text, tone] =
    s.status === "BUILDING"
      ? [l.building, "border-amber-200 bg-amber-50 text-amber-800"]
      : s.status === "FAILED"
        ? [l.failed, "border-red-200 bg-red-50 text-red-700"]
        : done
          ? [l.allReceived, "border-emerald-200 bg-emerald-50 text-emerald-700"]
          : [l.lineStatus.SENT, "border-sky-200 bg-sky-50 text-sky-800"];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", tone)}>
      {s.status === "BUILDING" ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : done ? <Check className="h-3 w-3" aria-hidden /> : null}
      {text}
    </span>
  );
}
