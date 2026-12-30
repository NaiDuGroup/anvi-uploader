"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, Clock, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import type { LabGroup } from "@/lib/photoLab/labFiles";
import type { LabHandLine, LabPageData, LabQueueLine, LabShipment } from "@/lib/photoLab/labPageData";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { LabFinishDialog } from "./LabFinishDialog";
import { LabShipmentCard } from "./LabShipmentCard";
import { LAB_COUNT_CHANGED_EVENT, labPost } from "./labUi";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";

const CARD = "rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5";
const SMALL_BUTTON =
  "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-wait disabled:opacity-60";

const photosOf = (rows: readonly { photos: number }[]): number => rows.reduce((n, r) => n + r.photos, 0);

export function groupsText(groups: readonly LabGroup[]): string {
  return groups.map((g) => `${g.folder}: ${g.photos}`).join(" · ");
}

export const lineRef = (l: { orderNumber: number; position: number; totalLines: number }): string =>
  formatOrderLineItemRef(l.orderNumber, l.position, l.totalLines);

/** «10x15 gleanet — 24 фото — #12545, #12550» over the picked lines. */
export function formatTable(lines: readonly LabQueueLine[]): { folder: string; photos: number; orders: number[] }[] {
  const rows = new Map<string, { photos: number; orders: Set<number> }>();
  for (const l of lines) {
    for (const g of l.groups) {
      const row = rows.get(g.folder) ?? { photos: 0, orders: new Set<number>() };
      row.photos += g.photos;
      row.orders.add(l.orderNumber);
      rows.set(g.folder, row);
    }
  }
  return [...rows]
    .map(([folder, r]) => ({ folder, photos: r.photos, orders: [...r.orders].sort((a, b) => a - b) }))
    .sort((a, b) => a.folder.localeCompare(b.folder, "ro", { numeric: true }));
}

const hash = (n: number): string => `#${String(n).padStart(4, "0")}`;

export default function PhotoLabPageClient({ initial, canOpenSettings }: { initial: LabPageData; canOpenSettings: boolean }) {
  const { t } = useLanguageStore();
  const l = t.photoLab;
  const [data, setData] = useState<LabPageData>(initial);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Unticked lines: new ones in the queue come ticked. */
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [finishFor, setFinishFor] = useState<LabQueueLine | null>(null);
  /** One press = one key: the same request again finds the shipment it made. */
  const [requestKey, setRequestKey] = useState<string>(() => crypto.randomUUID());

  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch("/api/admin/photo-lab", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as LabPageData);
      setLoadError(false);
      window.dispatchEvent(new Event(LAB_COUNT_CHANGED_EVENT));
    } catch {
      setLoadError(true);
    }
  }, []);
  const poll = useCallback(() => void load(), [load]);
  const building = data.shipments.some((s) => s.status === "BUILDING");
  useIdlePolling(poll, building ? 3_000 : 60_000);

  /** Every button: send, read the page again, show why it failed. */
  const act = useCallback(
    async (key: string, url: string, body?: unknown): Promise<boolean> => {
      setBusy(key);
      setError(null);
      const res = await labPost(url, body);
      if (!res.ok) setError(l.error(res.code));
      await load();
      setBusy(null);
      return res.ok;
    },
    [l, load],
  );

  const ready = useMemo(() => data.queue.filter((q) => q.blocks.length === 0), [data.queue]);
  const blocked = useMemo(() => data.queue.filter((q) => q.blocks.length > 0), [data.queue]);
  const picked = useMemo(() => ready.filter((q) => !skipped.has(q.id)), [ready, skipped]);
  const table = useMemo(() => formatTable(picked), [picked]);
  const orderCount = new Set(picked.map((q) => q.orderId)).size;

  const send = async (): Promise<void> => {
    const ok = await act("send", "/api/admin/photo-lab/shipments", {
      requestKey,
      lines: picked.map((q) => ({ id: q.id, fingerprint: q.fingerprint })),
    });
    // After an answer the next press is a new one; without an answer it must stay the same press.
    if (ok) setRequestKey(crypto.randomUUID());
    setConfirm(false);
  };

  const toggle = (ids: readonly string[], on: boolean): void =>
    setSkipped((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  // The page was rendered on the server: a strip about the time may be old by now.
  useEffect(() => {
    void load();
  }, [load]);

  const noEmail = !data.settings.email;

  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-4 px-4 py-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-gray-900">{l.title}</h1>
        <p className="mt-1 text-sm text-gray-500">{l.intro}</p>
      </div>

      {loadError ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {l.loadFailed}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            {l.retryLoad}
          </button>
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-testid="photo-lab-error" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
          {error}
        </p>
      ) : null}

      <section data-testid="photo-lab-queue" className={CARD}>
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-base font-semibold text-gray-900">{l.queueTitle}</h2>
          {data.queue.length > 0 ? <span className="text-sm text-gray-500">{l.photos(photosOf(data.queue))}</span> : null}
        </div>
        {data.queue.length > 0 && data.cutoff ? (
          <p className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {data.cutoff === "now" ? l.cutoffNow : l.cutoffPassed}
          </p>
        ) : null}
        {noEmail ? (
          <p data-testid="photo-lab-no-email" className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            {l.noEmail}
            {canOpenSettings ? (
              <Link href="/admin/settings#photo-lab" className="font-semibold underline underline-offset-2">
                {l.openSettings}
              </Link>
            ) : null}
          </p>
        ) : null}

        {data.queue.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">{l.queueEmpty}</p> : null}

        {ready.length > 0 ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-700">{l.byOrder}</h3>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-gray-600">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-amber-600"
                    checked={picked.length === ready.length}
                    onChange={(e) => toggle(ready.map((q) => q.id), e.target.checked)}
                  />
                  {l.selectAll}
                </label>
              </div>
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {ready.map((q) => (
                  <li key={q.id}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2 hover:bg-gray-50">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-amber-600"
                        aria-label={l.selectOrder(lineRef(q))}
                        checked={!skipped.has(q.id)}
                        onChange={(e) => toggle([q.id], e.target.checked)}
                      />
                      <span className="min-w-0 flex-1 text-sm">
                        <OrderLink line={q} />
                        <span className="block text-gray-600">{groupsText(q.groups)}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 flex min-h-9 items-center text-sm font-semibold text-gray-700">{l.byFormat}</h3>
              <ul data-testid="photo-lab-formats" className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
                {table.map((r) => (
                  <li key={r.folder} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2">
                    <span className="font-medium text-gray-900">{r.folder}</span>
                    <span className="tabular-nums text-gray-900">{l.photos(r.photos)}</span>
                    <span className="w-full text-xs text-gray-500">{r.orders.map(hash).join(", ")}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-gray-600">
                  {l.total}: {l.photos(photosOf(picked))}, {l.ordersCount(orderCount)}
                </p>
                <Button
                  type="button"
                  data-testid="photo-lab-send"
                  className="min-h-11 max-sm:w-full"
                  disabled={picked.length === 0 || noEmail || busy !== null}
                  onClick={() => setConfirm(true)}
                >
                  <Send className="h-4 w-4" aria-hidden />
                  {l.send(photosOf(picked))}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {blocked.length > 0 ? (
          <div data-testid="photo-lab-blocked" className="mt-4 rounded-lg border border-red-200 bg-red-50/60 p-3">
            <h3 className="text-sm font-semibold text-red-800">{l.blockedTitle}</h3>
            <ul className="mt-2 space-y-3">
              {blocked.map((q) => {
                const paperOnly = q.blocks.every((b) => b.code === "unknown_paper");
                return (
                  <li key={q.id} className="text-sm">
                    <OrderLink line={q} />
                    {q.blocks.map((b) => (
                      <p key={b.code} className="text-gray-700 [overflow-wrap:anywhere]">
                        {l.block[b.code]}
                        {b.fileNames.length > 0 ? `: ${b.fileNames.join(", ")}` : ""}
                      </p>
                    ))}
                    {!paperOnly ? <p className="text-xs text-gray-500">{l.blockFix}</p> : null}
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {paperOnly ? (
                        <button type="button" className={SMALL_BUTTON} disabled={busy !== null} onClick={() => setFinishFor(q)}>
                          {l.chooseFinish}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={SMALL_BUTTON}
                        disabled={busy !== null}
                        onClick={() => void act(q.id, `/api/admin/orders/${q.orderId}/lines/${q.id}/place`, { place: "workshop" })}
                      >
                        {l.toWorkshop}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </section>

      {data.other.length > 0 ? (
        <section data-testid="photo-lab-other" className={CARD}>
          <h2 className="text-base font-semibold text-gray-900">{l.otherTitle}</h2>
          <p className="mb-3 text-sm text-gray-500">{l.otherHint}</p>
          <ul className="divide-y divide-gray-100">
            {data.other.map((o) => (
              <OtherRow key={o.id} line={o} busy={busy !== null} act={act} />
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-base font-semibold text-gray-900">{l.shipmentsTitle}</h2>
        {data.shipments.length === 0 ? <p className={`${CARD} text-center text-sm text-gray-500`}>{l.shipmentsEmpty}</p> : null}
        <div className="space-y-3">
          {data.shipments.map((s: LabShipment) => (
            <LabShipmentCard key={s.id} shipment={s} orders={data.orders} busy={busy !== null} act={act} />
          ))}
        </div>
      </section>

      <AdminConfirmDialog
        open={confirm}
        title={l.confirmSendTitle}
        description={l.confirmSendText({ photos: photosOf(picked), orders: orderCount, email: data.settings.email })}
        confirmLabel={l.confirmSend}
        cancelLabel={l.cancel}
        confirmVariant="default"
        tone="neutral"
        icon={<Camera className="h-5 w-5" aria-hidden />}
        initialFocus="cancel"
        busy={busy === "send"}
        onConfirm={() => void send()}
        onClose={() => setConfirm(false)}
      />
      <LabFinishDialog
        open={finishFor !== null}
        onClose={() => setFinishFor(null)}
        onPick={(finish) => {
          const q = finishFor;
          setFinishFor(null);
          if (q) void act(q.id, `/api/admin/orders/${q.orderId}/lines/${q.id}/place`, { place: "lab", finish });
        }}
      />
    </main>
  );
}

export function OrderLink({ line }: { line: { orderNumber: number; position: number; totalLines: number } }) {
  return (
    <Link href={`/admin/orders?search=${line.orderNumber}`} className="font-semibold text-blue-700 hover:underline">
      {lineRef(line)}
    </Link>
  );
}

function OtherRow({ line, busy, act }: { line: LabHandLine; busy: boolean; act: (key: string, url: string, body?: unknown) => Promise<boolean> }) {
  const { t } = useLanguageStore();
  const l = t.photoLab;
  const lines = "/api/admin/photo-lab/lines";
  const state = line.state === "by_hand" ? l.stateByHand : line.state === "issue" ? l.stateIssue : l.stateNotHanded;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm">
      <div className="min-w-0">
        <OrderLink line={line} />
        <span className="ml-2 text-xs text-gray-500">{state}</span>
        <p className="text-gray-600">{line.groups.length > 0 ? groupsText(line.groups) : l.photos(line.photos)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {line.state === "not_handed" ? (
          <>
            <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => void act(line.id, `/api/admin/orders/${line.orderId}/start-work`)}>
              {l.startWork}
            </button>
            <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => void act(line.id, lines, { action: "sent_by_hand", lineIds: [line.id] })}>
              {l.alreadyThere}
            </button>
          </>
        ) : line.state === "by_hand" ? (
          <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => void act(line.id, lines, { action: "receive", lineIds: [line.id] })}>
            {l.receive}
          </button>
        ) : null}
        {busy ? <Loader2 className="h-4 w-4 animate-spin self-center text-gray-400" aria-hidden /> : null}
      </div>
    </li>
  );
}
