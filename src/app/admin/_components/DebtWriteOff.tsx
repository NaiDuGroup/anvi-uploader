"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { formatMoney } from "@/lib/reconciliation/labels";
import { DEFAULT_WRITE_OFF_KIND, writeOffKindOf, type WriteOffKind } from "@/lib/reconciliation/writeOffKind";
import { AdminConfirmDialog } from "./AdminConfirmDialog";

/**
 * «Закрыть остаток»: the confirm with a required reason (through the cash desk
 * with a ПКО by default, «Списать без денег» as a small toggle), the undo
 * confirm and the calm grey note on a closed invoice. Super admin only (the
 * API refuses everyone else).
 */

const api = (id: string) => `/api/admin/reconciliation/fiscal-invoices/${encodeURIComponent(id)}/write-off`;

function errorText(code: unknown, fallback: string, errors: Record<string, string>): string {
  return typeof code === "string" && errors[code] ? errors[code] : fallback;
}

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("ru-RU", { timeZone: "Europe/Chisinau", day: "2-digit", month: "2-digit", year: "numeric" });
}

export interface WriteOffTarget {
  id: string;
  fullNumber: string;
  /** What is still open, MDL. */
  open: string;
}

/** Confirm «Закрыть остаток» with the amount, the kind and a required reason. */
export function WriteOffDialog({
  target,
  onClose,
  onDone,
}: {
  target: WriteOffTarget | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}) {
  const t = useLanguageStore((s) => s.t);
  const locale = useLanguageStore((s) => s.locale);
  const W = t.debtWriteOff;
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<WriteOffKind>(DEFAULT_WRITE_OFF_KIND);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = target ? formatMoney(target.open, "MDL", locale) : "";

  const reset = () => {
    setReason("");
    setKind(DEFAULT_WRITE_OFF_KIND);
    setError(null);
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  async function confirm() {
    if (!target) return;
    if (!reason.trim()) {
      setError(W.errors.reason_required);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(api(target.id), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim(), kind }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(errorText(data?.error, W.failed, W.errors));
        return;
      }
      toast.success(W.done(formatMoney(data.amount, "MDL", locale), writeOffKindOf(data.kind)));
      reset();
      await onDone();
    } catch {
      setError(W.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminConfirmDialog
      open={!!target}
      title={W.title}
      description={target ? W.description(target.fullNumber, amount, kind) : ""}
      confirmLabel={W.confirm(kind)}
      cancelLabel={W.cancel}
      confirmVariant="default"
      tone="neutral"
      initialFocus="cancel"
      busy={busy}
      error={error}
      onConfirm={() => void confirm()}
      onClose={close}
    >
      <label className="mt-3 block text-xs font-medium text-gray-600">
        {W.reasonLabel}
        <Input
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (error) setError(null);
          }}
          placeholder={W.reasonPlaceholder(kind)}
          maxLength={300}
          className="mt-1"
          disabled={busy}
        />
      </label>
      <button
        type="button"
        aria-pressed={kind === "write_off"}
        className="mt-2 text-xs text-gray-500 underline decoration-dotted underline-offset-2 hover:text-gray-800"
        onClick={() => setKind(kind === "cash_pko" ? "write_off" : "cash_pko")}
        disabled={busy}
      >
        {kind === "cash_pko" ? W.noMoneyToggle : W.cashToggle}
      </button>
    </AdminConfirmDialog>
  );
}

export interface WrittenOffInfo {
  id: string;
  fullNumber: string;
  amount: string;
  reason: string | null;
  at: string | null;
  /** cash_pko (default) / write_off. */
  kind?: string | null;
}

/** «Списано 60,00 MDL · причина · 29.12.2026» + «Отменить» (when allowed). */
export function WriteOffNote({
  info,
  canUndo,
  onChanged,
  className,
}: {
  info: WrittenOffInfo;
  canUndo: boolean;
  onChanged: () => void | Promise<void>;
  className?: string;
}) {
  const t = useLanguageStore((s) => s.t);
  const locale = useLanguageStore((s) => s.locale);
  const W = t.debtWriteOff;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = formatMoney(info.amount, "MDL", locale);

  async function undo() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(api(info.id), { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(errorText(data?.error, W.failed, W.errors));
        return;
      }
      toast.success(W.undone);
      setAsking(false);
      await onChanged();
    } catch {
      setError(W.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className={className ?? "text-xs text-gray-500"}>
      {W.note(amount, info.reason?.trim() || null, shortDate(info.at), writeOffKindOf(info.kind))}
      {canUndo ? (
        <>
          {" · "}
          <button
            type="button"
            className="inline-flex items-center gap-0.5 text-gray-500 underline decoration-dotted underline-offset-2 hover:text-gray-800"
            onClick={() => setAsking(true)}
          >
            <Undo2 className="h-3 w-3" aria-hidden />
            {W.undo}
          </button>
          <AdminConfirmDialog
            open={asking}
            title={W.undoTitle}
            description={W.undoDescription(info.fullNumber, amount)}
            confirmLabel={W.undoConfirm}
            cancelLabel={W.cancel}
            confirmVariant="default"
            tone="neutral"
            initialFocus="cancel"
            busy={busy}
            error={error}
            onConfirm={() => void undo()}
            onClose={() => {
              if (busy) return;
              setError(null);
              setAsking(false);
            }}
          />
        </>
      ) : null}
    </span>
  );
}
