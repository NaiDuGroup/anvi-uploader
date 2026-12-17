"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { STATUS_DOT_COLORS } from "@/app/admin/_lib/orderStatus";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/validations";
import { BOARD_STATUS_ORDER } from "@/lib/workshopBoard/sectionSummary";
import {
  clickQueueKey,
  isQueueKeySelected,
  parseQueueKey,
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
    .map(({ status, count }) => `${t.statuses[status]}: ${count}`)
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

/** Thin bar of line statuses (waiting / printing / ready …), like the old overview tiles. */
function StatusBar({ byStatus, total, t }: { byStatus: StatusCounts; total: number; t: TranslationDictionary }) {
  const segments = statusSegments(byStatus);
  if (segments.length === 0) return null;
  return (
    <span className="mt-1 flex h-[3px] w-[calc(100%-2rem)] self-end overflow-hidden rounded-full bg-gray-100 opacity-80" aria-hidden>
      {segments.map(({ status, count }) => (
        <span
          key={status}
          className={cn("h-full", STATUS_DOT_COLORS[status] ?? "bg-gray-400")}
          style={{ width: `${(count / Math.max(1, total)) * 100}%` }}
          title={`${t.statuses[status]}: ${count}`}
        />
      ))}
    </span>
  );
}

// ─── Desktop: the queue column ───────────────────────────────────────────────

function QueueRow({
  testId,
  selected,
  implied,
  depth,
  icon,
  iconClass,
  label,
  count,
  title,
  bar,
  onClick,
}: {
  testId: string;
  selected: boolean;
  /** Picked through its section (lighter than a direct pick). */
  implied: boolean;
  depth: 0 | 1;
  icon: ReactNode;
  iconClass: string;
  label: string;
  count: number;
  title: string;
  bar?: ReactNode;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={selected}
      title={title ? `${label} — ${title}` : label}
      onClick={onClick}
      className={cn(
        "group flex w-full flex-col rounded-lg px-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400",
        depth === 0 ? "py-1.5" : "py-1 pl-9",
        selected && !implied
          ? "bg-gray-900 text-white"
          : implied
            ? "bg-gray-100 text-gray-900"
            : "text-gray-700 hover:bg-gray-100",
      )}
    >
      <span className="flex w-full items-center gap-2">
        <span
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-md",
            depth === 0 ? "h-6 w-6" : "h-5 w-5",
            selected && !implied ? "bg-white/15 text-white" : iconClass,
          )}
        >
          {icon}
        </span>
        <span className={cn("min-w-0 flex-1 break-words leading-tight", depth === 0 ? "text-[13px] font-semibold" : "text-[13px]")}>
          {label}
        </span>
        <span
          className={cn(
            "shrink-0 text-xs font-bold tabular-nums",
            selected && !implied ? "text-white" : "text-gray-500",
          )}
        >
          {count}
        </span>
      </span>
      {bar}
    </button>
  );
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

  return (
    <nav
      aria-label={t.workshopBoard.queueTitle}
      data-testid="board-queue"
      className="sticky top-[calc(var(--admin-header-h,4rem)+1rem)] hidden max-h-[calc(100dvh-var(--admin-header-h,4rem)-2rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 shadow-sm lg:block"
    >
      <p className="px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
        {t.workshopBoard.queueTitle}
      </p>
      <QueueRow
        testId="queue-row-all"
        selected={selection.length === 0}
        implied={false}
        depth={0}
        icon={<Layers className="h-3.5 w-3.5" aria-hidden />}
        iconClass="bg-gray-100 text-gray-700"
        label={t.workshopBoard.queueAll}
        count={tree.lineCount}
        title={statusTitle(tree.byStatus, t)}
        bar={<StatusBar byStatus={tree.byStatus} total={tree.lineCount} t={t} />}
        onClick={click(null)}
      />
      <div className="my-1.5 border-t border-gray-100" />
      <ul className="space-y-0.5">
        {tree.sections.map((node) => (
          <SidebarSection key={node.key} node={node} selection={selection} click={click} />
        ))}
      </ul>
      {tree.sections.length > 1 && (
        <p className="mt-2 px-2 pb-1 text-[11px] leading-snug text-gray-400">{t.workshopBoard.queueMultiSelectHint}</p>
      )}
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
  const sectionSelected = selection.includes(node.key);
  return (
    <li>
      <QueueRow
        testId={`queue-row-${node.key}`}
        selected={sectionSelected}
        implied={false}
        depth={0}
        icon={<Icon className="h-3.5 w-3.5" aria-hidden />}
        iconClass={ui.accentTextClass}
        label={boardSectionLabel(ui, t)}
        count={node.section.totals.lineCount}
        title={statusTitle(node.byStatus, t)}
        bar={<StatusBar byStatus={node.byStatus} total={node.section.totals.lineCount} t={t} />}
        onClick={click(node.key)}
      />
      {node.items.length > 0 && (
        <ul className="mt-0.5 space-y-0.5">
          {node.items.map((item) => (
            <li key={item.key}>
              <SidebarItem item={item} selection={selection} sectionSelected={sectionSelected} click={click} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function SidebarItem({
  item,
  selection,
  sectionSelected,
  click,
}: {
  item: QueueItemNode;
  selection: readonly QueueKey[];
  sectionSelected: boolean;
  click: (key: QueueKey) => (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useLanguageStore();
  return (
    <QueueRow
      testId={`queue-row-${item.key}`}
      selected={isQueueKeySelected(selection, item.key)}
      implied={sectionSelected}
      depth={1}
      icon={<ItemIcon item={item.item} className="h-3 w-3" />}
      iconClass={itemIconClass(item.item)}
      label={itemLabel(item.item, t)}
      count={item.totals.lineCount}
      title={statusTitle(item.byStatus, t)}
      onClick={click(item.key)}
    />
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
        active && !sub && "border-gray-900 bg-gray-900 text-white",
        active && sub && "border-gray-900 bg-white text-gray-900 ring-1 ring-gray-900",
        !active && "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
      )}
    >
      {icon}
      {label}
      <span className={cn("tabular-nums font-bold", active && !sub ? "text-white/80" : "text-gray-400")}>{count}</span>
    </button>
  );
}

function ChipRow({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the picked chip in view inside the row (never scroll the page sideways).
  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>('[data-active="true"]');
    if (!row || !active) return;
    const left = active.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + active.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: Math.max(0, left - 16) });
    }
  });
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

  return (
    <div
      data-testid="board-queue-chips"
      className="sticky top-[var(--admin-header-h,4rem)] z-20 -mx-4 mb-4 border-b border-gray-200 bg-gray-50/95 px-4 py-1.5 backdrop-blur-sm lg:hidden"
    >
      <ChipRow label={t.workshopBoard.queueTitle}>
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
        <ChipRow label={boardSectionLabel(PRODUCT_TYPE_UI[open.section.key], t)}>
          <Chip
            testId={`queue-chip-whole-${open.key}`}
            sub
            active={selection.includes(open.key)}
            label={t.workshopBoard.queueWholeSection}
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
