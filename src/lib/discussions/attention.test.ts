import { describe, expect, it } from "vitest";
import { ATTENTION_WINDOW_MS, chatSeenQuery, isAttending } from "./attention";

describe("isAttending (read receipts only while someone looks)", () => {
  const now = 1_000_000_000;
  const base = { visible: true, focused: true, lastInputAt: now - 1000, now };

  it("visible + focused + recent input", () => {
    expect(isAttending(base)).toBe(true);
    expect(isAttending({ ...base, lastInputAt: now - ATTENTION_WINDOW_MS })).toBe(true);
  });
  it("a hidden tab, a window without focus or a stale input do not count", () => {
    expect(isAttending({ ...base, visible: false })).toBe(false);
    expect(isAttending({ ...base, focused: false })).toBe(false);
    expect(isAttending({ ...base, lastInputAt: now - ATTENTION_WINDOW_MS - 1 })).toBe(false);
    expect(isAttending({ ...base, lastInputAt: null })).toBe(false);
  });
  it("the window is 90 s by default and can be set", () => {
    expect(ATTENTION_WINDOW_MS).toBe(90_000);
    expect(isAttending({ ...base, lastInputAt: now - 5000, windowMs: 3000 })).toBe(false);
  });
});

describe("chatSeenQuery", () => {
  it("not looking: seen=0 (nothing is read)", () => {
    expect(chatSeenQuery(false, [{ createdAt: "2026-12-18T10:00:00.000Z" }])).toBe("&seen=0");
  });
  it("looking: seen=1 up to the newest message on screen", () => {
    expect(chatSeenQuery(true, [{ createdAt: "2026-12-18T09:00:00.000Z" }, { createdAt: "2026-12-18T10:00:00.000Z" }])).toBe(
      "&seen=1&through=2026-12-18T10%3A00%3A00.000Z",
    );
    expect(chatSeenQuery(true, [])).toBe("&seen=1");
  });
});
