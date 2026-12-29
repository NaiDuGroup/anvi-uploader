"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, X, ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { getReconLabels, formatMoney } from "@/lib/reconciliation/labels";
import { autoSelectOpenInvoiceIds, type PosSettleMethod } from "@/lib/reconciliation/posSettle";
import { WriteOffDialog, WriteOffNote, type WriteOffTarget, type WrittenOffInfo } from "./DebtWriteOff";

type Loc = ReturnType<typeof useLanguageStore.getState>["locale"];
type Labels = ReturnType<typeof getReconLabels>;

/** The client whose open invoices are marked paid at the till. */
export interface PosSettleTarget {
  buyerIdno: string;
  clientName: string;
  /** Their debt, MDL (as a string, like the old debtor rows). */
  amount: string;
}

/**
 * «Оплачено на кассе»: mark a client's open e-Factura invoices as paid by POS
 * terminal or cash, with a receipt photo (moved from the old «Должники» tab).
 */
type OpenInvoiceRow = {
  id: string;
  fullNumber: string;
  totalAmount: string | null;
  issueDate: string | null;
  currency: string;
  /** Money + bank fees already on it. */
  paid?: string;
  /** Still open (money and a written-off remainder deducted). */
  open?: string | null;
  /** Largest remainder «Списать остаток» accepts. */
  writeOffLimit?: string | null;
  writtenOffAmount?: string | null;
};

export default function PosSettleModal({
  L,
  locale,
  row,
  onClose,
  onSettled,
  onChanged,
}: {
  L: Labels;
  locale: Loc;
  row: PosSettleTarget;
  onClose: () => void;
  onSettled: () => void | Promise<void>;
  /** A remainder was written off / the write-off taken back (the dialog stays open). */
  onChanged?: () => void | Promise<void>;
}) {
  useBodyScrollLock();
  const W = useLanguageStore((s) => s.t.debtWriteOff);
  const [writtenOff, setWrittenOff] = useState<WrittenOffInfo[]>([]);
  const [writeOff, setWriteOff] = useState<WriteOffTarget | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [invoices, setInvoices] = useState<OpenInvoiceRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [method, setMethod] = useState<PosSettleMethod>("cash");
  const [note, setNote] = useState("");
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/admin/reconciliation/debtors/${encodeURIComponent(row.buyerIdno)}/open-invoices`,
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error ?? L.actionFail);
        if (cancelled) return;
        const list = (data.invoices ?? []) as OpenInvoiceRow[];
        setInvoices(list);
        setWrittenOff((data.writtenOff ?? []) as WrittenOffInfo[]);
        setSelected(new Set(autoSelectOpenInvoiceIds(list)));
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : L.actionFail);
          onClose();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per idno open (and after a write-off)
  }, [row.buyerIdno, reloadKey]);

  async function changed() {
    setWriteOff(null);
    setReloadKey((k) => k + 1);
    await onChanged?.();
  }

  /** «оплачено 600 · осталось 60» + «Списать остаток» under a partly paid invoice. */
  function remainderLine(inv: OpenInvoiceRow) {
    const paid = Number(inv.paid ?? 0);
    const open = inv.open == null ? null : Number(inv.open);
    if (!(paid > 0.005) || open == null || !(open > 0.005)) return null;
    const cur = inv.currency || "MDL";
    const limit = inv.writeOffLimit == null ? null : Number(inv.writeOffLimit);
    const canWriteOff = limit != null && open <= limit + 0.0001 && !inv.writtenOffAmount;
    return (
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
        <span>{W.paidOpen(formatMoney(inv.paid ?? "0", cur, locale), formatMoney(inv.open ?? "0", cur, locale))}</span>
        {canWriteOff ? (
          <button
            type="button"
            className="font-medium text-gray-700 underline decoration-dotted underline-offset-2 hover:text-gray-900"
            onClick={() => setWriteOff({ id: inv.id, fullNumber: inv.fullNumber, open: inv.open ?? "0" })}
            disabled={saving}
          >
            {W.action}
          </button>
        ) : limit != null && !inv.writtenOffAmount ? (
          <span className="text-gray-400">{W.overLimit(formatMoney(inv.writeOffLimit ?? "0", cur, locale))}</span>
        ) : null}
      </div>
    );
  }

  const single = invoices.length === 1;
  const canSubmit =
    selected.size > 0 && !!photoKey && !saving && !uploading && !loading;

  async function uploadPhoto(file: File) {
    setUploading(true);
    try {
      const presign = await fetch(
        "/api/admin/reconciliation/receipt-photo/presign",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            idno: row.buyerIdno,
            fileName: file.name,
            contentType: file.type || "image/jpeg",
          }),
        },
      );
      const pre = await presign.json();
      if (!presign.ok) throw new Error(pre?.error ?? L.actionFail);
      const put = await fetch(pre.uploadUrl as string, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
        },
        body: file,
      });
      if (!put.ok) throw new Error(L.actionFail);
      setPhotoKey(pre.fileKey as string);
      setPhotoName(file.name);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    if (!canSubmit || !photoKey) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/admin/reconciliation/debtors/${encodeURIComponent(row.buyerIdno)}/settle-pos`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method,
            fiscalInvoiceIds: [...selected],
            photoKey,
            note: note.trim() || null,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? L.actionFail);
      toast.success(
        L.settlePosOk(
          data.settled,
          formatMoney(data.settledAmount, "MDL", locale),
        ),
      );
      await onSettled();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : L.actionFail);
    } finally {
      setSaving(false);
    }
  }

  function toggleId(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function writtenOffList() {
    if (writtenOff.length === 0) return null;
    return (
      <div className="mb-4">
        <div className="mb-1 text-xs font-medium text-gray-600">{W.writtenOffHeading}</div>
        <ul className="space-y-1 rounded-lg bg-gray-50 px-3 py-2">
          {writtenOff.map((w) => (
            <li key={w.id} className="text-xs text-gray-500">
              <span className="mr-1 font-medium text-gray-700">{w.fullNumber}</span>
              <WriteOffNote info={w} canUndo={!saving} onChanged={changed} />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div
        role="dialog"
        aria-labelledby="pos-settle-title"
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-6 text-gray-900 shadow-xl"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="pos-settle-title" className="text-lg font-bold">
              {L.settlePosTitle}
            </h2>
            <p className="mt-1 text-sm text-gray-500">{L.settlePosHint}</p>
          </div>
          <button
            type="button"
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            onClick={onClose}
            disabled={saving}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm">
          <div className="font-medium text-gray-900">{row.clientName}</div>
          <div className="text-xs text-gray-500">
            {row.buyerIdno}
            {" · "}
            {formatMoney(row.amount, "MDL", locale)}
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : invoices.length === 0 ? (
          <>
            <p className="py-6 text-center text-sm text-gray-500">{L.settlePosNoOpen}</p>
            {writtenOffList()}
          </>
        ) : (
          <>
            <div className="mb-4">
              <div className="mb-2 text-xs font-medium text-gray-600">
                {L.settlePosSelectInvoices}
              </div>
              {single ? (
                <div className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
                  <span className="font-medium">{invoices[0].fullNumber}</span>
                  <span className="ml-2 text-gray-500">
                    {formatMoney(
                      invoices[0].totalAmount,
                      invoices[0].currency || "MDL",
                      locale,
                    )}
                  </span>
                  {remainderLine(invoices[0])}
                </div>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2">
                  {invoices.map((inv) => (
                    <li key={inv.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50">
                        <input
                          type="checkbox"
                          checked={selected.has(inv.id)}
                          onChange={() => toggleId(inv.id)}
                          disabled={saving}
                        />
                        <span className="font-medium">{inv.fullNumber}</span>
                        <span className="ml-auto tabular-nums text-gray-500">
                          {formatMoney(
                            inv.totalAmount,
                            inv.currency || "MDL",
                            locale,
                          )}
                        </span>
                      </label>
                      <div className="pl-8 pr-2">{remainderLine(inv)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {writtenOffList()}

            <div className="mb-4 flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={method === "cash" ? "default" : "outline"}
                onClick={() => setMethod("cash")}
                disabled={saving}
              >
                {L.settlePosCash}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={method === "card" ? "default" : "outline"}
                onClick={() => setMethod("card")}
                disabled={saving}
              >
                {L.settlePosCard}
              </Button>
            </div>

            <div className="mb-4">
              <div className="mb-1 text-xs font-medium text-gray-600">
                {L.settlePosPhoto}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadPhoto(f);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <ImageIcon className="mr-1 h-4 w-4" />
                )}
                {photoName ?? L.settlePosPhotoHint}
              </Button>
            </div>

            <label className="mb-1 block text-xs font-medium text-gray-600">
              {L.settlePosNote}
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mb-5"
              disabled={saving}
            />

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={onClose}
                disabled={saving}
              >
                {L.settlePosCancel}
              </Button>
              <Button
                className="flex-1"
                onClick={() => void submit()}
                disabled={!canSubmit}
              >
                {saving ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : null}
                {L.settlePosConfirm}
              </Button>
            </div>
          </>
        )}
      </div>
      <WriteOffDialog target={writeOff} onClose={() => setWriteOff(null)} onDone={changed} />
    </div>
  );
}
