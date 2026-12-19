import { describe, expect, it } from "vitest";
import { filmLinesToMarkPrinting } from "@/lib/dtf/dtfFilmLayout";
import { boardLinesByKey, rollLayoutLineIds, waitingLinesToMarkPrinting } from "./downloadMarksPrinting";
import type { WorkshopBoardData, WorkshopBoardLine } from "./types";

const mk = (id: string, lineStatus: string | null, extra: Partial<Record<string, unknown>> = {}) =>
  ({
    orderId: `o-${id}`,
    orderLineId: id,
    status: "SENT_TO_WORKSHOP",
    lineStatus,
    facts: { kind: "lf", data: {} },
    ...extra,
  }) as unknown as WorkshopBoardLine;

describe("layout download → «Печатается» (owner 2026-12-19)", () => {
  it("only waiting lines move: printing / done / «Нужен макет» / orders outside the workshop phase stay", () => {
    const lines = [
      mk("wait", "WAITING"),
      mk("printing", "PRINTING", { status: "WORKSHOP_PRINTING" }),
      mk("done", "DONE", { status: "WORKSHOP_READY" }),
      mk("held", "NEEDS_LAYOUT"),
      mk("returned", "WAITING", { status: "RETURNED_TO_STUDIO" }),
      mk("delivered", "DONE", { status: "DELIVERED" }),
      mk("legacy-waiting", null, { orderLineId: "legacy", orderId: "o-legacy" }),
      mk("wait", "WAITING"), // same line twice (two tiles) → once
    ];
    expect(waitingLinesToMarkPrinting(lines).map((l) => l.orderId)).toEqual(["o-wait", "o-legacy"]);
  });

  it("the board's latest status wins over the modal's older copy of the group", () => {
    const modalCopy = [mk("a", "WAITING"), mk("b", "WAITING"), mk("gone", "WAITING")];
    const live = new Map([
      ["o-a::a", mk("a", "WAITING")],
      ["o-b::b", mk("b", "DONE")], // printed meanwhile: must not go back to «Печатается»
    ]);
    expect(waitingLinesToMarkPrinting(modalCopy, live).map((l) => l.orderLineId)).toEqual(["a", "gone"]);
  });

  it("boardLinesByKey indexes every group of every section", () => {
    const data = {
      sections: [
        { groups: [{ lines: [mk("a", "WAITING")] }, { lines: [mk("b", "PRINTING")] }] },
        { groups: [{ lines: [mk("c", "WAITING")] }] },
      ],
    } as unknown as WorkshopBoardData;
    expect([...boardLinesByKey(data).keys()]).toEqual(["o-a::a", "o-b::b", "o-c::c"]);
    expect(boardLinesByKey(null).size).toBe(0);
  });

  it("roll tiles → order lines; a cut frame stands for its lines; fillers are no lines", () => {
    const ids = rollLayoutLineIds(
      ["line1::1", "line1::2", "line2::1", "cutframe::0", "cutframe::2", "filler"],
      { prefix: "cutframe::", lineIdsByFrame: new Map([[0, ["cut1", "cut2"]], [1, ["cut3"]], [2, ["cut2"]]]) },
    );
    expect([...ids].sort()).toEqual(["cut1", "cut2", "line1", "line2"]);
    // Without a cut plan nothing special happens to the prefix.
    expect([...rollLayoutLineIds(["x::1"], null)]).toEqual(["x"]);
  });

  it("DTF film: ticked waiting DTF lines only (UV-DTF lines are another film)", () => {
    const dtf = (id: string, lineStatus: string) => mk(id, lineStatus, { facts: { kind: "dtf", data: { transfers: [], quantity: 1 } } });
    const lines = [
      dtf("wait", "WAITING"),
      dtf("printing", "PRINTING"),
      dtf("unticked", "WAITING"),
      dtf("held", "NEEDS_LAYOUT"),
      mk("uvdtf", "WAITING", { facts: { kind: "uv", data: { transfer: true, zones: [], quantity: 1 } } }),
    ];
    const ticked = new Set(["wait", "printing", "held", "uvdtf"]);
    expect(filmLinesToMarkPrinting(lines, ticked, "dtf").map((l) => l.orderLineId)).toEqual(["wait"]);
    expect(filmLinesToMarkPrinting(lines, ticked, "uv_dtf").map((l) => l.orderLineId)).toEqual(["uvdtf"]);
  });
});
