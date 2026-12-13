import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { OrderSendError, orderSendFailure, orderSendText, sendOrder } from "./sendOrder";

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
