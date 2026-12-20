"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AtSign, ExternalLink, Image as ImageIcon, Inbox, MessageCircle, Clock } from "lucide-react";
import { ClientChatIcon, InternalCommentsIcon } from "@/components/discussions/channelIcons";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import { cn } from "@/lib/utils";
import { roleLabel } from "@/lib/roleLabel";
import type { InboxCounts, InboxItem, InboxTab } from "@/lib/comments/inbox";
import { formatWait, INBOX_COUNT_CHANGED_EVENT } from "@/lib/comments/inboxEvents";
import { ordersListSearchHref } from "@/lib/workshopBoard/orderOverviewAccess";
import CommentPanel, { loadMentionableStaff, MentionText } from "./CommentPanel";
import ClientMessagePanel from "./ClientMessagePanel";
import { lineLabel, type Lang } from "./commentThreads/ThreadParts";
import { InboxOrderSummary, OrderStatusPill } from "./InboxOrderSummary";

const ALL_TABS: InboxTab[] = ["mentions", "dealers", "unread"];
/** The workshop does not answer clients (same rule as `seesWaitingClients`). */
function tabsFor(role: string): InboxTab[] {
  return role === "workshop" ? ALL_TABS.filter((t) => t !== "dealers") : ALL_TABS;
}
/** A client waiting longer than this gets a red «ждёт» chip. */
const LONG_WAIT_MS = 4 * 60 * 60 * 1000;

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return desktop;
}

function initialTab(tabs: InboxTab[]): InboxTab {
  if (typeof window === "undefined") return "mentions";
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tabs.includes(tab as InboxTab) ? (tab as InboxTab) : "mentions";
}

function shortTime(iso: string, locale: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" });
}

export default function InboxPageClient({ role }: { role: string }) {
  const TABS = tabsFor(role);
  const { t, locale } = useLanguageStore();
  const lang = (["ru", "ro", "en"].includes(locale) ? locale : "ru") as Lang;
  const desktop = useIsDesktop();
  const [tab, setTab] = useState<InboxTab>("mentions");
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState(false);
  const [counts, setCounts] = useState<InboxCounts | null>(null);
  /**
   * The open row, kept even when a refresh drops it from the list (e.g. it was
   * read in «Все непрочитанные»), so the thread and a half-written message stay.
   */
  const [selected, setSelected] = useState<InboxItem | null>(null);
  /**
   * Draft moved from the client chat to the internal comments («Перенести в
   * комментарии»): kept until it is sent or cleared.
   */
  const [commentDraft, setCommentDraft] = useState<{ orderId: string; text: string; files: File[] } | null>(null);
  const selectedKey = selected?.key ?? null;
  // «О заказе» ↔ the comment panel: the thread shown (highlighted line) and line clicks.
  const [panelLine, setPanelLine] = useState<string | null>(null);
  const [lineRequest, setLineRequest] = useState<{ lineId: string | null; n: number } | null>(null);
  const [staffNames, setStaffNames] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setTab(initialTab(tabsFor(role)));
  }, [role]);

  useEffect(() => {
    void loadMentionableStaff().then((d) => setStaffNames((d.staff ?? []).map((s) => s.name)));
  }, []);

  // A slow answer for a tab the user already left must not replace the list.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const loadItems = useCallback(async (which: InboxTab) => {
    try {
      const res = await fetch(`/api/inbox?tab=${which}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { items: InboxItem[] };
      if (tabRef.current !== which) return;
      setItems(data.items);
      setError(false);
      setNow(Date.now());
    } catch {
      if (tabRef.current === which) setError(true);
    }
  }, []);

  const loadCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/inbox/counts", { cache: "no-store" });
      if (res.ok) setCounts((await res.json()) as InboxCounts);
    } catch {
      /* the counter just stays */
    }
  }, []);

  useEffect(() => {
    setItems(null);
    void loadItems(tab);
    void loadCounts();
  }, [tab, loadItems, loadCounts]);

  useIdlePolling(
    () => {
      void loadItems(tab);
      void loadCounts();
    },
    30_000,
  );

  // Something was read or answered (an open panel, a reply sent inline): the counters AND the
  // list refresh, so «Дилеры ждут ответа» drops a row as soon as it is answered.
  useEffect(() => {
    const refresh = () => {
      void loadCounts();
      void loadItems(tabRef.current);
    };
    window.addEventListener(INBOX_COUNT_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(INBOX_COUNT_CHANGED_EVENT, refresh);
  }, [loadCounts, loadItems]);

  const switchTab = (next: InboxTab) => {
    if (next === tab) return;
    setTab(next);
    setSelected(null);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  };


  /** The open thread was loaded = read: grey out its rows right away. */
  const markSelectedRead = useCallback(() => {
    if (!selected) return;
    setItems((prev) =>
      prev
        ? prev.map((i) =>
            i.orderId === selected.orderId && i.channel === selected.channel && i.unread
              ? { ...i, unread: false }
              : i,
          )
        : prev,
    );
  }, [selected]);

  const tabLabel: Record<InboxTab, string> = {
    mentions: t.inbox.tabMentions,
    dealers: t.inbox.tabDealers,
    unread: t.inbox.tabUnread,
  };
  const tabCount = (k: InboxTab) =>
    k === "mentions" ? (counts?.mentions ?? 0) : k === "dealers" ? (counts?.dealers ?? 0) : 0;
  const emptyText: Record<InboxTab, string> = {
    mentions: t.inbox.emptyMentions,
    dealers: t.inbox.emptyDealers,
    unread: t.inbox.emptyUnread,
  };

  const openOrderLink = selected ? (
    <Link
      href={ordersListSearchHref(selected.orderNumber)}
      title={t.inbox.openOrder}
      aria-label={t.inbox.openOrder}
      className="inline-flex h-8 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 text-xs font-medium text-amber-800 hover:bg-amber-50"
    >
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      <span className="hidden sm:inline">{t.inbox.openOrder}</span>
    </Link>
  ) : null;

  const panel = selected
    ? selected.channel === "client"
      ? (
          <ClientMessagePanel
            key={`client:${selected.orderId}`}
            orderId={selected.orderId}
            orderNumber={selected.orderNumber}
            t={t}
            variant={desktop ? "inline" : "drawer"}
            headerExtra={openOrderLink}
            onLoaded={markSelectedRead}
            onClose={() => setSelected(null)}
            onMoveToComments={(draft) => {
              // Same order, internal comments, the text waiting in the composer.
              setCommentDraft({ orderId: selected.orderId, text: draft.text, files: draft.files });
              setSelected({ ...selected, channel: "comments", orderLineId: null, key: `moved:${selected.orderId}:${Date.now()}` });
            }}
            topSlot={<InboxOrderSummary key={selected.orderId} orderId={selected.orderId} activeLineId={null} />}
          />
        )
      : (
          <CommentPanel
            key={`comments:${selected.orderId}:${selected.orderLineId ?? ""}`}
            orderId={selected.orderId}
            initialLineId={selected.orderLineId ?? null}
            initialText={commentDraft?.orderId === selected.orderId ? commentDraft.text : ""}
            initialFiles={commentDraft?.orderId === selected.orderId ? commentDraft.files : undefined}
            onInitialFilesTaken={() => setCommentDraft((d) => (d ? { ...d, files: [] } : d))}
            onTextChange={(text) => {
              const id = selected.orderId;
              setCommentDraft((d) => (d && d.orderId === id ? (text.trim() ? { ...d, text } : null) : d));
            }}
            orderNumber={selected.orderNumber}
            t={t}
            variant={desktop ? "inline" : "drawer"}
            headerExtra={openOrderLink}
            onLoaded={markSelectedRead}
            onClose={() => setSelected(null)}
            onActiveLineChange={setPanelLine}
            lineRequest={lineRequest}
            hideThreadChips
            topSlot={
              <InboxOrderSummary
                key={selected.orderId}
                orderId={selected.orderId}
                activeLineId={panelLine}
                onPickLine={(lineId) => setLineRequest({ lineId, n: Date.now() })}
              />
            }
          />
        )
    : null;

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-6 pb-24 sm:px-5 sm:pb-8">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold-dark">
          <Inbox className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-gray-900">{t.inbox.title}</h1>
          <p className="text-sm text-gray-500">{t.inbox.intro}</p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t.inbox.title}
        className="-mx-1 -mt-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1.5 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TABS.map((k) => {
          const active = k === tab;
          const n = tabCount(k);
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(k)}
              className={cn(
                "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-white text-gray-900 shadow-sm ring-1 ring-amber-200/90"
                  : "text-gray-600 hover:bg-white/70 hover:text-gray-900",
              )}
            >
              {k === "mentions" ? (
                <AtSign className="h-4 w-4 text-gray-400" aria-hidden />
              ) : k === "dealers" ? (
                <Clock className="h-4 w-4 text-gray-400" aria-hidden />
              ) : (
                <MessageCircle className="h-4 w-4 text-gray-400" aria-hidden />
              )}
              {tabLabel[k]}
              {n > 0 ? (
                <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold leading-[18px] text-white">
                  {n}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {items === null && !error ? (
            <ul className="divide-y divide-gray-100" aria-busy>
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="px-4 py-3">
                  <div className="h-3 w-40 animate-pulse rounded bg-gray-100" />
                  <div className="mt-2 h-3 w-64 animate-pulse rounded bg-gray-100" />
                </li>
              ))}
            </ul>
          ) : error && !items ? (
            <p className="px-4 py-10 text-center text-sm text-red-600">{t.inbox.loadError}</p>
          ) : items && items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-gray-400">{emptyText[tab]}</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {(items ?? []).map((item) => {
                const active = item.key === selectedKey;
                const waitMs = now - new Date(item.at).getTime();
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => setSelected(item)}
                      aria-current={active ? "true" : undefined}
                      data-inbox-row={item.key}
                      className={cn(
                        "flex w-full gap-3 px-4 py-3 text-left transition-colors",
                        active ? "bg-amber-50" : "hover:bg-gray-50",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                          item.unread ? "bg-red-500" : "bg-transparent",
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-gray-900">
                            #{String(item.orderNumber).padStart(4, "0")}
                          </span>
                          {item.clientName ? (
                            <span className="max-w-[14rem] truncate text-sm text-gray-700">{item.clientName}</span>
                          ) : null}
                          {item.line ? (
                            <span
                              className="max-w-[12rem] truncate rounded bg-blue-50 px-1.5 text-[11px] font-medium text-blue-800"
                              data-testid="inbox-row-line"
                            >
                              {lineLabel(item.line, t, lang)}
                            </span>
                          ) : null}
                          {item.isDealerOrder ? (
                            <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-violet-200">
                              {t.inbox.dealerChip}
                            </span>
                          ) : null}
                          <span
                            className={cn(
                              "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                              item.channel === "client"
                                ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                                : "bg-blue-50 text-blue-800 ring-1 ring-blue-200",
                            )}
                          >
                            {item.channel === "client" ? (
                              <ClientChatIcon className="h-3 w-3" aria-hidden />
                            ) : (
                              <InternalCommentsIcon className="h-3 w-3" aria-hidden />
                            )}
                            {item.channel === "client" ? t.inbox.clientChip : t.inbox.internalChip}
                          </span>
                          {item.tab === "mentions" && item.unread ? (
                            <span className="rounded-md bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {t.inbox.newChip}
                            </span>
                          ) : null}
                          {item.tab === "mentions" && (item.mentionCount ?? 0) > 1 ? (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-[#fbf3cf] px-1.5 py-0.5 text-[10px] font-semibold text-[#5c4a05]">
                              <AtSign className="h-3 w-3" aria-hidden />
                              {t.inbox.mentionsCount(item.mentionCount!)}
                            </span>
                          ) : null}
                          {item.tab === "dealers" ? (
                            <span
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                                waitMs > LONG_WAIT_MS ? "bg-red-50 text-red-700 ring-1 ring-red-200" : "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
                              )}
                            >
                              <Clock className="h-3 w-3" aria-hidden />
                              {t.inbox.waiting(formatWait(waitMs, t.inbox.durUnits))}
                            </span>
                          ) : null}
                          {item.tab === "unread" && item.unreadComments > 0 ? (
                            <span className="rounded-md bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                              {t.inbox.unreadComments(item.unreadComments)}
                            </span>
                          ) : null}
                          {item.tab === "unread" && item.unreadClientMessages > 0 ? (
                            <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              {t.inbox.unreadClient(item.unreadClientMessages)}
                            </span>
                          ) : null}
                          <span className="ml-auto shrink-0 text-[11px] text-gray-400">{shortTime(item.at, locale)}</span>
                        </span>
                        <span className={cn("mt-1 line-clamp-2 text-sm", item.unread ? "text-gray-900" : "text-gray-500")}>
                          <span className="font-semibold">{item.authorName}</span>
                          {item.authorRole !== "customer" ? (
                            <span className="text-[11px] font-normal text-gray-400"> · {roleLabel(item.authorRole, t)}</span>
                          ) : null}
                          {": "}
                          {item.photoCount > 0 ? (
                            <span className="mr-1 inline-flex items-center gap-0.5 rounded bg-gray-100 px-1 text-[11px] font-medium text-gray-600 align-middle">
                              <ImageIcon className="h-3 w-3" aria-hidden />
                              {t.inbox.photo(item.photoCount)}
                            </span>
                          ) : null}
                          {item.channel === "comments" ? (
                            <MentionText text={item.snippet} names={staffNames} />
                          ) : (
                            item.snippet
                          )}
                        </span>
                        {item.orderMeta ? (
                          <span
                            className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] text-gray-500"
                            data-testid="inbox-row-meta"
                          >
                            {item.orderMeta.lineCount > 0 ? <span>{t.inbox.positions(item.orderMeta.lineCount)}</span> : null}
                            {item.orderMeta.lineCount > 0 ? <span aria-hidden>·</span> : null}
                            <OrderStatusPill status={item.orderMeta.status} />
                            {item.orderMeta.urgent ? (
                              <>
                                <span aria-hidden>·</span>
                                <span className="font-semibold text-red-700">{t.inbox.urgent}</span>
                              </>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {desktop ? (
          <section className="sticky top-[calc(var(--admin-header-h,7rem)+1rem)] hidden h-[calc(100dvh-var(--admin-header-h,7rem)-10rem)] min-h-[420px] overflow-hidden rounded-2xl border border-gray-200 bg-white lg:flex">
            {panel ?? (
              <div className="flex w-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-gray-400">
                <Inbox className="h-8 w-8 text-gray-300" aria-hidden />
                {t.inbox.pickRow}
              </div>
            )}
          </section>
        ) : (
          panel
        )}
      </div>
    </main>
  );
}
