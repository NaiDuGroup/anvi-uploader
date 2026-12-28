import { describe, expect, it } from "vitest";
import { addLayer, duplicateLayer, MM_PER_PT, parseStudioDoc, STUDIO_LIMITS, type StudioDoc, type StudioLayer, type StudioTextLayer } from "./document";
import { TEXT_PAD } from "./textFit";
import { addToSelection, alignLayers, allIds, distributeLayers, dropFromSelection, duplicateLayers, groupIds, groupLayers, idsInBox, isOneGroup, moveLayers, reorderLayers, turnLayers, ungroupLayers, unitsOf } from "./group";

const box = (id: string, x: number, y: number, w = 10, h = 10, more: Partial<StudioLayer> = {}): StudioLayer => ({ id, kind: "shape", shape: "rect", x, y, w, h, rotation: 0, fill: "#112233", ...more }) as StudioLayer;
const docOf = (layers: StudioLayer[]): StudioDoc => ({ v: 1, id: "d", kind: "mug", templateId: null, updatedAt: 0, surfaces: [{ id: "main", widthMm: 200, heightMm: 90, bleedMm: 0, safeMm: 3, background: null, layers }] });
const at = (d: StudioDoc, id: string) => d.surfaces[0]!.layers.find((l) => l.id === id)!;
const order = (d: StudioDoc) => d.surfaces[0]!.layers.map((l) => l.id).join("");
const same = (l: StudioTextLayer) => l;

describe("several layers at once", () => {
  const d = docOf([box("a", 10, 10), box("b", 40, 30, 20), box("c", 100, 5, 10, 20), box("d", 150, 60)]);

  it("a group is picked whole, keeps the order of the layers and survives saving", () => {
    const g = groupLayers(d, "main", ["a", "c"]);
    const ls = g.surfaces[0]!.layers;
    expect(order(g)).toBe("abcd");
    expect(groupIds(ls, "c")).toEqual(["a", "c"]);
    expect(isOneGroup(ls, ["a", "c"])).toBe(true);
    expect(isOneGroup(ls, ["a", "b"])).toBe(false);
    expect(addToSelection(ls, ["b"], "a")).toEqual(["b", "a", "c"]);
    expect(dropFromSelection(ls, ["b", "a", "c"], "c")).toEqual(["b"]);
    expect(groupIds(parseStudioDoc(JSON.parse(JSON.stringify(g)))!.surfaces[0]!.layers, "a")).toEqual(["a", "c"]);
    expect(groupIds(ungroupLayers(g, "main", ["a", "c"]).surfaces[0]!.layers, "a")).toEqual(["a"]);
  });

  it("locked and hidden layers are not picked with others", () => {
    const ls = [box("a", 0, 0), box("l", 0, 0, 10, 10, { locked: true }), box("h", 0, 0, 10, 10, { hidden: true }), box("b", 0, 0)];
    expect(allIds(ls)).toEqual(["a", "b"]);
    expect(addToSelection(ls, ["a"], "l")).toEqual(["a"]);
    expect(addToSelection(ls, ["l"], "b")).toEqual(["b"]);
    expect(addToSelection(ls, [], "l")).toEqual(["l"]);
  });

  it("a box drawn with the mouse takes what it touches, not the backdrop", () => {
    const s = docOf([box("bg", 0, 0, 200, 90), box("frame", 5, 5, 150, 80), box("a", 10, 10), box("b", 40, 30), box("c", 100, 50)]).surfaces[0]!;
    expect(idsInBox(s, { x: 15, y: 15, w: 30, h: 20 })).toEqual(["a", "b"]);
  });

  it("lines up with each other, a group as one thing", () => {
    expect([at(alignLayers(d, "main", ["a", "b"], "left"), "b").x, at(alignLayers(d, "main", ["a", "b"], "right"), "a").x]).toEqual([10, 50]);
    const mid = alignLayers(d, "main", ["a", "b", "c"], "centerY");
    expect(["a", "b", "c"].map((id) => at(mid, id).y + at(mid, id).h / 2)).toEqual([22.5, 22.5, 22.5]);
    const g = alignLayers(groupLayers(d, "main", ["a", "b"]), "main", ["a", "b", "c"], "right");
    expect([at(g, "a").x, at(g, "b").x, at(g, "c").x]).toEqual([60, 90, 100]);
    expect(unitsOf(groupLayers(d, "main", ["a", "b"]).surfaces[0]!, ["a", "b", "c"])).toHaveLength(2);
  });

  it("lines up inside the given area; nothing to do is no undo step", () => {
    const area = { x: 20, y: 3, w: 160, h: 84 };
    const c = alignLayers(d, "main", ["a"], "centerX", area);
    expect(at(c, "a").x).toBe(95);
    expect(alignLayers(c, "main", ["a"], "centerX", area)).toBe(c);
  });

  it("the same gap between three, the outer two stay", () => {
    const s = distributeLayers(d, "main", ["a", "b", "d"], "x");
    expect([at(s, "a").x, at(s, "b").x, at(s, "d").x]).toEqual([10, 75, 150]);
    expect(distributeLayers(d, "main", ["a", "b"], "x")).toBe(d);
  });

  it("moves, turns and resizes as one piece", () => {
    const m = moveLayers(d, "main", ["a", "b"], 5, -2);
    expect([at(m, "a").x, at(m, "b").y, at(m, "c").x]).toEqual([15, 28, 100]);
    const [p, q] = turnLayers([box("p", 0, 0), box("q", 20, 0)], 2, 90, same) as [StudioLayer, StudioLayer];
    expect([p.w, p.rotation, p.x + p.w / 2, p.y + p.h / 2]).toEqual([20, 90, expect.closeTo(15), expect.closeTo(-15)]);
    expect([q.x + q.w / 2, q.y + q.h / 2]).toEqual([expect.closeTo(15), expect.closeTo(25)]);
  });

  it("a text at the left of a wide box: its letters stay there when resized, and they are what is lined up", () => {
    const text = { id: "t", kind: "text", text: "abc", x: 20, y: 10, w: 100, h: 10, rotation: 0, align: "left", sizePt: 20, color: "#000000", bold: true, fontFamily: "Rubik", lineHeight: 1.2 } as StudioTextLayer;
    // Measured, the letters are 30 mm at 20 pt.
    const fit = (l: StudioTextLayer): StudioTextLayer => ({ ...l, x: l.x + l.w / 2 - l.sizePt * 0.75, w: l.sizePt * 1.5 });
    const [half] = turnLayers([text], 0.5, 0, fit) as [StudioTextLayer];
    expect([half.x, half.w]).toEqual([45, 15]);
    const upright = turnLayers([text], 0.5, 90, fit)[0]!;
    expect([upright.x + upright.w / 2, upright.y + upright.h / 2 - upright.w / 2]).toEqual([expect.closeTo(70), expect.closeTo(-10)]);
    const right = alignLayers(docOf([text]), "main", ["t"], "right", { x: 0, y: 0, w: 200, h: 90 }, () => 30);
    expect(at(right, "t").x + TEXT_PAD * 20 * MM_PER_PT + 30).toBeCloseTo(200);
  });

  it("goes one step up or down keeping its own order", () => {
    expect(order(reorderLayers(d, "main", ["a", "b"], 1))).toBe("cabd");
    expect(order(reorderLayers(d, "main", ["c", "d"], 1))).toBe("abcd");
    expect(order(reorderLayers(d, "main", ["b", "d"], -1))).toBe("badc");
  });

  it("a copy of a group is a group of its own; never more layers than a design may have", () => {
    const c = duplicateLayers(groupLayers(d, "main", ["a", "b"]), "main", ["a", "b"]);
    const ls = c.doc.surfaces[0]!.layers;
    expect(ls).toHaveLength(6);
    expect(groupIds(ls, c.ids[0]!)).toEqual(c.ids);
    expect(groupIds(ls, "a")).toEqual(["a", "b"]);
    let full = docOf([]);
    for (let i = 0; i < STUDIO_LIMITS.layers - 1; i++) full = addLayer(full, "main", box(`x${i}`, i, 0));
    expect(duplicateLayers(full, "main", ["x1", "x2"]).doc).toBe(full);
    const last = duplicateLayer(full, "x1");
    expect(last.surfaces[0]!.layers).toHaveLength(STUDIO_LIMITS.layers);
    expect(duplicateLayer(last, "x1")).toBe(last);
  });
});
