"use client";

import { useState } from "react";
import { FileLightbox } from "@/components/FileLightbox";
import { cn } from "@/lib/utils";
import { moveDraftToComments } from "@/stores/useDiscussions";
import { useLanguageStore } from "@/stores/useLanguageStore";
import ClientMessagePanel from "../ClientMessagePanel";
import CommentPanel from "../CommentPanel";
import { OrderContextCard, OrderContextColumn } from "./OrderContext";
import { useOrderContext } from "./useOrderContext";

/**
 * A conversation of an order with the order beside it: discussion on the left,
 * «О заказе» on the right (`columns`), or the compact order card above the
 * messages (phones, narrow windows). Used by the window over a page and by
 * «Входящие», so a comment is always read with its order in view.
 *
 * Key it by order + conversation: another order starts clean. What was typed
 * is not here but in the draft store, so drawing it anew loses nothing.
 */
export function OrderDiscussion({
  orderId,
  orderNumber,
  channel,
  initialLineId,
  columns,
  className,
  onClose,
  onLoaded,
  onMoveToComments,
  onViewerChange,
  onLineChange,
}: {
  orderId: string;
  orderNumber: number | null;
  channel: "comments" | "client";
  initialLineId: string | null;
  columns: boolean;
  className?: string;
  /** Absent = a part of the page («Входящие» on a wide screen). */
  onClose?: () => void;
  /** After each successful load of the messages (they are read). */
  onLoaded?: () => void;
  /** «Перенести в комментарии»: the draft is in the comments already, the owner shows them. */
  onMoveToComments: () => void;
  /** The file viewer opened / closed above the discussion (Esc belongs to it). */
  onViewerChange?: (open: boolean) => void;
  /** Line thread on screen (null = «Весь заказ»): the owner can draw the panel again on the same one. */
  onLineChange?: (lineId: string | null) => void;
}) {
  const { t } = useLanguageStore();
  const context = useOrderContext(orderId);
  /** Thread shown by the panel (highlighted line). */
  const [line, setLine] = useState<string | null>(initialLineId);
  const [lineRequest, setLineRequest] = useState<{ lineId: string | null; n: number } | null>(null);
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);

  const showFile = (f: { id: string; name: string } | null) => {
    setFile(f);
    onViewerChange?.(f !== null);
  };
  const internal = channel === "comments";
  const contextProps = {
    state: context,
    activeLineId: internal ? line : null,
    onPickLine: internal
      ? (lineId: string | null) => setLineRequest((r) => ({ lineId, n: (r?.n ?? 0) + 1 }))
      : undefined,
    onOpenFile: showFile,
  };
  const number = context.data?.order.orderNumber ?? orderNumber;
  const shared = {
    orderId,
    orderNumber: number,
    clientName: context.data?.order.clientName ?? null,
    t,
    stacked: !columns,
    onClose,
    onLoaded,
    topSlot: columns ? undefined : <OrderContextCard {...contextProps} />,
  };

  return (
    <div
      data-testid="order-discussion"
      className={cn("grid h-full min-h-0 w-full", columns ? "grid-cols-[minmax(0,1fr)_minmax(320px,38%)]" : "grid-cols-1", className)}
    >
      {internal ? (
        <CommentPanel
          key={orderId}
          {...shared}
          initialLineId={initialLineId}
          onActiveLineChange={(lineId) => {
            setLine(lineId);
            onLineChange?.(lineId);
          }}
          lineRequest={lineRequest}
        />
      ) : (
        <ClientMessagePanel
          key={orderId}
          {...shared}
          onMoveToComments={() => {
            moveDraftToComments(orderId, t.inbox);
            onMoveToComments();
          }}
        />
      )}
      {columns ? <OrderContextColumn {...contextProps} /> : null}
      {file ? <FileLightbox fileId={file.id} fileName={file.name} onClose={() => showFile(null)} /> : null}
    </div>
  );
}
