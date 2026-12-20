import { describe, expect, it } from "vitest";
import { messageSnippet, snippetOrPhoto, toastPlanFor, type UnreadOrderNotice } from "./unreadSnippets";

const photo = (n: number) => (n > 1 ? `Фото · ${n}` : "Фото");
const n = (orderId: string, createdAt: string, extra: Partial<UnreadOrderNotice> = {}): UnreadOrderNotice => ({
  orderId,
  orderNumber: 17958,
  snippet: "Макет готов",
  photoCount: 0,
  createdAt,
  count: 1,
  ...extra,
});

describe("messageSnippet", () => {
  it("one line, cut at 80 characters with «…»", () => {
    expect(messageSnippet("  Макет\nготов,\n\n посмотрите  ")).toBe("Макет готов, посмотрите");
    const long = "а".repeat(120);
    const s = messageSnippet(long);
    expect(s).toHaveLength(80);
    expect(s.endsWith("…")).toBe(true);
    expect(messageSnippet("а".repeat(80))).toHaveLength(80);
  });
  it("empty for a photo-only message", () => {
    expect(messageSnippet("")).toBe("");
  });
});

describe("snippetOrPhoto", () => {
  it("the text, else «Фото» / «Фото · 3»", () => {
    expect(snippetOrPhoto({ snippet: "Текст", photoCount: 2 }, photo)).toBe("Текст");
    expect(snippetOrPhoto({ snippet: "", photoCount: 1 }, photo)).toBe("Фото");
    expect(snippetOrPhoto({ snippet: "", photoCount: 3 }, photo)).toBe("Фото · 3");
    expect(snippetOrPhoto({ snippet: "", photoCount: 0 }, photo)).toBe("");
  });
});

describe("toastPlanFor", () => {
  const T1 = "2026-12-20T10:00:00.000Z";
  const T2 = "2026-12-20T10:05:00.000Z";
  it("the first poll of a page never toasts (those messages were already waiting)", () => {
    expect(toastPlanFor(null, [n("a", T1)])).toEqual({ kind: "none" });
  });
  it("a new message in one order → that order", () => {
    const plan = toastPlanFor([], [n("a", T1)]);
    expect(plan.kind).toBe("one");
    expect(plan.kind === "one" && plan.order.orderId).toBe("a");
    // A newer message in an order that already had unread ones also counts.
    expect(toastPlanFor([n("a", T1)], [n("a", T2, { count: 2 })]).kind).toBe("one");
  });
  it("nothing new (same newest message, or messages were read) → no toast", () => {
    expect(toastPlanFor([n("a", T1)], [n("a", T1)])).toEqual({ kind: "none" });
    expect(toastPlanFor([n("a", T1), n("b", T1)], [n("a", T1)])).toEqual({ kind: "none" });
    expect(toastPlanFor([n("a", T1)], [])).toEqual({ kind: "none" });
  });
  it("new messages in several orders at once → «Новые сообщения в N заказах»", () => {
    expect(toastPlanFor([n("c", T1)], [n("a", T2, { count: 2 }), n("b", T2), n("c", T1)])).toEqual({
      kind: "many",
      orders: 2,
      messages: 3,
    });
  });
});
