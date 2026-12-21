"use client";

import { useState } from "react";
import { FileLightbox } from "@/components/FileLightbox";
import { cn } from "@/lib/utils";
import { useDiscussions } from "@/stores/useDiscussions";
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
 * Key it by order + conversation: another order starts clean.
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
  /** «Перенести в комментарии»: the owner switches to the comments; the draft is already kept. */
  onMoveToComments: () => void;
  /** The file viewer opened / closed above the discussion (Esc belongs to it). */
  onViewerChange?: (open: boolean) => void;
}) {
  const { t } = useLanguageStore();
  const context = useOrderContext(orderId);
  /** Thread shown by the panel (highlighted line). */
  const [line, setLine] = useState<string | null>(initialLineId);
  const [lineRequest, setLineRequest] = useState<{ lineId: string | null; n: number } | null>(null);
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);
  // Read once: the panel owns the text from here on (every keystroke is written back below).
  const [draft] = useState(() => {
    const d = useDiscussions.getState().draft;
    return d?.orderId === orderId ? d : null;
  });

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
          {...shared}
          initialLineId={initialLineId}
          initialText={draft?.text ?? ""}
          initialFiles={draft?.files}
          onInitialFilesTaken={() => {
            const s = useDiscussions.getState();
            if (s.draft?.orderId === orderId) s.setDraft({ ...s.draft, files: [] });
          }}
          onTextChange={(text) => {
            // A moved draft is kept until it is sent or cleared, even if the window is closed meanwhile.
            const s = useDiscussions.getState();
            if (s.draft?.orderId === orderId) s.setDraft(text.trim() ? { ...s.draft, text } : null);
          }}
          onActiveLineChange={setLine}
          lineRequest={lineRequest}
        />
      ) : (
        <ClientMessagePanel
          {...shared}
          onMoveToComments={(d) => {
            useDiscussions.getState().setDraft({ orderId, text: d.text, files: d.files });
            onMoveToComments();
          }}
        />
      )}
      {columns ? <OrderContextColumn {...contextProps} /> : null}
      {file ? <FileLightbox fileId={file.id} fileName={file.name} onClose={() => showFile(null)} /> : null}
    </div>
  );
}
