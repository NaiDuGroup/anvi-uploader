"use client";

import { useCallback, useRef, useState, type ComponentProps } from "react";
import { BodyPortal } from "@/components/BodyPortal";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { ORDER_COLUMN_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { OrderDiscussion } from "./OrderDiscussion";

type WindowProps = Omit<ComponentProps<typeof OrderDiscussion>, "columns" | "className" | "onClose" | "onViewerChange"> & {
  onClose: () => void;
};

/**
 * Wide right-hand window over the page: the discussion with its order. Closes
 * by × or Esc, never by a click beside it (project rule); while there is an
 * unsent text or photo, Esc does nothing, so a half-written message is not lost by a slip.
 */
export default function DiscussionWindow(props: WindowProps) {
  const { t } = useLanguageStore();
  const ref = useRef<HTMLDivElement>(null);
  const columns = useMediaQuery(ORDER_COLUMN_QUERY);
  const [viewerOpen, setViewerOpen] = useState(false);
  const { onClose } = props;
  useBodyScrollLock();
  // Wide screen: ready to type. Phone: no keyboard over the messages until the field is tapped.
  const [initialFocus] = useState(() =>
    typeof window !== "undefined" && window.matchMedia(ORDER_COLUMN_QUERY).matches
      ? "[data-discussion-composer]"
      : '[data-testid="discussion-close"]',
  );
  useDialogFocus(ref, { initialFocus });
  const onEscape = useCallback(() => {
    const field = ref.current?.querySelector<HTMLInputElement>("[data-discussion-composer]");
    const photos = ref.current?.querySelector('[data-testid="photo-draft-strip"]');
    if (!field?.value.trim() && !photos) onClose();
  }, [onClose]);
  useEscapeToClose(onEscape, { disabled: viewerOpen });
  const number = props.orderNumber ? `#${String(props.orderNumber).padStart(4, "0")}` : "";
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-50 flex justify-end" data-testid="discussion-window">
        <div className="absolute inset-0 touch-none bg-gray-900/45" aria-hidden />
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={`${props.channel === "client" ? t.admin.clientChat : t.admin.comments} ${number}`}
          tabIndex={-1}
          className={cn("relative h-full w-full bg-white shadow-2xl outline-none", columns ? "max-w-[1040px]" : "sm:max-w-[640px]")}
        >
          <OrderDiscussion {...props} columns={columns} onViewerChange={setViewerOpen} />
        </div>
      </div>
    </BodyPortal>
  );
}
