"use client";

import { useSyncExternalStore } from "react";

/** Whether this browser can draw 3D (three.js needs WebGL 2): old devices, blocked drivers and some privacy settings cannot. */

let known: boolean | null = null;
const listeners = new Set<() => void>();

export function canDraw3d(makeCanvas: () => Pick<HTMLCanvasElement, "getContext">): boolean {
  try {
    const gl = makeCanvas().getContext("webgl2") as WebGL2RenderingContext | null;
    if (!gl) return false;
    // Browsers keep only a few contexts alive: give this one back.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** A real 3D canvas could not start although the check passed: flat pictures from now on. */
export function mark3dUnavailable(): void {
  known = false;
  for (const l of listeners) l();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function use3dAvailable(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (known ??= canDraw3d(() => document.createElement("canvas"))),
    () => true,
  );
}
