"use client";

import { useEffect, useRef } from "react";
import { Check, CheckCircle2, GitBranch, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { MenuSelect } from "@/components/ui/MenuSelect";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { PRODUCT_TYPE_ICONS, lineTypeLabel, type LineTypeKey } from "@/lib/productTypeIcons";
import { threadLineLabel, type ThreadEvent, type ThreadLine, type ThreadSummary } from "@/lib/comments/threads";

type T = TranslationDictionary;
export type Lang = "ru" | "ro" | "en";

function typeLabelOf(line: ThreadLine, t: T): string {
  const key = line.typeKey;
  return key && key in PRODUCT_TYPE_ICONS ? lineTypeLabel(key as LineTypeKey, t) : (key ?? "");
}

/** «Строка 2 · Кружка MC001» in the reader's language (picker, message labels, inbox). */
export function lineLabel(line: ThreadLine, t: T, lang: Lang): string {
  return threadLineLabel(line, lang, typeLabelOf(line, t), t.inbox.lineWord);
}

/** «Стр. 2 · Кружка MC…» for the chips (the full label is their tooltip). */
export function lineChipLabel(line: ThreadLine, t: T, lang: Lang): string {
  return threadLineLabel(line, lang, typeLabelOf(line, t), t.inbox.lineWordShort, 14);
}

/** Note time in the app language; the date too when it is not today («15.12 18:37»). */
export function eventTime(iso: string, lang: Lang, now = new Date()): string {
  const d = new Date(iso);
  const loc = lang === "ru" ? "ru-RU" : lang === "ro" ? "ro-RO" : "en-GB";
  const time = d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return time;
  const date = d.toLocaleDateString(loc, { day: "2-digit", month: "2-digit" });
  return `${date} ${time}`;
}

/**
 * Chip row under the panel header: «Весь заказ» + one chip per line thread
 * that has messages (count; resolved ones greyed «решено»). Scrolls
 * sideways; padding keeps the active ring inside the scroll box.
 */
export function ThreadChips({
  t,
  lang,
  lines,
  summaries,
  total,
  active,
  onChange,
}: {
  t: T;
  lang: Lang;
  lines: readonly ThreadLine[];
  summaries: readonly ThreadSummary[];
  total: number;
  active: string | null;
  onChange: (lineId: string | null) => void;
}) {
  const byId = new Map(lines.map((l) => [l.id, l]));
  // The active line stays visible even when its thread is still empty.
  const shown = [...summaries];
  if (active && !shown.some((s) => s.orderLineId === active) && byId.has(active)) {
    shown.push({ orderLineId: active, count: 0, resolved: false });
    shown.sort((a, b) => (byId.get(a.orderLineId)?.position ?? 0) - (byId.get(b.orderLineId)?.position ?? 0));
  }
  const rowRef = useRef<HTMLDivElement>(null);
  // The active chip is always in view (a line thread opened from a card may be far right).
  useEffect(() => {
    const el = rowRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, summaries.length]);
  if (lines.length === 0) return null;
  const chip = (isActive: boolean, resolved: boolean) =>
    cn(
      "inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
      isActive
        ? "border-amber-300 bg-amber-50 text-gray-900 ring-2 ring-amber-200"
        : resolved
          ? "border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100"
          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
    );
  return (
    <div
      ref={rowRef}
      role="tablist"
      aria-label={t.inbox.toThread}
      data-testid="thread-chips"
      className={cn(
        "flex scroll-px-4 gap-1.5 border-b bg-white px-4 py-2",
        // Phone: one row that scrolls sideways (the spacer at the end keeps the last chip whole).
        "overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        // Wider: chips wrap, up to about four rows, then the box scrolls down (thin scrollbar).
        "sm:max-h-[10rem] sm:flex-wrap sm:overflow-x-visible sm:overflow-y-auto sm:[scrollbar-width:thin] sm:[&::-webkit-scrollbar]:block",
      )}
    >
      <button type="button" role="tab" aria-selected={active === null} onClick={() => onChange(null)} className={chip(active === null, false)}>
        {t.inbox.threadAll}
        <span className="text-[10px] font-semibold text-gray-500">{total}</span>
      </button>
      {shown.map((s) => {
        const line = byId.get(s.orderLineId);
        if (!line) return null;
        const isActive = active === s.orderLineId;
        return (
          <button
            key={s.orderLineId}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(s.orderLineId)}
            className={chip(isActive, s.resolved)}
            data-testid="thread-chip"
          >
            <GitBranch className="h-3 w-3 shrink-0" aria-hidden />
            <span className="whitespace-nowrap" title={lineLabel(line, t, lang)}>
              {lineChipLabel(line, t, lang)}
            </span>
            {s.count > 0 ? <span className="text-[10px] font-semibold text-gray-500">{s.count}</span> : null}
            {s.resolved ? (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" aria-hidden />
                {t.inbox.threadResolvedChip}
              </span>
            ) : null}
          </button>
        );
      })}
      <span className="w-2 shrink-0 sm:hidden" aria-hidden />
    </div>
  );
}

/** «В ветку: Весь заказ ▾» — every line of the order (styled menu, no native select). */
export function ThreadPicker({
  t,
  lang,
  lines,
  value,
  onChange,
  disabled,
  resolved,
}: {
  t: T;
  lang: Lang;
  lines: readonly ThreadLine[];
  value: string | null;
  onChange: (lineId: string | null) => void;
  disabled?: boolean;
  /** Resolved line threads: «· решено» after their name. */
  resolved?: ReadonlySet<string>;
}) {
  if (lines.length === 0) return null;
  const ALL = "__all__";
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs text-gray-500">
      <span className="shrink-0">{t.inbox.toThread}:</span>
      <MenuSelect<string>
        value={value ?? ALL}
        onChange={(v) => onChange(v === ALL ? null : v)}
        disabled={disabled}
        ariaLabel={t.inbox.toThread}
        className="min-w-0"
        buttonClassName="h-7 min-w-0 max-w-[14rem] text-xs"
        options={[
          { value: ALL, label: t.inbox.threadAll },
          ...lines.map((l) => ({
            value: l.id,
            label: resolved?.has(l.id) ? `${lineLabel(l, t, lang)} · ${t.inbox.threadResolvedChip}` : lineLabel(l, t, lang),
          })),
        ]}
      />
    </div>
  );
}

/** «Ветка решена» / «Открыть снова» (line threads only). */
export function ResolveThreadButton({
  t,
  resolved,
  busy,
  onClick,
}: {
  t: T;
  resolved: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      data-testid="resolve-thread"
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-gray-300 bg-white px-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60"
    >
      {resolved ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
      {resolved ? t.inbox.reopenThread : t.inbox.resolveThread}
    </button>
  );
}

/** System-style line in the timeline: «Ветка решена — Анна · 15:40». */
export function ThreadEventNote({
  t,
  lang,
  event,
  label,
}: {
  t: T;
  lang: Lang;
  event: ThreadEvent;
  /** Line label, shown in «Весь заказ». */
  label: string | null;
}) {
  const time = eventTime(event.createdAt, lang);
  const name = event.byName ?? "—";
  const text =
    event.kind === "resolved"
      ? t.inbox.resolvedNote(name, time)
      : event.auto
        ? t.inbox.autoReopenedNote(name, time)
        : t.inbox.reopenedNote(name, time);
  return (
    <div className="flex justify-center" data-testid="thread-event">
      <span
        className={cn(
          "inline-flex max-w-full items-start gap-1 rounded-2xl px-2.5 py-1 text-center text-[11px] leading-snug",
          event.kind === "resolved" ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-700",
        )}
      >
        {event.kind === "resolved" ? <CheckCircle2 className="mt-px h-3 w-3 shrink-0" aria-hidden /> : <RotateCcw className="mt-px h-3 w-3 shrink-0" aria-hidden />}
        <span>
          {label ? `${label}: ` : ""}
          {text}
        </span>
      </span>
    </div>
  );
}

/**
 * Small chip on a line card (orders list, board): «Ветка · 3» or «Решено»;
 * click opens the discussion on that line's thread.
 */
export function LineThreadChip({
  t,
  count,
  resolved,
  onOpen,
  className,
}: {
  t: Pick<T, "inbox">;
  count: number;
  resolved: boolean;
  onOpen: () => void;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title={t.inbox.openThread}
      data-testid="line-thread-chip"
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md border px-1.5 text-[10px] font-semibold normal-case tracking-normal transition-colors",
        resolved
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
          : "border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100",
        className,
      )}
    >
      {resolved ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <GitBranch className="h-3 w-3" aria-hidden />}
      {resolved ? t.inbox.threadResolvedBadge : t.inbox.threadCount(count)}
    </button>
  );
}
