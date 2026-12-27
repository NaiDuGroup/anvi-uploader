"use client";

/**
 * «Бумажная накладная»: chips, photo strip + viewer, the add / edit form and the row actions
 * (edit, delete, «Верно»). Used on the supplier card («Взаиморасчёты»), the supplier invoice
 * list and the invoice page («Поставщики → Фактуры»). Texts: ru / ro / en (`paperInvoiceLabels`).
 * Modals close by their buttons only (never on a backdrop click), like the rest of the admin.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  ExternalLink,
  FileText,
  ImageIcon,
  Loader2,
  Pencil,
  Plus,
  ScrollText,
  Trash2,
  Upload,
  X as XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { formatMoney, formatShortDate } from "@/lib/reconciliation/labels";
import type { Locale } from "@/lib/i18n/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { getPaperInvoiceLabels, paperErrorText, type PaperInvoiceLabels } from "@/lib/purchasing/paperInvoiceLabels";
import { dayKeyOf } from "@/lib/shop/report/period";
import { parseAmountValue } from "@/lib/settlements/http";
import { CASH_SOURCES, type CashSource } from "@/lib/settlements/cashPaid";
import {
  chisinauToday,
  computePaperVat,
  isFutureDay,
  PAPER_IDNO_PATTERN,
  PAPER_MAX_PHOTOS,
  PAPER_MAX_PHOTO_BYTES,
  PAPER_PHOTO_ACCEPT,
  paperPhotoContentType,
  paperPhotoKind,
  parsePaperInvoiceNumber,
  type DuplicateWarning,
  type PaperPaymentMode,
  type PaperVatMode,
  isPaperLocked,
} from "@/lib/purchasing/paperInvoiceCore";
import type { PaperInvoiceDto } from "@/lib/purchasing/paperInvoices";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "../AdminConfirmDialog";

const API = "/api/admin/purchase-invoices/paper";

export const PAPER_CHIP = "bg-amber-50 text-amber-900 ring-amber-200";
const PENDING_CHIP = "bg-orange-50 text-orange-800 ring-orange-200";

const moneyIn = (locale: Locale) => (n: number | null | undefined) => (n == null ? "—" : formatMoney(n.toFixed(2), "MDL", locale));

/** Labels + money of the interface language. */
function usePaperLabels(): { L: PaperInvoiceLabels; money: (n: number | null | undefined) => string; locale: Locale } {
  const locale = useLanguageStore((s) => s.locale);
  return { L: getPaperInvoiceLabels(locale), money: moneyIn(locale), locale };
}

export const fileUrl = (key: string) => `/api/admin/file-by-key?key=${encodeURIComponent(key)}`;

// ── Chips ───────────────────────────────────────────────────────────────────

export function PaperChips({ pending, className }: { pending?: boolean; className?: string }) {
  const { L } = usePaperLabels();
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      <span
        className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1", PAPER_CHIP)}
        title={L.chipTitle}
      >
        <ScrollText className="h-3 w-3" aria-hidden />
        {L.chip}
      </span>
      {pending ? (
        <span
          className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1", PENDING_CHIP)}
          title={L.pendingTitle}
        >
          {L.pending}
        </span>
      ) : null}
    </span>
  );
}

// ── Photos ──────────────────────────────────────────────────────────────────

function PhotoTile({ k, size, onOpen }: { k: string; size: "sm" | "md"; onOpen: () => void }) {
  const { L } = usePaperLabels();
  const kind = paperPhotoKind(k);
  const box = size === "sm" ? "h-12 w-12" : "h-20 w-20";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-gray-50 hover:border-gray-400",
        box,
      )}
      title={L.photo.open}
      aria-label={L.photo.openAria}
    >
      {kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl(k)} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : kind === "pdf" ? (
        <span className="flex flex-col items-center text-[10px] font-medium text-gray-600">
          <FileText className="h-5 w-5" aria-hidden />
          PDF
        </span>
      ) : (
        <span className="flex flex-col items-center text-[10px] font-medium text-gray-600">
          <ImageIcon className="h-5 w-5" aria-hidden />
          HEIC
        </span>
      )}
    </button>
  );
}

/** Thumbnails; a click opens the viewer (full size, «Открыть отдельно» for PDF / HEIC). */
export function PaperPhotoStrip({ keys, size = "sm" }: { keys: readonly string[]; size?: "sm" | "md" }) {
  const [open, setOpen] = useState<number | null>(null);
  if (keys.length === 0) return null;
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {keys.map((k, i) => (
          <PhotoTile key={k} k={k} size={size} onOpen={() => setOpen(i)} />
        ))}
      </div>
      {open != null ? <PhotoViewer keys={keys} index={open} onIndex={setOpen} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function PhotoViewer({
  keys,
  index,
  onIndex,
  onClose,
}: {
  keys: readonly string[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const { L } = usePaperLabels();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex((index + 1) % keys.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + keys.length) % keys.length);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, keys.length, onClose, onIndex]);
  const k = keys[index]!;
  const kind = paperPhotoKind(k);
  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-black/85" role="dialog" aria-modal aria-label={L.photo.viewerAria}>
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-white">
        <span className="tabular-nums">
          {index + 1} / {keys.length}
        </span>
        <div className="flex items-center gap-1">
          <a
            href={fileUrl(k)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center gap-1 rounded-md px-3 hover:bg-white/10"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            {L.photo.openSeparately}
          </a>
          <button type="button" onClick={onClose} className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-white/10" aria-label={L.photo.close}>
            <XIcon className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        {kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl(k)} alt={L.photo.viewerAria} className="max-h-full max-w-full object-contain" />
        ) : kind === "pdf" ? (
          <iframe src={fileUrl(k)} title={L.photo.pdfTitle} className="h-full w-full max-w-4xl rounded bg-white" />
        ) : (
          <p className="max-w-sm text-center text-sm text-white/80">
            {L.photo.heicNote}
          </p>
        )}
      </div>
      {keys.length > 1 ? (
        <div className="flex justify-center gap-2 pb-3">
          <Button variant="outline" className="h-10" onClick={() => onIndex((index - 1 + keys.length) % keys.length)}>
            {L.photo.prev}
          </Button>
          <Button variant="outline" className="h-10" onClick={() => onIndex((index + 1) % keys.length)}>
            {L.photo.next}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ── Form ────────────────────────────────────────────────────────────────────

export interface PaperSupplier {
  idno: string;
  name: string;
}

const vatOptions = (L: PaperInvoiceLabels): Array<{ value: PaperVatMode; label: string }> => [
  { value: "20", label: "20 %" },
  { value: "8", label: "8 %" },
  { value: "0", label: "0 %" },
  { value: "none", label: L.vatNone },
  { value: "amount", label: L.vatAmountMode },
];

const PAYMENT_MODES: readonly PaperPaymentMode[] = ["unpaid", "cash", "card"];

type Photo = { key: string; name: string };

/** HEIC → JPEG in the browser when it can decode it (Safari); otherwise the original goes up. */
async function maybeConvertHeic(file: File): Promise<{ blob: Blob; name: string; converted: boolean }> {
  const type = paperPhotoContentType(file.name, file.type);
  if (type !== "image/heic" && type !== "image/heif") return { blob: file, name: file.name, converted: false };
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    if (!blob) throw new Error("no blob");
    return { blob, name: file.name.replace(/\.(heic|heif)$/i, ".jpg"), converted: true };
  } catch {
    return { blob: file, name: file.name, converted: false };
  }
}

async function readError(res: Response, L: PaperInvoiceLabels): Promise<{ message: string; code: string | null; warnings: DuplicateWarning[] }> {
  const body = (await res.json().catch(() => null)) as { error?: string; message?: string; warnings?: DuplicateWarning[] } | null;
  return {
    message: paperErrorText(L, body, res.status),
    code: body?.error ?? null,
    warnings: Array.isArray(body?.warnings) ? body!.warnings : [],
  };
}

function todayKey(): string {
  return chisinauToday();
}

function SupplierPicker({ value, onChange }: { value: PaperSupplier | null; onChange: (s: PaperSupplier | null) => void }) {
  const { L } = usePaperLabels();
  const P = L.picker;
  const [q, setQ] = useState("");
  const [list, setList] = useState<PaperSupplier[]>([]);
  const [manual, setManual] = useState(false);
  const [idno, setIdno] = useState("");
  const [name, setName] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (manual || value) return;
    if (timer.current) clearTimeout(timer.current);
    // Under 2 letters nothing is searched; the list is hidden below (no state reset here).
    if (q.trim().length < 2) return;
    timer.current = setTimeout(async () => {
      const res = await fetch(`${API}/suppliers?q=${encodeURIComponent(q.trim())}`, { headers: { "x-no-error-toast": "1" } }).catch(() => null);
      if (!res?.ok) return;
      const body = (await res.json()) as { suppliers: PaperSupplier[] };
      setList(body.suppliers);
    }, 250);
  }, [q, manual, value]);

  const shown = q.trim().length >= 2 ? list : [];
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
        <span className="min-w-0">
          <span className="block truncate font-medium text-gray-900">{value.name}</span>
          <span className="block text-xs tabular-nums text-gray-500">IDNO {value.idno}</span>
        </span>
        <button type="button" className="h-10 shrink-0 px-2 text-xs text-gray-500 underline md:h-auto" onClick={() => onChange(null)}>
          {P.other}
        </button>
      </div>
    );
  }
  if (manual) {
    const idnoOk = PAPER_IDNO_PATTERN.test(idno.trim());
    const ok = idnoOk && name.trim().length > 0;
    return (
      <div className="space-y-2 rounded-lg border border-gray-200 p-2.5">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[10rem_1fr]">
          <Input value={idno} onChange={(e) => setIdno(e.target.value.replace(/\s+/g, ""))} placeholder={P.idnoPlaceholder} inputMode="numeric" className="h-11 md:h-9" aria-label={P.idnoAria} />
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={P.namePlaceholder} className="h-11 md:h-9" aria-label={P.nameAria} />
        </div>
        {idno.trim() && !idnoOk ? <p className="text-[11px] text-rose-700">{P.idnoHint}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" className="h-10 md:h-8" disabled={!ok} onClick={() => onChange({ idno: idno.trim(), name: name.trim() })}>
            {P.done}
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-10 md:h-8" onClick={() => setManual(false)}>
            {P.searchKnown}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={P.searchPlaceholder} className="h-11 md:h-9" aria-label={P.searchAria} />
      {shown.length > 0 ? (
        <ul className="max-h-48 overflow-y-auto rounded-lg border border-gray-200">
          {shown.map((s) => (
            <li key={s.idno}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50 md:min-h-0"
                onClick={() => onChange(s)}
              >
                <span className="min-w-0 truncate text-gray-900">{s.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-gray-500">{s.idno}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : q.trim().length >= 2 ? (
        <p className="text-xs text-gray-500">{P.notFound}</p>
      ) : null}
      <button type="button" className="min-h-10 text-xs text-gray-600 underline md:min-h-0" onClick={() => setManual(true)}>
        {P.newSupplier}
      </button>
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} aria-disabled={disabled || undefined} className="flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-10 flex-1 rounded-md px-2.5 py-1 text-sm font-medium disabled:cursor-not-allowed md:min-h-8",
            value === o.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900 disabled:hover:text-gray-600",
            disabled && value !== o.value && "opacity-50",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const LABEL = "mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500";

export function PaperInvoiceDialog(props: {
  open: boolean;
  /** Fixed supplier (supplier card); null = pick one in the form. */
  supplier?: PaperSupplier | null;
  /** Edit this row; absent = create. */
  invoice?: PaperInvoiceDto | null;
  /** Create: photos already in storage (`paper-invoices/<idno>/…`, e.g. from a «Купил» note). */
  initialPhotoKeys?: string[];
  onClose: () => void;
  onSaved: (invoice: PaperInvoiceDto) => void;
}) {
  return props.open ? <PaperInvoiceDialogBody {...props} /> : null;
}

function PaperInvoiceDialogBody({
  supplier: fixedSupplier,
  invoice,
  initialPhotoKeys,
  onClose,
  onSaved,
}: {
  supplier?: PaperSupplier | null;
  invoice?: PaperInvoiceDto | null;
  initialPhotoKeys?: string[];
  onClose: () => void;
  onSaved: (invoice: PaperInvoiceDto) => void;
}) {
  const { L, money } = usePaperLabels();
  const F = L.form;
  const editing = Boolean(invoice);
  const [supplier, setSupplier] = useState<PaperSupplier | null>(
    invoice?.supplierIdno ? { idno: invoice.supplierIdno, name: invoice.supplierName ?? invoice.supplierIdno } : fixedSupplier ?? null,
  );
  // `document` is the number as typed on paper (never the internal «BF» seria / «#2» tail).
  const [number, setNumber] = useState(invoice ? invoice.document : "");
  const [issueDate, setIssueDate] = useState(invoice?.issueDate ? dayKeyOf(new Date(invoice.issueDate)) : todayKey());
  const [total, setTotal] = useState(invoice?.totalAmount != null ? invoice.totalAmount.toFixed(2) : "");
  const [vatMode, setVatMode] = useState<PaperVatMode>(invoice?.vatMode ?? "20");
  const [vatTyped, setVatTyped] = useState(invoice?.vatMode === "amount" && invoice.vatAmount != null ? invoice.vatAmount.toFixed(2) : "");
  const [note, setNote] = useState(invoice?.note ?? "");
  const [photos, setPhotos] = useState<Photo[]>(() =>
    (invoice?.photoKeys ?? initialPhotoKeys ?? []).map((k) => ({ key: k, name: k.split("/").pop() ?? k })),
  );
  const [uploading, setUploading] = useState(0);
  const [payment, setPayment] = useState<PaperPaymentMode>(invoice?.paymentMode ?? "unpaid");
  const [cashSource, setCashSource] = useState<CashSource>(
    invoice?.cashSource === "till" || invoice?.cashSource === "owner" || invoice?.cashSource === "staff" ? invoice.cashSource : "unknown",
  );
  const [paidAt, setPaidAt] = useState(invoice?.paidAt ? dayKeyOf(new Date(invoice.paidAt)) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<DuplicateWarning[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  useBodyScrollLock(true);
  // Being paid (maib order / confirmed payment): amount, VAT and cash / card are fixed (the server refuses too).
  const lock = editing && isPaperLocked(invoice?.lock) ? invoice!.lock! : null;
  const lockText = lock
    ? F.lock(
        [lock.orderNumber ? F.lockOrder(lock.orderNumber) : null, lock.allocated > 0.005 ? F.lockPaid(money(lock.allocated)) : null].filter(
          (x): x is string => Boolean(x),
        ),
      )
    : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && uploading === 0) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, uploading, onClose]);

  const totalNum = parseAmountValue(total);
  const vatNum = vatMode === "amount" ? parseAmountValue(vatTyped) : null;
  const vat = totalNum != null && totalNum > 0 ? computePaperVat(totalNum, vatMode, vatNum) : null;
  const parsedNumber = number.trim() ? parsePaperInvoiceNumber(number) : null;
  const numberHint = !parsedNumber
    ? F.numberHint
    : !parsedNumber.ok
      ? parsedNumber.error === "efactura_number"
        ? F.numberEfactura
        : F.numberCheck
      : parsedNumber.kind === "standard"
        ? F.numberStandard(parsedNumber.seria, parsedNumber.number)
        : F.numberFree;
  const today = todayKey();
  const dateInFuture = Boolean(issueDate) && isFutureDay(issueDate);
  const paidInFuture = payment !== "unpaid" && Boolean(paidAt) && isFutureDay(paidAt);

  const canSave =
    !busy &&
    uploading === 0 &&
    supplier != null &&
    parsedNumber?.ok === true &&
    Boolean(issueDate) &&
    !dateInFuture &&
    !paidInFuture &&
    vat != null &&
    photos.length > 0;

  async function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = [...list].slice(0, Math.max(0, PAPER_MAX_PHOTOS - photos.length));
    if (list.length > files.length) toast.message(F.maxPhotos(PAPER_MAX_PHOTOS));
    for (const original of files) {
      if (!paperPhotoContentType(original.name, original.type)) {
        toast.error(F.badType(original.name));
        continue;
      }
      if (original.size > PAPER_MAX_PHOTO_BYTES) {
        toast.error(F.tooBig(original.name));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const { blob, name, converted } = await maybeConvertHeic(original);
        const contentType = paperPhotoContentType(name, blob.type || original.type)!;
        const pre = await fetch(`${API}/photos`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idno: supplier?.idno ?? "unknown", fileName: name, contentType, size: blob.size }),
        });
        if (!pre.ok) throw new Error((await readError(pre, L)).message);
        const p = (await pre.json()) as { uploadUrl: string; fileKey: string; contentType: string };
        const put = await fetch(p.uploadUrl, { method: "PUT", body: blob, headers: { "Content-Type": p.contentType } });
        if (!put.ok) throw new Error(F.uploadRetry);
        setPhotos((cur) => [...cur, { key: p.fileKey, name }]);
        if (!converted && paperPhotoKind(p.fileKey) === "heic") {
          toast.message(F.heicSaved);
        }
      } catch (e) {
        toast.error(e instanceof Error && e.message ? e.message : F.uploadFailed);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  async function save(force: boolean) {
    if (!canSave || !supplier || totalNum == null) return;
    setBusy(true);
    setError(null);
    const body = {
      supplierIdno: supplier.idno,
      supplierName: supplier.name,
      number: number.trim(),
      issueDate,
      // Locked: the money fields are not sent at all (a PATCH keeps what is not sent).
      ...(lock ? {} : { totalAmount: totalNum, vatMode, vatAmount: vatMode === "amount" ? vatNum : null }),
      note: note.trim() || null,
      photoKeys: photos.map((p) => p.key),
      ...(lock && payment !== "unpaid"
        ? {}
        : {
            payment:
              payment === "cash"
                ? { mode: "cash", source: cashSource, paidAt: paidAt || null }
                : payment === "card"
                  ? { mode: "card", paidAt: paidAt || null }
                  : { mode: "unpaid" },
          }),
      force,
    };
    try {
      const res = await fetch(editing ? `${API}/${encodeURIComponent(invoice!.id)}` : API, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", "x-no-error-toast": "1" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await readError(res, L);
        if (err.code === "duplicate" && err.warnings.length > 0) {
          setWarnings(err.warnings);
          return;
        }
        setError(err.message);
        return;
      }
      const r = (await res.json()) as { invoice: PaperInvoiceDto };
      toast.success(editing ? F.savedEdit : F.savedNew);
      onSaved(r.invoice);
    } catch {
      setError(F.offline);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal aria-labelledby="paper-invoice-title">
      <div className="absolute inset-0 z-0 touch-none" aria-hidden />
      <div className="relative z-10 max-h-[94dvh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-2xl border border-gray-200 bg-white p-4 shadow-xl sm:rounded-2xl sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 ring-1 ring-amber-100">
            <ScrollText className="h-5 w-5 text-amber-700" aria-hidden />
          </div>
          <div className="min-w-0">
            <h2 id="paper-invoice-title" className="text-base font-semibold text-gray-900 sm:text-lg">
              {editing ? F.titleEdit(invoice!.document) : F.titleAdd}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{F.intro}</p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <span className={LABEL}>{F.supplier}</span>
            {fixedSupplier && !editing ? (
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                <span className="block truncate font-medium text-gray-900">{fixedSupplier.name}</span>
                <span className="block text-xs tabular-nums text-gray-500">IDNO {fixedSupplier.idno}</span>
              </div>
            ) : (
              <SupplierPicker value={supplier} onChange={setSupplier} />
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className={LABEL}>{F.number}</span>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="AAX0546002" className="h-11 uppercase md:h-9" autoComplete="off" />
              <span className={cn("mt-0.5 block text-[11px]", parsedNumber && !parsedNumber.ok ? "text-rose-700" : "text-gray-400")}>{numberHint}</span>
            </label>
            <label className="block text-sm">
              <span className={LABEL}>{F.date}</span>
              <Input
                type="date"
                value={issueDate}
                max={today}
                onChange={(e) => setIssueDate(e.target.value)}
                className="h-11 md:h-9"
                aria-invalid={dateInFuture || undefined}
              />
              {dateInFuture ? <span className="mt-0.5 block text-[11px] text-rose-700">{F.dateFuture}</span> : null}
            </label>
          </div>

          {lockText ? (
            <p id="paper-lock-note" className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{lockText}</span>
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className={LABEL}>{F.total}</span>
              <Input
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                placeholder="11 681,04"
                inputMode="decimal"
                className="h-11 tabular-nums md:h-9"
                disabled={lock !== null}
                aria-describedby={lock ? "paper-lock-note" : undefined}
              />
            </label>
            {vatMode === "amount" ? (
              <label className="block text-sm">
                <span className={LABEL}>{F.vatAmount}</span>
                <Input
                  value={vatTyped}
                  onChange={(e) => setVatTyped(e.target.value)}
                  placeholder="1 946,84"
                  inputMode="decimal"
                  className="h-11 tabular-nums md:h-9"
                  disabled={lock !== null}
                />
              </label>
            ) : null}
          </div>
          <div>
            <span className={LABEL}>{F.vat}</span>
            <Segmented value={vatMode} options={vatOptions(L)} onChange={setVatMode} ariaLabel={F.vat} disabled={lock !== null} />
            <p className="mt-1 text-xs tabular-nums text-gray-500">
              {vat
                ? F.vatLine(money(vat.vatAmount), money(vat.totalExVat))
                : totalNum != null && vatMode === "amount" && vatNum != null
                  ? F.vatTooBig
                  : F.enterTotal}
            </p>
          </div>

          <div>
            <span className={LABEL}>{F.photos(photos.length, PAPER_MAX_PHOTOS)}</span>
            <div className="flex flex-wrap items-start gap-2">
              {photos.map((p) => (
                <div key={p.key} className="relative">
                  <PaperPhotoStrip keys={[p.key]} size="md" />
                  <button
                    type="button"
                    className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm hover:text-rose-700"
                    aria-label={F.removePhoto}
                    title={F.removePhoto}
                    onClick={() => setPhotos((cur) => cur.filter((x) => x.key !== p.key))}
                  >
                    <XIcon className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              ))}
              {photos.length < PAPER_MAX_PHOTOS ? (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={uploading > 0}
                  className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-gray-300 text-[11px] text-gray-500 hover:border-gray-400 hover:text-gray-700"
                >
                  {uploading > 0 ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Upload className="h-5 w-5" aria-hidden />}
                  {uploading > 0 ? F.uploading : F.addPhoto}
                </button>
              ) : null}
            </div>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={PAPER_PHOTO_ACCEPT}
              className="hidden"
              onChange={(e) => void addFiles(e.target.files)}
            />
            <p className="mt-1 text-[11px] text-gray-400">{F.photosHint}</p>
          </div>

          <fieldset>
            <legend className={LABEL}>{F.paymentLegend}</legend>
            <div className="space-y-1.5">
              {PAYMENT_MODES.map((value) => {
                const o = { value, ...L.payment[value] };
                const off = lock !== null && o.value !== "unpaid" && payment !== o.value;
                return (
                <label
                  key={o.value}
                  className={cn(
                    "flex min-h-11 items-center gap-2.5 rounded-lg border px-3 py-2 text-sm",
                    off ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                    payment === o.value ? "border-amber-400 bg-amber-50/60 text-gray-900" : "border-gray-200 text-gray-700",
                  )}
                >
                  <input
                    type="radio"
                    name="paper-payment"
                    checked={payment === o.value}
                    onChange={() => setPayment(o.value)}
                    disabled={off}
                    className="h-4 w-4 accent-amber-600"
                  />
                  <span>
                    {o.label} <span className="text-xs text-gray-500">— {o.hint}</span>
                  </span>
                </label>
                );
              })}
            </div>
            {payment === "cash" ? (
              <div className="mt-2 space-y-1.5 rounded-lg border border-gray-200 p-2.5">
                {CASH_SOURCES.map((s) => (
                  <label key={s} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-gray-700 md:min-h-0">
                    <input type="radio" name="paper-cash-source" checked={cashSource === s} onChange={() => setCashSource(s)} className="h-4 w-4 accent-teal-600" />
                    {L.cashSource[s]}
                  </label>
                ))}
              </div>
            ) : null}
            {payment !== "unpaid" ? (
              <label className="mt-2 block text-sm">
                <span className="mb-1 block text-xs text-gray-500">{F.paidAt}</span>
                <Input
                  type="date"
                  value={paidAt}
                  max={today}
                  onChange={(e) => setPaidAt(e.target.value)}
                  className="h-11 md:h-9"
                  aria-invalid={paidInFuture || undefined}
                />
                {paidInFuture ? <span className="mt-0.5 block text-[11px] text-rose-700">{F.dateFuture}</span> : null}
              </label>
            ) : null}
          </fieldset>

          <label className="block text-sm">
            <span className={LABEL}>{F.note}</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 1000))}
              rows={2}
              placeholder={F.notePlaceholder}
              className="w-full rounded-md border border-gray-200 px-3 py-2 text-base focus:border-gray-400 focus:outline-none md:text-sm"
            />
          </label>

          {warnings.length > 0 ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                {F.dupTitle}
              </div>
              <ul className="mt-1.5 space-y-0.5 text-xs">
                {warnings.map((w) => (
                  <li key={w.id}>
                    {F.dupLine(F.dupSource[w.source], w.document, formatShortDate(w.issueDate), money(w.total))}
                    {w.kind === "same_number" ? F.dupSameNumber : F.dupSameTotal}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-xs">{F.dupHint}</p>
            </div>
          ) : null}
          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onClose} disabled={busy}>
            {F.cancel}
          </Button>
          <Button type="button" className="h-11 gap-2 md:h-9" disabled={!canSave} onClick={() => void save(warnings.length > 0)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
            {warnings.length > 0 ? F.saveAnyway : F.save}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Buttons / row actions ───────────────────────────────────────────────────

export function AddPaperInvoiceButton({
  supplier,
  onSaved,
  disabled,
  disabledTitle,
  className,
  size = "sm",
  preparePhotos,
}: {
  supplier?: PaperSupplier | null;
  onSaved: (invoice: PaperInvoiceDto) => void;
  disabled?: boolean;
  disabledTitle?: string;
  className?: string;
  size?: "sm" | "default";
  /** Photos to start the form with (e.g. a «Купил» note's), fetched when the button is pressed. */
  preparePhotos?: () => Promise<string[]>;
}) {
  const [open, setOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [initialPhotoKeys, setInitialPhotoKeys] = useState<string[] | undefined>(undefined);
  const { L } = usePaperLabels();
  async function start() {
    if (!preparePhotos) return setOpen(true);
    setPreparing(true);
    try {
      setInitialPhotoKeys(await preparePhotos());
    } catch {
      // The form still opens: the photos can be added by hand.
      setInitialPhotoKeys(undefined);
    } finally {
      setPreparing(false);
    }
    setOpen(true);
  }
  return (
    <>
      <Button
        type="button"
        size={size}
        variant="outline"
        className={cn("h-10 gap-1.5 md:h-9", className)}
        disabled={disabled || preparing}
        title={disabled ? disabledTitle : L.add.title}
        onClick={() => void start()}
      >
        {preparing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
        {L.add.label}
      </Button>
      <PaperInvoiceDialog
        open={open}
        supplier={supplier ?? null}
        initialPhotoKeys={initialPhotoKeys}
        onClose={() => setOpen(false)}
        onSaved={(inv) => {
          setOpen(false);
          onSaved(inv);
        }}
      />
    </>
  );
}

/** «Изменить» / «Удалить» / «Верно» for one paper row + the entered / checked line. */
export function PaperInvoiceActions({
  invoice,
  canWrite,
  canConfirm,
  onChanged,
  onDeleted,
  compact = true,
}: {
  invoice: PaperInvoiceDto;
  canWrite: boolean;
  canConfirm: boolean;
  onChanged: () => void;
  onDeleted?: () => void;
  compact?: boolean;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState<"delete" | "confirm" | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const { L, money } = usePaperLabels();
  const A = L.actions;
  const who = useMemo(() => {
    const parts: string[] = [];
    if (invoice.enteredByName || invoice.enteredAt) {
      parts.push(A.entered(invoice.enteredByName ?? "—", invoice.enteredAt ? formatShortDate(invoice.enteredAt) : null));
    }
    if (invoice.reviewedAt && invoice.reviewedByName && invoice.reviewedByName !== invoice.enteredByName) {
      parts.push(A.checked(invoice.reviewedByName));
    }
    return parts.join(" · ");
  }, [invoice, A]);

  async function remove() {
    setBusy("delete");
    setDeleteError(null);
    try {
      const res = await fetch(`${API}/${encodeURIComponent(invoice.id)}`, { method: "DELETE", headers: { "x-no-error-toast": "1" } });
      if (!res.ok) {
        setDeleteError((await readError(res, L)).message);
        return;
      }
      setDeleteOpen(false);
      toast.success(A.removed);
      (onDeleted ?? onChanged)();
    } catch {
      setDeleteError(A.offline);
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    setBusy("confirm");
    try {
      const res = await fetch(`${API}/${encodeURIComponent(invoice.id)}/confirm`, { method: "POST", headers: { "x-no-error-toast": "1" } });
      if (!res.ok) {
        toast.error((await readError(res, L)).message);
        return;
      }
      toast.success(A.confirmed);
      onChanged();
    } finally {
      setBusy(null);
    }
  }

  const btn = compact ? "h-10 gap-1 px-2 text-[11px] md:h-7" : "h-10 gap-1.5 md:h-9";
  return (
    <div className="space-y-1.5">
      {invoice.photoKeys.length > 0 ? <PaperPhotoStrip keys={invoice.photoKeys} size={compact ? "sm" : "md"} /> : null}
      {invoice.note ? <div className="break-words text-xs text-gray-500">{invoice.note}</div> : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {who ? <span className="text-[11px] text-gray-400">{who}</span> : null}
        {canConfirm && !invoice.reviewedAt ? (
          <Button size="sm" className={btn} disabled={busy !== null} onClick={() => void confirm()}>
            {busy === "confirm" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
            {A.confirm}
          </Button>
        ) : null}
        {canWrite ? (
          <>
            <Button size="sm" variant="outline" className={btn} disabled={busy !== null} onClick={() => setEditOpen(true)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden />
              {A.edit}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className={cn(btn, "text-rose-700 hover:text-rose-800")}
              disabled={busy !== null}
              onClick={() => {
                setDeleteError(null);
                setDeleteOpen(true);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {A.remove}
            </Button>
          </>
        ) : null}
      </div>
      <PaperInvoiceDialog
        open={editOpen}
        invoice={invoice}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          onChanged();
        }}
      />
      <AdminConfirmDialog
        open={deleteOpen}
        title={A.deleteTitle}
        description={A.deleteText(invoice.document, formatShortDate(invoice.issueDate), money(invoice.totalAmount))}
        confirmLabel={A.remove}
        cancelLabel={A.cancel}
        busy={busy === "delete"}
        error={deleteError}
        onConfirm={() => void remove()}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}
