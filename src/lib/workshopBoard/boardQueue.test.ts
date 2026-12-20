import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import {
  boardSelection,
  showAllAfterSearchInput,
  buildQueueTree,
  chipRowActiveKey,
  clickQueueKey,
  effectiveSelection,
  hiddenLineCount,
  isQueueKeySelected,
  itemQueueKey,
  parseQueueKey,
  parseSavedQueue,
  queueActiveCounts,
  queueColumnMaxHeight,
  queueProgress,
  selectionToPersist,
  queueItemOfSubcategory,
  sectionQueueKey,
  selectQueueView,
  showOnBoardTarget,
  uvDtfTarget,
} from "./boardQueue";
import type {
  BoardSectionKey,
  BoardSubcategoryKey,
  LineFacts,
  WorkshopBoardAggregate,
  WorkshopBoardGroup,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

let seq = 0;
function line(orderId: string, opts: { id?: string; status?: string; lineStatus?: string; facts?: LineFacts } = {}): WorkshopBoardLine {
  const id = opts.id ?? `l${++seq}`;
  return {
    uid: `${orderId}::${id}`,
    orderId,
    orderLineId: id,
    status: opts.status ?? "SENT_TO_WORKSHOP",
    lineStatus: opts.lineStatus ?? "WAITING",
    facts: opts.facts ?? ({ kind: "other" } as unknown as LineFacts),
  } as unknown as WorkshopBoardLine;
}

function agg(lines: WorkshopBoardLine[], lm?: number): WorkshopBoardAggregate {
  return {
    lineCount: lines.length,
    orderCount: new Set(lines.map((l) => l.orderId)).size,
    totalQty: lines.length * 2,
    ...(lm !== undefined ? { totalLinearMeters: lm } : {}),
  };
}

function group(key: string, lines: WorkshopBoardLine[], lm?: number): WorkshopBoardGroup {
  return { key, label: key, aggregate: agg(lines, lm), lines, meta: {} };
}

function section(
  key: BoardSectionKey,
  groups: WorkshopBoardGroup[],
  subs?: Partial<Record<BoardSubcategoryKey, WorkshopBoardGroup[]>>,
  uvDtfLm?: number,
): WorkshopBoardSection {
  const subcategories = subs
    ? (Object.entries(subs) as [BoardSubcategoryKey, WorkshopBoardGroup[]][]).map(([k, gs]) => ({
        key: k,
        groups: gs,
        totals: agg(gs.flatMap((g) => g.lines), k.startsWith("uv_dtf") ? (uvDtfLm ?? 0) / 2 : undefined),
      }))
    : undefined;
  const all = (subcategories ? subcategories.flatMap((c) => c.groups) : groups).flatMap((g) => g.lines);
  const dtfLines = subcategories?.filter((c) => c.key.startsWith("uv_dtf")).flatMap((c) => c.groups.flatMap((g) => g.lines)) ?? [];
  return {
    key,
    productType: key === "uv_dtf" ? "uv_print" : key,
    groups: subcategories ? subcategories.flatMap((c) => c.groups) : groups,
    totals: agg(all),
    ...(subcategories ? { subcategories } : {}),
    ...(dtfLines.length > 0 ? { uvDtf: { totals: agg(dtfLines, uvDtfLm) } } : {}),
  };
}

// A board like the one on 2026-12-17: LF, UV with film + direct items, sublimation mugs + other.
const lfA = line("o1", { id: "lf1" });
const lfB = line("o2", { id: "lf2", lineStatus: "PRINTING" });
const dtfNb = line("o3", { id: "dtfnb" });
const dtfMug = line("o4", { id: "dtfmug" });
const nb1 = line("o5", { id: "nb1" });
const nb2 = line("o6", { id: "nb2", lineStatus: "PRINTING" });
const pen = line("o7", { id: "pen1" }); // #11756-like: pen line of a multi-line order
const penOrderMug = line("o7", { id: "pen-order-mug" }); // same order, sublimation mug
const thermos = line("o8", { id: "th1" });
const sMug = line("o9", { id: "smug" });
const sOther = line("o10", { id: "sother", lineStatus: "DONE" });

function board(): WorkshopBoardSection[] {
  return [
    section("large_format_print", [group("ORACAL", [lfA, lfB])]),
    section(
      "uv_print",
      [],
      {
        uv_dtf_notebook: [group("SPIRAL", [dtfNb])],
        uv_dtf_mug: [group("MUG-DTF", [dtfMug])],
        notebook: [group("NB-A5", [nb1, nb2])],
        thermos: [group("LUNPRIM", [thermos])],
        pen: [group("PEN", [pen])],
      },
      1.5,
    ),
    section("sublimation_print", [], {
      mug: [group("MC001", [sMug, penOrderMug])],
      other: [group("PILLOW", [sOther])],
    }),
  ];
}

const UV = sectionQueueKey("uv_print");
const FILM = itemQueueKey("uv_print", "uv_dtf");
const NB = itemQueueKey("uv_print", "notebook");
const PEN = itemQueueKey("uv_print", "pen");
const TH = itemQueueKey("uv_print", "thermos");
const SUB = sectionQueueKey("sublimation_print");
const SMUG = itemQueueKey("sublimation_print", "mug");
const SOTHER = itemQueueKey("sublimation_print", "other");
const LF = sectionQueueKey("large_format_print");

// ─── Tree ─────────────────────────────────────────────────────────────────────

describe("buildQueueTree", () => {
  it("lists the sections in board order and the items of split sections", () => {
    const tree = buildQueueTree(board());
    expect(tree.sections.map((s) => s.key)).toEqual([LF, UV, SUB]);
    expect(tree.sections[0]!.items).toEqual([]);
    expect(tree.sections[1]!.items.map((i) => i.key)).toEqual([FILM, NB, TH, PEN]);
    expect(tree.sections[2]!.items.map((i) => i.key)).toEqual([SMUG, SOTHER]);
  });

  it("counts every line once: total, sections and items", () => {
    const tree = buildQueueTree(board());
    expect(tree.lineCount).toBe(11);
    expect(tree.sections.map((s) => s.section.totals.lineCount)).toEqual([2, 6, 3]);
    const uv = tree.sections[1]!;
    expect(uv.items.map((i) => i.totals.lineCount)).toEqual([2, 2, 1, 1]);
    // Items add up to the section.
    expect(uv.items.reduce((n, i) => n + i.totals.lineCount, 0)).toBe(uv.section.totals.lineCount);
  });

  it("puts every UV-DTF subcategory into the one film item with the film metres of the section", () => {
    const film = buildQueueTree(board()).sections[1]!.items[0]!;
    expect(film.item).toBe("uv_dtf");
    expect(film.subcategories).toEqual(["uv_dtf_notebook", "uv_dtf_mug"]);
    expect(film.groups.map((g) => g.key)).toEqual(["SPIRAL", "MUG-DTF"]);
    expect(film.totals.totalLinearMeters).toBe(1.5);
    expect(film.totals.orderCount).toBe(2);
  });

  it("counts lines per status (waiting / printing / ready) for rows and the total", () => {
    const tree = buildQueueTree(board());
    expect(tree.sections[0]!.byStatus).toEqual({ SENT_TO_WORKSHOP: 1, WORKSHOP_PRINTING: 1 });
    expect(tree.sections[1]!.items[1]!.byStatus).toEqual({ SENT_TO_WORKSHOP: 1, WORKSHOP_PRINTING: 1 });
    expect(tree.sections[2]!.items[1]!.byStatus).toEqual({ WORKSHOP_READY: 1 });
    expect(tree.byStatus).toEqual({ SENT_TO_WORKSHOP: 8, WORKSHOP_PRINTING: 2, WORKSHOP_READY: 1 });
  });

  it("hides empty items and sections the server did not send (search / dates)", () => {
    // The search left only the pen order: UV keeps only «Ручки», sublimation only «Кружки».
    const found = [
      section("uv_print", [], { pen: [group("PEN", [pen])] }),
      section("sublimation_print", [], { mug: [group("MC001", [penOrderMug])] }),
    ];
    const tree = buildQueueTree(found);
    expect(tree.lineCount).toBe(2);
    expect(tree.sections.map((s) => s.items.map((i) => i.key))).toEqual([[PEN], [SMUG]]);
    expect(buildQueueTree([]).sections).toEqual([]);
  });

  it("maps subcategories to items", () => {
    expect(queueItemOfSubcategory("uv_dtf_sticker")).toBe("uv_dtf");
    expect(queueItemOfSubcategory("uv_dtf_other")).toBe("uv_dtf");
    expect(queueItemOfSubcategory("thermos")).toBe("thermos");
    expect(queueItemOfSubcategory("other")).toBe("other");
  });
});

// ─── Keys + selection ─────────────────────────────────────────────────────────

describe("queue keys", () => {
  it("parses section and item keys and refuses junk", () => {
    expect(parseQueueKey("s:uv_print")).toEqual({ kind: "section", section: "uv_print" });
    expect(parseQueueKey("i:uv_print:uv_dtf")).toEqual({ kind: "item", section: "uv_print", item: "uv_dtf" });
    expect(parseQueueKey("i:uv_print:bogus")).toBeNull();
    expect(parseQueueKey("s:nope")).toBeNull();
    expect(parseQueueKey("uv_print")).toBeNull();
  });
});

describe("selection", () => {
  const tree = buildQueueTree(board());

  it("a plain click picks only that row; «Все» clears", () => {
    expect(clickQueueKey(tree, [UV], NB, false)).toEqual([NB]);
    expect(clickQueueKey(tree, [NB, PEN], LF, false)).toEqual([LF]);
    expect(clickQueueKey(tree, [NB], null, false)).toEqual([]);
  });

  it("Ctrl/⌘ + click adds and removes rows", () => {
    expect(clickQueueKey(tree, [NB], PEN, true)).toEqual([NB, PEN]);
    expect(clickQueueKey(tree, [NB, PEN], NB, true)).toEqual([PEN]);
    expect(clickQueueKey(tree, [LF], SMUG, true)).toEqual([LF, SMUG]);
  });

  it("a section and its own items are never picked together", () => {
    // Adding the whole section drops its items.
    expect(clickQueueKey(tree, [NB, LF], UV, true)).toEqual([LF, UV]);
    // Removing one item from a picked section keeps the others.
    expect(clickQueueKey(tree, [UV], NB, true)).toEqual([FILM, TH, PEN]);
    // Removing the section.
    expect(clickQueueKey(tree, [UV, LF], UV, true)).toEqual([LF]);
  });

  it("items of a picked section count as picked", () => {
    expect(isQueueKeySelected([UV], NB)).toBe(true);
    expect(isQueueKeySelected([UV], SMUG)).toBe(false);
    expect(isQueueKeySelected([NB], UV)).toBe(false);
  });

  it("keys gone from the board no longer filter (empty = «Все»)", () => {
    const onlyPen = buildQueueTree([section("uv_print", [], { pen: [group("PEN", [pen])] })]);
    expect(effectiveSelection(onlyPen, [NB])).toEqual([]);
    expect(effectiveSelection(onlyPen, [NB, PEN])).toEqual([PEN]);
    expect(effectiveSelection(tree, [UV, SMUG])).toEqual([UV, SMUG]);
  });
});

describe("selectQueueView", () => {
  const tree = buildQueueTree(board());

  it("«Все» shows every section whole", () => {
    const view = selectQueueView(tree, []);
    expect(view.map((v) => [v.node.key, v.whole, v.items.length])).toEqual([
      [LF, true, 0],
      [UV, true, 4],
      [SUB, true, 2],
    ]);
    expect(hiddenLineCount(tree, view)).toBe(0);
  });

  it("a section shows all its items; an item only itself", () => {
    expect(selectQueueView(tree, [UV]).map((v) => v.items.map((i) => i.key))).toEqual([[FILM, NB, TH, PEN]]);
    const nb = selectQueueView(tree, [NB]);
    expect(nb).toHaveLength(1);
    expect(nb[0]!.whole).toBe(false);
    expect(nb[0]!.items.map((i) => i.key)).toEqual([NB]);
    expect(nb[0]!.section.groups.flatMap((g) => g.lines.map((l) => l.orderLineId))).toEqual(["nb1", "nb2"]);
    expect(nb[0]!.section.totals.lineCount).toBe(2);
    expect(hiddenLineCount(tree, nb)).toBe(9);
  });

  it("several items across sections, in board order", () => {
    const view = selectQueueView(tree, [SOTHER, PEN, FILM]);
    expect(view.map((v) => v.items.map((i) => i.key))).toEqual([[FILM, PEN], [SOTHER]]);
  });

  it("the cut section keeps the UV-DTF totals only when the film item is shown", () => {
    expect(selectQueueView(tree, [FILM])[0]!.section.uvDtf?.totals.totalLinearMeters).toBe(1.5);
    expect(selectQueueView(tree, [NB])[0]!.section.uvDtf).toBeUndefined();
    // Section-wide tools (pillow sheets) see only the shown lines.
    expect(selectQueueView(tree, [SMUG])[0]!.section.groups.map((g) => g.key)).toEqual(["MC001"]);
    expect(selectQueueView(tree, [SOTHER])[0]!.section.groups.map((g) => g.key)).toEqual(["PILLOW"]);
  });
});

// ─── Saved selection ─────────────────────────────────────────────────────────

describe("parseSavedQueue", () => {
  it("reads the queue list, drops junk and items of a picked section", () => {
    expect(parseSavedQueue("i:uv_print:notebook,bogus,s:large_format_print", null, null)).toEqual([NB, LF]);
    expect(parseSavedQueue("i:uv_print:notebook,s:uv_print", null, null)).toEqual([UV]);
    expect(parseSavedQueue("", "uv_print", null)).toEqual([]);
  });

  it("moves the tiles filter over: old sections become items", () => {
    expect(parseSavedQueue(null, "uv_dtf", null)).toEqual([FILM]);
    expect(parseSavedQueue(null, "notebook,pen", null)).toEqual([NB, PEN]);
    expect(parseSavedQueue(null, "mug", null)).toEqual([SMUG]);
    expect(parseSavedQueue(null, "uv_print,sublimation_print", null)).toEqual([UV, SUB]);
    expect(parseSavedQueue(null, "uv_print,notebook,uv_dtf", null)).toEqual([UV]);
    expect(parseSavedQueue(null, "large_format_print,bogus", null)).toEqual([LF]);
  });

  it("falls back to the oldest key, and to «Все»", () => {
    expect(parseSavedQueue(null, null, "uv_dtf,dtf_apparel")).toEqual([FILM, sectionQueueKey("dtf_apparel")]);
    expect(parseSavedQueue(null, null, null)).toEqual([]);
    expect(parseSavedQueue(null, "", "uv_print")).toEqual([]);
  });
});

// ─── «Показать на доске» ─────────────────────────────────────────────────────

describe("showOnBoardTarget", () => {
  const tree = buildQueueTree(board());

  it("goes to the exact opened line, not the order's first line", () => {
    // Order o7: pen (UV) + mug (sublimation); opened from the mug card.
    expect(showOnBoardTarget(tree, [], "o7", "pen-order-mug")).toEqual({ selection: [], orderLineId: "pen-order-mug" });
    expect(showOnBoardTarget(tree, [], "o7", "pen1")).toEqual({ selection: [], orderLineId: "pen1" });
  });

  it("switches the queue to the line's item when the selection hides it", () => {
    expect(showOnBoardTarget(tree, [NB], "o7", "pen1")).toEqual({ selection: [PEN], orderLineId: "pen1" });
    expect(showOnBoardTarget(tree, [PEN], "o7", "pen-order-mug")).toEqual({ selection: [SMUG], orderLineId: "pen-order-mug" });
    // A section without items is selected as the section.
    expect(showOnBoardTarget(tree, [NB], "o1", "lf1")).toEqual({ selection: [LF], orderLineId: "lf1" });
  });

  it("keeps the selection when it already shows the line", () => {
    expect(showOnBoardTarget(tree, [UV, LF], "o7", "pen1")).toEqual({ selection: [UV, LF], orderLineId: "pen1" });
    expect(showOnBoardTarget(tree, [FILM], "o3", "dtfnb")).toEqual({ selection: [FILM], orderLineId: "dtfnb" });
  });

  it("falls back to the order's first line on the board; null when none", () => {
    expect(showOnBoardTarget(tree, [], "o7", "gone")?.orderLineId).toBe("pen1");
    expect(showOnBoardTarget(tree, [], "o7", null)?.orderLineId).toBe("pen1");
    expect(showOnBoardTarget(tree, [], "nope", "x")).toBeNull();
  });

});

// ─── UV-DTF target tag ───────────────────────────────────────────────────────

describe("uvDtfTarget", () => {
  const uv = (data: Record<string, unknown>): Pick<WorkshopBoardLine, "facts"> => ({
    facts: { kind: "uv", data: { source: "stock", zones: [], quantity: 1, ...data } } as unknown as LineFacts,
  });

  it("names what the film goes on", () => {
    expect(
      uvDtfTarget({ facts: { kind: "notebook", data: { transfer: true } } as unknown as LineFacts }),
    ).toEqual({ kind: "notebook" });
    expect(uvDtfTarget(uv({ transfer: true, categoryCode: "mugs" }))).toEqual({ kind: "mug" });
    expect(uvDtfTarget(uv({ transfer: true, source: "stickers" }))).toEqual({ kind: "sticker" });
    expect(uvDtfTarget(uv({ transfer: true, source: "client", itemName: null, clientItemDescription: " Зажигалка " }))).toEqual({
      kind: "other",
      name: "Зажигалка",
    });
    expect(uvDtfTarget(uv({ transfer: true, itemName: "Брелок 5 см" }))).toEqual({ kind: "other", name: "Брелок 5 см" });
    expect(uvDtfTarget(uv({ transfer: true, source: "client", itemName: null, clientItemDescription: "" }))).toEqual({
      kind: "other",
      name: null,
    });
  });

  it("is null for direct UV and other lines", () => {
    expect(uvDtfTarget(uv({ categoryCode: "mugs" }))).toBeNull();
    expect(uvDtfTarget({ facts: { kind: "notebook", data: {} } as unknown as LineFacts })).toBeNull();
    expect(uvDtfTarget({ facts: { kind: "lf", data: {} } as unknown as LineFacts })).toBeNull();
  });
});


// ─── «Показать все» during a search ─────────────────────────────────────────

describe("search «Показать все» is temporary", () => {
  const tree = buildQueueTree(board());

  it("shows everything only while the search is on; the saved pick is untouched", () => {
    const saved = [NB];
    expect(boardSelection(tree, saved, { searching: true, showAll: true })).toEqual([]);
    expect(boardSelection(tree, saved, { searching: true, showAll: false })).toEqual([NB]);
    // Search cleared: the saved pick is back even if the flag were still set.
    expect(boardSelection(tree, saved, { searching: false, showAll: true })).toEqual([NB]);
    expect(saved).toEqual([NB]);
  });

  it("a picked item emptied by the search shows «Все» without changing the saved pick", () => {
    const found = buildQueueTree([section("uv_print", [], { pen: [group("PEN", [pen])] })]);
    const saved = [NB];
    expect(boardSelection(found, saved, { searching: true, showAll: false })).toEqual([]);
    // The search is cleared, the full board is back: the notebooks are picked again.
    expect(boardSelection(tree, saved, { searching: false, showAll: false })).toEqual([NB]);
  });

  it("clearing the search box ends «Показать все»; typing keeps it", () => {
    expect(showAllAfterSearchInput(true, "")).toBe(false);
    expect(showAllAfterSearchInput(true, "   ")).toBe(false);
    expect(showAllAfterSearchInput(true, "1175")).toBe(true);
    expect(showAllAfterSearchInput(false, "11756")).toBe(false);
  });
});

// ─── Emptied pick is written back (QA 2026-12-17) ───────────────────────────

describe("selectionToPersist", () => {
  const full = buildQueueTree(board());
  const noPen = buildQueueTree([section("uv_print", [], { notebook: [group("NB-A5", [nb1])] })]);

  it("drops an item that emptied, so a new pen does not narrow the board again by itself", () => {
    // The last pen was handed over: the board shows «Все» and the saved pick becomes «Все» too.
    expect(selectionToPersist(noPen, [PEN], { searching: false, loaded: true })).toEqual([]);
    expect(selectionToPersist(noPen, [PEN, NB], { searching: false, loaded: true })).toEqual([NB]);
    // A new pen arrives: with the written-back pick the board stays on «Все».
    expect(effectiveSelection(full, [])).toEqual([]);
  });

  it("writes nothing when the pick is all on the board", () => {
    expect(selectionToPersist(full, [PEN, NB], { searching: false, loaded: true })).toBeNull();
    expect(selectionToPersist(full, [], { searching: false, loaded: true })).toBeNull();
  });

  it("never touches the saved pick during a search or before the board loaded", () => {
    expect(selectionToPersist(noPen, [PEN], { searching: true, loaded: true })).toBeNull();
    expect(selectionToPersist(noPen, [PEN], { searching: false, loaded: false })).toBeNull();
  });
});

describe("selectQueueView order count", () => {
  it("counts each order once when its lines sit in two shown items", () => {
    const tree = buildQueueTree(board());
    // o7 has a pen (UV) — and inside UV, pick pen + notebooks: o5, o6, o7.
    expect(selectQueueView(tree, [PEN, NB])[0]!.section.totals.orderCount).toBe(3);
    const two = buildQueueTree([
      section("uv_print", [], { notebook: [group("NB", [line("x1", { id: "a" })])], pen: [group("PEN", [line("x1", { id: "b" })])] }),
    ]);
    expect(selectQueueView(two, [itemQueueKey("uv_print", "notebook"), PEN])[0]!.section.totals.orderCount).toBe(1);
  });
});

describe("queueColumnMaxHeight", () => {
  it("fills from under the header to the screen bottom while the board goes on", () => {
    expect(queueColumnMaxHeight({ viewportHeight: 900, stickyTop: 194, containerBottom: 2000, gap: 16 })).toBe(900 - 16 - 194);
  });

  it("ends at the board bottom when the footer is on screen, so the column is never pushed under the header", () => {
    const h = queueColumnMaxHeight({ viewportHeight: 900, stickyTop: 194, containerBottom: 820, gap: 16 });
    expect(h).toBe(820 - 194);
    // Pinned at header + gap, the column ends at the board bottom: sticky has no reason to lift it.
    expect(194 + h).toBeLessThanOrEqual(820);
  });

  it("keeps a usable minimum", () => {
    expect(queueColumnMaxHeight({ viewportHeight: 900, stickyTop: 194, containerBottom: 200, gap: 16 })).toBe(160);
  });
});

describe("chipRowActiveKey (phone chips scroll only on a new pick)", () => {
  it("is stable across board refreshes and changes only with the pick", () => {
    expect(chipRowActiveKey([], 0)).toBe("all");
    expect(chipRowActiveKey([PEN], 0)).toBe("uv_print");
    // Another item of the same section: the sections row does not move.
    expect(chipRowActiveKey([NB], 0)).toBe(chipRowActiveKey([PEN], 0));
    expect(chipRowActiveKey([PEN], 1)).not.toBe(chipRowActiveKey([NB], 1));
    // Same pick, new array (a re-render after a poll): same key, no scroll.
    expect(chipRowActiveKey([...[PEN]], 1)).toBe(chipRowActiveKey([PEN], 1));
    expect(chipRowActiveKey([SMUG], 0)).toBe("sublimation_print");
  });
});

describe("queueActiveCounts (only active work is named on a queue card)", () => {
  it("lists printing, issue and waiting in bar order, skips done and later", () => {
    expect(
      queueActiveCounts({ WORKSHOP_READY: 9, ISSUE: 1, WORKSHOP_PRINTING: 2, SENT_TO_WORKSHOP: 3, DELIVERED: 4 }),
    ).toEqual([
      { status: "WORKSHOP_PRINTING", count: 2 },
      { status: "ISSUE", count: 1 },
      { status: "SENT_TO_WORKSHOP", count: 3 },
    ]);
  });
  it("is empty when everything is done", () => {
    expect(queueActiveCounts({ WORKSHOP_READY: 5, RETURNED_TO_STUDIO: 2 })).toEqual([]);
  });
});

describe("queue words (ru plurals)", () => {
  it("ждёт / ждут", () => {
    expect([1, 2, 5, 11, 21].map(ru.workshopBoard.queueWaiting)).toEqual(["1 ждёт", "2 ждут", "5 ждут", "11 ждут", "21 ждёт"]);
  });
  it("печатается / печатаются", () => {
    expect([1, 2, 11, 21].map(ru.workshopBoard.queuePrinting)).toEqual([
      "1 печатается",
      "2 печатаются",
      "11 печатаются",
      "21 печатается",
    ]);
  });
  it("проблема / проблемы / проблем", () => {
    expect([1, 3, 5, 12, 22].map(ru.workshopBoard.queueIssue)).toEqual([
      "1 проблема",
      "3 проблемы",
      "5 проблем",
      "12 проблем",
      "22 проблемы",
    ]);
  });
});

describe("queueProgress (queue cards as progress bars)", () => {
  it("splits the bar: done (ready and later) green, printing, issue, the rest waiting", () => {
    const p = queueProgress({
      WORKSHOP_READY: 4,
      RETURNED_TO_STUDIO: 2,
      DELIVERED: 2,
      WORKSHOP_PRINTING: 2,
      ISSUE: 1,
      SENT_TO_WORKSHOP: 3,
      NEW: 1,
    });
    expect(p).toMatchObject({ total: 15, done: 8, printing: 2, issue: 1, waiting: 4, donePercent: 53 });
    expect(p.fractions.done).toBeCloseTo(8 / 15);
    expect(p.fractions.printing).toBeCloseTo(2 / 15);
    expect(p.fractions.issue).toBeCloseTo(1 / 15);
    expect(p.fractions.waiting).toBeCloseTo(4 / 15);
    const sum = p.fractions.done + p.fractions.printing + p.fractions.issue + p.fractions.waiting;
    expect(sum).toBeCloseTo(1);
  });
  it("0 % done: nothing green, all waiting", () => {
    const p = queueProgress({ SENT_TO_WORKSHOP: 5 });
    expect(p).toMatchObject({ total: 5, done: 0, waiting: 5, donePercent: 0 });
    expect(p.fractions).toEqual({ done: 0, printing: 0, issue: 0, waiting: 1 });
  });
  it("100 % done: the whole bar green", () => {
    const p = queueProgress({ WORKSHOP_READY: 3, DELIVERED: 1 });
    expect(p).toMatchObject({ total: 4, done: 4, waiting: 0, donePercent: 100 });
    expect(p.fractions).toEqual({ done: 1, printing: 0, issue: 0, waiting: 0 });
  });
  it("no lines: empty bar, no division by zero", () => {
    expect(queueProgress({})).toEqual({
      total: 0,
      done: 0,
      printing: 0,
      issue: 0,
      waiting: 0,
      fractions: { done: 0, printing: 0, issue: 0, waiting: 0 },
      donePercent: 0,
    });
  });
  it("the percent never says 100 % or 0 % unless it is so", () => {
    expect(queueProgress({ WORKSHOP_READY: 199, SENT_TO_WORKSHOP: 1 }).donePercent).toBe(99);
    expect(queueProgress({ WORKSHOP_READY: 1, SENT_TO_WORKSHOP: 299 }).donePercent).toBe(1);
    expect(queueProgress({ WORKSHOP_READY: 13, WORKSHOP_PRINTING: 3 }).donePercent).toBe(81);
  });
});

describe("queue done words", () => {
  it("«8 из 12 готово» in every language", () => {
    expect(ru.workshopBoard.queueDoneOf(8, 12)).toBe("8 из 12 готово");
    expect(ro.workshopBoard.queueDoneOf(8, 12)).toBe("8 din 12 gata");
    expect(en.workshopBoard.queueDoneOf(8, 12)).toBe("8 of 12 done");
  });
  it("«Всё готово» starts with a capital letter", () => {
    expect([ru, ro, en].map((d) => d.workshopBoard.queueAllDone)).toEqual(["Всё готово", "Totul e gata", "All done"]);
  });
});
