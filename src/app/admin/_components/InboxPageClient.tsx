"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AtSign,
  CheckCheck,
  Clock,
  Image as ImageIcon,
  Inbox,
  MessageCircle,
  Reply,
  Send,
  UserCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ClientChatIcon } from "@/components/discussions/channelIcons";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useInboxPulse } from "@/stores/useInboxPulse";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import { ORDER_COLUMN_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { rowReasons, type AudienceReason } from "@/lib/comments/audience";
import type { InboxItem, InboxTab } from "@/lib/comments/inbox";
import { formatWait, INBOX_COUNT_CHANGED_EVENT, notifyInboxCountChanged } from "@/lib/comments/inboxEvents";
import { loadMentionableStaff } from "@/lib/comments/mentionableStaffClient";
import { rowAfterReading, rowThread, stableRows } from "@/lib/comments/notices";
import { MentionText } from "./CommentPanel";
import { lineLabel, type Lang } from "./commentThreads/ThreadParts";
import DiscussionWindow from "./discussions/DiscussionWindow";
import { OrderDiscussion } from "./discussions/OrderDiscussion";
import { OrderStatusPill } from "./discussions/OrderContext";
import { historyStateToKeep } from "./discussions/useBackCloses";

const ALL_TABS: InboxTab[] = ["me", "mentions", "dealers", "unread"];
/** The workshop does not answer clients (same rule as `seesWaitingClients`). */
function tabsFor(role: string): InboxTab[] {
  return role === "workshop" ? ALL_TABS.filter((t) => t !== "dealers") : ALL_TABS;
}
const TAB_ICONS: Record<InboxTab, LucideIcon> = { me: UserRound, mentions: AtSign, dealers: Clock, unread: MessageCircle };
/** A client waiting longer than this gets a red «ждёт» chip. */
const LONG_WAIT_MS = 4 * 60 * 60 * 1000;

const REASON_ICONS: Partial<Record<AudienceReason, LucideIcon>> = {
  mention: AtSign,
  mentionedBefore: AtSign,
  reply: Reply,
  created: UserCheck,
  sent: Send,
  wrote: MessageCircle,
  unowned: Users,
};

/** The conversation open beside the list (kept even when a refresh drops its row). */
type Selected = {
  orderId: string;
  orderNumber: number | null;
  channel: "comments" | "client";
  lineId: string | null;
  /** Changes with every opening: the panel starts clean. */
  n: number;
};

function shortTime(iso: string, locale: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" });
}

/** Keep the address in step (reload / shared link opens the same thing) without a navigation. */
function writeUrl(tab: InboxTab, sel: Pick<Selected, "orderId" | "channel" | "lineId"> | null): void {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("tab", tab);
  if (sel) {
    url.searchParams.set("order", sel.orderId);
    url.searchParams.set("channel", sel.channel);
    if (sel.lineId) url.searchParams.set("line", sel.lineId);
  }
  window.history.replaceState(historyStateToKeep(), "", url.toString());
}

export default function InboxPageClient({ role }: { role: string }) {
  const TABS = tabsFor(role);
  const { t, locale } = useLanguageStore();
  const lang = (["ru", "ro", "en"].includes(locale) ? locale : "ru") as Lang;
  /** List and discussion side by side; from `columns` on the order column too. */
  const desktop = useMediaQuery("(min-width: 1024px)");
  const columns = useMediaQuery(ORDER_COLUMN_QUERY);
  const params = useSearchParams();
  const paramTab = params?.get("tab") as InboxTab | null;
  const tab: InboxTab = paramTab && TABS.includes(paramTab) ? paramTab : "me";
  const paramOrder = params?.get("order") ?? null;
  const paramChannel = params?.get("channel") ?? null;
  const paramLine = params?.get("line") ?? null;

  /** `at`: server time of the answer — how far «Отметить всё прочитанным» may go. */
  const [list, setList] = useState<{ tab: InboxTab; items: InboxItem[]; at: string } | null>(null);
  const items = list?.tab === tab ? list.items : null;
  const [errorTab, setErrorTab] = useState<InboxTab | null>(null);
  const counts = useInboxPulse((s) => s.counts);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [staffNames, setStaffNames] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    void loadMentionableStaff().then((d) => setStaffNames((d.staff ?? []).map((s) => s.name)));
  }, []);

  // A slow answer for a tab the user already left must not replace the list.
  const tabRef = useRef(tab);
  const selectedRef = useRef(selected);
  useEffect(() => {
    tabRef.current = tab;
    selectedRef.current = selected;
  }, [tab, selected]);
  const loadItems = useCallback(async (which: InboxTab) => {
    try {
      const res = await fetch(`/api/inbox?tab=${which}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { items: InboxItem[]; now: string };
      if (tabRef.current !== which) return;
      setList((prev) => ({
        tab: which,
        at: data.now,
        // «Для меня» puts unread first: rows must not jump while somebody reads them.
        items:
          which === "me" && prev?.tab === which
            ? stableRows(prev.items, data.items, selectedRef.current ? `me:${selectedRef.current.orderId}` : null)
            : data.items,
      }));
      setErrorTab(null);
      setNow(Date.now());
    } catch {
      if (tabRef.current === which) setErrorTab(which);
    }
  }, []);

  useEffect(() => {
    tabRef.current = tab;
    void loadItems(tab);
  }, [tab, loadItems]);

  useIdlePolling(() => void loadItems(tab), 20_000);

  // Something was read or answered (an open panel, a reply sent here): the list refreshes at once,
  // so «Клиенты ждут» drops a row as soon as it is answered. The shell refreshes the counters.
  useEffect(() => {
    const refresh = () => void loadItems(tabRef.current);
    window.addEventListener(INBOX_COUNT_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(INBOX_COUNT_CHANGED_EVENT, refresh);
  }, [loadItems]);

  // `?order=` (the notice's «Ответить», a reload, a link): open that conversation, listed or not.
  // Each address is followed once: a refreshed list must not open it anew under the reader.
  const followedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!paramOrder) {
      followedRef.current = null;
      return;
    }
    const address = [paramOrder, paramChannel ?? "", paramLine ?? ""].join("|");
    if (followedRef.current === address) return;
    // A newer address of our own is on its way (a row, another thread): this one is already past.
    const now = new URLSearchParams(window.location.search);
    if (now.get("order") !== paramOrder || now.get("channel") !== paramChannel || now.get("line") !== paramLine) return;
    // Without `channel` the row says which conversation is meant: wait for the list.
    if (!paramChannel && !items) return;
    followedRef.current = address;
    const cur = selectedRef.current;
    if (cur?.orderId === paramOrder && cur.channel === paramChannel && cur.lineId === paramLine) return;
    const row = items?.find((i) => i.orderId === paramOrder);
    const next: Selected = {
      orderId: paramOrder,
      orderNumber: row?.orderNumber ?? null,
      channel: paramChannel === "client" || (!paramChannel && row?.channel === "client") ? "client" : "comments",
      lineId: paramLine ?? (paramChannel || !row ? null : rowThread(row)),
      n: (cur?.n ?? 0) + 1,
    };
    selectedRef.current = next;
    setSelected(next);
  }, [paramOrder, paramChannel, paramLine, items]);

  const openRow = (item: InboxItem) => {
    // Already open: a click must not start the panel over, unless something waits in a thread it does not show.
    const hidden = selected?.lineId != null && (item.unreadThreads ?? []).some((line) => line !== selected.lineId);
    if (selected && selected.orderId === item.orderId && selected.channel === item.channel && !hidden) return;
    const next = {
      orderId: item.orderId,
      orderNumber: item.orderNumber,
      channel: item.channel,
      lineId: rowThread(item),
      n: (selected?.n ?? 0) + 1,
    };
    selectedRef.current = next;
    setSelected(next);
    writeUrl(tab, next);
  };
  const closeRow = () => {
    selectedRef.current = null;
    setSelected(null);
    writeUrl(tab, null);
  };
  const switchTab = (next: InboxTab) => {
    if (next === tab) return;
    selectedRef.current = null;
    setSelected(null);
    writeUrl(next, null);
  };

  /** The open conversation (or one line's thread of it) was loaded = read: its row turns read right away. */
  const markSelectedRead = useCallback((lineId: string | null) => {
    const sel = selectedRef.current;
    if (!sel) return;
    setList((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((i) => (i.orderId === sel.orderId ? rowAfterReading(i, { channel: sel.channel, lineId }) : i)),
          }
        : prev,
    );
  }, []);

  const markAllRead = async () => {
    const before = list?.tab === tab ? list.at : useInboxPulse.getState().countsAt;
    if (!before) return;
    setMarking(true);
    try {
      await fetch("/api/orders/mark-all-read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ before }),
      });
      // Counters (shell) and this list.
      notifyInboxCountChanged();
    } catch {
      /* the next poll shows what is still unread */
    } finally {
      setMarking(false);
    }
  };

  const tabLabel: Record<InboxTab, string> = {
    me: t.inbox.tabMe,
    mentions: t.inbox.tabMentions,
    dealers: t.inbox.tabDealers,
    unread: t.inbox.tabUnread,
  };
  const tabCount: Record<InboxTab, number> = { me: counts.me, mentions: counts.mentions, dealers: counts.dealers, unread: 0 };
  const emptyText: Record<InboxTab, string> = {
    me: t.inbox.emptyMe,
    mentions: t.inbox.emptyMentions,
    dealers: t.inbox.emptyDealers,
    unread: t.inbox.emptyUnread,
  };
  const anythingUnread = counts.me + counts.mentions + counts.dealers > 0 || (items ?? []).some((i) => i.unread);

  const discussion = selected
    ? {
        key: `${selected.orderId}:${selected.channel}:${selected.n}`,
        orderId: selected.orderId,
        orderNumber: selected.orderNumber,
        channel: selected.channel,
        initialLineId: selected.lineId,
        onLoaded: markSelectedRead,
        // Drawn again on the same thread when the window crosses the width of the two layouts; the
        // address says it too, so a notice about the thread left before opens it again.
        onLineChange: (lineId: string | null) => {
          const cur = selectedRef.current;
          if (!cur || cur.n !== selected.n || cur.lineId === lineId) return;
          const next = { ...cur, lineId };
          selectedRef.current = next;
          setSelected(next);
          writeUrl(tab, next);
        },
        onMoveToComments: () => {
          // Same order, internal comments, the text waiting in the composer.
          const next = { ...selected, channel: "comments" as const, lineId: null, n: selected.n + 1 };
          selectedRef.current = next;
          setSelected(next);
          writeUrl(tab, next);
        },
      }
    : null;

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-4 pb-24 sm:px-5 sm:pb-6">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <h1 className="text-xl font-bold tracking-tight text-gray-900">{t.inbox.title}</h1>
        <div
          role="tablist"
          aria-label={t.inbox.title}
          className="-mx-1 flex min-w-0 max-w-full gap-1 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:order-last"
        >
          {TABS.map((k) => {
            const active = k === tab;
            const n = tabCount[k];
            const Icon = TAB_ICONS[k];
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(k)}
                data-testid={`inbox-tab-${k}`}
                className={cn(
                  "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-white text-gray-900 shadow-sm ring-1 ring-amber-200/90"
                    : "text-gray-600 hover:bg-white/70 hover:text-gray-900",
                )}
              >
                <Icon className="h-4 w-4 text-gray-400" aria-hidden />
                {tabLabel[k]}
                {n > 0 ? (
                  <span
                    className={cn(
                      "inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-[18px]",
                      // Only what is for the reader is red.
                      k === "me" ? "bg-red-500 text-white" : "bg-gray-200 text-gray-600",
                    )}
                  >
                    {n}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {anythingUnread ? (
          <button
            type="button"
            onClick={() => void markAllRead()}
            disabled={marking}
            title={t.inbox.markAllRead}
            aria-label={t.inbox.markAllRead}
            data-testid="inbox-mark-all-read"
            className="ml-auto inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-white hover:text-gray-900 disabled:opacity-60"
          >
            <CheckCheck className="h-4 w-4" aria-hidden />
            {/* Between 640 and 1200 px the tabs need the row: the icon alone (its title says it). */}
            <span className="hidden min-[1200px]:inline">{t.inbox.markAllRead}</span>
          </button>
        ) : null}
      </div>

      <div
        className={cn(
          "min-w-0 overflow-hidden rounded-2xl border border-gray-200 bg-white",
          // One card of columns, each scrolling on its own, that fills the screen under the menu.
          desktop &&
            "grid h-[calc(100dvh-var(--admin-header-h,7rem)-5.75rem)] min-h-[440px] grid-cols-[minmax(280px,27%)_minmax(0,1fr)]",
        )}
      >
        <section className={cn("min-w-0", desktop && "overflow-y-auto overscroll-contain border-r border-gray-200")}>
          {items === null && errorTab !== tab ? (
            <ul className="divide-y divide-gray-100" aria-busy>
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="px-4 py-3">
                  <div className="h-3 w-40 animate-pulse rounded bg-gray-100" />
                  <div className="mt-2 h-3 w-64 max-w-full animate-pulse rounded bg-gray-100" />
                </li>
              ))}
            </ul>
          ) : !items ? (
            <p className="px-4 py-10 text-center text-sm text-red-600">{t.inbox.loadError}</p>
          ) : items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-gray-400">{emptyText[tab]}</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {items.map((item) => (
                <InboxRow
                  key={item.key}
                  item={item}
                  active={item.orderId === selected?.orderId}
                  now={now}
                  staffNames={staffNames}
                  lang={lang}
                  onOpen={() => openRow(item)}
                />
              ))}
            </ul>
          )}
        </section>

        {desktop ? (
          <section className="min-h-0 min-w-0" data-unsaved="ignore">
            {discussion ? (
              <OrderDiscussion {...discussion} key={discussion.key} columns={columns} />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-gray-400">
                <Inbox className="h-8 w-8 text-gray-300" aria-hidden />
                {t.inbox.pickRow}
              </div>
            )}
          </section>
        ) : null}
      </div>
      {!desktop && discussion ? <DiscussionWindow {...discussion} key={discussion.key} onClose={closeRow} /> : null}
    </main>
  );
}

function ReasonChip({ reason }: { reason: AudienceReason }) {
  const { t } = useLanguageStore();
  const Icon = REASON_ICONS[reason];
  const personal = reason === "mention" || reason === "reply";
  return (
    <span
      data-testid="inbox-row-reason"
      data-reason={reason}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold",
        personal ? "border border-red-200 bg-red-50 text-red-700" : "bg-gray-100 text-gray-700",
      )}
    >
      {Icon ? <Icon className="h-3 w-3" aria-hidden /> : null}
      {t.inbox.reasons[reason]}
    </span>
  );
}

/** One order: number, client, time; who wrote what; why it is here. */
function InboxRow({
  item,
  active,
  now,
  staffNames,
  lang,
  onOpen,
}: {
  item: InboxItem;
  active: boolean;
  now: number;
  staffNames: string[];
  lang: Lang;
  onOpen: () => void;
}) {
  const { t, locale } = useLanguageStore();
  const waitMs = now - new Date(item.at).getTime();
  // «Клиент ждёт · N мин» says it with the time: no second chip about the same.
  const reasons = rowReasons((item.reasons ?? []).filter((r) => r !== "clientWaiting" || !item.waitingSince));
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        data-inbox-row={item.key}
        data-unread={item.unread ? "true" : undefined}
        className={cn("flex w-full gap-2.5 px-3.5 py-3 text-left transition-colors", active ? "bg-amber-50" : "hover:bg-gray-50")}
      >
        <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", item.unread ? "bg-red-500" : "bg-transparent")} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="shrink-0 text-sm font-bold text-gray-900">#{String(item.orderNumber).padStart(4, "0")}</span>
            <span className="min-w-0 flex-1 truncate text-sm text-gray-900">{item.clientName ?? ""}</span>
            <span className="shrink-0 text-[11px] text-gray-500">{shortTime(item.at, locale)}</span>
          </span>
          <span className={cn("mt-0.5 line-clamp-2 text-[13px] leading-snug", item.unread ? "text-gray-900" : "text-gray-600")}>
            <span className="font-semibold">{item.authorName}</span>
            {item.authorRole !== "customer" ? <span className="text-gray-500"> · {t.inbox.roleShort(item.authorRole)}</span> : null}
            {": "}
            {item.photoCount > 0 ? (
              <span className="mr-1 inline-flex items-center gap-0.5 rounded bg-gray-100 px-1 align-middle text-[11px] font-medium text-gray-600">
                <ImageIcon className="h-3 w-3" aria-hidden />
                {t.inbox.photo(item.photoCount)}
              </span>
            ) : null}
            {item.channel === "comments" ? <MentionText text={item.snippet} names={staffNames} /> : item.snippet}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
            {reasons.map((r) => (
              <ReasonChip key={r} reason={r} />
            ))}
            {item.waitingSince ? (
              <span
                data-testid="inbox-row-waits"
                className="inline-flex items-center whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
              >
                {t.inbox.clientWaits(formatWait(now - Date.parse(item.waitingSince), t.inbox.durUnits))}
              </span>
            ) : null}
            {item.tab === "dealers" ? (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1",
                  waitMs > LONG_WAIT_MS ? "bg-red-50 text-red-700 ring-red-200" : "bg-amber-50 text-amber-800 ring-amber-200",
                )}
              >
                <Clock className="h-3 w-3" aria-hidden />
                {t.inbox.waiting(formatWait(waitMs, t.inbox.durUnits))}
              </span>
            ) : null}
            {item.tab === "mentions" && (item.mentionCount ?? 0) > 1 ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#fbf3cf] px-2 py-0.5 text-[11px] font-semibold text-[#5c4a05]">
                <AtSign className="h-3 w-3" aria-hidden />
                {t.inbox.mentionsCount(item.mentionCount!)}
              </span>
            ) : null}
            {/* «Для меня»: only what waits in the OTHER conversation of the order. */}
            {(item.tab === "unread" || (item.tab === "me" && item.channel === "client")) && item.unreadComments > 0 ? (
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">
                {t.inbox.unreadComments(item.unreadComments)}
              </span>
            ) : null}
            {(item.tab === "unread" || (item.tab === "me" && item.channel === "comments")) && item.unreadClientMessages > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <ClientChatIcon className="h-3 w-3" aria-hidden />
                {t.inbox.unreadClient(item.unreadClientMessages)}
              </span>
            ) : null}
            {item.line ? (
              <span
                className="max-w-full truncate rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800"
                data-testid="inbox-row-line"
              >
                {lineLabel(item.line, t, lang)}
              </span>
            ) : null}
            {item.isDealerOrder ? (
              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-violet-200">
                {t.inbox.dealerChip}
              </span>
            ) : null}
          </span>
          {item.orderMeta && item.tab !== "me" ? (
            <span className="mt-1 flex flex-wrap items-center gap-x-1 text-[11px] text-gray-500" data-testid="inbox-row-meta">
              {item.orderMeta.lineCount > 0 ? (
                <>
                  <span>{t.inbox.positions(item.orderMeta.lineCount)}</span>
                  <span aria-hidden>·</span>
                </>
              ) : null}
              <OrderStatusPill status={item.orderMeta.status} className="px-1.5 py-px text-[10px]" />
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
}
