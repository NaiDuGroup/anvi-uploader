"use client";

import { useEffect, useSyncExternalStore } from "react";
import { MUG_GLB_URL } from "@/lib/mug/mugGlbConfig";
import type { MugShooter, MugShotRequest } from "./mugShooter";

/**
 * The life of the shared 3D mug behind the template thumbnails (`mugShooter`):
 * three.js and the model load once a thumbnail on screen asks for them (never
 * when all come from the cache), the one WebGL context is given back when the
 * last gallery goes.
 *
 * - `loading`: thumbnails show the flat wrap and an empty place for the mug;
 * - `slow`: still loading after `SLOW_MS` — the drawn mug meanwhile;
 * - `ready`: pictures of the 3D mug;
 * - `off`: no WebGL, no model, or the context lost again and again — the drawn mug.
 */
export type MugShotsState = "loading" | "slow" | "ready" | "off";

const SLOW_MS = 6000;
const RETRY_MS = 1200;
const MAX_LOSSES = 3;

let state: MugShotsState = "loading";
let shooter: MugShooter | null = null;
let galleries = 0;
let round = 0;
let losses = 0;
/** The `round` a start is under way (or done) for. */
let startRound = -1;
let slowTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: MugShotsState): void {
  if (next !== "loading" && next !== "slow" && slowTimer) {
    clearTimeout(slowTimer);
    slowTimer = null;
  }
  if (next === state) return;
  state = next;
  for (const l of listeners) l();
}

export const mugShotsState = (): MugShotsState => state;

function drop(): void {
  round++;
  shooter?.dispose();
  shooter = null;
}

/** The 3D reads the model from the browser's cache then. */
async function modelInCache(): Promise<void> {
  const r = await fetch(MUG_GLB_URL);
  if (!r.ok) throw new Error(`${MUG_GLB_URL}: ${r.status}`);
  await r.arrayBuffer();
}

async function start(): Promise<void> {
  if (galleries === 0 || shooter || state === "off" || startRound === round) return;
  const mine: number = ++round;
  startRound = mine;
  slowTimer ??= setTimeout(() => {
    slowTimer = null;
    if (state === "loading") set("slow");
  }, SLOW_MS);
  try {
    // The model along with the code, and all of it before the first shot: that one holds the picture queue.
    const [{ createMugShooter }] = await Promise.all([import("./mugShooter"), modelInCache()]);
    if (mine !== round) return;
    const made: MugShooter = await createMugShooter(lost);
    if (mine !== round) return made.dispose();
    shooter = made;
    set("ready");
  } catch (e) {
    if (mine !== round) return;
    console.warn("[studio] 3D thumbnails off:", e);
    drop();
    set("off");
  }
}

/** The browser took the context away: a new one a little later, a few times. */
function lost(): void {
  drop();
  if (++losses >= MAX_LOSSES) return set("off");
  set("loading");
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void start();
  }, RETRY_MS);
}

/** A gallery is on screen; returns its leaving. */
export function holdMugShots(): () => void {
  galleries++;
  if (releaseTimer) {
    clearTimeout(releaseTimer);
    releaseTimer = null;
  }
  return () => {
    galleries--;
    if (galleries > 0 || releaseTimer) return;
    // Not at once: React mounts a component twice in development, and one gallery may follow another.
    releaseTimer = setTimeout(() => {
      releaseTimer = null;
      if (galleries > 0) return;
      drop();
      if (slowTimer) clearTimeout(slowTimer);
      if (retryTimer) clearTimeout(retryTimer);
      slowTimer = retryTimer = null;
      losses = 0;
      set("loading");
    }, 0);
  };
}

/** A thumbnail needs the 3D mug: starts it when the browser has a moment (after the step's first paint). */
export function wantMugShots(): void {
  if (shooter || state === "off" || startRound === round) return;
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(() => void start(), { timeout: 400 });
  else setTimeout(() => void start(), 50);
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** A gallery that shows mugs in 3D: keeps the shared scene while it is on screen. */
export function useMugShots(on: boolean): MugShotsState {
  useEffect(() => (on ? holdMugShots() : undefined), [on]);
  const s: MugShotsState = useSyncExternalStore(subscribe, mugShotsState, () => "loading");
  return on ? s : "off";
}

/** A picture of the 3D mug, or null (not ready, lost meanwhile, broken): draw it the other way. */
export async function takeMugShot(r: MugShotRequest): Promise<HTMLCanvasElement | null> {
  const by: MugShooter | null = shooter;
  if (state !== "ready" || !by) return null;
  try {
    return await by.shoot(r);
  } catch (e) {
    if (by === shooter) {
      console.warn("[studio] 3D thumbnails off:", e);
      drop();
      set("off");
    }
    return null;
  }
}
