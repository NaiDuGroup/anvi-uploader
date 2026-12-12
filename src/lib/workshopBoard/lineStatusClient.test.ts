import { afterEach, describe, expect, it, vi } from "vitest";
import { LineStatusRequestError, patchBoardLineStatus, patchOrderLineStatus } from "./lineStatusClient";

afterEach(() => vi.unstubAllGlobals());

describe("line status client errors", () => {
  it("a refused write carries the HTTP status and the server's reason", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Сначала назначьте цену заказа", code: "price_required" }), { status: 409 })),
    );
    const err = await patchOrderLineStatus("o1", ["l1"], "PRINTING").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LineStatusRequestError);
    expect(err).toMatchObject({ status: 409, serverMessage: "Сначала назначьте цену заказа" });
    await expect(patchBoardLineStatus([{ orderId: "o1", lineIds: ["l1"] }], "DONE")).rejects.toMatchObject({ status: 409 });
  });

  it("a body without a reason still fails with the status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("oops", { status: 500 })));
    await expect(patchOrderLineStatus("o1", ["l1"], "PRINTING")).rejects.toMatchObject({ status: 500, serverMessage: null });
  });
});
