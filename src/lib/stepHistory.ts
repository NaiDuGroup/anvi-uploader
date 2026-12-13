/**
 * Browser history of a page with steps (walk-in `/thermos`): one entry per
 * step deeper, all at the same URL, so the browser's «back» goes one step back
 * before it leaves. Pure part; the hook is `useStepHistory`.
 */

/** Keys of the entries this visit made, the page's own entry first; `pos` is the one in view. */
export interface StepStack {
  keys: readonly string[];
  pos: number;
}

export type StepMove = { type: "none" } | { type: "push" | "replace"; stack: StepStack } | { type: "go"; by: number };

/**
 * What brings the history to the step on screen. Ranks rise with depth and
 * entries are kept in that order: a deeper step is a new entry, a shallower one
 * goes back to its own (or takes the place of the first deeper one).
 */
export function planStep(stack: StepStack, key: string, rankOf: (key: string) => number): StepMove {
  const { keys, pos } = stack;
  if (keys[pos] === key) return { type: "none" };
  const rank: number = rankOf(key);
  const at: number = keys.findIndex((k, i) => i <= pos && rankOf(k) >= rank);
  if (at < 0) return { type: "push", stack: { keys: [...keys.slice(0, pos + 1), key], pos: pos + 1 } };
  if (at < pos) return { type: "go", by: at - pos };
  return { type: "replace", stack: { keys: keys.map((k, i) => (i === pos ? key : k)), pos } };
}
