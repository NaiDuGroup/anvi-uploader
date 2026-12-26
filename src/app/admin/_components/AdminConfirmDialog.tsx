"use client";

import { useId, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { cn } from "@/lib/utils";

export type AdminConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  /** Primary action label (e.g. «Удалить»). */
  confirmLabel: string;
  cancelLabel: string;
  /** `destructive` — red confirm button (delete/danger). */
  confirmVariant?: "default" | "destructive";
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** `dialog` keeps focus in dialog; `alertdialog` for critical confirmations. */
  role?: "dialog" | "alertdialog";
  /**
   * Why the last confirm failed (keep the dialog open and pass it, e.g. from
   * `friendlyErrorText(res, locale)`), so a failed delete never closes silently.
   */
  error?: string | null;
  /**
   * Icon badge tone. Default `warning` (red triangle, as before). `positive` — a green check for
   * confirmations that add something (e.g. «Сделать дилером»); `neutral` — gray.
   */
  tone?: "warning" | "positive" | "neutral";
  /** Custom icon inside the badge (keeps the tone's colours). */
  icon?: ReactNode;
  /** Focus goes back here on close (e.g. the «⋯» trigger when the opener was a menu item). */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /**
   * Which button has focus on open. Default: «cancel» for destructive confirms, «confirm» otherwise
   * (one Enter confirms). Pass «cancel» for consequential non-destructive actions (posting, waiving).
   */
  initialFocus?: "confirm" | "cancel";
  /** Extra content under the description (e.g. a reason field). */
  children?: ReactNode;
};

const subscribeNoop = () => () => {};

/**
 * In-app confirmation overlay matching admin modals: light card, rounded-2xl, gold/cancel outline, optional destructive confirm.
 */
export function AdminConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  confirmVariant = "destructive",
  busy = false,
  onConfirm,
  onClose,
  role = "alertdialog",
  error = null,
  tone = "warning",
  icon,
  returnFocusRef,
  initialFocus,
  children,
}: AdminConfirmDialogProps) {
  const ids = useId();
  const titleId = `admin-confirm-title-${ids}`;
  const descId = `admin-confirm-desc-${ids}`;
  const cardRef = useRef<HTMLDivElement>(null);
  const focusCancel = (initialFocus ?? (confirmVariant === "destructive" ? "cancel" : "confirm")) === "cancel";
  // Focus lands on the safe button of a destructive confirm, on the action otherwise; Tab stays
  // inside; after a failed (busy) request focus goes back into the dialog.
  useDialogFocus(
    cardRef,
    { open, busy, initialFocus: focusCancel ? "[data-confirm-cancel]" : "[data-confirm-ok]" },
    returnFocusRef,
  );
  // Confirms open over other modals: Esc is claimed here (capture phase), the modal underneath stays.
  useEscapeToClose(onClose, { topMost: true, disabled: busy, active: open });
  useBodyScrollLock(open);
  // Rendered into <body>: a parent with opacity / transform (e.g. a faded table row) must not
  // affect the fixed overlay. `false` on the server and during hydration.
  const canPortal = useSyncExternalStore(subscribeNoop, () => true, () => false);

  if (!open || !canPortal) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"
      role={role}
      aria-modal
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div
        className="absolute inset-0 z-0"
        aria-hidden
      />
      <div
        ref={cardRef}
        className="relative z-10 w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex gap-4">
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1",
              tone === "positive"
                ? "bg-emerald-50 text-emerald-600 ring-emerald-100"
                : tone === "neutral"
                  ? "bg-gray-50 text-gray-500 ring-gray-200"
                  : "bg-red-50 text-red-600 ring-red-100",
            )}
          >
            {icon ??
              (tone === "positive" ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden />
              ) : (
                <AlertTriangle className="h-5 w-5" aria-hidden />
              ))}
          </div>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 id={titleId} className="text-lg font-semibold leading-snug text-gray-900">
              {title}
            </h2>
            <p id={descId} className="mt-2 text-sm leading-relaxed text-gray-600">
              {description}
            </p>
            {children ? <div className="mt-3">{children}</div> : null}
          </div>
        </div>
        {error ? (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-5">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy} data-confirm-cancel="">
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={confirmVariant === "destructive" ? "destructive" : "default"}
            size="sm"
            onClick={onConfirm}
            disabled={busy}
            data-confirm-ok=""
            className={confirmVariant === "default" ? "gap-2" : "min-w-[7rem] gap-2"}
          >
            {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : null}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
