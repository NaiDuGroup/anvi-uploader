"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Flame } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { STATUS_VARIANT_MAP, TRIGGER_COLORS } from "@/app/admin/_lib/orderStatus";
import type { OrderStatus } from "@/lib/validations";
import { isLineProductionStatus, type LineProductionStatus } from "@/lib/orderLineProductionStatus";
import { boardLineTypeTitle } from "@/lib/workshopBoard/lineTypeTitle";
import type { WorkshopOrderOverview, WorkshopOrderOverviewLine } from "@/lib/workshopBoard/orderOverviewTypes";
import { onLineThreadsChanged } from "@/lib/comments/openThreadEvent";
import { orderMetaParts } from "@/lib/comments/orderMeta";
import { shortLineName } from "@/lib/comments/threads";
import { LINE_STATUS_BADGE_CLASS } from "./OrderLineStatusBadges";
import { DealerOrderBadge } from "./DealerOrderBadge";
import { LineThreadChip } from "./commentThreads/ThreadParts";

const OPEN_KEY = "inbox-order-summary-open";
/** Lines shown before «ещё N». */
const FIRST_LINES = 4;

/** Thread pane shorter than this: the card starts collapsed so the messages keep the room. */
const SHORT_PANE_PX = 650;

/**
 * Height of the thread pane, estimated from the window: on wide screens the
 * pane sits under the app header and the page title / tabs (~280 px), on
 * phones it is the whole screen.
 */
function paneHeight(): number {
  const wide = window.matchMedia("(min-width: 1024px)").matches;
  return wide ? window.innerHeight - 280 : window.innerHeight;
}

function readOpen(): boolean {
  if (typeof window === "undefined") return true;
  // A short pane (e.g. a 1512×799 laptop): collapsed, whatever was chosen before.
  if (paneHeight() < SHORT_PANE_PX) return false;
  const stored = window.localStorage.getItem(OPEN_KEY);
  if (stored === "1") return true;
  if (stored === "0") return false;
  // Default: open on wide screens, one summary line on phones.
  return window.matchMedia("(min-width: 1024px)").matches;
}

/** Order status pill in the app's status colours. */
export function OrderStatusPill({ status, className }: { status: string; className?: string }) {
  const { t } = useLanguageStore();
  const variant = STATUS_VARIANT_MAP[status as OrderStatus] ?? "default";
  const label = (t.statuses as Record<string, string>)[status] ?? status;
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[10px] font-semibold leading-tight",
        (TRIGGER_COLORS[variant] ?? TRIGGER_COLORS.default).replace(/hover:\S+/g, ""),
        className,
      )}
    >
      {label}
    </span>
  );
}

/**
 * «О заказе» above an inbox thread: header, payment (only for roles that see
 * money — the server leaves it out for the workshop), lines with their
 * status and thread chip. Clicking a line opens its thread. Collapsible; the
 * choice is remembered.
 */
export function InboxOrderSummary({
  orderId,
  activeLineId,
  onPickLine,
}: {
  orderId: string;
  /** Thread open in the panel (highlighted line). */
  activeLineId: string | null;
  /** Open this line's thread (null = «Весь заказ»). */
  onPickLine?: (lineId: string | null) => void;
}) {
  const { t, locale } = useLanguageStore();
  const lang = (["ru", "ro", "en"].includes(locale) ? locale : "ru") as "ru" | "ro" | "en";
  const [data, setData] = useState<WorkshopOrderOverview | null>(null);
  const [failed, setFailed] = useState(false);
  // Only rendered after a row is picked (never on the server), so localStorage is there.
  const [open, setOpen] = useState(readOpen);
  const [showAll, setShowAll] = useState(false);
  /** «Весь заказ · N»: all messages of the order (live from the panel). */
  const [total, setTotal] = useState<number | null>(null);

  // One load per opened order (the parent keys this component by order id).
  useEffect(() => {
    let alive = true;
    fetch(`/api/inbox/order/${orderId}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as WorkshopOrderOverview;
        if (alive) setData(d);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [orderId]);

  // Thread chips follow the panel (message / resolve / reopen) without a refetch.
  useEffect(
    () =>
      onLineThreadsChanged(({ orderId: changed, lineThreads, total: all }) => {
        if (typeof all === "number") setTotal(all);
        setData((d) =>
          d && d.order.id === changed
            ? { ...d, lines: d.lines.map((l) => ({ ...l, lineThread: lineThreads[l.orderLineId] ?? null })) }
            : d,
        );
      }),
    [],
  );

  const toggle = () => {
    setOpen((v) => {
      window.localStorage.setItem(OPEN_KEY, v ? "0" : "1");
      return !v;
    });
  };

  if (failed) return null;
  if (!data) {
    return (
      <div className="border-b bg-gray-50/60 px-4 py-2" data-testid="inbox-order-summary" aria-busy="true">
        <div className="h-4 w-2/3 animate-pulse rounded bg-gray-100" />
      </div>
    );
  }

  const o = data.order;
  const urgent = o.isPrio || (o.dealerUrgency != null && !o.dealerUrgency.waived);
  const realLines = data.lines.filter((l) => l.orderLineId !== "legacy");
  const meta = orderMetaParts(
    { lineCount: realLines.length || data.lines.length, status: o.status, urgent },
    {
      positions: t.inbox.positions,
      status: (s) => (t.statuses as Record<string, string>)[s] ?? s,
      urgent: t.inbox.urgent,
    },
  );
  const activeLine = activeLineId ? data.lines.find((l) => l.orderLineId === activeLineId) ?? null : null;
  // The open thread's line is always in the list, even past the first four.
  const expanded = showAll || (activeLine != null && activeLine.lineIndex > FIRST_LINES);
  const lines = expanded ? data.lines : data.lines.slice(0, FIRST_LINES);
  const hidden = data.lines.length - lines.length;

  return (
    <section className="border-b bg-gray-50/60" data-testid="inbox-order-summary" aria-label={t.inbox.orderSummary}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        title={open ? t.inbox.collapseSummary : t.inbox.expandSummary}
        className="flex w-full items-center gap-1.5 px-4 py-1.5 text-left text-xs text-gray-700 hover:bg-gray-100/70"
      >
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 text-gray-500 transition-transform", open ? "" : "-rotate-90")}
          aria-hidden
        />
        <span className="shrink-0 font-semibold text-gray-900">{t.inbox.orderSummary}</span>
        <span className="min-w-0 truncate text-gray-600" data-testid="inbox-order-summary-meta">
          {meta.join(" · ")}
          {!open && activeLine ? (
            <span className="ml-1 rounded bg-blue-50 px-1 font-medium text-blue-800">
              {t.inbox.lineWordShort(activeLine.lineIndex)}
              {activeLine.name?.[lang] ? ` · ${shortLineName(activeLine.name[lang], 18)}` : ""}
            </span>
          ) : null}
        </span>
      </button>
      {open ? (
        <div className="max-h-[160px] overflow-y-auto px-4 pb-2" data-testid="inbox-order-summary-body">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
            <span className="font-mono text-xs font-semibold text-gray-900">
              #{String(o.orderNumber).padStart(4, "0")}
            </span>
            {o.clientName ? <span className="max-w-[14rem] truncate text-gray-800">{o.clientName}</span> : null}
            {o.isDealerOrder ? <DealerOrderBadge name={o.clientName} t={t} /> : null}
            <OrderStatusPill status={o.status} />
            {urgent ? (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-red-50 px-1.5 py-px text-[10px] font-semibold text-red-700 ring-1 ring-red-200">
                <Flame className="h-3 w-3" aria-hidden />
                {t.inbox.urgent}
              </span>
            ) : null}
            {o.money ? (
              <span data-testid="inbox-order-summary-money">
                {o.money.priceMdl != null ? `${t.orderPanel.price}: ${t.dealerUrgency.amount(o.money.priceMdl)} · ` : ""}
                <span className={o.money.isPaid ? "font-medium text-emerald-700" : "font-semibold text-amber-800"}>
                  {o.money.isPaid ? t.orderPanel.paid : t.orderPanel.unpaid}
                </span>
              </span>
            ) : null}
            {o.createdByName ? (
              <span className="text-gray-500">
                {t.orderPanel.createdBy}: {o.createdByName}
                {o.sentToWorkshopByName && o.sentToWorkshopByName !== o.createdByName
                  ? ` · ${t.orderPanel.sentBy}: ${o.sentToWorkshopByName}`
                  : ""}
              </span>
            ) : null}
          </div>
          <ul className="space-y-1">
            {onPickLine ? (
              // The card is the thread switcher in «Входящие» (the panel hides its chip row there).
              <li
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px]",
                  activeLineId === null ? "bg-amber-50 ring-1 ring-amber-300" : "hover:bg-white",
                )}
                data-testid="inbox-order-summary-all"
                data-active={activeLineId === null ? "true" : undefined}
              >
                <button type="button" onClick={() => onPickLine(null)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                  <span className="font-medium text-gray-900">{t.inbox.threadAll}</span>
                  <span className="text-gray-500">· {total ?? o.commentCount}</span>
                </button>
              </li>
            ) : null}
            {lines.map((line) => (
              <SummaryLine
                key={line.orderLineId}
                line={line}
                orderNumber={o.orderNumber}
                lang={lang}
                active={activeLineId === line.orderLineId}
                onPick={onPickLine && line.orderLineId !== "legacy" ? () => onPickLine(line.orderLineId) : undefined}
              />
            ))}
          </ul>
          {hidden > 0 || showAll ? (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-1 text-[11px] font-medium text-amber-800 hover:underline"
            >
              {hidden > 0 ? t.inbox.moreLines(hidden) : t.inbox.showLess}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function SummaryLine({
  line,
  orderNumber,
  lang,
  active,
  onPick,
}: {
  line: WorkshopOrderOverviewLine;
  orderNumber: number;
  lang: "ru" | "ro" | "en";
  active: boolean;
  onPick?: () => void;
}) {
  const { t } = useLanguageStore();
  const typeTitle = boardLineTypeTitle(line.productType, line.board?.facts, t);
  const status: LineProductionStatus = isLineProductionStatus(line.lineStatus) ? line.lineStatus : "WAITING";
  const name = line.name?.[lang]?.trim();
  const typeLabel = typeTitle?.label ?? line.productType;
  const body = (
    <>
      <span className="shrink-0 font-mono text-[10px] font-bold text-gray-500">
        {formatOrderLineItemRef(orderNumber, line.lineIndex, line.totalLines)}
      </span>
      {/* The product's own name when it has one (the type is then in the tooltip), else the type. */}
      <span className="min-w-0 flex-1 truncate text-gray-800" title={name ? `${typeLabel} · ${name}` : typeLabel}>
        {name ? shortLineName(name, 40) : typeLabel}
        {line.quantity ? <span className="text-gray-500"> × {line.quantity}</span> : null}
      </span>
      <span
        className={cn(
          "shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold leading-tight",
          LINE_STATUS_BADGE_CLASS[status],
        )}
      >
        {t.lineStatus[status]}
      </span>
    </>
  );
  return (
    <li
      className={cn(
        "flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px]",
        active ? "bg-amber-50 ring-1 ring-amber-300" : "hover:bg-white",
      )}
      data-testid="inbox-order-summary-line"
      data-active={active ? "true" : undefined}
    >
      {onPick ? (
        <button type="button" onClick={onPick} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" title={t.inbox.openThread}>
          {body}
        </button>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5">{body}</span>
      )}
      {line.lineThread && onPick ? (
        <LineThreadChip t={t} count={line.lineThread.count} resolved={line.lineThread.resolved} onOpen={onPick} />
      ) : null}
    </li>
  );
}
