"use client";

import { RefreshCw } from "lucide-react";
import { AdminConfirmDialog } from "@/app/admin/_components/AdminConfirmDialog";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import type { OrderChangedBody } from "@/lib/orderEditCodes";

const TIME_ZONE = "Europe/Chisinau";

/** «14:20» for today, «30.12, 14:20» for another day (Chișinău time). */
export function changedAtText(iso: string | null, now: Date = new Date()): string | null {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const day = (d: Date): string =>
    new Intl.DateTimeFormat("ru-RU", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("ru-RU", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(at);
  return day(at) === day(now) ? time : `${day(at)}, ${time}`;
}

/**
 * The order was edited by somebody else while this form was open, and the save
 * was refused. Staff may open it anew or save over the change; a dealer
 * (`onSaveAnyway` absent) may only open it anew. Closed: the form as it was.
 */
export function OrderChangedDialog({
  change,
  onReopen,
  onSaveAnyway,
  onClose,
}: {
  change: OrderChangedBody | null;
  onReopen: () => void;
  onSaveAnyway?: () => void;
  onClose: () => void;
}) {
  const t = useLanguageStore((s) => s.t.orderEdit);
  if (!change) return null;
  return (
    <AdminConfirmDialog
      open
      title={t.changedTitle}
      description={`${t.changedBy(change.changedBy, changedAtText(change.changedAt))} ${t.notSaved}`}
      confirmLabel={t.reopen}
      cancelLabel={t.back}
      confirmVariant="default"
      tone="neutral"
      icon={<RefreshCw className="h-5 w-5" aria-hidden />}
      // Opening anew drops the staff's own changes: not on a stray Enter.
      initialFocus="cancel"
      onConfirm={onReopen}
      onClose={onClose}
    >
      <p className="text-sm leading-relaxed text-gray-600">{t.reopenHint}</p>
      {onSaveAnyway ? (
        <div className="mt-4 rounded-xl border border-gray-200 p-3">
          <p className="text-xs leading-relaxed text-gray-500">{t.saveAnywayHint}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onSaveAnyway} data-testid="order-changed-save-anyway">
            {t.saveAnyway}
          </Button>
        </div>
      ) : null}
    </AdminConfirmDialog>
  );
}
