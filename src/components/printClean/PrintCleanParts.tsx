"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { PRINT_CLEAN_STRENGTHS, type PrintCleanReport, type PrintCleanStrength } from "@/lib/printClean/cleanAlpha";
import { printCleanDict, type PrintCleanDictionary } from "@/lib/i18n/printClean";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** «Слабее · Обычная · Сильнее · Не чистить». */
export function PrintCleanStrengthPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: PrintCleanStrength;
  onChange: (next: PrintCleanStrength) => void;
  disabled?: boolean;
}) {
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const order: PrintCleanStrength[] = [...PRINT_CLEAN_STRENGTHS.filter((s) => s !== "off"), "off"];
  return (
    <div role="group" aria-label={copy.strengthLabel} className="flex flex-wrap gap-1">
      {order.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={value === s}
          disabled={disabled}
          onClick={() => onChange(s)}
          className={cn(
            "min-h-8 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50",
            value === s
              ? "border-gray-900 bg-gray-900 text-white"
              : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
          )}
        >
          {copy.strengths[s]}
        </button>
      ))}
    </div>
  );
}

/** Before / after of a transparent picture on white and on dark. */
export function PrintCleanCompare({ before, after }: { before: string; after: string }) {
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const [dark, setDark] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex gap-1">
        {[false, true].map((d) => (
          <button
            key={String(d)}
            type="button"
            aria-pressed={dark === d}
            onClick={() => setDark(d)}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs text-gray-700",
              dark === d ? "border-gray-900 font-semibold" : "border-gray-200 hover:bg-gray-50",
            )}
          >
            <span className={cn("h-3 w-3 rounded-full border border-gray-300", d ? "bg-neutral-900" : "bg-white")} aria-hidden />
            {d ? copy.onDark : copy.onWhite}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {([[copy.before, before], [copy.after, after]] as const).map(([label, src]) => (
          <figure key={label} className="min-w-0">
            <figcaption className="mb-1 text-[11px] font-medium text-gray-600">{label}</figcaption>
            <div className={cn("overflow-hidden rounded-lg border border-gray-200", dark ? "bg-neutral-900" : "bg-white")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- data / object URL */}
              <img src={src} alt={label} className="mx-auto block max-h-[45vh] w-full object-contain" />
            </div>
          </figure>
        ))}
      </div>
    </div>
  );
}

function resultText(report: PrintCleanReport, strength: PrintCleanStrength, copy: PrintCleanDictionary): string {
  if (report.faint) return copy.resultFaint;
  if (strength === "off" && report.semiTransparent) return copy.resultOff;
  // «Weak» prints the faint spots too (`cleanAlphaInPlace`).
  const ghosts = strength === "weak" ? copy.resultGhostsKept : copy.resultGhosts;
  const lines = [report.haze ? copy.resultHaze : null, report.ghosts ? ghosts : null, report.soft ? copy.resultSoft : null].filter(Boolean);
  return lines.length > 0 ? lines.join(" ") : copy.resultNothing;
}

export function PrintCleanResultNote({ report, strength }: { report: PrintCleanReport; strength: PrintCleanStrength }) {
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const look: boolean = report.soft || (strength === "weak" && report.ghosts) || (strength === "off" && (report.haze || report.ghosts));
  return (
    <p
      data-testid="print-clean-result"
      className={cn(
        "rounded-lg border px-3 py-2 text-xs",
        look ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900",
      )}
    >
      {resultText(report, strength, copy)}
    </p>
  );
}

export interface StoredCompare {
  before: string;
  after: string;
  report: PrintCleanReport;
}

/** Before / after of a stored order file at one strength. */
export function useStoredCompare(
  fileId: string,
  strength: PrintCleanStrength,
): { data: StoredCompare | null; error: "failed" | "not_transparent" | null; loading: boolean } {
  const key = `${fileId}:${strength}`;
  const [state, setState] = useState<{ key: string; data: StoredCompare | null; error: "failed" | "not_transparent" | null } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/download/${fileId}/clean?view=compare&strength=${strength}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (StoredCompare & { error?: string }) | null;
        if (res.ok && body) setState({ key, data: body, error: null });
        else setState({ key, data: null, error: body?.error === "print_clean_not_transparent" ? "not_transparent" : "failed" });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ key, data: null, error: "failed" });
      });
    return () => ctrl.abort();
  }, [fileId, strength, key]);
  const current = state?.key === key ? state : null;
  // The pictures of the previous strength stay up while the next ones are made.
  return { data: current ? current.data : (state?.data ?? null), error: current?.error ?? null, loading: current === null };
}

export function StoredFileCompare({ fileId, strength }: { fileId: string; strength: PrintCleanStrength }) {
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const { data, error, loading } = useStoredCompare(fileId, strength);
  if (error) return <p className="text-xs text-red-600">{error === "failed" ? copy.failed : copy.notTransparent}</p>;
  return (
    <div className="space-y-2">
      {loading && (
        <p className="flex items-center gap-2 text-xs text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {copy.loading}
        </p>
      )}
      {data && (
        <div className={loading ? "opacity-50" : undefined}>
          <PrintCleanCompare before={data.before} after={data.after} />
        </div>
      )}
    </div>
  );
}
