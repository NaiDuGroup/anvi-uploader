"use client";

import { useEffect, useRef } from "react";
import { planStep, type StepStack } from "@/lib/stepHistory";

/** In `history.state`: a random mark of this visit and the entry's number. Nothing about the visitor or the design. */
interface Mark {
  run: string;
  pos: number;
}
const FIELD = "stepHistory";

function readMark(): Mark | null {
  const m = (window.history.state as Record<string, unknown> | null)?.[FIELD] as Partial<Mark> | undefined;
  return m && typeof m.run === "string" && typeof m.pos === "number" ? { run: m.run, pos: m.pos } : null;
}

/**
 * «Back» and «forward» of the browser move between the steps of the page (see
 * `planStep`). A step that can no longer be shown (its design is gone, the
 * order is sent) and entries of an earlier visit are stepped over: the page
 * stays where it is.
 */
export function useStepHistory(opts: {
  /** The step on screen. */
  step: string;
  rankOf: (key: string) => number;
  available: (key: string) => boolean;
  /** Uploading or sending: the page stays on its step. */
  busy: boolean;
  onStep: (key: string) => void;
}): void {
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const reconcile = useRef<(() => void) | null>(null);

  useEffect(() => {
    const run: string = Math.random().toString(36).slice(2, 10);
    let stack: StepStack = { keys: [latest.current.step], pos: 0 };
    /** Our own `history.go` is on its way: its popstate is not the visitor's. */
    let moving = false;
    // Next keeps its router data in the state: added to, never replaced.
    const stateAt = (pos: number) => ({ ...(window.history.state as object | null), [FIELD]: { run, pos } satisfies Mark });
    const go = (by: number) => {
      moving = true;
      window.history.go(by);
    };
    const adoptBase = () => {
      stack = { keys: [latest.current.step], pos: 0 };
      window.history.replaceState(stateAt(0), "");
    };
    const sync = () => {
      if (moving) return;
      const move = planStep(stack, latest.current.step, latest.current.rankOf);
      if (move.type === "go") go(move.by);
      else if (move.type !== "none") {
        stack = move.stack;
        if (move.type === "push") window.history.pushState(stateAt(stack.pos), "");
      }
    };
    const onPop = () => {
      const mark: Mark | null = readMark();
      const own: boolean = mark?.run === run;
      const wasOurs: boolean = moving;
      moving = false;
      if (!own) {
        // Left by an earlier visit (page reloaded, or left and opened again).
        if (mark && mark.pos > 0) go(-mark.pos);
        else adoptBase();
        return;
      }
      if (wasOurs) {
        stack = { ...stack, pos: mark!.pos };
        sync();
        return;
      }
      const { pos } = mark!;
      const key: string | undefined = stack.keys[pos];
      if (pos === stack.pos) return;
      if (latest.current.busy || key == null || !latest.current.available(key)) {
        go(stack.pos - pos);
        return;
      }
      stack = { ...stack, pos };
      latest.current.onStep(key);
    };
    window.addEventListener("popstate", onPop);
    const left: Mark | null = readMark();
    if (left && left.pos > 0) go(-left.pos);
    else adoptBase();
    reconcile.current = sync;
    return () => {
      window.removeEventListener("popstate", onPop);
      reconcile.current = null;
    };
  }, []);

  const { step } = opts;
  useEffect(() => {
    reconcile.current?.();
  }, [step]);
}
