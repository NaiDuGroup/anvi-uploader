import { rescueChunksNow } from "./chunkRescue";

/** Pauses before a failed load is tried again; the last one repeats. */
export const RETRY_PAUSES_MS = [1500, 4000, 10_000, 20_000, 30_000] as const;
/** Failed so many times in a row: the customer is told. Loading goes on behind that. */
export const TELL_AFTER_FAILURES = 3;
const MAX_FAILURES = 25;

export type LazyPartState = "loading" | "failed" | "done";

/**
 * A part of the page whose code comes on demand (`next/dynamic`), when that
 * code fails to load: tried again with pauses instead of the error page. One
 * promise for all callers; it resolves with the first success and rejects only
 * for a fault in the code itself. Chunks that hang are `chunkRescue`'s.
 */
export interface LazyPart {
  load: <T>(get: () => Promise<T>) => Promise<T>;
  /** The customer's button: hanging chunks are asked for again, a failed load starts at once. */
  retry: () => void;
  state: () => LazyPartState;
  subscribe: (fn: () => void) => () => void;
}

const isLoadFailure = (e: unknown): boolean => e instanceof Error && (e.name === "ChunkLoadError" || /loading (css )?chunk/i.test(e.message));

export function lazyPart(rescue: () => unknown = rescueChunksNow): LazyPart {
  let state: LazyPartState = "loading";
  let promise: Promise<unknown> | null = null;
  let attempt: (() => void) | null = null;
  let pause: ReturnType<typeof setTimeout> | null = null;
  let trying = false;
  let failures = 0;
  const listeners = new Set<() => void>();
  const set = (next: LazyPartState) => {
    if (next === state) return;
    state = next;
    for (const l of listeners) l();
  };

  return {
    load<T>(get: () => Promise<T>): Promise<T> {
      if (typeof window === "undefined") return get();
      promise ??= new Promise<T>((resolve, reject) => {
        attempt = () => {
          if (pause) clearTimeout(pause);
          trying = true;
          get().then(
            (m) => {
              set("done");
              resolve(m);
            },
            (e: unknown) => {
              trying = false;
              if (!isLoadFailure(e)) return reject(e);
              console.warn("[chunks] load failed:", e);
              failures++;
              if (failures >= TELL_AFTER_FAILURES) set("failed");
              if (failures < MAX_FAILURES) pause = setTimeout(() => attempt?.(), RETRY_PAUSES_MS[Math.min(failures, RETRY_PAUSES_MS.length) - 1]);
              else failures = 0;
            },
          );
        };
        attempt();
      });
      return promise as Promise<T>;
    },
    retry() {
      if (state === "done" || !attempt) return;
      // A try under way hangs on its chunks; between two tries, the next one now.
      if (trying) void rescue();
      else attempt();
    },
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
