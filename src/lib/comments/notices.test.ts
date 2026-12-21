import { describe, expect, it } from "vitest";
import type { InboxItem, InboxNotice } from "./inbox";
import { EMPTY_NOTICE_STATE, inboxHref, nextNoticeState, rowAfterReading, rowThread, stableRows, type NoticeState } from "./notices";

const T = (sec: number) => new Date(Date.UTC(2026, 11, 21, 10, 0, sec)).toISOString();
const msg = (id: string, sec: number, o: Partial<InboxNotice> = {}): InboxNotice => ({
  id,
  key: id,
  channel: "comments",
  orderId: `order-${id}`,
  orderNumber: 11702,
  clientName: "Кафе Лаванда",
  orderLineId: null,
  authorName: "Виктор",
  authorRole: "workshop",
  snippet: "текст",
  photoCount: 0,
  at: T(sec),
  reasons: ["created"],
  ...o,
});
const poll = (sec: number, ...notices: InboxNotice[]) => ({ now: T(sec), notices });
const ids = (list: InboxNotice[]) => list.map((n) => n.id);

describe("notice after a poll", () => {
  it("first load: nothing, those messages were already waiting", () => {
    const r = nextNoticeState(EMPTY_NOTICE_STATE, poll(100, msg("a", 99), msg("b", 5)));
    expect(r.fresh).toEqual([]);
    expect(r.state.pending).toEqual([]);
  });

  it("only messages newer than the previous poll", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100, msg("a", 90))).state;
    const second = nextNoticeState(first, poll(120, msg("b", 110), msg("a", 90)));
    expect(ids(second.fresh)).toEqual(["b"]);
    // The same answer again (page change, focus, filter): nothing.
    const again = nextNoticeState(second.state, poll(121, msg("b", 110), msg("a", 90)));
    expect(again.fresh).toEqual([]);
    expect(ids(again.state.pending)).toEqual(["b"]);
  });

  it("an old message that slides into the list is not news", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    expect(nextNoticeState(first, poll(120, msg("old", 20))).fresh).toEqual([]);
  });

  it("a message stamped just before the previous poll but not listed there is news", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    expect(ids(nextNoticeState(first, poll(120, msg("late", 99))).fresh)).toEqual(["late"]);
  });

  it("nothing about the conversation on screen; the other conversation of the order still rings", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    const open = [{ orderId: "o1", channel: "comments" as const }];
    const r = nextNoticeState(
      first,
      poll(120, msg("chat", 111, { orderId: "o1", channel: "client" }), msg("here", 110, { orderId: "o1" })),
      { open },
    );
    expect(ids(r.fresh)).toEqual(["chat"]);
    // Closing the window later does not bring the read message back.
    expect(nextNoticeState(r.state, poll(140, msg("here", 110, { orderId: "o1" }))).fresh).toEqual([]);
  });

  it("one line's thread on screen: a message of another line rings, «Весь заказ» shows them all", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    const news = poll(120, msg("two", 111, { orderId: "o1", orderLineId: "l2" }), msg("one", 110, { orderId: "o1", orderLineId: "l1" }));
    const shown = (lineId: string | null) => ({ open: [{ orderId: "o1", channel: "comments" as const, lineId }] });
    expect(ids(nextNoticeState(first, news, shown("l1")).fresh)).toEqual(["two"]);
    expect(ids(nextNoticeState(first, news, shown(null)).fresh)).toEqual([]);
    const whole = poll(120, msg("whole", 111, { orderId: "o1" }));
    expect(ids(nextNoticeState(first, whole, shown("l1")).fresh)).toEqual(["whole"]);
  });

  it("several at once: the newest first, the rest counted; one more joins the visible notice", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    const r = nextNoticeState(first, poll(120, msg("c", 118), msg("b", 115), msg("a", 110)));
    expect(ids(r.state.pending)).toEqual(["c", "b", "a"]);
    const next = nextNoticeState(r.state, poll(140, msg("d", 130), msg("c", 118), msg("b", 115), msg("a", 110)));
    expect(ids(next.fresh)).toEqual(["d"]);
    expect(ids(next.state.pending)).toEqual(["d", "c", "b", "a"]);
  });

  it("messages read meanwhile leave the notice", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    const r = nextNoticeState(first, poll(120, msg("b", 115), msg("a", 110)));
    expect(ids(nextNoticeState(r.state, poll(140, msg("a", 110))).state.pending)).toEqual(["a"]);
    expect(nextNoticeState(r.state, poll(140)).state.pending).toEqual([]);
  });

  it("dismissed: it does not come back with the next poll", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    const shown = nextNoticeState(first, poll(120, msg("b", 115))).state;
    const dismissed: NoticeState = { ...shown, pending: [] };
    expect(nextNoticeState(dismissed, poll(140, msg("b", 115))).state.pending).toEqual([]);
  });

  it("a tag added to an old, already announced comment is news again; the visible notice is not doubled", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100, msg("a", 40))).state;
    const tagged = msg("a", 110, { key: "a@110", reasons: ["mention"] });
    const r = nextNoticeState(first, poll(120, tagged));
    expect(ids(r.fresh)).toEqual(["a"]);
    expect(nextNoticeState(r.state, poll(140, tagged)).fresh).toEqual([]);
    const shown = nextNoticeState(first, poll(120, msg("b", 115))).state;
    const again = nextNoticeState(shown, poll(140, msg("b", 130, { key: "b@130" })));
    expect(again.state.pending.map((n) => n.key)).toEqual(["b@130"]);
  });

  it("another tab showed it already: silent here", () => {
    const first = nextNoticeState(EMPTY_NOTICE_STATE, poll(100)).state;
    const r = nextNoticeState(first, poll(120, msg("b", 115)), { shownElsewhere: new Set(["b"]) });
    expect(r.fresh).toEqual([]);
    expect(r.state.pending).toEqual([]);
  });
});

describe("where «Ответить» goes", () => {
  it("the exact conversation and line", () => {
    expect(inboxHref({ orderId: "o1", channel: "comments", orderLineId: "l2" })).toBe(
      "/admin/inbox?tab=me&order=o1&channel=comments&line=l2",
    );
    expect(inboxHref({ orderId: "o1", channel: "client", orderLineId: null })).toBe("/admin/inbox?tab=me&order=o1&channel=client");
  });
});

describe("a row of «Входящие» and the threads of its order", () => {
  const row = (o: Partial<InboxItem>): InboxItem => ({
    key: "me:o1",
    tab: "me",
    orderId: "o1",
    orderNumber: 1,
    clientName: null,
    isDealerOrder: false,
    channel: "comments",
    authorName: "Виктор",
    authorRole: "workshop",
    snippet: "",
    photoCount: 0,
    at: T(1),
    unread: true,
    unreadComments: 1,
    unreadClientMessages: 0,
    orderLineId: "l1",
    unreadThreads: ["l1"],
    ...o,
  });
  it("opens the line of its message, «Весь заказ» when something waits in another thread", () => {
    expect(rowThread(row({}))).toBe("l1");
    expect(rowThread(row({ unread: false, unreadThreads: [] }))).toBe("l1");
    expect(rowThread(row({ unreadThreads: ["l1", "l2"] }))).toBeNull();
    expect(rowThread(row({ unreadThreads: ["l1", null] }))).toBeNull();
    expect(rowThread(row({ orderLineId: null, unreadThreads: [null] }))).toBeNull();
    expect(rowThread(row({ channel: "client", orderLineId: null, unreadThreads: ["l2"] }))).toBeNull();
  });
  it("turns read only when nothing for the reader is left in the order", () => {
    const seen = (lineId: string | null) => ({ channel: "comments" as const, lineId });
    const chat = { channel: "client" as const };
    expect(rowAfterReading(row({}), seen("l1")).unread).toBe(false);
    const two = rowAfterReading(row({ unreadThreads: ["l1", null] }), seen("l1"));
    expect(two).toMatchObject({ unread: true, unreadThreads: [null] });
    expect(rowAfterReading(two, seen(null)).unread).toBe(false);
    const both = row({ unreadClientMessages: 2 });
    expect(rowAfterReading(both, seen(null)).unread).toBe(true);
    expect(rowAfterReading(rowAfterReading(both, chat), seen("l1")).unread).toBe(false);
  });
  it("rows of the other tabs: read with the conversation they open, not with one thread of it", () => {
    const all = row({ tab: "unread", orderLineId: null, unreadThreads: undefined });
    expect(rowAfterReading(all, { channel: "comments", lineId: "l1" }).unread).toBe(true);
    expect(rowAfterReading(all, { channel: "client" }).unread).toBe(true);
    expect(rowAfterReading(all, { channel: "comments", lineId: null }).unread).toBe(false);
  });
});

describe("rows of «Для меня» keep their places", () => {
  const row = (key: string, sec: number, unread: boolean) => ({ key, at: T(sec), unread });
  const keys = (l: { key: string }[]) => l.map((r) => r.key).join("");
  it("a row that turned read stays; something new goes to the top; the open row never moves", () => {
    const prev = [row("a", 30, true), row("b", 20, true), row("c", 10, false)];
    // The server puts unread first: b, a, c.
    expect(keys(stableRows(prev, [row("b", 20, true), row("a", 30, false), row("c", 10, false)], "a"))).toBe("abc");
    expect(keys(stableRows(prev, [row("c", 40, true), row("a", 30, true), row("b", 20, true)], "a"))).toBe("cab");
    expect(keys(stableRows(prev, [row("c", 40, true), row("a", 30, true), row("b", 20, true)], "c"))).toBe("abc");
    expect(keys(stableRows(prev, [row("n", 50, true), row("a", 30, true), row("b", 20, true)], null))).toBe("nab");
    expect(keys(stableRows(null, prev, null))).toBe("abc");
  });
});
