"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, ExternalLink, Flame, Phone } from "lucide-react";
import { FileThumb } from "@/components/FileThumb";
import { StockItemPhotoButton } from "@/components/orders/StockPhotoLightbox";
import { cn } from "@/lib/utils";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import { isLineProductionStatus, type LineProductionStatus } from "@/lib/orderLineProductionStatus";
import type { OrderStatus } from "@/lib/validations";
import type { WorkshopBoardFile } from "@/lib/workshopBoard/types";
import type { WorkshopOrderOverview, WorkshopOrderOverviewLine } from "@/lib/workshopBoard/orderOverviewTypes";
import { boardLineTypeTitle } from "@/lib/workshopBoard/lineTypeTitle";
import { lineShortFacts } from "@/lib/workshopBoard/lineShortFacts";
import { ordersListSearchHref } from "@/lib/workshopBoard/orderOverviewAccess";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { STATUS_VARIANT_MAP, TRIGGER_COLORS } from "@/app/admin/_lib/orderStatus";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { LINE_STATUS_BADGE_CLASS } from "../OrderLineStatusBadges";
import { DealerOrderBadge, NoPriceOrderBadge } from "../DealerOrderBadge";
import { LineThreadChip, eventTime, type Lang } from "../commentThreads/ThreadParts";
import { UvItemPhotoThumb } from "../uv/UvItemPhotoThumb";
import type { OrderContextState } from "./useOrderContext";

/** Files listed under a line before «ещё N». */
const FILES_SHOWN = 3;

export type OpenOrderFile = (file: { id: string; name: string }) => void;

type ContextProps = {
  state: OrderContextState;
  /** Thread open in the panel (highlighted line); null = «Весь заказ». */
  activeLineId: string | null;
  /** Open this line's thread (null = «Весь заказ»). Absent in the client chat: it has no threads. */
  onPickLine?: (lineId: string | null) => void;
  onOpenFile: OpenOrderFile;
};

function useLang(): Lang {
  const locale = useLanguageStore((s) => s.locale);
  return (["ru", "ro", "en"].includes(locale) ? locale : "ru") as Lang;
}

/** Order status pill in the app's status colours. */
export function OrderStatusPill({ status, className }: { status: string; className?: string }) {
  const { t } = useLanguageStore();
  const variant = STATUS_VARIANT_MAP[status as OrderStatus] ?? "default";
  const label = (t.statuses as Record<string, string>)[status] ?? status;
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight",
        (TRIGGER_COLORS[variant] ?? TRIGGER_COLORS.default).replace(/hover:\S+/g, ""),
        className,
      )}
    >
      {label}
    </span>
  );
}

/** Status · Срочно · Дилер · Не оплачен (payment only when the server sent it: never to the workshop). */
function OrderChips({ order }: { order: WorkshopOrderOverview["order"] }) {
  const { t } = useLanguageStore();
  const urgent = order.isPrio || (order.dealerUrgency != null && !order.dealerUrgency.waived);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <OrderStatusPill status={order.status} />
      {urgent ? (
        <span className="inline-flex items-center gap-0.5 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold leading-tight text-orange-700">
          <Flame className="h-3 w-3" aria-hidden />
          {t.inbox.urgent}
        </span>
      ) : null}
      {order.money ? (
        <span
          data-testid="order-context-paid"
          className={cn(
            "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight",
            order.money.isPaid ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700",
          )}
        >
          {order.money.isPaid ? t.inbox.paidChip : t.inbox.unpaidChip}
        </span>
      ) : null}
      {order.isDealerOrder ? <DealerOrderBadge name={order.clientName} t={t} /> : null}
      {order.noPrice ? <NoPriceOrderBadge t={t} /> : null}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-gray-600">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-gray-900 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function OrderFacts({ order }: { order: WorkshopOrderOverview["order"] }) {
  const { t } = useLanguageStore();
  const lang = useLang();
  const sentBy = order.sentToWorkshopByName;
  return (
    <dl className="space-y-1 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs" data-testid="order-context-facts">
      {order.money ? (
        <Fact label={t.inbox.factTotal}>
          <span data-testid="order-context-money">
            {order.money.priceMdl != null ? t.dealerUrgency.amount(order.money.priceMdl) : "—"}
          </span>
        </Fact>
      ) : null}
      {order.phone ? (
        <Fact label={t.inbox.factPhone}>
          <a href={`tel:${order.phone}`} className="inline-flex items-center gap-1 hover:underline">
            <Phone className="h-3 w-3 text-gray-400" aria-hidden />
            {order.phone}
          </a>
        </Fact>
      ) : null}
      <Fact label={t.inbox.factCreated}>
        {order.createdByName ?? t.orderPanel.byClient} · {eventTime(order.createdAt, lang)}
      </Fact>
      {sentBy ? (
        <Fact label={t.inbox.factSent}>
          {sentBy}
          {order.sentToWorkshopAt ? ` · ${eventTime(order.sentToWorkshopAt, lang)}` : ""}
        </Fact>
      ) : null}
    </dl>
  );
}

/** Product photo (click = big view), the client's item photo, else the first file, else the type icon. */
function LineThumb({ line, className }: { line: WorkshopOrderOverviewLine; className?: string }) {
  const { t } = useLanguageStore();
  const s = lineShortFacts(line, t, useLang());
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = publicAssetUrlFromStorageKey(s.photoKey);
  const box = cn("h-12 w-12 shrink-0", className);
  if (url && url !== failedUrl) {
    return (
      <StockItemPhotoButton imageUrl={url} name={s.title} sku={s.sku} gallerySku={s.sku} className="relative z-10">
        {/* eslint-disable-next-line @next/next/no-img-element -- R2 / public URL from the stock card */}
        <img
          src={url}
          alt=""
          onError={() => setFailedUrl(url)}
          className={cn(box, "rounded-lg border border-gray-200 bg-white object-contain p-0.5")}
        />
      </StockItemPhotoButton>
    );
  }
  if (s.clientPhoto) {
    return <UvItemPhotoThumb photo={s.clientPhoto} label={t.uv.workshop.itemPhoto} className={cn(box, "relative z-10")} />;
  }
  const typeKey = boardLineTypeTitle(line.productType, line.board?.facts, t)?.key;
  const Icon = typeKey ? PRODUCT_TYPE_ICONS[typeKey] : null;
  return (
    <span className={cn(box, "flex items-center justify-center rounded-lg bg-gray-100 text-gray-400")} aria-hidden>
      {Icon ? <Icon className="h-5 w-5" /> : null}
    </span>
  );
}

function LineStatusChip({ line }: { line: WorkshopOrderOverviewLine }) {
  const { t } = useLanguageStore();
  const status: LineProductionStatus = isLineProductionStatus(line.lineStatus) ? line.lineStatus : "WAITING";
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight",
        LINE_STATUS_BADGE_CLASS[status],
      )}
    >
      {t.lineStatus[status]}
    </span>
  );
}

function openFile(f: WorkshopBoardFile, onOpenFile: OpenOrderFile): void {
  // Link files point outside our storage, so the viewer can't show them.
  if (/^https?:\/\//.test(f.fileUrl)) window.open(f.fileUrl, "_blank", "noopener,noreferrer");
  else onOpenFile({ id: f.id, name: f.fileName });
}

function LineFiles({ line, onOpenFile }: { line: WorkshopOrderOverviewLine; onOpenFile: OpenOrderFile }) {
  const { t } = useLanguageStore();
  const [all, setAll] = useState(false);
  const shown = all ? line.files : line.files.slice(0, FILES_SHOWN);
  const hidden = line.files.length - shown.length;
  if (line.files.length === 0) return null;
  return (
    <ul className="space-y-0.5">
      {shown.map((f) => (
        <li key={f.id} className="flex items-center gap-1.5">
          <span className="relative z-10 [&_button]:h-6 [&_button]:w-6">
            <FileThumb fileId={f.id} fileName={f.fileName} onClick={() => openFile(f, onOpenFile)} />
          </span>
          <button
            type="button"
            onClick={() => openFile(f, onOpenFile)}
            title={f.fileName}
            className="relative z-10 min-w-0 truncate text-left text-xs text-amber-800 underline underline-offset-2 hover:text-amber-950"
          >
            {f.fileName}
          </button>
        </li>
      ))}
      {hidden > 0 ? (
        <li>
          <button type="button" onClick={() => setAll(true)} className="relative z-10 text-xs font-medium text-amber-800 hover:underline">
            {t.inbox.moreLines(hidden)}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** One line: click anywhere on the card opens its thread; the photo, files and chip keep their own clicks. */
function LineCard({
  line,
  orderNumber,
  active,
  onPick,
  onOpenFile,
}: {
  line: WorkshopOrderOverviewLine;
  orderNumber: number;
  active: boolean;
  onPick?: () => void;
  onOpenFile: OpenOrderFile;
}) {
  const { t } = useLanguageStore();
  const s = lineShortFacts(line, t, useLang());
  return (
    <li
      data-testid="order-context-line"
      data-active={active ? "true" : undefined}
      className={cn(
        "relative rounded-xl border p-2.5 transition-colors",
        active ? "border-amber-300 bg-amber-50 ring-1 ring-amber-300" : "border-gray-200 bg-white",
        onPick && !active && "hover:border-amber-200 hover:bg-amber-50/40",
      )}
    >
      {onPick ? (
        <button
          type="button"
          onClick={onPick}
          aria-pressed={active}
          aria-label={`${t.inbox.openThread}: ${s.title}`}
          className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950"
        />
      ) : null}
      <div className="flex gap-2.5">
        <LineThumb line={line} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold text-gray-500">
              {formatOrderLineItemRef(orderNumber, line.lineIndex, line.totalLines)}
            </span>
            <LineStatusChip line={line} />
          </div>
          <p className="text-[13px] font-semibold leading-snug text-gray-900 [overflow-wrap:anywhere]">{s.title}</p>
          {s.facts.length > 0 ? (
            <p className="line-clamp-3 text-xs leading-snug text-gray-600">{s.facts.join(" · ")}</p>
          ) : null}
          <div className="flex items-end justify-between gap-2 pt-0.5">
            <div className="min-w-0 flex-1">
              <LineFiles line={line} onOpenFile={onOpenFile} />
            </div>
            {line.lineThread && onPick ? (
              <LineThreadChip
                t={t}
                count={line.lineThread.count}
                resolved={line.lineThread.resolved}
                onOpen={onPick}
                className="relative z-10"
              />
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

/** Everything under the client's name: facts, «Весь заказ», the lines, the note. */
function OrderBody({ state, data, activeLineId, onPickLine, onOpenFile }: ContextProps & { data: WorkshopOrderOverview }) {
  const { t } = useLanguageStore();
  const o = data.order;
  return (
    <div className="space-y-3">
      <OrderFacts order={o} />
      {o.issueReason && o.status === "ISSUE" ? (
        <p className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold">{t.orderPanel.issue}:</span> {o.issueReason}
          </span>
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-gray-600">{t.inbox.positions(data.lines.length)}</h3>
        {onPickLine ? (
          <button
            type="button"
            onClick={() => onPickLine(null)}
            aria-pressed={activeLineId === null}
            data-testid="order-context-all"
            data-active={activeLineId === null ? "true" : undefined}
            className={cn(
              "inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors",
              activeLineId === null
                ? "border-amber-300 bg-amber-50 text-gray-900 ring-1 ring-amber-300"
                : "border-gray-200 bg-white text-gray-700 hover:bg-amber-50",
            )}
          >
            {t.inbox.wholeOrder(t.inbox.messagesCount(state.total ?? o.commentCount))}
          </button>
        ) : null}
      </div>
      <ul className="space-y-2">
        {data.lines.map((line) => (
          <LineCard
            key={line.orderLineId}
            line={line}
            orderNumber={o.orderNumber}
            active={onPickLine != null && activeLineId === line.orderLineId}
            onPick={onPickLine && line.orderLineId !== "legacy" ? () => onPickLine(line.orderLineId) : undefined}
            onOpenFile={onOpenFile}
          />
        ))}
      </ul>
      {o.notes ? (
        <p className="whitespace-pre-wrap rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700 [overflow-wrap:anywhere]">
          <span className="font-semibold text-gray-900">{t.inbox.note}:</span> {o.notes}
        </p>
      ) : null}
    </div>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguageStore();
  return (
    <p className="text-sm text-red-600">
      {t.inbox.orderLoadError}{" "}
      <button type="button" onClick={onRetry} className="font-medium underline">
        {t.orderPanel.retry}
      </button>
    </p>
  );
}

/**
 * «О заказе»: the order beside its discussion, always open and scrolling on its
 * own. Money comes only when the server sent it (never to the workshop).
 */
export function OrderContextColumn(props: ContextProps) {
  const { t } = useLanguageStore();
  const { data, failed, retry } = props.state;
  return (
    <aside
      aria-label={t.inbox.orderSummary}
      data-testid="order-context-column"
      className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain border-l border-gray-200 bg-gray-50 px-4 py-3.5"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-900">{t.inbox.orderSummary}</h2>
        {data ? (
          <Link
            href={ordersListSearchHref(data.order.orderNumber)}
            target="_blank"
            title={t.orderPanel.newTab}
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            {t.inbox.openOrder}
          </Link>
        ) : null}
      </div>
      {failed ? <LoadFailed onRetry={retry} /> : null}
      {!data && !failed ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-5 w-2/3 animate-pulse rounded bg-gray-200" />
          <div className="h-24 animate-pulse rounded-xl bg-gray-200" />
          <div className="h-20 animate-pulse rounded-xl bg-gray-200" />
        </div>
      ) : null}
      {data ? (
        <div className="space-y-3 pb-2">
          <div className="space-y-1.5">
            {data.order.clientName ? (
              <p className="text-base font-bold leading-snug text-gray-900 [overflow-wrap:anywhere]">{data.order.clientName}</p>
            ) : null}
            <OrderChips order={data.order} />
          </div>
          <OrderBody {...props} data={data} />
        </div>
      ) : null}
    </aside>
  );
}

/**
 * Phones and narrow windows: a compact card above the messages — status and the
 * line in question — with «Весь заказ · 3 позиции» that opens the rest.
 */
export function OrderContextCard(props: ContextProps) {
  const { t } = useLanguageStore();
  const lang = useLang();
  const { data, failed, retry } = props.state;
  const [open, setOpen] = useState(false);
  if (failed) {
    return (
      <div className="border-b border-gray-200 bg-gray-50 px-4 py-2">
        <LoadFailed onRetry={retry} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="border-b border-gray-200 bg-gray-50 px-4 py-3" data-testid="order-context-card" aria-busy="true">
        <div className="h-5 w-1/2 animate-pulse rounded bg-gray-200" />
        <div className="mt-2 h-10 animate-pulse rounded bg-gray-200" />
      </div>
    );
  }
  const line =
    data.lines.find((l) => l.orderLineId === props.activeLineId) ?? (data.lines.length === 1 ? data.lines[0] : null);
  const s = line ? lineShortFacts(line, t, lang) : null;
  return (
    <section
      aria-label={t.inbox.orderSummary}
      data-testid="order-context-card"
      className="flex max-h-[60%] shrink-0 flex-col gap-2 border-b border-gray-200 bg-gray-50 px-4 py-2.5"
    >
      <OrderChips order={data.order} />
      {open ? (
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <OrderBody
            {...props}
            data={data}
            onPickLine={
              props.onPickLine
                ? (id) => {
                    props.onPickLine?.(id);
                    setOpen(false);
                  }
                : undefined
            }
          />
          <Link
            href={ordersListSearchHref(data.order.orderNumber)}
            target="_blank"
            title={t.orderPanel.newTab}
            className="mt-3 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-amber-800 hover:underline"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            {t.inbox.openOrder}
          </Link>
        </div>
      ) : line && s ? (
        <div className="flex items-center gap-2.5" data-testid="order-context-card-line">
          <LineThumb line={line} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-gray-900">{s.title}</p>
            <p className="line-clamp-2 text-xs text-gray-600">
              {[...s.facts, ...(line.files[0] ? [line.files[0].fileName] : [])].join(" · ")}
            </p>
          </div>
          <LineStatusChip line={line} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid="order-context-toggle"
        className="flex min-h-10 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white text-[13px] font-semibold text-gray-700 hover:bg-gray-50"
      >
        {t.inbox.wholeOrder(t.inbox.positions(data.lines.length))}
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
    </section>
  );
}
