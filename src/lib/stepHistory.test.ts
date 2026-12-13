import { describe, expect, it } from "vitest";
import { planStep, type StepStack } from "./stepHistory";

const RANK: Record<string, number> = { done: 0, choose: 0, start: 1, personalise: 2, edit: 3, verify: 4, details: 5, confirm: 6 };
const plan = (keys: string[], pos: number, key: string) => planStep({ keys, pos }, key, (k) => RANK[k]!);

/** The history after the page moved to `key`, as the hook applies the moves. */
function walk(stack: StepStack, key: string): StepStack {
  for (let i = 0; i < 5; i++) {
    const m = planStep(stack, key, (k) => RANK[k]!);
    if (m.type === "none") return stack;
    stack = m.type === "go" ? { ...stack, pos: stack.pos + m.by } : m.stack;
  }
  throw new Error("does not settle");
}

describe("step history", () => {
  it("a deeper step is a new entry and drops the ones ahead", () => {
    expect(plan(["choose"], 0, "start")).toEqual({ type: "push", stack: { keys: ["choose", "start"], pos: 1 } });
    expect(plan(["choose", "start", "personalise"], 1, "verify")).toEqual({ type: "push", stack: { keys: ["choose", "start", "verify"], pos: 2 } });
  });
  it("the page's own «back» goes to the entry of that step, never adds one", () => {
    expect(plan(["choose", "start", "personalise", "verify"], 3, "personalise")).toEqual({ type: "go", by: -1 });
    expect(plan(["choose", "start", "personalise", "verify"], 3, "choose")).toEqual({ type: "go", by: -3 });
    expect(plan(["choose", "start"], 1, "start")).toEqual({ type: "none" });
  });
  it("a step skipped on the way in takes the place of the deeper one", () => {
    expect(walk({ keys: ["choose", "verify"], pos: 1 }, "personalise")).toEqual({ keys: ["choose", "personalise"], pos: 1 });
  });
  it("a sent order stands on the first entry: one «back» leaves the page", () => {
    expect(walk({ keys: ["choose", "start", "personalise", "verify", "details", "confirm"], pos: 5 }, "done").pos).toBe(0);
  });
});
