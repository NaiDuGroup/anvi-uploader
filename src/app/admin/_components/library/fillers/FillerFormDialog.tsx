"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Layers, Loader2, Upload } from "lucide-react";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { uploadFile } from "@/app/admin/_components/orderForms/uploadHelpers";
import { defaultLibraryTitle } from "@/lib/library/libraryKeys";
import { useLocalFileMeta } from "@/lib/files/useLocalFileMeta";
import {
  LF_FILLER_FILE_ACCEPT,
  LF_FILLER_FILE_MAX_BYTES,
  LF_FILLER_KINDS,
  LF_FILLER_LIMIT_DEFAULT,
  LF_FILLER_LIMIT_MAX,
  LF_FILLER_SHELF_MAX,
  LF_FILLER_SIDE_MAX_CM,
  LF_FILLER_SIDE_MIN_CM,
  LF_FILLER_TITLE_MAX,
  isLfFillerFileName,
  lfFillerWarnings,
  type LfFillerDesignJson,
  type LfFillerKind,
} from "@/lib/lfFillers/fillerTypes";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { LibrarySheet, sheetCancelClass, sheetInputClass, sheetPrimaryClass } from "../LibrarySheet";
import { ThumbImage } from "../LibraryThumb";
import { FILLERS_URL, fillerFetch, fillerThumbUrl, fillerWarningText } from "./fillersClient";

const parseNumber = (v: string) => (v.trim() === "" ? NaN : Number(v.trim().replace(",", ".")));

/** New design (file upload) or edit of one: title, material, size, limit, pieces on the shelf. */
export function FillerFormDialog({
  design,
  onClose,
  onSaved,
}: {
  design: LfFillerDesignJson | null;
  onClose: () => void;
  onSaved: (design: LfFillerDesignJson) => void;
}) {
  const d = useLanguageStore((s) => s.t.lfFillers);
  const locale = useLanguageStore((s) => s.t.library.meta.numberLocale);
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState(design?.title ?? "");
  const [kind, setKind] = useState<LfFillerKind>(design?.materialKind ?? "oracal");
  const [width, setWidth] = useState(design ? String(design.widthCm) : "");
  const [height, setHeight] = useState(design ? String(design.heightCm) : "");
  const [limit, setLimit] = useState(String(design?.stockLimit ?? LF_FILLER_LIMIT_DEFAULT));
  const [shelfSeen, setShelfSeen] = useState(design?.onShelf ?? 0);
  const [shelf, setShelf] = useState(String(design?.onShelf ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const localMeta = useLocalFileMeta(file);

  const widthCm = parseNumber(width);
  const heightCm = parseNumber(height);
  const facts = design ?? localMeta;
  const warnings = lfFillerWarnings(facts, widthCm > 0 && heightCm > 0 ? { widthCm, heightCm } : null);
  const materialLocked = design !== null && (design.printedTotal > 0 || design.onShelf > 0);

  const pickFile = (next: File | null) => {
    if (!next) return;
    if (!isLfFillerFileName(next.name)) return setError(d.errors.unsupported_file);
    if (next.size > LF_FILLER_FILE_MAX_BYTES) return setError(d.errors.file_too_large);
    setError(null);
    setFile(next);
    if (!title.trim()) setTitle(defaultLibraryTitle(next.name).slice(0, LF_FILLER_TITLE_MAX));
  };

  const save = async () => {
    const stockLimit = parseNumber(limit);
    const onShelf = parseNumber(shelf);
    const sideOk = (v: number) => v >= LF_FILLER_SIDE_MIN_CM && v <= LF_FILLER_SIDE_MAX_CM;
    if (!design && !file) return setError(d.needFile);
    if (!title.trim()) return setError(d.needTitle);
    if (!sideOk(widthCm) || !sideOk(heightCm)) return setError(d.needSize(LF_FILLER_SIDE_MIN_CM, LF_FILLER_SIDE_MAX_CM));
    if (!Number.isInteger(stockLimit) || stockLimit < 1 || stockLimit > LF_FILLER_LIMIT_MAX) return setError(d.needLimit(LF_FILLER_LIMIT_MAX));
    if (design && (!Number.isInteger(onShelf) || onShelf < 0 || onShelf > LF_FILLER_SHELF_MAX)) return setError(d.needShelf);
    setBusy(true);
    setError(null);
    const values = { title: title.trim(), materialKind: kind, widthCm, heightCm, stockLimit };
    let body: Record<string, unknown>;
    if (design) {
      body = { ...values, ...(onShelf !== shelfSeen ? { onShelf: { from: shelfSeen, to: onShelf } } : {}) };
    } else {
      try {
        // Goes to `uploads/` first; the server checks it and copies it where files are kept for good.
        const up = await uploadFile(file!);
        body = { ...values, fileKey: up.fileUrl, fileName: up.fileName };
      } catch {
        setBusy(false);
        return setError(d.uploadFailed);
      }
    }
    const res = await fillerFetch<{ item: LfFillerDesignJson }>(design ? `${FILLERS_URL}/${design.id}` : FILLERS_URL, {
      method: design ? "PATCH" : "POST",
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (res.ok) return onSaved(res.data.item);
    if (res.code === "shelf_changed") {
      const now = (res.body.item as LfFillerDesignJson).onShelf;
      setShelfSeen(now);
      setShelf(String(now));
    }
    setError(res.error);
  };

  const label = "mb-1 block text-sm font-medium text-gray-700";
  const hint = "mt-1 text-xs text-gray-500";
  return (
    <LibrarySheet
      title={design ? d.editTitle : d.addTitle}
      icon={<Layers className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />}
      onClose={onClose}
      busy={busy}
      testId="filler-form"
      footer={
        <>
          <button type="button" className={sheetCancelClass} onClick={onClose} disabled={busy}>
            {d.cancel}
          </button>
          <button type="button" className={sheetPrimaryClass} onClick={() => void save()} disabled={busy} data-testid="filler-save">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {busy ? d.saving : d.save}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {design ? (
          <div className="flex items-center gap-3">
            <ThumbImage src={fillerThumbUrl(design.id)} fileName={design.fileName} className="h-16 w-16 shrink-0 rounded-lg border border-gray-200" />
            <p className="min-w-0 truncate text-xs text-gray-500" title={design.fileName}>
              {design.fileName}
            </p>
          </div>
        ) : (
          <div>
            <span className={label}>{d.file}</span>
            <input
              ref={fileInput}
              type="file"
              accept={LF_FILLER_FILE_ACCEPT}
              className="hidden"
              data-testid="filler-file"
              onChange={(e) => {
                pickFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={sheetCancelClass} onClick={() => fileInput.current?.click()} disabled={busy}>
                <Upload className="h-4 w-4" aria-hidden />
                {file ? d.changeFile : d.chooseFile}
              </button>
              {file ? <span className="min-w-0 max-w-full break-all text-sm text-gray-800">{file.name}</span> : null}
            </div>
            <p className={hint}>{d.fileHint}</p>
          </div>
        )}
        <label className="block">
          <span className={label}>{d.title}</span>
          <input className={sheetInputClass} value={title} maxLength={LF_FILLER_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} disabled={busy} data-testid="filler-title" />
        </label>
        <div>
          <span className={label}>{d.material}</span>
          <MenuSelect<LfFillerKind>
            value={kind}
            onChange={setKind}
            options={LF_FILLER_KINDS.map((k) => ({ value: k, label: d.kinds[k] }))}
            ariaLabel={d.material}
            disabled={busy || materialLocked}
          />
          {materialLocked ? <p className={hint}>{d.materialLocked}</p> : null}
        </div>
        <div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={label}>{d.width}</span>
              <input className={sheetInputClass} inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} disabled={busy} data-testid="filler-width" />
            </label>
            <label className="block">
              <span className={label}>{d.height}</span>
              <input className={sheetInputClass} inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} disabled={busy} data-testid="filler-height" />
            </label>
          </div>
          <p className={hint}>{d.sizeHint[kind]}</p>
        </div>
        {warnings.length > 0 ? (
          <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="filler-warnings">
            {warnings.map((w) => (
              <li key={w.code} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                {fillerWarningText(d, locale, w)}
              </li>
            ))}
          </ul>
        ) : null}
        <label className="block">
          <span className={label}>{d.limit}</span>
          <input className={sheetInputClass} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} disabled={busy} data-testid="filler-limit" />
          <span className={`${hint} block`}>{d.limitHint}</span>
        </label>
        {design ? (
          <label className="block">
            <span className={label}>{d.onShelf}</span>
            <input className={sheetInputClass} inputMode="numeric" value={shelf} onChange={(e) => setShelf(e.target.value)} disabled={busy} data-testid="filler-shelf" />
            <span className={`${hint} block`}>{d.onShelfHint}</span>
          </label>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        ) : null}
      </div>
    </LibrarySheet>
  );
}
