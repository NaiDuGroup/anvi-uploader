"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Archive, ArchiveRestore, BookMarked, Loader2, Minus, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminConfirmDialog } from "@/app/admin/_components/AdminConfirmDialog";
import { LibrarySectionTabs } from "@/app/admin/_components/library/LibrarySectionTabs";
import { ThumbImage } from "@/app/admin/_components/library/LibraryThumb";
import { FillerFormDialog } from "@/app/admin/_components/library/fillers/FillerFormDialog";
import {
  FILLERS_URL,
  fillerFetch,
  fillerSizeText,
  fillerThumbUrl,
  fillerWarningText,
} from "@/app/admin/_components/library/fillers/fillersClient";
import { LF_FILLER_KINDS, lfFillerWarnings, type LfFillerDesignJson, type LfFillerKind } from "@/lib/lfFillers/fillerTypes";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";

/** «Для остатков»: own artwork the workshop prints in the empty spots of roll layouts. */
export default function FillersPageClient({ canManage }: { canManage: boolean }) {
  const { t } = useLanguageStore();
  const d = t.lfFillers;
  const locale = t.library.meta.numberLocale;
  const [kind, setKind] = useState<LfFillerKind | "all">("all");
  const [archived, setArchived] = useState(false);
  const [loaded, setLoaded] = useState<{ archived: boolean; items: LfFillerDesignJson[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ design: LfFillerDesignJson | null } | null>(null);
  const [archiving, setArchiving] = useState<LfFillerDesignJson | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (inArchive: boolean) => {
    const mine = ++seq.current;
    const res = await fillerFetch<{ items: LfFillerDesignJson[] }>(`${FILLERS_URL}${inArchive ? "?archived=1" : ""}`);
    if (mine !== seq.current) return;
    if (res.ok) {
      setLoaded({ archived: inArchive, items: res.data.items });
      setError(null);
    } else setError(res.error);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refetch when the archive switch changes
    void load(archived);
  }, [load, archived]);

  const items = loaded && loaded.archived === archived ? loaded.items : null;
  const shown = items?.filter((i) => kind === "all" || i.materialKind === kind) ?? null;

  const replaceItem = (next: LfFillerDesignJson) =>
    setLoaded((prev) => prev && { ...prev, items: prev.items.map((i) => (i.id === next.id ? next : i)) });

  const patch = async (item: LfFillerDesignJson, body: Record<string, unknown>): Promise<LfFillerDesignJson | null> => {
    setBusyId(item.id);
    setError(null);
    const res = await fillerFetch<{ item: LfFillerDesignJson }>(`${FILLERS_URL}/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    setBusyId(null);
    if (res.ok) return res.data.item;
    setError(`${item.title}: ${res.error}`);
    if (res.body.item) replaceItem(res.body.item as LfFillerDesignJson);
    return null;
  };

  const changeShelf = async (item: LfFillerDesignJson, by: number) => {
    const next = await patch(item, { onShelf: { from: item.onShelf, to: item.onShelf + by } });
    if (next) replaceItem(next);
  };

  const setArchivedFlag = async (item: LfFillerDesignJson, value: boolean) => {
    const next = await patch(item, { archived: value });
    if (next) setLoaded((prev) => prev && { ...prev, items: prev.items.filter((i) => i.id !== item.id) });
  };

  const iconBtn =
    "inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-40";

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-6">
      <h1 className="mb-3 flex items-center gap-2 text-xl font-bold text-gray-900 sm:text-2xl">
        <BookMarked className="h-6 w-6 text-amber-600" aria-hidden />
        {t.library.pageTitle}
      </h1>
      <LibrarySectionTabs active="fillers" />
      <p className="mb-4 max-w-3xl text-sm text-gray-500">{d.intro}</p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["all", ...LF_FILLER_KINDS] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            aria-pressed={kind === k}
            className={cn(
              "h-9 rounded-lg px-3 text-sm font-medium transition-colors",
              kind === k ? "bg-amber-600 text-white shadow-sm" : "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50",
            )}
          >
            {k === "all" ? d.filterAll : d.kinds[k]}
          </button>
        ))}
        <label className="ml-1 inline-flex cursor-pointer items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" className="size-4 accent-amber-600" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          {d.archiveToggle}
        </label>
        {canManage ? (
          <Button type="button" className="ml-auto" onClick={() => setForm({ design: null })} data-testid="filler-add">
            <Plus className="h-4 w-4" aria-hidden />
            {d.add}
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mb-3 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {shown === null ? (
        error ? null : (
          <p className="py-10 text-center text-gray-400" aria-busy="true">
            <Loader2 className="mx-auto h-6 w-6 animate-spin" aria-hidden />
          </p>
        )
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-12 text-center text-sm text-gray-500">
          {archived ? d.emptyArchive : d.empty}
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="fillers-grid">
          {shown.map((item) => {
            const warnings = lfFillerWarnings(item, item);
            const full = item.onShelf >= item.stockLimit;
            return (
              <li
                key={item.id}
                className="flex flex-row gap-3 overflow-hidden rounded-xl border border-gray-200 bg-white p-2 shadow-sm sm:flex-col sm:gap-0 sm:p-0"
                data-testid="filler-item"
              >
                <a href={`${FILLERS_URL}/${item.id}/file`} target="_blank" rel="noopener noreferrer" className="block shrink-0" title={d.openFile}>
                  <ThumbImage
                    src={fillerThumbUrl(item.id)}
                    fileName={item.fileName}
                    className="h-24 w-24 rounded-lg border border-gray-100 sm:aspect-[4/3] sm:h-auto sm:w-full sm:rounded-none sm:border-0 sm:border-b"
                  />
                </a>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:p-3">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900" title={item.title}>
                    {item.title}
                  </p>
                  <p className="text-xs text-gray-600">
                    <span className="mr-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-700">{d.kinds[item.materialKind]}</span>
                    {fillerSizeText(d, locale, item)}
                  </p>
                  <div>
                    <p className={cn("text-xs font-medium", full ? "text-amber-800" : "text-gray-800")} data-testid="filler-shelf-text">
                      {d.shelf(item.onShelf, item.stockLimit)}
                      {full ? ` · ${d.limitReached}` : ""}
                    </p>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden>
                      <div
                        className={cn("h-full rounded-full", full ? "bg-amber-500" : "bg-emerald-500")}
                        style={{ width: `${Math.min(100, (item.onShelf / item.stockLimit) * 100)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-gray-500">{d.printedTotal(item.printedTotal)}</p>
                  </div>
                  {warnings.map((w) => (
                    <p key={w.code} className="flex items-start gap-1 text-[11px] leading-snug text-amber-800">
                      <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
                      {fillerWarningText(d, locale, w)}
                    </p>
                  ))}
                  {canManage ? (
                    <div className="-ml-2 mt-auto flex items-center gap-0.5 pt-1">
                      {archived ? null : (
                        <>
                          <button
                            type="button"
                            className={iconBtn}
                            onClick={() => void changeShelf(item, -1)}
                            disabled={busyId !== null || item.onShelf === 0}
                            title={d.shelfMinus}
                            aria-label={d.shelfMinus}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            className={iconBtn}
                            onClick={() => void changeShelf(item, 1)}
                            disabled={busyId !== null}
                            title={d.shelfPlus}
                            aria-label={d.shelfPlus}
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className={cn(iconBtn, "ml-auto")}
                        onClick={() => setForm({ design: item })}
                        disabled={busyId !== null}
                        title={d.edit}
                        aria-label={d.edit}
                        data-testid="filler-edit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        className={iconBtn}
                        onClick={() => (archived ? void setArchivedFlag(item, false) : setArchiving(item))}
                        disabled={busyId !== null}
                        title={archived ? d.restore : d.archive}
                        aria-label={archived ? d.restore : d.archive}
                      >
                        {archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                      </button>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {form ? (
        <FillerFormDialog
          design={form.design}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            if (form.design) replaceItem(saved);
            else if (archived) setArchived(false);
            else setLoaded((prev) => prev && { ...prev, items: [saved, ...prev.items] });
            setForm(null);
          }}
        />
      ) : null}
      <AdminConfirmDialog
        open={archiving !== null}
        title={d.archiveTitle}
        description={archiving ? d.archiveText(archiving.title) : ""}
        confirmLabel={d.archive}
        cancelLabel={d.cancel}
        confirmVariant="default"
        tone="neutral"
        onConfirm={() => {
          const item = archiving;
          setArchiving(null);
          if (item) void setArchivedFlag(item, true);
        }}
        onClose={() => setArchiving(null)}
      />
    </main>
  );
}
