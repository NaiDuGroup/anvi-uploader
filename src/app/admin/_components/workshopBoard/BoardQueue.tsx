"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";
import { CircleCheck, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/validations";
import { BOARD_STATUS_ORDER, summarizeSection } from "@/lib/workshopBoard/sectionSummary";
import type { WorkshopBoardSection } from "@/lib/workshopBoard/types";
import {
  chipRowActiveKey,
  clickQueueKey,
  isQueueKeySelected,
  parseQueueKey,
  queueColumnMaxHeight,
  queueProgress,
  sectionQueueKey,
  type QueueItemKey,
  type QueueItemNode,
  type QueueKey,
  type QueueSectionNode,
  type QueueTree,
  type StatusCounts,
} from "@/lib/workshopBoard/boardQueue";
import { PRODUCT_TYPE_UI, SUBCATEGORY_UI, boardSectionLabel } from "./productTypeUi";

/**
 * The board queue (owner, 2026-12-17, variant «Б»): a sticky column on the left
 * on desktop (≥1024 px), a row of chips on top on phones and tablets.
 */

const STATUS_DISPLAY_ORDER: readonly OrderStatus[] = [
  ...BOARD_STATUS_ORDER,
  ...ORDER_STATUSES.filter((s) => !BOARD_STATUS_ORDER.includes(s)),
];

function statusSegments(byStatus: StatusCounts): { status: OrderStatus; count: number }[] {
  return STATUS_DISPLAY_ORDER.flatMap((status) => {
    const count = byStatus[status] ?? 0;
    return count > 0 ? [{ status, count }] : [];
  });
}

/** «Ожидает: 3 · Печатается: 1» for a row's tooltip. */
function statusTitle(byStatus: StatusCounts, t: TranslationDictionary): string {
  return statusSegments(byStatus)
    .map(({ status, count }) => `${shortStatus(status, t)}: ${count}`)
    .join(" · ");
}

function itemLabel(item: QueueItemKey, t: TranslationDictionary): string {
  return item === "uv_dtf" ? t.workshopBoard.queueFilm : t.workshopBoard.subcategory[item];
}

function ItemIcon({ item, className }: { item: QueueItemKey; className?: string }) {
  const Icon = item === "uv_dtf" ? PRODUCT_TYPE_ICONS.uv_dtf : SUBCATEGORY_UI[item].icon;
  return <Icon className={className} />;
}

function itemIconClass(item: QueueItemKey): string {
  return item === "uv_dtf" ? "bg-cyan-100 text-cyan-700" : SUBCATEGORY_UI[item].iconClass;
}

/** Short status word for the queue: line words («Ждёт», «Печатается», «Готово»), order words otherwise. */
function shortStatus(status: OrderStatus, t: TranslationDictionary): string {
  if (status === "SENT_TO_WORKSHOP") return t.lineStatus.WAITING;
  if (status === "WORKSHOP_PRINTING") return t.lineStatus.PRINTING;
  if (status === "WORKSHOP_READY") return t.lineStatus.DONE;
  return t.statuses[status];
}

/**
 * Queue colours (owner, 2026-12-20): the cards are progress bars. Done
 * («Готово» and every later status) is green, «Печатается» orange, «Проблема»
 * red, and the empty gray rest of the track is waiting. Queue only: order
 * cards and pills keep `STATUS_DOT_COLORS`.
 */
const QUEUE_COLORS = {
  done: "bg-emerald-500",
  printing: "bg-orange-500",
  issue: "bg-red-500",
  /** The empty track = waiting; the «ждут» dot matches it. */
  track: "bg-gray-200",
  waitingDot: "bg-gray-300",
} as const;

/**
 * A card's bottom row in words: «8 из 12 готово · ● 1 печатается · ● 3 ждут».
 * Every line done → a green «✓ Всё готово». The full status breakdown is in
 * the card's title and in the screen-reader text.
 */
function StatusCountsLine({
  byStatus,
  t,
  trailing,
}: {
  byStatus: StatusCounts;
  t: TranslationDictionary;
  /** Pushed to the right in the same wrapping row (the volume / percent), so it sits next to the last words. */
  trailing?: ReactNode;
}) {
  const p = queueProgress(byStatus);
  if (p.total === 0) return trailing ? <span className="flex w-full">{trailing}</span> : null;
  const allDone = p.done === p.total;
  const active: { key: string; dot: string; text: string }[] = [];
  if (p.printing > 0) active.push({ key: "WORKSHOP_PRINTING", dot: QUEUE_COLORS.printing, text: t.workshopBoard.queuePrinting(p.printing) });
  if (p.issue > 0) active.push({ key: "ISSUE", dot: QUEUE_COLORS.issue, text: t.workshopBoard.queueIssue(p.issue) });
  if (p.waiting > 0) active.push({ key: "SENT_TO_WORKSHOP", dot: QUEUE_COLORS.waitingDot, text: t.workshopBoard.queueWaiting(p.waiting) });
  const breakdown = statusTitle(byStatus, t);
  return (
    <span
      className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-none tabular-nums text-gray-600"
      data-testid="queue-row-statuses"
    >
      {allDone ? (
        <span data-queue-all-done className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-emerald-700">
          <CircleCheck className="h-3 w-3 shrink-0" strokeWidth={2.5} aria-hidden />
          {t.workshopBoard.queueAllDone}
        </span>
      ) : (
        <>
          {p.done > 0 && (
            <span data-queue-done className="whitespace-nowrap font-medium text-emerald-700">
              {t.workshopBoard.queueDoneOf(p.done, p.total)}
            </span>
          )}
          {active.map(({ key, dot, text }) => (
            <span key={key} data-queue-active={key} className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} aria-hidden />
              {text}
            </span>
          ))}
        </>
      )}
      {breakdown && <span className="sr-only">{` · ${breakdown}`}</span>}
      {trailing}
    </span>
  );
}

/**
 * The progress bar of a card (8 px) or an item (4 px), filled from the left:
 * done green, printing orange, issue red; the empty gray rest is waiting.
 * Decorative: the counts are in the text next to it.
 */
function StatusBar({ byStatus, size }: { byStatus: StatusCounts; size: "card" | "item" }) {
  const { fractions } = queueProgress(byStatus);
  const parts = [
    { key: "done", color: QUEUE_COLORS.done, share: fractions.done },
    { key: "printing", color: QUEUE_COLORS.printing, share: fractions.printing },
    { key: "issue", color: QUEUE_COLORS.issue, share: fractions.issue },
  ].filter((x) => x.share > 0);
  return (
    <span
      aria-hidden
      data-queue-bar={size}
      className={cn("flex w-full overflow-hidden rounded-full", QUEUE_COLORS.track, size === "card" ? "h-2" : "h-1")}
    >
      {parts.map(({ key, color, share }) => (
        <span key={key} data-queue-bar-part={key} className={cn("h-full", color)} style={{ width: `${share * 100}%` }} />
      ))}
    </span>
  );
}

/** A section's work volume, as on the old overview tiles: «≈15.62 пог.м», «36 листов», «53 шт.». */
function sectionVolumeLabel(section: WorkshopBoardSection, t: TranslationDictionary): string | null {
  const { volume } = summarizeSection(section);
  if (!(volume.value > 0)) return null;
  switch (volume.unit) {
    case "linear_meters":
      return t.workshopBoard.groupTotalLm(volume.value);
    case "sheets":
      return t.workshopBoard.volumeSheets(volume.value);
    case "pieces":
      return t.workshopBoard.groupTotalQty(volume.value);
  }
}

/** Which colour is which, once under the queue: «Готово», «Печатается», «Проблема» (only when there is one), «Ждёт». */
function StatusLegend({ byStatus, t }: { byStatus: StatusCounts; t: TranslationDictionary }) {
  const p = queueProgress(byStatus);
  if (p.total === 0) return null;
  const items = [
    { key: "done", dot: QUEUE_COLORS.done, label: shortStatus("WORKSHOP_READY", t) },
    { key: "printing", dot: QUEUE_COLORS.printing, label: shortStatus("WORKSHOP_PRINTING", t) },
    ...(p.issue > 0 ? [{ key: "issue", dot: QUEUE_COLORS.issue, label: shortStatus("ISSUE", t) }] : []),
    // Waiting = the empty part of the bar: an outlined empty dot.
    { key: "waiting", dot: cn(QUEUE_COLORS.track, "ring-1 ring-inset ring-gray-400"), label: shortStatus("SENT_TO_WORKSHOP", t) },
  ];
  return (
    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2 text-[11px] leading-none text-gray-500" data-testid="queue-status-legend">
      {items.map(({ key, dot, label }) => (
        <span key={key} data-queue-legend={key} className="inline-flex items-center gap-1">
          <span className={cn("h-2 w-2 rounded-full", dot)} aria-hidden />
          {label}
        </span>
      ))}
    </p>
  );
}

// ─── Desktop: the queue column ───────────────────────────────────────────────

/**
 * Picked item = the app's own selection look (the active top-menu tab «Доска
 * цеха»): light amber fill, amber ring, dark text — not a dark block (owner, 2026-12-17).
 */
const PICKED_ROW = "bg-amber-50 text-gray-900 ring-1 ring-inset ring-amber-200";
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400";

/**
 * The head of a card, a tile like the old overview tiles above the board
 * (owner, 2026-12-18, variant «А»): icon, name and a big count; the progress
 * bar (owner, 2026-12-20); the done / active counts and the work volume.
 */
function CardHeadRow({
  testId,
  picked,
  icon,
  iconClass,
  label,
  count,
  byStatus,
  volume,
  showPercent = false,
  onClick,
}: {
  testId: string;
  picked: boolean;
  icon: ReactNode;
  iconClass: string;
  label: string;
  count: number;
  byStatus: StatusCounts;
  /** «≈15.62 пог.м», «36 листов», «53 шт.»; none on «Все» (mixed units). */
  volume: string | null;
  /** No volume: show the done percent on the right («Все»). */
  showPercent?: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useLanguageStore();
  const title = statusTitle(byStatus, t);
  const progress = queueProgress(byStatus);
  // Right side: the work volume; «Все» (mixed units, no volume) shows the done percent instead.
  const right = volume ?? (showPercent && progress.total > 0 ? `${progress.donePercent}%` : null);
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={picked}
      title={title ? `${label} — ${title}` : label}
      onClick={onClick}
      className={cn(
        "flex w-full flex-col items-stretch gap-2 py-2.5 pl-4 pr-3 text-left transition-colors",
        FOCUS_RING,
        picked ? "text-gray-900" : "text-gray-800 hover:bg-gray-50/70",
      )}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", iconClass)}>{icon}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight">{label}</span>
        <span
          className={cn(
            "shrink-0 text-xl font-semibold leading-none tabular-nums",
            picked ? "text-amber-800" : "text-gray-900",
          )}
        >
          {count}
        </span>
      </span>
      <StatusBar byStatus={byStatus} size="card" />
      <StatusCountsLine
        byStatus={byStatus}
        t={t}
        trailing={
          right && (
            <span
              data-queue-volume={volume ? "volume" : "percent"}
              className="ml-auto shrink-0 whitespace-nowrap text-[11px] leading-none tabular-nums text-gray-500"
            >
              {right}
            </span>
          )
        }
      />
    </button>
  );
}

/** A section's item row: compact, under a hairline inside its section card. */
function ItemRow({
  item,
  picked,
  pressed,
  onClick,
}: {
  item: QueueItemNode;
  /** Picked directly (filled). */
  picked: boolean;
  /** Shown on the right: picked directly or with its whole section. */
  pressed: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useLanguageStore();
  const label = itemLabel(item.item, t);
  const title = statusTitle(item.byStatus, t);
  return (
    <button
      type="button"
      data-testid={`queue-row-${item.key}`}
      aria-pressed={pressed}
      title={title ? `${label} — ${title}` : label}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors",
        FOCUS_RING,
        picked ? cn(PICKED_ROW, "font-medium") : "text-gray-700 hover:bg-gray-50",
      )}
    >
      <span className={cn("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md", itemIconClass(item.item))}>
        <ItemIcon item={item.item} className="h-3 w-3" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[13px] leading-tight">{label}</span>
        <StatusBar byStatus={item.byStatus} size="item" />
        {title && <span className="sr-only">{title}</span>}
      </span>
      <span className={cn("shrink-0 text-sm font-semibold tabular-nums", picked ? "text-amber-800" : "text-gray-800")}>
        {item.totals.lineCount}
      </span>
    </button>
  );
}

/** A card of the queue column: «Все» or one section with its items. */
function QueueCard({
  state,
  stripeClass,
  children,
}: {
  /** picked = the whole card is picked; inside = one of its items is picked. */
  state: "picked" | "inside" | "none";
  /** The section's colour: a 4 px stripe on the left, inside the rounded card. */
  stripeClass: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border shadow-sm transition-colors",
        // Picked: a 2 px amber border, drawn with an inner outline so the card does not move by a pixel.
        state === "picked" && "border-amber-400 bg-amber-50/30 outline outline-1 -outline-offset-2 outline-amber-400",
        state === "inside" && "border-amber-200 bg-white",
        state === "none" && "border-gray-200 bg-white hover:border-gray-300",
      )}
    >
      <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 left-0 w-1", stripeClass)} />
      {children}
    </div>
  );
}

/**
 * Keeps the pinned column between the admin header and the end of the board:
 * near the page bottom (footer on screen) the column gets shorter and scrolls
 * inside, instead of the sticky box being pushed up under the header (QA
 * 2026-12-17: at 1440×900 with a short right side its top rows were hidden).
 */
function useQueueColumnFit(navRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const nav = navRef.current;
    const grid = nav?.parentElement;
    if (!nav || !grid) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      if (getComputedStyle(nav).display === "none") return; // phones / tablets: chips instead
      const stickyTop = Number.parseFloat(getComputedStyle(nav).top) || 0;
      const h = queueColumnMaxHeight({
        viewportHeight: window.innerHeight,
        stickyTop,
        containerBottom: grid.getBoundingClientRect().bottom,
        gap: 16,
      });
      const next = `${h}px`;
      if (nav.style.maxHeight !== next) nav.style.maxHeight = next;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(grid);
    const header = document.querySelector<HTMLElement>("[data-admin-header]");
    if (header) ro.observe(header);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      ro.disconnect();
    };
  }, [navRef]);
}

export function BoardQueueSidebar({
  tree,
  selection,
  onPick,
}: {
  tree: QueueTree;
  /** Effective selection (`effectiveSelection`); empty = «Все». */
  selection: readonly QueueKey[];
  onPick: (keys: QueueKey[]) => void;
}) {
  const { t } = useLanguageStore();
  const click = (key: QueueKey | null) => (e: MouseEvent<HTMLButtonElement>) =>
    onPick(clickQueueKey(tree, selection, key, key !== null && (e.ctrlKey || e.metaKey)));
  const all = selection.length === 0;

  const navRef = useRef<HTMLElement>(null);
  useQueueColumnFit(navRef);
  return (
    <nav
      ref={navRef}
      aria-label={t.workshopBoard.queueTitle}
      data-testid="board-queue"
      className={cn(
        "sticky top-[calc(var(--admin-header-h,4rem)+1rem)] hidden max-h-[calc(100dvh-var(--admin-header-h,4rem)-2rem)] overflow-y-auto lg:block",
        // A thin scrollbar in its own gutter, never over the cards (only when the list is taller than the screen).
        "pr-1.5 [scrollbar-gutter:stable] [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 [&::-webkit-scrollbar-track]:bg-transparent",
      )}
    >
      <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase leading-none tracking-wide text-gray-400">
        {t.workshopBoard.queueTitle}
      </p>
      <ul className="space-y-2.5 pb-1">
        <li>
          <QueueCard state={all ? "picked" : "none"} stripeClass="bg-gray-900">
            <CardHeadRow
              testId="queue-row-all"
              picked={all}
              icon={<Layers className="h-4 w-4" aria-hidden />}
              iconClass="bg-gray-900 text-white"
              label={t.workshopBoard.queueAll}
              count={tree.lineCount}
              byStatus={tree.byStatus}
              volume={null}
              showPercent
              onClick={click(null)}
            />
          </QueueCard>
        </li>
        {tree.sections.map((node) => (
          <SidebarSection key={node.key} node={node} selection={selection} click={click} />
        ))}
      </ul>
      <div className="mt-2 space-y-1.5 px-1 pb-1">
        <StatusLegend byStatus={tree.byStatus} t={t} />
        {tree.sections.length > 1 && (
          <p className="px-2 text-[11px] leading-snug text-gray-400">{t.workshopBoard.queueMultiSelectHint}</p>
        )}
      </div>
    </nav>
  );
}

function SidebarSection({
  node,
  selection,
  click,
}: {
  node: QueueSectionNode;
  selection: readonly QueueKey[];
  click: (key: QueueKey) => (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useLanguageStore();
  const ui = PRODUCT_TYPE_UI[node.section.key];
  const Icon = ui.icon;
  const sectionPicked = selection.includes(node.key);
  const itemPicked = node.items.some((i) => selection.includes(i.key));
  return (
    <li data-queue-card={node.section.key}>
      <QueueCard state={sectionPicked ? "picked" : itemPicked ? "inside" : "none"} stripeClass={ui.stripeClass}>
        <CardHeadRow
          testId={`queue-row-${node.key}`}
          picked={sectionPicked}
          icon={<Icon className="h-4 w-4" aria-hidden />}
          iconClass={ui.accentTextClass}
          label={boardSectionLabel(ui, t)}
          count={node.section.totals.lineCount}
          byStatus={node.byStatus}
          volume={sectionVolumeLabel(node.section, t)}
          onClick={click(node.key)}
        />
        {node.items.length > 0 && (
          <ul className="ml-4 mr-3 space-y-0.5 border-t border-gray-100 py-1.5">
            {node.items.map((item) => (
              <li key={item.key} className="-mx-1.5">
                <ItemRow
                  item={item}
                  // Items of a picked section are shown too (aria); the card shows it, only a direct pick is filled.
                  picked={selection.includes(item.key)}
                  pressed={isQueueKeySelected(selection, item.key)}
                  onClick={click(item.key)}
                />
              </li>
            ))}
          </ul>
        )}
      </QueueCard>
    </li>
  );
}

// ─── Phone / tablet: chips ───────────────────────────────────────────────────

function Chip({
  testId,
  active,
  sub = false,
  icon,
  label,
  count,
  onClick,
}: {
  testId: string;
  active: boolean;
  /** Item of the picked section (second row): smaller, picked = outlined. */
  sub?: boolean;
  icon?: ReactNode;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-active={active ? "true" : undefined}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border text-xs font-medium transition-colors",
        sub ? "h-7 px-2.5" : "h-8 px-3",
        active && !sub && "border-amber-300 bg-amber-50 text-gray-900 ring-1 ring-amber-200/90",
        active && sub && "border-amber-300 bg-white text-gray-900",
        !active && "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
      )}
    >
      {icon}
      {label}
      <span className={cn("tabular-nums font-bold", active ? "text-amber-800" : "text-gray-400")}>{count}</span>
    </button>
  );
}

function ChipRow({ children, label, activeKey }: { children: ReactNode; label: string; activeKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the picked chip in view inside the row (never scroll the page sideways) — only when the
  // pick changes: a board refresh or typing in the search must not pull a row the operator swiped back.
  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>('[data-active="true"]');
    if (!row || !active) return;
    const left = active.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + active.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: Math.max(0, left - 16) });
    }
  }, [activeKey]);
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {children}
    </div>
  );
}

/**
 * Phones and tablets: «Все N» and the sections on the first row; once a
 * section with items is picked, its items on a second row («Все», «Плёнка
 * UV-DTF 2», «Блокноты 1» …). Short chips that mirror the desktop tree, instead
 * of one long row of «UV · Плёнка UV-DTF», «UV · Блокноты» …
 */
export function BoardQueueChips({
  tree,
  selection,
  onPick,
}: {
  tree: QueueTree;
  selection: readonly QueueKey[];
  onPick: (keys: QueueKey[]) => void;
}) {
  const { t } = useLanguageStore();
  // The section whose items get the second row: every pick inside one section.
  const pickedSections = new Set(
    selection.map((k) => {
      const p = parseQueueKey(k);
      return p ? sectionQueueKey(p.section) : null;
    }),
  );
  const open: QueueSectionNode | null =
    pickedSections.size === 1 ? (tree.sections.find((s) => pickedSections.has(s.key)) ?? null) : null;
  // On phones / tablets the admin menu scrolls away on the board and only these chips stay:
  // their height lets the item header pin right below them.
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty("--board-chips-h", `${el.offsetHeight}px`);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--board-chips-h");
    };
  }, []);

  return (
    <div
      data-testid="board-queue-chips"
      ref={barRef}
      className="sticky top-0 z-20 -mx-4 mb-4 border-b border-gray-200 bg-gray-50 px-4 py-1.5 lg:hidden"
    >
      <ChipRow label={t.workshopBoard.queueTitle} activeKey={chipRowActiveKey(selection, 0)}>
        <Chip
          testId="queue-chip-all"
          active={selection.length === 0}
          icon={<Layers className="h-3.5 w-3.5" aria-hidden />}
          label={t.workshopBoard.queueAll}
          count={tree.lineCount}
          onClick={() => onPick([])}
        />
        {tree.sections.map((node) => {
          const ui = PRODUCT_TYPE_UI[node.section.key];
          const Icon = ui.icon;
          return (
            <Chip
              key={node.key}
              testId={`queue-chip-${node.key}`}
              active={pickedSections.has(node.key)}
              icon={<Icon className="h-3.5 w-3.5" aria-hidden />}
              label={boardSectionLabel(ui, t)}
              count={node.section.totals.lineCount}
              onClick={() => onPick([node.key])}
            />
          );
        })}
      </ChipRow>
      {open && open.items.length > 1 && (
        <ChipRow
          label={boardSectionLabel(PRODUCT_TYPE_UI[open.section.key], t)}
          activeKey={chipRowActiveKey(selection, 1)}
        >
          <Chip
            testId={`queue-chip-whole-${open.key}`}
            sub
            active={selection.includes(open.key)}
            label={t.workshopBoard.queueWholeSection(open.section.key, boardSectionLabel(PRODUCT_TYPE_UI[open.section.key], t))}
            count={open.section.totals.lineCount}
            onClick={() => onPick([open.key])}
          />
          {open.items.map((item) => (
            <Chip
              key={item.key}
              testId={`queue-chip-${item.key}`}
              sub
              active={selection.includes(item.key)}
              icon={<ItemIcon item={item.item} className="h-3.5 w-3.5" />}
              label={itemLabel(item.item, t)}
              count={item.totals.lineCount}
              onClick={() => onPick([item.key])}
            />
          ))}
        </ChipRow>
      )}
    </div>
  );
}
