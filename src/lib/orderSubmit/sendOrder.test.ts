import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { ORDER_ANSWER_MS, OrderSendError, orderSendFailure, orderSendText, sendOrder } from "./sendOrder";

afterEach(() => vi.unstubAllGlobals());

const answer = (make: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(make));
const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
const kindOf = async () => sendOrder("/api/orders", {}).then(() => "sent", orderSendFailure);

describe("sending an order", () => {
  it("gives the server's answer", async () => {
    answer(json(201, { id: "1" }));
    expect(await sendOrder("/api/orders", {})).toEqual({ id: "1" });
  });

  it("no answer, a cut one or the platform's own page: the order may exist", async () => {
    for (const make of [
      async () => Promise.reject(new TypeError("Failed to fetch")),
      async () => new Response('{"id":', { status: 201 }),
      async () => new Response("<html>", { status: 504 }),
      json(502, {}),
    ]) {
      answer(make);
      expect(await kindOf()).toBe("lost");
    }
  });

  it("no answer in time is a lost one, also when it stops halfway; an answer in time stops the clock", async () => {
    vi.useFakeTimers();
    try {
      const whenAborted = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      const silent = async (_: string, init: RequestInit) => whenAborted(init.signal!);
      const halfway = async (_: string, init: RequestInit) => ({ ok: false, status: 500, json: () => whenAborted(init.signal!) });
      for (const fetch of [silent, halfway]) {
        vi.stubGlobal("fetch", fetch);
        let kind: unknown = "waiting";
        void sendOrder("/api/orders", {}, ORDER_ANSWER_MS).catch((e) => (kind = orderSendFailure(e)));
        await vi.advanceTimersByTimeAsync(ORDER_ANSWER_MS - 1);
        expect(kind).toBe("waiting");
        await vi.advanceTimersByTimeAsync(1);
        expect(kind).toBe("lost");
      }
      answer(json(201, { id: "1" }));
      expect(await sendOrder("/api/orders", {}, ORDER_ANSWER_MS)).toEqual({ id: "1" });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a real refusal keeps its reason, a session that ended says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [status, body, kind] of [
      [400, { error: "Validation failed" }, "rejected"],
      [422, { error: "x", code: "artwork_larger_than_ordered" }, "rejected"],
      [429, { error: "x" }, "rejected"],
      [500, { error: "Failed to create order" }, "rejected"],
      [401, { error: "x", code: "lines_require_login" }, "signedOut"],
      [409, { error: "x", code: "submit_conflict" }, "conflict"],
    ] as const) {
      answer(json(status, body));
      expect(await kindOf(), String(status)).toBe(kind);
    }
    answer(json(422, { error: "x", code: "artwork_larger_than_ordered" }));
    await expect(sendOrder("/api/orders", {})).rejects.toMatchObject({ status: 422, message: "artwork_larger_than_ordered" });
  });

  it("a dropped upload before the order is no lost order; other errors are none of these", () => {
    for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) expect(orderSendFailure(new TypeError(m))).toBe("offline");
    expect(orderSendFailure(new TypeError("x is not a function"))).toBeNull();
    expect(orderSendFailure(new Error("Failed to upload file"))).toBeNull();
  });

  it("every message in three languages; refusals leave the text to the form", () => {
    for (const { orderSend: t } of [ro, ru, en]) {
      for (const k of ["lost", "offline", "signedOut", "conflict"] as const) expect(orderSendText(k, t)!.length).toBeGreaterThan(20);
      expect(orderSendText("conflict", t, true)).toBe(t.staffConflict);
      expect(orderSendText("rejected", t)).toBeNull();
      expect(orderSendText(null, t)).toBeNull();
    }
    expect(new OrderSendError("lost").message).toBe("lost");
  });
});
