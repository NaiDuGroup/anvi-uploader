import { describe, expect, it } from "vitest";
import {
  canDownloadSheetLayout,
  defaultPickedLineIds,
  heldForLayoutCount,
  isLineAlreadyPrinted,
  lfPlannerLines,
  lineIdsFromKey,
  pickedLineIdsKey,
} from "./productionPick";
import type { WorkshopBoardLine } from "./types";

/** Only the fields the pickers read. */
function line(id: string, kind: string, lineStatus: string): WorkshopBoardLine {
  return { orderLineId: id, lineStatus, facts: { kind } } as unknown as WorkshopBoardLine;
}

describe("lfPlannerLines (LF roll planner)", () => {
  it("keeps large-format lines, drops «Нужен макет» ones and other kinds", () => {
    const lines = [
      line("lf-wait", "lf", "WAITING"),
      line("lf-held", "lf", "NEEDS_LAYOUT"),
      line("lf-print", "lf", "PRINTING"),
      line("lf-done", "lf", "DONE"),
      line("mug", "mug", "WAITING"),
      line("mug-held", "mug", "NEEDS_LAYOUT"),
    ];
    expect(lfPlannerLines(lines).map((l) => l.orderLineId)).toEqual(["lf-wait", "lf-print", "lf-done"]);
  });

  it("all held → nothing to plan", () => {
    expect(lfPlannerLines([line("a", "lf", "NEEDS_LAYOUT"), line("b", "lf", "NEEDS_LAYOUT")])).toEqual([]);
    expect(lfPlannerLines([])).toEqual([]);
  });

  it("returns the same objects (no copies)", () => {
    const l = line("lf", "lf", "WAITING");
    expect(lfPlannerLines([l])[0]).toBe(l);
  });
});

describe("heldForLayoutCount («N ждут макет»)", () => {
  it("counts only NEEDS_LAYOUT lines, whatever the product", () => {
    expect(heldForLayoutCount([])).toBe(0);
    expect(
      heldForLayoutCount([
        line("a", "lf", "NEEDS_LAYOUT"),
        line("b", "dtf", "NEEDS_LAYOUT"),
        line("c", "lf", "WAITING"),
        line("d", "lf", "PRINTING"),
        line("e", "lf", "DONE"),
      ]),
    ).toBe(2);
  });
});

describe("canDownloadSheetLayout (business cards / flyers)", () => {
  it.each([
    ["WAITING", true],
    ["PRINTING", true],
    ["DONE", true],
    ["NEEDS_LAYOUT", false],
  ])("%s → %s", (status, expected) => {
    expect(canDownloadSheetLayout(line("x", "paper", status))).toBe(expected);
  });
});

describe("defaultPickedLineIds (layouts tick what is not printed yet)", () => {
  const st = (id: string, status: string, lineStatus: string) =>
    ({ orderLineId: id, status, lineStatus }) as unknown as WorkshopBoardLine;

  it("leaves printing / done lines unticked in the workshop phase", () => {
    const lines = [
      st("wait", "WORKSHOP_PRINTING", "WAITING"),
      st("printing", "WORKSHOP_PRINTING", "PRINTING"),
      st("done", "WORKSHOP_PRINTING", "DONE"),
    ];
    expect([...defaultPickedLineIds(lines)]).toEqual(["wait"]);
    expect(isLineAlreadyPrinted(lines[2]!)).toBe(true);
  });

  it("orders back in the studio or delivered are not ticked", () => {
    expect([...defaultPickedLineIds([st("ret", "RETURNED_TO_STUDIO", "DONE"), st("del", "DELIVERED", "DONE")])]).toEqual([]);
  });

  it("an empty group ticks nothing", () => {
    expect(defaultPickedLineIds([]).size).toBe(0);
  });
});

describe("pickedLineIdsKey (cut layout: no re-plan on board polls)", () => {
  it("is the same string for a poll that rebuilds the same lines in another order", () => {
    const sel = new Set(["b", "a"]);
    const first = pickedLineIdsKey([{ orderLineId: "a" }, { orderLineId: "b" }, { orderLineId: "c" }], sel);
    const poll = pickedLineIdsKey([{ orderLineId: "c" }, { orderLineId: "b" }, { orderLineId: "a" }], sel);
    expect(poll).toBe(first);
    expect(lineIdsFromKey(first)).toEqual(["a", "b"]);
  });

  it("changes when a ticked line leaves or joins the group", () => {
    const sel = new Set(["a", "b", "c"]);
    const before = pickedLineIdsKey([{ orderLineId: "a" }, { orderLineId: "b" }], sel);
    expect(pickedLineIdsKey([{ orderLineId: "a" }], sel)).not.toBe(before);
    expect(pickedLineIdsKey([{ orderLineId: "a" }, { orderLineId: "b" }, { orderLineId: "c" }], sel)).not.toBe(before);
  });

  it("is empty for nothing ticked", () => {
    expect(pickedLineIdsKey([{ orderLineId: "a" }], new Set())).toBe("");
    expect(lineIdsFromKey("")).toEqual([]);
  });
});
